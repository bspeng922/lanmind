/**
 * AgentWorkspace — AI workspace view orchestrating conversation list, streaming thread, and isolated composer.
 *
 * CALLING SPEC:
 *   <AgentWorkspace
 *     tasks={Task[]}
 *     projects={Project[]}
 *     currentUser={User}
 *     workspaceId={string | null}
 *     initialConversationId={string | null}
 *     onActiveConversationChange={(id) => void}
 *     onOpenCreateTask={(title, desc, attachments) => void}
 *     onOpenCreateWiki={(content, title) => void}
 *   />
 */

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bot, Check, Link2, Loader2, MoreHorizontal, Share2, X } from 'lucide-react';
import { tr, useLocale } from '../../i18n';
import type { Project, Task, TaskAttachment, User } from '../../types';
import { preferredScrollBehavior } from '../../utils/motion';
import { showToast } from '../../utils/toast';
import { AIComposer, type AIComposerHandle } from './AIComposer';
import { AIConversationList } from './AIConversationList';
import { AIMessageThread } from './AIMessageThread';
import { AIShareModal } from './AIShareModal';
import { AIUserPromptsTimeline, type UserPromptItem } from './AIUserPromptsTimeline';
import { BrandIcon, detectModelBrand } from './GroupedModelSelect';
import { ModelSettingsPanel } from './ModelSettingsPanel';
import { AI, isChatConnection, modelKey, parseModelKey, type RunRequest } from './aiClient';
import { saveConversationConfig } from './aiConversationConfig';
import { copyAIConversationReference } from './aiLinks';
import { useAgentSession } from './useAgentSession';
import { useAssistantName } from './useAssistantName';
import './ai-v2.css';

interface Props {
  tasks: Task[];
  projects: Project[];
  currentUser: User;
  workspaceId?: string | null;
  initialConversationId?: string | null;
  onActiveConversationChange?: (conversationId: string | null) => void;
  onOpenCreateTask?: (initialTitle: string, initialDescription: string, attachments: TaskAttachment[]) => void;
  onOpenCreateWiki?: (initialContent: string, initialTitle?: string) => void | Promise<void>;
  onOpenReport?: () => void;
}

export const AgentWorkspace: React.FC<Props> = ({
  currentUser,
  workspaceId,
  initialConversationId,
  onActiveConversationChange,
  onOpenCreateTask,
  onOpenCreateWiki,
}) => {
  useLocale();
  const assistantName = useAssistantName();
  const [settings, setSettings] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [conversationLinkCopied, setConversationLinkCopied] = useState(false);
  const [moreMenuPos, setMoreMenuPos] = useState<{
    top: number;
    left: number;
    width: number;
    placement: 'top' | 'bottom';
    theme: string | null;
  } | null>(null);
  const moreMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<AIComposerHandle>(null);

  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [activePromptId, setActivePromptId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const scrollRafRef = useRef<number | null>(null);

  const clearComposer = useCallback(() => composerRef.current?.clear(), []);

  const s = useAgentSession({
    currentUser,
    workspaceId,
    initialConversationId,
    onActiveConversationChange,
    onClearComposer: clearComposer,
    settingsOpen: settings,
  });
  const pickSuggestion = useCallback((prompt: string) => composerRef.current?.setDraft(prompt), []);
  const openSettings = useCallback(() => setSettings(true), []);
  const { runSubmit } = s;
  const submitInput = useCallback((inputValue?: RunRequest['input']) => runSubmit({ inputValue }), [runSubmit]);

  const activeModelInfo = useMemo(() => {
    if (!s.model) return null;
    for (const c of s.data.catalog.connections) {
      for (const m of c.models) {
        if (modelKey({ connectionId: c.id, modelEntryId: m.id }) === s.model) {
          const brandMeta = detectModelBrand(m.displayName || m.remoteModelId, c.name);
          return {
            displayName: m.displayName || m.remoteModelId,
            connectionName: c.name,
            brandMeta,
            hasTools: m.capabilities.tools === true && m.capabilities.configRevision === c.configRevision,
          };
        }
      }
    }
    const fallbackName = s.model.includes(':') ? s.model.split(':').slice(1).join(':') : s.model;
    return {
      displayName: fallbackName,
      connectionName: '',
      brandMeta: detectModelBrand(fallbackName),
      hasTools: false,
    };
  }, [s.model, s.data.catalog.connections]);

  const hasEnabledModels = useMemo(
    () => s.data.catalog.connections.some((c) => isChatConnection(c) && c.bound && c.enabled && c.models.some((m) => m.enabled)),
    [s.data.catalog.connections],
  );

  const closeMoreMenu = useCallback(() => setMoreMenuPos(null), []);

  const toggleMoreMenu = useCallback(() => {
    if (moreMenuPos) {
      closeMoreMenu();
      return;
    }
    const trigger = moreMenuTriggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = 160;
    const estimatedHeight = 84;
    const spaceBelow = window.innerHeight - rect.bottom;
    const placement = spaceBelow < estimatedHeight + 12 && rect.top > spaceBelow ? 'top' : 'bottom';
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.right - width));
    const top = placement === 'top' ? Math.max(8, rect.top - 4) : Math.min(window.innerHeight - 12, rect.bottom + 4);
    const theme =
      (trigger.closest('[data-theme]') as HTMLElement | null)?.getAttribute('data-theme') ??
      document.documentElement.getAttribute('data-theme');
    setMoreMenuPos({ top, left, width, placement, theme });
  }, [moreMenuPos, closeMoreMenu]);

  useEffect(() => {
    if (!moreMenuPos) return;
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (moreMenuRef.current?.contains(target) || moreMenuTriggerRef.current?.contains(target)) return;
      closeMoreMenu();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMoreMenu();
    };
    const closeOnViewport = () => closeMoreMenu();
    window.addEventListener('resize', closeOnViewport);
    document.addEventListener('scroll', closeOnViewport, true);
    document.addEventListener('pointerdown', handleOutside, true);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('resize', closeOnViewport);
      document.removeEventListener('scroll', closeOnViewport, true);
      document.removeEventListener('pointerdown', handleOutside, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [moreMenuPos, closeMoreMenu]);

  useEffect(() => {
    const handleOpen = () => setSettings(true);
    window.addEventListener('lanmind-open-ai-settings', handleOpen);
    return () => window.removeEventListener('lanmind-open-ai-settings', handleOpen);
  }, []);

  useEffect(() => {
    if (!settings) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setSettings(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [settings]);

  useEffect(
    () => () => {
      if (scrollRafRef.current !== null) window.cancelAnimationFrame(scrollRafRef.current);
    },
    [],
  );

  const handleCopyConversationLink = async () => {
    const conv = s.view?.conversation ?? s.data.conversations.find((c) => c.id === s.activeId);
    if (!conv) return;
    try {
      await copyAIConversationReference(conv);
      setConversationLinkCopied(true);
      showToast(tr('ai:share.conversationLinkCopied'));
      setTimeout(() => setConversationLinkCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy conversation reference', err);
    }
  };

  const userPrompts = useMemo<UserPromptItem[]>(() => {
    if (!s.view?.messages) return [];
    return s.view.messages
      .filter((m) => !m.protocol && m.role === 'user')
      .map((m) => ({ id: m.id, content: m.content, createdAt: m.createdAt }));
  }, [s.view?.messages]);

  const followingBottom = useRef(true);
  const handleMessagesScroll = useCallback(() => {
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const el = messagesScrollRef.current;
      if (!el) return;
      const { scrollTop, scrollHeight, clientHeight } = el;
      const distanceFromBottom = scrollHeight - scrollTop - clientHeight;
      followingBottom.current = distanceFromBottom < 150;
      setShowScrollBottom(distanceFromBottom > 120 && scrollHeight > clientHeight + 40);

      if (userPrompts.length === 0) {
        setActivePromptId(null);
        return;
      }
      const containerRect = el.getBoundingClientRect();
      let currentId: string | null = null;
      for (const p of userPrompts) {
        const node = document.getElementById(`ai-user-prompt-${p.id}`);
        if (node && node.getBoundingClientRect().top <= containerRect.top + 220) currentId = p.id;
      }
      if (!currentId) currentId = userPrompts[0].id;
      setActivePromptId(currentId);
    });
  }, [userPrompts]);

  const scrollToBottom = useCallback((smooth = true) => {
    const el = messagesScrollRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: preferredScrollBehavior(smooth) });
      followingBottom.current = true;
      setShowScrollBottom(false);
    }
  }, []);

  const handleSelectPrompt = useCallback((promptId: string) => {
    const node = document.getElementById(`ai-user-prompt-${promptId}`);
    if (node) {
      node.scrollIntoView({ behavior: preferredScrollBehavior(), block: 'start' });
      setActivePromptId(promptId);
    }
  }, []);

  const conversationId = s.view?.conversation.id;
  const messageCount = s.view?.messages.length ?? 0;
  const lastMessage = s.view?.messages.at(-1);
  const lastImageId = lastMessage?.images?.at(-1)?.id;
  const lastMessageContent = lastMessage?.content;
  const previousThread = useRef<{ id?: string; messageCount: number; lastImageId?: string }>({ messageCount: 0 });
  useLayoutEffect(() => {
    const previous = previousThread.current;
    previousThread.current = { id: conversationId, messageCount, lastImageId };
    if (conversationId !== previous.id || (lastImageId && lastImageId !== previous.lastImageId && followingBottom.current)) {
      scrollToBottom(false);
      return;
    }

    const el = messagesScrollRef.current;
    if (!el) return;
    const isNewMessage = messageCount > previous.messageCount;
    const isNearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 150;
    if (isNewMessage || (s.busy && isNearBottom)) {
      el.scrollTo({ top: el.scrollHeight, behavior: preferredScrollBehavior(!s.busy) });
    }
  }, [conversationId, lastImageId, lastMessageContent, messageCount, s.busy, scrollToBottom]);

  return (
    <section className="ai-v2 flex h-full min-h-0 overflow-hidden bg-canvas" aria-label={tr('ai:v2.workspace')}>
      <div className="ai-workspace-layout">
        <aside className="ai-conversation-sidebar shrink-0 border-r border-edge bg-surface">
          <AIConversationList
            conversations={s.data.conversations}
            activeId={s.activeId}
            searchQuery={s.query}
            matches={s.searchMatches}
            onSelect={s.select}
            onCreate={() => void s.handle(async () => { await s.create(); })}
            onSearchQueryChange={s.setQuery}
            onRename={(id, title) => void s.handle(() => s.patch(id, { title }))}
            onTogglePinned={(id) =>
              void s.handle(() => s.patch(id, { pinned: !s.data.conversations.find((c) => c.id === id)?.pinned }))
            }
            onDelete={(id) =>
              void s.handle(async () => {
                await AI.call('conversation.delete', { id });
                if (s.activeId === id) s.select(null);
                await s.refreshList();
              })
            }
          />
        </aside>

        <div className="ai-conversation-main relative flex min-w-0 flex-1 flex-col">
          <header className="ai-conversation-header flex shrink-0 items-center gap-2 border-b border-edge bg-surface px-4 select-none">
            <Bot className="h-4 w-4 text-feature shrink-0" />
            <span className="truncate text-xs font-semibold text-main">{assistantName}</span>
            {activeModelInfo && (
              <div
                className="inline-flex items-center gap-1.5 rounded-full border border-edge/80 bg-input/40 px-2 py-0.5 text-xs text-sub ml-1 max-w-64"
                title={`${tr('ai:v2.currentModel')}: ${activeModelInfo.displayName}${
                  activeModelInfo.connectionName ? ` (${activeModelInfo.connectionName})` : ''
                }`}
              >
                <div
                  className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border ${activeModelInfo.brandMeta.bgClass} ${activeModelInfo.brandMeta.borderClass}`}
                >
                  <BrandIcon brand={activeModelInfo.brandMeta.brand} className="h-2 w-2" />
                </div>
                <span className="font-medium text-main truncate text-xs">{activeModelInfo.displayName}</span>
                {activeModelInfo.hasTools && (
                  <span className="text-[9px] font-mono text-success bg-success/10 px-1 py-0.5 rounded shrink-0" title={tr('ai:v2.supportsTools')}>
                    Tools
                  </span>
                )}
              </div>
            )}
            {s.currentRun && (
              <span role="status" className="inline-flex items-center gap-1.5 text-xs text-sub ml-2">
                <Loader2 className="h-3 w-3 motion-safe:animate-spin text-accent" />
                <span>{tr(`ai:v2.status_${s.currentRun.status}`)}</span>
              </span>
            )}
            <div className="flex-1" />
            <div className="relative">
              <button
                ref={moreMenuTriggerRef}
                type="button"
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-subtle/80 bg-input/60 text-sub transition-colors hover:bg-hover hover:text-main disabled:cursor-not-allowed disabled:opacity-40"
                aria-label={tr('ai:v2.moreActions') || '更多操作'}
                title={s.activeId ? tr('ai:v2.moreActions') || '更多操作' : tr('ai:share.shareDisabledHint')}
                disabled={!s.activeId}
                onClick={toggleMoreMenu}
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>
              {moreMenuPos &&
                createPortal(
                  <div data-glass-surface="popover"
                    ref={moreMenuRef}
                    role="menu"
                    data-theme={moreMenuPos.theme ?? undefined}
                    style={{
                      position: 'fixed',
                      top: `${moreMenuPos.top}px`,
                      left: `${moreMenuPos.left}px`,
                      width: `${moreMenuPos.width}px`,
                      transform: moreMenuPos.placement === 'top' ? 'translateY(-100%)' : undefined,
                      zIndex: 99999,
                      transition: 'none',
                      boxShadow: 'var(--popover-shadow)',
                    }}
                    className={`overflow-y-auto rounded-xl border border-edge bg-card p-1 shadow-popover shadow-xl select-none space-y-0.5 ${
                      moreMenuPos.placement === 'top' ? 'origin-bottom-right' : 'origin-top-right'
                    }`}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        closeMoreMenu();
                        void handleCopyConversationLink();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-main bg-transparent hover:bg-hover focus:bg-hover focus:outline-none transition-colors"
                    >
                      {conversationLinkCopied ? <Check className="h-3.5 w-3.5 text-success" /> : <Link2 className="h-3.5 w-3.5 text-accent" />}
                      <span>{conversationLinkCopied ? tr('ai:share.conversationLinkCopied') : tr('ai:share.copyConversationLink')}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        closeMoreMenu();
                        setShareOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-main bg-transparent hover:bg-hover focus:bg-hover focus:outline-none transition-colors"
                    >
                      <Share2 className="h-3.5 w-3.5 text-info" />
                      <span>{tr('ai:share.shareConversation')}</span>
                    </button>
                  </div>,
                  document.body,
                )}
            </div>
          </header>

          <AIUserPromptsTimeline prompts={userPrompts} activePromptId={activePromptId} onSelectPrompt={handleSelectPrompt} />

          <AIMessageThread
            scrollRef={messagesScrollRef}
            endRef={endRef}
            view={s.view}
            loading={s.loading}
            busy={s.busy}
            mode={s.mode}
            assistantName={assistantName}
            currentUser={currentUser}
            hasEnabledModels={hasEnabledModels}
            onScroll={handleMessagesScroll}
            onPickSuggestion={pickSuggestion}
            onOpenSettings={openSettings}
            onSaveEdit={s.handleSaveEdit}
            onSubmit={submitInput}
            onPatchConversation={s.patch}
            onRefreshView={s.refreshView}
            onOpenArtifact={s.handleOpenArtifact}
            onRestoreArtifact={s.handleRestoreArtifact}
            onOpenCreateTask={onOpenCreateTask}
            onOpenCreateWiki={onOpenCreateWiki}
            onError={s.setError}
          />

          <AIComposer
            ref={composerRef}
            data={s.data}
            mode={s.mode}
            model={s.model}
            skills={s.skills}
            mcp={s.mcp}
            roots={s.roots}
            allowCreate={s.allowCreate}
            busy={s.busy}
            submitting={s.submitting}
            currentRun={s.currentRun}
            error={s.error}
            needsToolTest={s.needsToolTest}
            needsRootGrant={s.needsRootGrant}
            hasPendingRetry={s.hasPendingRetry}
            showScrollBottom={showScrollBottom}
            onScrollBottom={() => scrollToBottom(true)}
            onChangeMode={(nextMode) => {
              s.changeMode(nextMode);
              if (s.activeIdRef.current) saveConversationConfig(s.activeIdRef.current, { mode: nextMode });
            }}
            onChangeModel={(val) => {
              s.changeModel(val);
              if (s.activeIdRef.current) saveConversationConfig(s.activeIdRef.current, { model: val });
              if (s.view?.conversation.id) {
                const purpose = s.mode === 'chat' ? 'chat' : 'agent';
                void s.handle(() =>
                  s.patch(s.view!.conversation.id, {
                    models: { ...s.view!.conversation.models, [purpose]: parseModelKey(val) },
                  }),
                );
              }
            }}
            onChangeSkills={(updater) =>
              s.setSkills((prev) => {
                const next = updater(prev);
                if (s.activeIdRef.current) saveConversationConfig(s.activeIdRef.current, { skills: next });
                return next;
              })
            }
            onChangeMcp={(updater) =>
              s.setMcp((prev) => {
                const next = updater(prev);
                if (s.activeIdRef.current) saveConversationConfig(s.activeIdRef.current, { mcp: next });
                return next;
              })
            }
            onChangeRoots={(updater) =>
              s.setRoots((prev) => {
                const next = updater(prev);
                if (s.activeIdRef.current) saveConversationConfig(s.activeIdRef.current, { roots: next });
                return next;
              })
            }
            onChangeAllowCreate={s.setAllowCreate}
            onGrantRoot={s.handleGrantRoot}
            onRevokeRoot={s.handleRevokeRoot}
            onCancelRun={s.handleCancelRun}
            onSubmitDraft={(draftText, draftAttachments) => s.runSubmit({ draftText, draftAttachments })}
            onRetryPending={async () => { await s.runSubmit({}); }}
            onDismissError={() => {
              s.clearPendingRetry();
              s.setError('');
            }}
            onOpenModelSettings={() => setSettings(true)}
            onSetError={s.setError}
          />
        </div>
      </div>

      {settings &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-6 backdrop-blur-sm" onClick={(e) => e.stopPropagation()}>
            <section data-glass-surface="dialog"
              className="ui-dialog-fit glass-panel w-full max-w-2xl overflow-auto rounded-2xl border border-subtle bg-surface p-5 shadow-popover"
              role="dialog"
              aria-modal="true"
              aria-label={tr('ai:v2.settings')}
              onClick={(e) => e.stopPropagation()}
            >
              <header className="mb-4 flex items-center justify-between border-b border-edge/70 pb-3">
                <h2 className="text-sm font-semibold">{tr('ai:v2.settings')}</h2>
                <button type="button" className="ui-modal-close-btn rounded-full p-1.5 text-sub hover:text-main hover:bg-hover transition-colors" aria-label={tr('ai:v2.close')} onClick={() => setSettings(false)}>
                  <X size={16} />
                </button>
              </header>
              <ModelSettingsPanel />
            </section>
          </div>,
          document.body,
        )}

      <AIShareModal
        conversation={s.view?.conversation ?? s.data.conversations.find((c) => c.id === s.activeId) ?? null}
        workspaceId={workspaceId}
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
      />
    </section>
  );
};
