import { useRef, useEffect, useState, useCallback, useMemo } from 'react';
import { MessageBubble } from './MessageBubble';
import { ChatInput } from './ChatInput';
import { Icon } from '../ui/Icon';
import type { Message } from '../../types';

// Threshold in pixels to consider user "at bottom"
const SCROLL_THRESHOLD = 100;

interface ChatAreaProps {
  messages: Message[];
  isLoading: boolean;
  isThreadLoading?: boolean;
  writingStatus: string | null;
  connectionError?: string | null;
  onSendMessage: (content: string) => void;
  onStop?: () => void;
  onDismissError?: () => void;
  onRetry?: () => void;
  onRefresh?: () => void;
}

export function ChatArea({
  messages,
  isLoading,
  isThreadLoading,
  writingStatus,
  connectionError,
  onSendMessage,
  onStop,
  onDismissError,
  onRetry,
  onRefresh,
}: ChatAreaProps): JSX.Element {
  const chatEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [isUserAtBottom, setIsUserAtBottom] = useState(true);
  const [hasNewMessages, setHasNewMessages] = useState(false);
  const lastMessageCountRef = useRef(messages.length);

  // Check if user is at the bottom of the scroll container
  const checkIfAtBottom = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return true;

    const { scrollTop, scrollHeight, clientHeight } = container;
    return scrollHeight - scrollTop - clientHeight < SCROLL_THRESHOLD;
  }, []);

  // Handle scroll events
  const handleScroll = useCallback(() => {
    const atBottom = checkIfAtBottom();
    setIsUserAtBottom(atBottom);

    // Clear "new messages" indicator when user scrolls to bottom
    if (atBottom) {
      setHasNewMessages(false);
    }
  }, [checkIfAtBottom]);

  // Scroll to bottom programmatically
  const scrollToBottom = useCallback(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    setHasNewMessages(false);
    setIsUserAtBottom(true);
  }, []);

  // Identify the AI message currently being streamed
  const streamingMessageId = useMemo(() => {
    if (!isLoading) return null;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'assistant') return messages[i].id;
    }
    return null;
  }, [isLoading, messages]);

  // Auto-scroll only if user is at bottom, otherwise show "new messages" indicator
  useEffect(() => {
    const newMessageCount = messages.length;
    const hadNewMessages = newMessageCount > lastMessageCountRef.current;
    lastMessageCountRef.current = newMessageCount;

    if (isUserAtBottom) {
      // User is at bottom, auto-scroll
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    } else if (hadNewMessages) {
      // User is scrolled up and there are new messages
      setHasNewMessages(true);
    }
  }, [messages, isUserAtBottom]);

  return (
    <div className="flex-1 flex flex-col min-w-[400px] border-r border-luxury-500/20 bg-luxury-850/60 backdrop-blur-xl relative">
      {/* Header */}
      <div className="h-18 border-b border-luxury-500/20 flex items-center justify-between px-8 bg-luxury-800/40 backdrop-blur-2xl">
        <div className="flex flex-col gap-0.5">
          <span className="font-display font-semibold text-luxury-50 tracking-tight text-base">
            Coding Agent
          </span>
          <span className="text-[11px] text-luxury-300 flex items-center gap-2">
            <span
              className={`w-1.5 h-1.5 rounded-full transition-all duration-300 ${
                connectionError
                  ? 'bg-red-400'
                  : isLoading
                    ? 'bg-accent-400 animate-glow-pulse shadow-[0_0_8px_rgba(212,166,90,0.5)]'
                    : 'bg-luxury-400'
              }`}
            />
            <span className="font-medium">{connectionError ? 'Disconnected' : isLoading ? 'Exploring' : 'Ready'}</span>
          </span>
        </div>

        {writingStatus && (
          <div className="flex items-center gap-2 px-4 py-2 bg-accent-400/10 border border-accent-400/20 rounded-xl animate-scale-in">
            <Icon name="PenTool" size={12} className="text-accent-400 animate-float" />
            <span className="text-[11px] font-mono font-medium text-accent-300">{writingStatus}</span>
          </div>
        )}
      </div>

      {/* Connection error banner */}
      {connectionError && (
        <div className="mx-4 mt-2 flex items-center gap-3 px-4 py-3 bg-red-500/10 border border-red-500/30 rounded-xl animate-scale-in">
          <Icon name="WifiOff" size={16} className="text-red-400 shrink-0" />
          <span className="text-sm text-red-300 flex-1">{connectionError}</span>
          <div className="flex items-center gap-2 shrink-0">
            {/* Refresh button for connection errors (doesn't send a message, just reloads) */}
            {onRefresh && !connectionError.includes('step limit') && !connectionError.includes('Reconnecting') && (
              <button
                onClick={onRefresh}
                className="text-xs font-semibold text-blue-300 hover:text-blue-100 px-3 py-1.5 rounded-lg bg-blue-500/20 hover:bg-blue-500/30 border border-blue-500/30 transition-all"
              >
                Refresh
              </button>
            )}
            {/* Retry button for step limit errors (sends "Continue" message) */}
            {onRetry && connectionError.includes('step limit') && (
              <button
                onClick={onRetry}
                className="text-xs font-semibold text-emerald-300 hover:text-emerald-100 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 transition-all"
              >
                Retry
              </button>
            )}
            <button
              onClick={onDismissError}
              className="text-xs font-medium text-red-300 hover:text-red-100 px-2 py-1.5 rounded-md hover:bg-red-500/20 transition-colors"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Messages */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto p-8 space-y-8 mac-scrollbar relative"
      >
        {messages.length === 0 && !isThreadLoading && (
          <div className="flex flex-col items-center justify-center h-full gap-6">
            <div className="relative">
              <div className="absolute inset-0 w-16 h-16 rounded-2xl bg-accent-400/5 animate-ping-slow" />
              <div className="w-16 h-16 rounded-2xl bg-luxury-800/50 border border-luxury-600/30 flex items-center justify-center">
                <Icon name="Code" size={24} className="text-accent-400/70" />
              </div>
            </div>
            <div className="text-center space-y-2">
              <p className="text-base font-display font-semibold text-luxury-100 tracking-tight">
                What would you like to build?
              </p>
              <p className="text-sm text-luxury-400 max-w-sm">
                Describe a UI, component, or full application and I'll code it for you.
              </p>
            </div>
          </div>
        )}

        {isThreadLoading && messages.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full">
            <div className="relative mb-8">
              <div className="absolute inset-0 w-20 h-20 rounded-full bg-luxury-400/5 animate-ping-slow" />
              <div className="w-20 h-20 rounded-full bg-luxury-800/50 border border-luxury-600/30 flex items-center justify-center">
                <Icon name="Loader2" size={28} className="text-luxury-300 animate-spin" />
              </div>
            </div>
            <p className="text-lg font-display font-medium text-luxury-100 tracking-tight">Loading</p>
          </div>
        )}

        {messages.map((msg, idx) => (
          <MessageBubble
            key={msg.id}
            message={msg}
            allMessages={messages}
            messageIndex={idx}
            isStreamingMessage={msg.id === streamingMessageId}
          />
        ))}

        {isLoading && (messages.length === 0 || messages[messages.length - 1]?.role === 'user') && (
          <div className="flex gap-4 animate-fade-in">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-violet-500/30 via-purple-600/25 to-fuchsia-600/20 shrink-0 flex items-center justify-center">
              <Icon name="Cpu" size={18} className="text-violet-300 animate-pulse" />
            </div>
            <div className="bg-white/[0.05] backdrop-blur-xl px-5 py-3 rounded-[20px] border border-white/10">
              <span className="cursor-blink" />
            </div>
          </div>
        )}

        <div ref={chatEndRef} />
      </div>

      {/* New messages indicator */}
      {hasNewMessages && (
        <button
          onClick={scrollToBottom}
          className="absolute bottom-24 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 px-4 py-2 bg-accent-500 hover:bg-accent-400 text-luxury-900 rounded-full shadow-lg transition-all duration-200 animate-scale-in font-medium text-sm"
        >
          <Icon name="ChevronDown" size={14} />
          <span>New messages</span>
        </button>
      )}

      {/* Input */}
      <ChatInput onSend={onSendMessage} onStop={onStop} isLoading={isLoading} />
    </div>
  );
}
