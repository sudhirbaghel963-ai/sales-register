import React, { useState, useRef, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { usePresence } from '../../lib/motionUtils';

interface RagCitation {
  docKey: string;
  title: string;
  category: string;
  similarity: number;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  ragSources?: RagCitation[];
  toolsUsed?: string[];
  isError?: boolean;
  retryPrompt?: string;
}

const STARTER_PROMPTS = [
  "What is today's total sales and payment mode split?",
  'Who are the top 5 customers with outstanding balances?',
  'Which products sold best in the last 7 days?',
  'How do I record and reverse a customer payment collection?',
  'How does WhatsApp bill PDF sharing work?',
];

const FOLLOWUP_PROMPTS = [
  'Compare yesterday vs today sales',
  'What is the total outstanding balance across all customers?',
  'Why cannot a Partner account edit Store Settings?',
];

const TOOL_LABELS: Record<string, string> = {
  get_sales_summary: 'Sales Summary',
  get_bills_by_date_range: 'Bills Register',
  get_bill_details: 'Bill Details',
  search_customers: 'Customer Search',
  get_customer_ledger: 'Customer Ledger',
  get_top_udhaar_customers: 'Top Outstanding',
  get_collections_summary: 'Collections',
  get_top_products: 'Top Products',
  search_products: 'Product Catalog',
  get_shop_settings: 'Store Settings',
};

function renderInlineFormatting(text: string): React.ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-cm-text">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <code
          key={idx}
          className="px-1 py-0.5 rounded bg-cm-divider text-[11px] font-mono text-cm-text"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{token}</React.Fragment>;
  });
}

function FormattedAssistantText({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);

  return (
    <div className="space-y-1.5 text-[13px] leading-relaxed text-cm-text break-words">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) {
          return <div key={idx} className="h-1" />;
        }

        const bulletMatch = line.match(/^[-*•]\s+(.*)$/);
        if (bulletMatch) {
          return (
            <div key={idx} className="flex items-start gap-1.5 pl-1">
              <span className="text-cm-text-muted mt-0.5 select-none">•</span>
              <span className="flex-1">{renderInlineFormatting(bulletMatch[1])}</span>
            </div>
          );
        }

        const numMatch = line.match(/^(\d+[.)])\s+(.*)$/);
        if (numMatch) {
          return (
            <div key={idx} className="flex items-start gap-1.5 pl-1">
              <span className="text-cm-text-muted font-semibold min-w-[16px] select-none">
                {numMatch[1]}
              </span>
              <span className="flex-1">{renderInlineFormatting(numMatch[2])}</span>
            </div>
          );
        }

        return <p key={idx}>{renderInlineFormatting(line)}</p>;
      })}
    </div>
  );
}

export const AIAssistantWidget: React.FC = () => {
  const { user, profile } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const { mounted: isPanelMounted, isExiting: isPanelExiting } = usePresence(isOpen, 140);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Abort any in-flight request if widget unmounts (e.g. user logout/switch via key)
  useEffect(() => {
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
    };
  }, []);

  // Smooth auto-scroll when thread grows
  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isLoading, isOpen]);

  // Focus input when opened
  useEffect(() => {
    if (isOpen) {
      const t = setTimeout(() => inputRef.current?.focus(), 80);
      return () => clearTimeout(t);
    }
  }, [isOpen]);

  const sendPrompt = useCallback(
    async (promptText: string) => {
      const trimmed = promptText.trim();
      if (!trimmed || isLoading || !user || !profile?.is_active) return;

      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        content: trimmed,
        timestamp: new Date().toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
        }),
      };

      const priorHistory = messages
        .filter((m) => !m.isError)
        .slice(-8)
        .map((m) => ({ role: m.role, content: m.content }));

      setMessages((prev) => [...prev, userMsg]);
      setInput('');
      setIsLoading(true);

      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        const accessToken = session?.access_token;
        if (!accessToken) {
          throw new Error('Your login session expired. Please sign in again.');
        }

        const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
        const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
        if (!supabaseUrl || !supabaseAnonKey) {
          throw new Error('Supabase configuration is missing.');
        }

        const response = await fetch(`${supabaseUrl}/functions/v1/ai-assistant`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
            apikey: supabaseAnonKey,
          },
          body: JSON.stringify({
            message: trimmed,
            history: priorHistory,
          }),
          signal: controller.signal,
        });

        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(payload?.error || `Request failed (${response.status})`);
        }

        const assistantMsg: ChatMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: payload?.reply || 'No response received.',
          timestamp: new Date().toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
          }),
          ragSources: Array.isArray(payload?.sources?.rag) ? payload.sources.rag : [],
          toolsUsed: Array.isArray(payload?.sources?.toolsUsed) ? payload.sources.toolsUsed : [],
        };

        setMessages((prev) => [...prev, assistantMsg]);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        const errorText =
          err instanceof Error ? err.message : 'Unable to reach Apex AI Assistant.';

        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'assistant',
            content: errorText,
            timestamp: new Date().toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
            }),
            isError: true,
            retryPrompt: trimmed,
          },
        ]);
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        setIsLoading(false);
      }
    },
    [isLoading, messages, profile?.is_active, user]
  );

  const handleStopRequest = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setIsLoading(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendPrompt(input);
    }
  };

  if (!user || !profile?.is_active) {
    return null;
  }

  return (
    <div className="print:hidden" data-testid="apex-ai-widget-root">
      {/* Chat Drawer / Modal */}
      {isPanelMounted && (
        <section
          aria-label="Apex AI Assistant"
          data-testid="apex-ai-panel"
          className={`fixed inset-x-2.5 top-16 bottom-[74px] sm:inset-auto sm:right-5 sm:bottom-20 sm:w-[400px] sm:h-[560px] sm:max-h-[calc(100vh-104px)] z-50 bg-cm-surface border border-cm-border rounded-cm-card shadow-cm-modal flex flex-col overflow-hidden ${
            isPanelExiting ? 'vm-popover-exit' : 'vm-popover-enter'
          }`}
        >
          {/* Header */}
          <header className="px-3.5 py-2.5 bg-cm-primary text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-full bg-white/15 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[17px]">auto_awesome</span>
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h2 className="text-xs font-bold tracking-tight truncate">Apex AI Assistant</h2>
                  <span className="text-[9px] font-semibold uppercase px-1.5 py-0.2 rounded-cm-pill bg-white/15 text-white/95">
                    {profile.role}
                  </span>
                </div>
                <p className="text-[10px] text-white/75 truncate">
                  Live Business Data + App Help • Read-Only
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    handleStopRequest();
                    setMessages([]);
                  }}
                  title="Clear conversation"
                  className="px-2 py-1 text-[10px] font-semibold rounded-cm-input text-white/85 hover:text-white hover:bg-white/15 transition"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close AI Assistant"
                className="w-7 h-7 rounded-cm-input flex items-center justify-center text-white/85 hover:text-white hover:bg-white/15 transition"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
          </header>

          {/* Thread Area */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3 bg-cm-canvas/40">
            {messages.length === 0 ? (
              <div className="space-y-3 py-2">
                <div className="bg-cm-surface border border-cm-border rounded-cm-card p-3 space-y-1.5 shadow-xs">
                  <p className="text-xs font-semibold text-cm-text">
                    Hello {profile.full_name?.split(' ')[0] || 'Staff'}! Ask in English, Hinglish, or Hindi.
                  </p>
                  <p className="text-[11px] text-cm-text-muted leading-relaxed">
                    Check today or monthly sales, outstanding balances, customer ledgers, top products, or ask how any POS, WhatsApp PDF, or credit workflow works.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-cm-text-disabled px-0.5">
                    Try asking
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {STARTER_PROMPTS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => sendPrompt(q)}
                        className="text-left text-[11px] font-medium text-cm-text bg-cm-surface hover:bg-cm-surface-hover border border-cm-border rounded-cm-input px-2.5 py-1.5 transition shadow-xs"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <>
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[88%] rounded-cm-card px-3 py-2 shadow-xs ${
                        msg.role === 'user'
                          ? 'bg-cm-primary text-white text-[13px] leading-relaxed'
                          : msg.isError
                            ? 'bg-danger-subtle border border-danger/30 text-danger-dark text-xs'
                            : 'bg-cm-surface border border-cm-border text-cm-text'
                      }`}
                    >
                      {msg.role === 'user' ? (
                        <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                      ) : msg.isError ? (
                        <div className="space-y-2">
                          <div className="flex items-start gap-1.5">
                            <span className="material-symbols-outlined text-[15px] mt-0.5 shrink-0">
                              error
                            </span>
                            <span>{msg.content}</span>
                          </div>
                          {msg.retryPrompt && (
                            <button
                              type="button"
                              onClick={() => sendPrompt(msg.retryPrompt!)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-cm-input bg-white border border-danger/30 text-danger-dark hover:bg-danger-subtle transition"
                            >
                              <span className="material-symbols-outlined text-[13px]">refresh</span>
                              Retry
                            </button>
                          )}
                        </div>
                      ) : (
                        <FormattedAssistantText content={msg.content} />
                      )}
                    </div>

                    {/* Transparent grounding pills + timestamp */}
                    <div className="mt-1 flex flex-wrap items-center gap-1 px-0.5 max-w-[90%]">
                      <span className="text-[10px] text-cm-text-disabled">{msg.timestamp}</span>
                      {msg.toolsUsed &&
                        msg.toolsUsed.map((tool) => (
                          <span
                            key={tool}
                            className="text-[9px] font-semibold px-1.5 py-0.2 rounded-cm-pill bg-primary-subtle text-primary border border-primary/20"
                          >
                            Live: {TOOL_LABELS[tool] || tool}
                          </span>
                        ))}
                      {msg.ragSources && msg.ragSources.length > 0 && (
                        <span
                          title={msg.ragSources.map((s) => s.title).join(', ')}
                          className="text-[9px] font-semibold px-1.5 py-0.2 rounded-cm-pill bg-cm-badge-paid-bg text-cm-badge-paid-text"
                        >
                          Docs ({msg.ragSources.length})
                        </span>
                      )}
                    </div>
                  </div>
                ))}

                {isLoading && (
                  <div className="flex items-start">
                    <div className="bg-cm-surface border border-cm-border rounded-cm-card px-3 py-2 shadow-xs flex items-center gap-2">
                      <div className="w-3.5 h-3.5 border-2 border-cm-primary border-t-transparent rounded-full animate-spin shrink-0" />
                      <span className="text-xs text-cm-text-muted">
                        Checking live records &amp; docs...
                      </span>
                      <button
                        type="button"
                        onClick={handleStopRequest}
                        className="text-[10px] font-semibold text-cm-critical-btn hover:underline ml-1"
                      >
                        Stop
                      </button>
                    </div>
                  </div>
                )}

                {!isLoading && messages.length > 0 && !messages[messages.length - 1].isError && (
                  <div className="pt-1 flex flex-wrap gap-1.5">
                    {FOLLOWUP_PROMPTS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => sendPrompt(q)}
                        className="text-[10px] font-medium text-cm-text-muted hover:text-cm-text bg-cm-surface border border-cm-border rounded-cm-pill px-2 py-1 transition"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendPrompt(input);
            }}
            className="p-2.5 bg-cm-surface border-t border-cm-border shrink-0"
          >
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask about sales, balances, or how-to..."
                maxLength={1500}
                disabled={isLoading}
                className="flex-1 resize-none text-xs bg-cm-surface-subtle border border-cm-border-input focus:border-cm-primary focus:outline-none rounded-cm-input px-2.5 py-2 text-cm-text placeholder:text-cm-text-disabled max-h-24"
              />
              <button
                type="submit"
                disabled={isLoading || !input.trim()}
                aria-label="Send message"
                className="h-9 px-3 rounded-cm-input bg-cm-primary hover:bg-cm-primary-hover disabled:opacity-40 text-white flex items-center justify-center gap-1 text-xs font-semibold transition shrink-0"
              >
                <span className="material-symbols-outlined text-[16px]">send</span>
              </button>
            </div>
            <div className="mt-1 flex items-center justify-between text-[10px] text-cm-text-disabled px-0.5">
              <span>Read-only • Grounded in live DB</span>
              <span>{input.length}/1500</span>
            </div>
          </form>
        </section>
      )}

      {/* Floating Launcher Pill */}
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        data-testid="apex-ai-launcher"
        aria-expanded={isOpen}
        aria-label={isOpen ? 'Close Apex AI Assistant' : 'Open Apex AI Assistant'}
        className="vm-pressable fixed right-3 sm:right-5 bottom-[74px] lg:bottom-6 mb-[env(safe-area-inset-bottom)] z-40 h-10 px-3 sm:px-3.5 rounded-full bg-cm-primary hover:bg-cm-primary-hover active:scale-95 text-white shadow-lg border border-white/15 flex items-center gap-1.5 transition select-none"
      >
        <span className="material-symbols-outlined text-[18px]">
          {isOpen ? 'close' : 'auto_awesome'}
        </span>
        <span className="text-xs font-semibold tracking-tight">
          {isOpen ? 'Close' : 'Apex AI'}
        </span>
      </button>
    </div>
  );
};
