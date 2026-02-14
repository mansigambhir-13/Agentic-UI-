import { useState, useEffect, useCallback } from 'react';
import { useClient } from '../providers/ClientProvider';
import type { ThreadHistoryItem } from '../components/layout/Sidebar';

interface UseThreadHistoryOptions {
  assistantId: string;
}

// Helper to extract message text content
function getMessageText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    const textPart = content.find((part: unknown) =>
      typeof part === 'object' && part !== null && 'text' in part
    );
    if (textPart && typeof textPart === 'object' && 'text' in textPart) {
      return String((textPart as { text: unknown }).text);
    }
  }
  return '';
}

export function useThreadHistory({ assistantId }: UseThreadHistoryOptions) {
  const client = useClient();
  const [threads, setThreads] = useState<ThreadHistoryItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const fetchThreads = useCallback(async () => {
    try {
      setIsLoading(true);

      // Check if assistantId is a UUID (deployed) or graph name (local dev)
      const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(assistantId);

      const response = await client.threads.search({
        limit: 50,
        // Only filter by assistant_id metadata for deployed graphs (UUIDs)
        // Local dev graphs don't set this metadata
        ...(isUUID ? { metadata: { assistant_id: assistantId } } : {}),
      });

      const threadItems: ThreadHistoryItem[] = response.map((thread) => {
        let title = 'New conversation';

        // Try to get title from metadata first (always available, outside try/catch)
        const metadata = thread.metadata as Record<string, unknown> | undefined;
        if (metadata?.title && typeof metadata.title === 'string') {
          title = metadata.title;
        } else if (metadata?.first_message && typeof metadata.first_message === 'string') {
          title = metadata.first_message;
        }

        // Try to get title from thread values (messages) — overrides metadata if found
        try {
          if (thread.values && typeof thread.values === 'object') {
            const values = thread.values as { messages?: Array<{ type?: string; role?: string; content: unknown }> };
            if (values.messages && Array.isArray(values.messages)) {
              const firstHumanMessage = values.messages.find(
                (m) => m.type === 'human' || m.role === 'user'
              );
              if (firstHumanMessage?.content) {
                const content = getMessageText(firstHumanMessage.content).trim();
                if (content) {
                  title = content.slice(0, 50) + (content.length > 50 ? '...' : '');
                }
              }
            }
          }
        } catch {
          // Keep whatever title we already have from metadata or default
        }

        return {
          id: thread.thread_id,
          title,
          createdAt: new Date(thread.created_at),
        };
      });

      // Sort by creation date, newest first
      threadItems.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

      setThreads(threadItems);
      setError(null);
    } catch (err) {
      console.error('Failed to fetch thread history:', err);
      setError(err instanceof Error ? err : new Error('Failed to fetch threads'));
    } finally {
      setIsLoading(false);
    }
  }, [client, assistantId]);

  // Initial fetch
  useEffect(() => {
    fetchThreads();
  }, [fetchThreads]);

  return {
    threads,
    isLoading,
    error,
    refetch: fetchThreads,
  };
}
