import { useCallback, useState, useRef, useEffect } from 'react';
import { useStream } from '@langchain/langgraph-sdk/react';
import type { Message } from '@langchain/langgraph-sdk';
import { v4 as uuidv4 } from 'uuid';
import { useQueryState } from 'nuqs';
import { useClient } from '../providers/ClientProvider';
import type { TodoItem } from '../types';

export type StateType = {
  messages: Message[];
  todos: TodoItem[];
  files: Record<string, unknown>;
};

interface UseChatOptions {
  assistantId: string;
  onHistoryRevalidate?: () => void;
}

/**
 * Reconnection strategy:
 * - On network error, the agent keeps running server-side (confirmed by logs).
 * - reconnectOnMount + streamResumable means the SDK auto-reconnects via
 *   joinStream(runId) on page reload — no new messages sent.
 * - We reload SILENTLY (no banner) after 2s. User sees a brief flash at most.
 * - Only show error banner after 2 failed silent reconnects.
 * - Track attempts in sessionStorage to survive reloads.
 */
const RECONNECT_KEY = 'lg_reconnect_count';
const RECONNECT_TS_KEY = 'lg_reconnect_ts';
const MAX_SILENT_RECONNECTS = 2;
const RECONNECT_DELAYS = [2000, 5000]; // ms — fast first retry
const RECONNECT_STALE_MS = 60_000; // reset counter after 1 min of stability

function getReconnectCount(): number {
  const raw = sessionStorage.getItem(RECONNECT_KEY);
  if (!raw) return 0;
  const ts = Number(sessionStorage.getItem(RECONNECT_TS_KEY) || '0');
  if (Date.now() - ts > RECONNECT_STALE_MS) {
    sessionStorage.removeItem(RECONNECT_KEY);
    sessionStorage.removeItem(RECONNECT_TS_KEY);
    return 0;
  }
  return parseInt(raw, 10) || 0;
}

function incrementReconnectCount(): number {
  const count = getReconnectCount() + 1;
  sessionStorage.setItem(RECONNECT_KEY, String(count));
  sessionStorage.setItem(RECONNECT_TS_KEY, String(Date.now()));
  return count;
}

function resetReconnectCount(): void {
  sessionStorage.removeItem(RECONNECT_KEY);
  sessionStorage.removeItem(RECONNECT_TS_KEY);
}

export function useChat({ assistantId, onHistoryRevalidate }: UseChatOptions) {
  const [threadId, setThreadId] = useQueryState('threadId');
  const client = useClient();
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stream = useStream<StateType>({
    assistantId,
    client,
    reconnectOnMount: true,
    threadId: threadId ?? null,
    onThreadId: setThreadId,
    onFinish: () => {
      setConnectionError(null);
      resetReconnectCount();
      onHistoryRevalidate?.();
    },
    onError: (err) => {
      const message = err instanceof Error ? err.message : String(err);

      // Recursion limit — agent actually stopped, offer manual retry
      if (message.includes('recursion_limit') || message.includes('GRAPH_RECURSION_LIMIT')) {
        setConnectionError(
          'The agent reached its step limit. Your work is saved — click Retry to continue.'
        );
        onHistoryRevalidate?.();
        return;
      }

      // Network error — agent is STILL RUNNING server-side (confirmed by logs).
      // Reconnect SILENTLY via page reload → reconnectOnMount → joinStream(runId).
      onHistoryRevalidate?.();
      const attempt = incrementReconnectCount();

      if (attempt <= MAX_SILENT_RECONNECTS) {
        // SILENT reconnection — NO banner shown to user
        const delay = RECONNECT_DELAYS[attempt - 1] || 5000;
        if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = setTimeout(() => {
          reconnectTimerRef.current = null;
          window.location.reload();
        }, delay);
      } else {
        // All silent reconnects failed — show manual Refresh button
        setConnectionError(
          'Connection lost — the agent may still be working. Click Refresh to reconnect.'
        );
      }
    },
    onCreated: onHistoryRevalidate,
    // Reduced from 25 to 5 — each state snapshot is ~1MB with files.
    // Only need recent history for reconnection, not the full 25.
    fetchStateHistory: { limit: 5 },
  });

  // When we receive stream data, connection is healthy — reset everything
  useEffect(() => {
    resetReconnectCount();
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    setConnectionError((prev) => {
      if (!prev) return prev;
      if (prev.includes('Connection lost') || prev.includes('Reconnecting')) return null;
      return prev;
    });
  }, [stream.values, stream.messages]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };
  }, []);

  const sendMessage = useCallback(
    (content: string) => {
      if (!content.trim()) return;

      setConnectionError(null);
      resetReconnectCount();
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }

      const newMessage: Message = {
        id: uuidv4(),
        type: 'human',
        content,
      };

      stream.submit(
        { messages: [newMessage] },
        {
          optimisticValues: (prev) => ({
            messages: [...(prev.messages ?? []), newMessage],
          }),
          config: { recursion_limit: 250 },
        }
      );

      onHistoryRevalidate?.();
    },
    [stream, onHistoryRevalidate]
  );

  const stopStream = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    stream.stop();
  }, [stream]);

  // Manual retry: only for step limit errors — user-initiated
  const retryLastMessage = useCallback(() => {
    setConnectionError(null);
    resetReconnectCount();
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }

    const continueMsg: Message = {
      id: uuidv4(),
      type: 'human',
      content:
        'Continue where you left off. Do not repeat work already done. Check what files exist and only create the remaining ones.',
    };

    stream.submit(
      { messages: [continueMsg] },
      {
        optimisticValues: (prev) => ({
          messages: [...(prev.messages ?? []), continueMsg],
        }),
        config: { recursion_limit: 250 },
      }
    );

    onHistoryRevalidate?.();
  }, [stream, onHistoryRevalidate]);

  // Manual refresh — resets counter and reloads
  const refreshConnection = useCallback(() => {
    resetReconnectCount();
    window.location.reload();
  }, []);

  const resumeInterrupt = useCallback(
    (value: unknown) => {
      stream.submit(null, { command: { resume: value } });
      onHistoryRevalidate?.();
    },
    [stream, onHistoryRevalidate]
  );

  const markThreadAsResolved = useCallback(() => {
    stream.submit(null, { command: { goto: '__end__', update: null } });
    onHistoryRevalidate?.();
  }, [stream, onHistoryRevalidate]);

  const dismissError = useCallback(() => {
    setConnectionError(null);
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const switchThread = useCallback(
    (newThreadId: string | null) => {
      resetReconnectCount();
      setThreadId(newThreadId);
    },
    [setThreadId]
  );

  return {
    stream,
    threadId,
    setThreadId: switchThread,
    isLoading: stream.isLoading,
    isThreadLoading: stream.isThreadLoading,
    interrupt: stream.interrupt,

    connectionError,
    dismissError,

    messages: stream.messages ?? [],
    todos: stream.values?.todos ?? [],
    files: stream.values?.files ?? {},

    sendMessage,
    stopStream,
    retryLastMessage,
    refreshConnection,
    resumeInterrupt,
    markThreadAsResolved,
  };
}
