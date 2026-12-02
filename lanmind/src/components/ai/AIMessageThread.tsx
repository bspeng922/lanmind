/**
 * AIMessageThread — Memoized scrollable AI conversation thread with precomputed O(N) run/alternative/follow-up lookup maps.
 *
 * CALLING SPEC:
 *   <AIMessageThread
 *     scrollRef={messagesScrollRef}
 *     endRef={endRef}
 *     view={view}
 *     loading={loading}
 *     busy={busy}
 *     mode={mode}
 *     assistantName={assistantName}
 *     currentUser={currentUser}
 *     hasEnabledModels={hasEnabledModels}
 *     onScroll={handleMessagesScroll}
 *     onPickSuggestion={draft => composerRef.current?.setDraft(draft)}
 *     onOpenSettings={() => setSettings(true)}
 *     onSaveEdit={handleSaveEdit}
 *     onSubmit={submit}
 *     onPatchConversation={patch}
 *     onRefreshView={refreshView}
 *     onOpenArtifact={handleOpenArtifact}
 *     onRestoreArtifact={restore}
 *     onOpenCreateTask={onOpenCreateTask}
 *     onOpenCreateWiki={onOpenCreateWiki}
 *     onError={setError}
 *   />
 */

import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Bot,
  Check,
  CheckSquare,
  Copy,
  FileText,
  Loader2,
  Paperclip,
  Pencil,
  RefreshCw,
} from 'lucide-react';
import { formatNumber, tr } from '../../i18n';
import type { TaskAttachment, User } from '../../types';
import { isComposingKeyboardEvent } from '../../utils/keyboard';
import { ThemeSelect } from '../ThemeSelect';
import { AIToolCard, extractTitleFromMarkdown } from './AIToolCard';
import { AI, activeRun, aiError, type Artifact, type Message, type Run, type RunRequest, type View } from './aiClient';
import { AskUserCard } from './AskUserCard';
import { combineAskUserRequests, readAskUser, splitAskUserContent } from './askUser';
import { AssistantMarkdown } from './AssistantMarkdown';
import { AIGeneratedImage } from './AIGeneratedImage';
import { prepareReplyConversion } from './aiGeneratedImages';

const usageFields = ['inputTokens', 'outputTokens', 'cachedInputTokens', 'cacheWriteInputTokens', 'totalTokens'] as const;
const iconActionClass = 'ai-v2-action-btn min-w-6 pointer-coarse:min-h-11 pointer-coarse:min-w-11';

function AIMessageUsage({ usage }: { usage: NonNullable<Run['usage']> }) {
  const reported = usageFields.filter((field) => usage[field] !== undefined);
  if (reported.length === 0) return null;
  const label = tr('ai:usage.reported');
  return (
    <div role="group" aria-label={label} className="ms-auto flex min-w-0 flex-wrap items-baseline justify-end gap-x-2 gap-y-0.5 text-caption text-quiet select-text tabular-nums">
      <span className="font-medium">{label}</span>
      {reported.map((field) => (
        <span key={field} className="whitespace-nowrap">{tr(`ai:usage.${field}`)} {formatNumber(usage[field]!)}</span>
      ))}
    </div>
  );
}

interface AIMessageThreadProps {
  scrollRef: React.RefObject<HTMLDivElement | null>;
  endRef: React.RefObject<HTMLDivElement | null>;
  view: View | null;
  loading: boolean;
  busy: boolean;
  mode: string;
  assistantName: string;
  currentUser: User;
  hasEnabledModels: boolean;
  onScroll: () => void;
  onPickSuggestion: (prompt: string) => void;
  onOpenSettings: () => void;
  onSaveEdit: (message: Message, newContent: string) => Promise<void>;
  onSubmit: (inputValue?: RunRequest['input']) => Promise<boolean | undefined>;
  onPatchConversation: (id: string, patchValue: unknown) => Promise<void>;
  onRefreshView: (id: string) => Promise<void>;
  onOpenArtifact: (artifact: Artifact) => Promise<void>;
  onRestoreArtifact: (run: Run, artifact: Artifact) => Promise<void>;
  onOpenCreateTask?: (initialTitle: string, initialDescription: string, attachments: TaskAttachment[]) => void;
  onOpenCreateWiki?: (initialContent: string, initialTitle?: string) => void | Promise<void>;
  onError: (message: string) => void;
}

export const AIMessageThread: React.FC<AIMessageThreadProps> = React.memo(({
  scrollRef,
  endRef,
  view,
  loading,
  busy,
  mode,
  assistantName,
  currentUser,
  hasEnabledModels,
  onScroll,
  onPickSuggestion,
  onOpenSettings,
  onSaveEdit,
  onSubmit,
  onPatchConversation,
  onRefreshView,
  onOpenArtifact,
  onRestoreArtifact,
  onOpenCreateTask,
  onOpenCreateWiki,
  onError,
}) => {
  const [copied, setCopied] = useState('');
  const [editingMessageId, setEditingMessageId] = useState('');
  const [editDraft, setEditDraft] = useState('');
  const [wikiSavedMessageId, setWikiSavedMessageId] = useState('');
  const [conversion, setConversion] = useState<{ messageId: string; destination: 'task' | 'wiki' } | null>(null);

  const handleSafe = async (fn: () => Promise<void>) => {
    onError('');
    try {
      await fn();
    } catch (e) {
      onError(aiError(e));
    }
  };

  const convertReply = (message: Message, destination: 'task' | 'wiki') => void handleSafe(async () => {
    if (conversion) return;
    setConversion({ messageId: message.id, destination });
    try {
      const { content, attachments } = await prepareReplyConversion(message, destination);
      const title = extractTitleFromMarkdown(
        message.content.trim() ? message.content : message.images?.[0]?.description ?? '',
        tr(destination === 'task' ? 'ai:message.createWorkItem' : 'ai:message.saveToWiki'),
      );
      if (destination === 'task') {
        onOpenCreateTask?.(title, content, attachments);
      } else {
        await onOpenCreateWiki?.(content, title);
        setWikiSavedMessageId(message.id);
        setTimeout(() => setWikiSavedMessageId((current) => current === message.id ? '' : current), 3000);
      }
    } finally {
      setConversion(null);
    }
  });

  const runsById = useMemo(() => {
    const map = new Map<string, Run>();
    for (const r of view?.runs ?? []) map.set(r.id, r);
    return map;
  }, [view?.runs]);

  const alternativesByUserMessageId = useMemo(() => {
    const map = new Map<string, Message[]>();
    for (const alt of view?.alternatives ?? []) {
      if (!alt.userMessageId) continue;
      const list = map.get(alt.userMessageId);
      if (list) list.push(alt);
      else map.set(alt.userMessageId, [alt]);
    }
    return map;
  }, [view?.alternatives]);

  const { visibleMessages, followingUserById } = useMemo(() => {
    const all = view?.messages ?? [];
    const visible = all.filter((m) => !m.protocol);
    // Reverse single-pass O(N) lookup for next non-protocol user message after each assistant reply.
    const nextUserMap = new Map<string, Message>();
    let nextUser: Message | undefined;
    for (let i = visible.length - 1; i >= 0; i -= 1) {
      const m = visible[i];
      if (m.role === 'user') {
        nextUser = m;
      } else if (nextUser) {
        nextUserMap.set(m.id, nextUser);
      }
    }
    return { visibleMessages: visible, followingUserById: nextUserMap };
  }, [view?.messages]);

  return (
    <div
      ref={scrollRef}
      role="region"
      aria-label={tr('ai:v2.workspace')}
      onScroll={onScroll}
      className="min-h-0 flex-1 overflow-auto"
      aria-live="polite"
    >
      {!view?.messages.length && (
        <div className="mx-auto flex max-w-lg flex-col items-center gap-4 px-6 py-16 text-center">
          <span className="rounded-xl border border-subtle bg-surface p-4">
            <Bot size={28} className="text-feature" />
          </span>
          <h2 className="text-lg font-semibold">{tr('ai:v2.welcome')}</h2>
          <p className="text-xs leading-6 text-sub">{tr('ai:v2.welcomeHint')}</p>
          {mode === 'workspace' && !loading && (
            <div className="flex flex-wrap justify-center gap-2">
              {['today', 'create', 'members', 'wiki'].map((key) => (
                <button
                  type="button"
                  key={key}
                  className="ai-v2-btn"
                  onClick={() => onPickSuggestion(tr(`ai:business.prompt_${key}`))}
                >
                  {tr(`ai:business.suggestion_${key}`)}
                </button>
              ))}
            </div>
          )}
          {loading ? (
            <p role="status" className="text-xs text-sub">
              {tr('ai:v2.working')}
            </p>
          ) : (
            !hasEnabledModels && (
              <button type="button" className="ai-v2-btn primary" onClick={onOpenSettings}>
                {tr('ai:v2.addConnection')}
              </button>
            )
          )}
        </div>
      )}

      <div className="ai-message-list mx-auto space-y-6">
        {visibleMessages.map((message) => {
          const run = message.role === 'assistant' && message.runId ? runsById.get(message.runId) : undefined;
          const versions =
            message.role === 'assistant' && message.userMessageId
              ? alternativesByUserMessageId.get(message.userMessageId) ?? []
              : [];
          const isEditing = editingMessageId === message.id;

          if (message.role === 'user') {
            return (
              <div
                key={message.id}
                id={`ai-user-prompt-${message.id}`}
                className={`group ml-auto flex flex-col items-end ${isEditing ? 'w-full max-w-[90%]' : 'max-w-[78%]'}`}
              >
                <article
                  className={`${isEditing ? 'w-full' : 'w-fit max-w-full'} rounded-2xl rounded-tr-sm border border-subtle bg-muted/90 px-4 py-2.5 transition-all`}
                  data-message-role="user"
                >
                  <header className="mb-1 flex flex-wrap items-center gap-2 text-caption text-quiet">
                    <strong className="text-sub font-medium">{currentUser.nickname}</strong>
                    <time className="tabular-nums">
                      {new Date(message.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </time>
                    {message.modelLabel && <span>{message.modelLabel}</span>}
                    {message.status !== 'completed' && <span>{tr(`ai:v2.status_${message.status}`)}</span>}
                  </header>
                  {isEditing ? (
                    <div className="w-full rounded-xl border border-accent bg-surface p-2.5 shadow-soft transition-all">
                      <textarea
                        autoFocus
                        rows={Math.min(8, Math.max(2, editDraft.split('\n').length))}
                        value={editDraft}
                        disabled={busy}
                        onChange={(e) => setEditDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (isComposingKeyboardEvent(e.nativeEvent)) return;
                          if (e.key === 'Enter') {
                            if (e.shiftKey) return;
                            if (e.ctrlKey || e.metaKey) {
                              e.preventDefault();
                              const target = e.currentTarget;
                              const start = target.selectionStart;
                              const end = target.selectionEnd;
                              const nextVal = editDraft.slice(0, start) + '\n' + editDraft.slice(end);
                              setEditDraft(nextVal);
                              requestAnimationFrame(() => {
                                target.selectionStart = target.selectionEnd = start + 1;
                              });
                              return;
                            }
                            e.preventDefault();
                            if (editDraft.trim() && !busy) {
                              const nextText = editDraft.trim();
                              setEditingMessageId('');
                              setEditDraft('');
                              void onSaveEdit(message, nextText);
                            }
                          }
                        }}
                        className="block w-full resize-none bg-transparent text-xs leading-5 text-main outline-none placeholder:text-quiet"
                        placeholder={tr('ai:v2.composerHint')}
                      />
                      <div className="mt-2 flex items-center justify-between border-t border-edge/30 pt-2 px-0.5">
                        <Paperclip size={13} className="text-quiet" />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            className="rounded-full border border-edge bg-card px-3 py-1 text-xs text-sub hover:bg-hover hover:text-main transition-colors disabled:opacity-50"
                            disabled={busy}
                            onClick={() => {
                              setEditingMessageId('');
                              setEditDraft('');
                            }}
                          >
                            {tr('ai:v2.cancel')}
                          </button>
                          <button
                            type="button"
                            className="rounded-full bg-accent px-4 py-1 text-xs font-medium text-on-accent hover:opacity-90 transition-opacity disabled:opacity-50"
                            disabled={!editDraft.trim() || busy}
                            onClick={() => {
                              const nextText = editDraft.trim();
                              setEditingMessageId('');
                              setEditDraft('');
                              void onSaveEdit(message, nextText);
                            }}
                          >
                            {tr('ai:v2.send')}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="whitespace-pre-wrap break-words text-sm leading-6 select-text cursor-text" data-selectable="true">
                      {message.content}
                    </p>
                  )}
                  {message.error && <p className="ai-v2-error mt-2">{message.error}</p>}
                </article>

                {!isEditing && (
                  <footer className="mt-1 flex items-center justify-end gap-1 opacity-0 transition-opacity hover:opacity-100 group-hover:opacity-100 focus-within:opacity-100 pr-1">
                    <button
                      type="button"
                      className="flex h-6 w-6 items-center justify-center rounded text-quiet hover:bg-hover hover:text-main transition-colors"
                      aria-label={tr('ai:v2.copy')}
                      title={tr('ai:v2.copy')}
                      onClick={() =>
                        void handleSafe(async () => {
                          await navigator.clipboard.writeText(message.content);
                          setCopied(message.id);
                          window.setTimeout(() => setCopied(''), 1800);
                        })
                      }
                    >
                      {copied === message.id ? <Check size={13} className="text-success" /> : <Copy size={13} />}
                    </button>
                    <button
                      type="button"
                      className="flex h-6 w-6 items-center justify-center rounded text-quiet hover:bg-hover hover:text-main transition-colors disabled:opacity-40"
                      disabled={busy}
                      aria-label={tr('ai:v2.edit')}
                      title={tr('ai:v2.edit')}
                      onClick={() => {
                        setEditingMessageId(message.id);
                        setEditDraft(message.content);
                      }}
                    >
                      <Pencil size={13} />
                    </button>
                  </footer>
                )}
              </div>
            );
          }

          const isActiveAssistant =
            (activeRun(run) || message.status === 'running' || message.status === 'queued') && busy;
          const contentParts = splitAskUserContent(message.content, isActiveAssistant);
          const textualQuestions = contentParts.flatMap((part, index) =>
            part.type === 'question' &&
            !run?.toolCalls.some(
              (call) => call.name === 'ask_user' && readAskUser(call.arguments).question === part.request.question,
            )
              ? [{ index, request: part.request }]
              : [],
          );
          const combinedQuestion = combineAskUserRequests(textualQuestions.map((part) => part.request));
          const followingUser = followingUserById.get(message.id);

          return (
            <article key={message.id} className="min-w-0" data-message-role="assistant">
              <header className="mb-2 flex flex-wrap items-center gap-2 text-caption text-quiet">
                <strong className="text-sub">{assistantName}</strong>
                <time>
                  {new Date(message.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </time>
                {message.modelLabel && <span>{message.modelLabel}</span>}
                {isActiveAssistant ? (
                  <span className="inline-flex items-center gap-1 text-caption text-accent font-medium">
                    <Loader2 size={10} className="motion-safe:animate-spin" />
                    <span>{tr('ai:v2.working')}</span>
                  </span>
                ) : message.status !== 'completed' ? (
                  <span>{tr(`ai:v2.status_${message.status}`)}</span>
                ) : null}
              </header>

              {run && run.toolCalls.length > 0 && (
                <div className="mb-3 space-y-2">
                  {run.toolCalls.map((call) => (
                    <AIToolCard
                      key={call.id}
                      call={call}
                      run={run}
                      onDecision={async (targetRun, targetCall, decision) => {
                        await AI.call('run.decide', {
                          id: targetRun.id,
                          approvalId: targetCall.approvalId,
                          decision,
                        });
                        await onRefreshView(targetRun.conversationId);
                      }}
                    />
                  ))}
                </div>
              )}

              {run && run.artifacts.length > 0 && (
                <div className="mb-3 space-y-1.5">
                  {run.artifacts.map((artifact, n) => (
                    <div className="ai-v2-artifact mt-2" key={n}>
                      <FileText size={15} className="text-feature" />
                      <span className="min-w-0 flex-1 truncate font-mono text-xs" title={artifact.path}>
                        {artifact.path}
                      </span>
                      <button
                        type="button"
                        className="ai-v2-btn"
                        onClick={() => void handleSafe(() => onOpenArtifact(artifact))}
                      >
                        {tr('ai:v2.reveal')}
                      </button>
                      {artifact.backupId && (
                        <button
                          type="button"
                          className="ai-v2-btn"
                          disabled={busy}
                          onClick={() => void handleSafe(() => onRestoreArtifact(run, artifact))}
                        >
                          {tr('ai:v2.restore')}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {message.images?.map((image) => (
                <AIGeneratedImage key={image.id} image={image} onError={onError} />
              ))}

              {message.content ? (
                <div className="select-text cursor-text" data-selectable="true">
                  {contentParts.map((part, index) => {
                    if (part.type === 'markdown') return <AssistantMarkdown key={index} value={part.text} />;
                    if (index !== textualQuestions[0]?.index) return null;
                    return (
                      <AskUserCard
                        key={`${message.id}-${index}`}
                        request={combinedQuestion}
                        answer={followingUser?.content}
                        disabled={busy}
                        onAnswer={
                          !followingUser && !message.error
                            ? async (answer) => {
                                const sent = await onSubmit({
                                  kind: 'new_message',
                                  clientMessageId: crypto.randomUUID(),
                                  text: answer,
                                });
                                if (!sent) throw Error(tr('ai:ask.sendFailed'));
                              }
                            : undefined
                        }
                      />
                    );
                  })}
                  {isActiveAssistant && (
                    <span className="inline-block h-3.5 w-1.5 translate-y-0.5 ml-1 bg-accent motion-safe:animate-pulse align-middle" />
                  )}
                  {isActiveAssistant && (
                    <div className="mt-3 flex items-center gap-2 py-1.5 px-2.5 rounded-lg bg-surface/70 border border-edge/50 text-xs text-sub">
                      <span className="flex h-4 w-4 items-center justify-center rounded bg-accent/15 text-accent shrink-0">
                        <Loader2 size={11} className="motion-safe:animate-spin" />
                      </span>
                      <span className="text-meta text-quiet">
                        {run?.toolCalls.some((c) => c.status === 'waiting_approval' || c.status === 'waiting_input')
                          ? tr('ai:v2.pausedWaiting')
                          : run?.toolCalls.some((c) => c.status === 'running')
                            ? tr('ai:v2.writingApplying')
                            : tr('ai:v2.thinkingGenerating', { name: assistantName })}
                      </span>
                    </div>
                  )}
                </div>
              ) : isActiveAssistant ? (
                <div className="flex items-center gap-2 py-1.5 text-xs text-sub">
                  <span className="flex h-5 w-5 items-center justify-center rounded-md bg-accent/15 text-accent">
                    <Loader2 size={13} className="motion-safe:animate-spin" />
                  </span>
                  <span className="inline-flex items-center gap-1 text-meta text-quiet">
                    <span>{tr('ai:v2.thinkingProcessing', { name: assistantName })}</span>
                    <span className="inline-flex gap-0.5 ml-0.5">
                      <span className="h-1 w-1 motion-safe:animate-bounce rounded-full bg-accent [animation-delay:0ms]" />
                      <span className="h-1 w-1 motion-safe:animate-bounce rounded-full bg-accent [animation-delay:150ms]" />
                      <span className="h-1 w-1 motion-safe:animate-bounce rounded-full bg-accent [animation-delay:300ms]" />
                    </span>
                  </span>
                </div>
              ) : null}

              {message.error && <p className="ai-v2-error mt-2">{message.error}</p>}

              <footer className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    className={iconActionClass}
                    aria-label={tr('ai:v2.copy')}
                    title={tr('ai:v2.copy')}
                    onClick={() =>
                      void handleSafe(async () => {
                        await navigator.clipboard.writeText(message.content);
                        setCopied(message.id);
                        window.setTimeout(() => setCopied(''), 1800);
                      })
                    }
                  >
                    {copied === message.id ? <Check size={13} className="text-success" aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                  </button>
                  {run && !busy && (
                    <>
                      <button
                        type="button"
                        className={iconActionClass}
                        aria-label={tr('ai:v2.regenerate')}
                        title={tr('ai:v2.regenerate')}
                        onClick={() =>
                          void onSubmit({
                            kind: 'retry',
                            runId: run.id,
                            userMessageId: run.userMessageId,
                          })
                        }
                      >
                        <RefreshCw size={13} aria-hidden="true" />
                      </button>
                      {(run.finishReason === 'length' ||
                        run.status === 'interrupted' ||
                        run.error?.code === 'RUN_BUDGET_EXCEEDED') && (
                        <button
                          type="button"
                          className="ai-v2-action-btn"
                          onClick={() =>
                            void onSubmit({
                              kind: 'continue',
                              runId: run.id,
                            })
                          }
                        >
                          {tr('ai:v2.continue')}
                        </button>
                      )}
                    </>
                  )}
                  {versions.length > 1 && view && (
                    <div className="w-28 shrink-0">
                      <ThemeSelect
                        portal
                        value={message.id}
                        disabled={busy}
                        options={versions.map((version, index) => ({
                          value: version.id,
                          label: tr('ai:v2.version', { count: index + 1 }),
                          tone: 'slate',
                        }))}
                        onChange={(val) =>
                          void handleSafe(() =>
                            onPatchConversation(view.conversation.id, {
                              headMessageId: val,
                            }),
                          )
                        }
                        ariaLabel={tr('ai:v2.versions')}
                      />
                    </div>
                  )}
                  {onOpenCreateTask && (
                    <button
                      type="button"
                      className={iconActionClass}
                      aria-label={tr('ai:message.createWorkItem')}
                      title={tr('ai:message.createWorkItem')}
                      disabled={Boolean(conversion)}
                      aria-busy={conversion?.messageId === message.id && conversion.destination === 'task'}
                      onClick={() => convertReply(message, 'task')}
                    >
                      <CheckSquare size={13} aria-hidden="true" />
                    </button>
                  )}
                  {onOpenCreateWiki && (
                    <button
                      type="button"
                      className={iconActionClass}
                      aria-label={tr(wikiSavedMessageId === message.id ? 'ai:message.savedToWiki' : 'ai:message.saveToWiki')}
                      title={tr(wikiSavedMessageId === message.id ? 'ai:message.savedToWiki' : 'ai:message.saveToWiki')}
                      disabled={Boolean(conversion)}
                      aria-busy={conversion?.messageId === message.id && conversion.destination === 'wiki'}
                      onClick={() => convertReply(message, 'wiki')}
                    >
                      {wikiSavedMessageId === message.id
                        ? <Check size={13} className="text-success" aria-hidden="true" />
                        : <BookOpen size={13} aria-hidden="true" />}
                    </button>
                  )}
                </div>
                {run?.usage && !activeRun(run) && <AIMessageUsage usage={run.usage} />}
              </footer>
            </article>
          );
        })}

        {busy && (!visibleMessages.length || visibleMessages.at(-1)?.role === 'user') && (
          <article className="min-w-0" data-message-role="assistant">
            <header className="mb-1.5 flex flex-wrap items-center gap-2 text-caption text-quiet">
              <strong className="text-sub">{assistantName}</strong>
            </header>
            <div className="flex items-center gap-2 py-1 text-sm text-sub">
              <Loader2 size={14} className="motion-safe:animate-spin text-accent-text shrink-0" />
              <span className="text-meta text-quiet">{tr('ai:v2.thinkingProcessing', { name: assistantName })}</span>
            </div>
          </article>
        )}
        <div ref={endRef} />
      </div>
    </div>
  );
});
