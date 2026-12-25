import { UiGlassButton } from './ui/UiGlassButton';
/**
 * SettingsCleanupPanel — Dedicated Local Data Cleanup Management Panel.
 *
 * CALLING SPEC:
 *   <SettingsCleanupPanel
 *     currentUserId={string}
 *     onCleanupFinished?: () => Promise<void> | void
 *   />
 *
 * Features:
 * - 4 Category Selection Cards (Tasks, Wiki, Chat, AI Conversation History)
 * - Category toggles with Select All / Deselect All
 * - Scope selection (Current Workspace vs All Local Workspaces)
 * - High-polish Danger Zone card with clear risk indicators
 * - Safety confirmation modal with confirmation keyword input ('CLEAR' or '确认清理')
 * - Automatic cache and localStorage purging for selected categories
 * - Statistics modal showing deleted record counts and option to reload
 */

import React, { useEffect, useState, useId } from 'react';
import { createPortal } from 'react-dom';
import {
  Trash2,
  AlertTriangle,
  CheckCircle2,
  ListTodo,
  BookOpen,
  MessageSquare,
  Bot,
  ShieldAlert,
  Loader2,
  RefreshCw,
  X,
  Check,
  RotateCcw,
  Layers,
} from 'lucide-react';
import { ClearDataOptions, ClearDataResult, type CleanupReview } from '../types';
import { clearSelectedCaches, getWorkspaceContext, sameWorkspace } from '../utils/workspaceContext';
import { ApiService } from '../services/api';
import { tr, useLocale } from '../i18n';
import { isComposingKeyboardEvent } from '../utils/keyboard';

interface SettingsCleanupPanelProps {
  currentUserId: string;
  onCleanupFinished?: () => Promise<void> | void;
}

interface CategoryCardItem {
  id: keyof Omit<ClearDataOptions, 'scope'>;
  title: string;
  description: string;
  tag: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: 'rose' | 'amber' | 'blue' | 'purple';
}

const getCategories = (): CategoryCardItem[] => [
  {
    id: 'tasks',
    title: tr('settings:cleanup.tasksTitle'),
    description: tr('settings:cleanup.tasksDesc'),
    tag: tr('settings:cleanup.tasksTag'),
    icon: ListTodo,
    tone: 'rose',
  },
  {
    id: 'wiki',
    title: tr('settings:cleanup.wikiTitle'),
    description: tr('settings:cleanup.wikiDesc'),
    tag: tr('settings:cleanup.wikiTag'),
    icon: BookOpen,
    tone: 'amber',
  },
  {
    id: 'chat',
    title: tr('settings:cleanup.chatTitle'),
    description: tr('settings:cleanup.chatDesc'),
    tag: tr('settings:cleanup.chatTag'),
    icon: MessageSquare,
    tone: 'blue',
  },
  {
    id: 'ai',
    title: tr('settings:cleanup.aiTitle'),
    description: tr('settings:cleanup.aiDesc'),
    tag: tr('settings:cleanup.aiTag'),
    icon: Bot,
    tone: 'purple',
  },
];


export const SettingsCleanupPanel: React.FC<SettingsCleanupPanelProps> = ({
  currentUserId,
  onCleanupFinished,
}) => {
  useLocale();
  const categories = getCategories();

  const [selectedCategories, setSelectedCategories] = useState<{
    tasks: boolean;
    wiki: boolean;
    chat: boolean;
    ai: boolean;
  }>({
    tasks: true,
    wiki: true,
    chat: true,
    ai: true,
  });

  const [scope, setScope] = useState<'current' | 'all'>('current');
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [confirmKeyword, setConfirmKeyword] = useState('');
  const [isCleaning, setIsCleaning] = useState(false);
  const [cleanError, setCleanError] = useState<string | null>(null);
  const [cleanupResult, setCleanupResult] = useState<ClearDataResult | null>(null);

  useEffect(() => {
    if (!isConfirmModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isCleaning) {
        event.preventDefault();
        event.stopPropagation();
        setIsConfirmModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isConfirmModalOpen, isCleaning]);

  const confirmInputId = useId();

  const selectedCount = Object.values(selectedCategories).filter(Boolean).length;
  const isAllSelected = selectedCount === categories.length;

  const handleToggleCategory = (id: keyof typeof selectedCategories) => {
    setSelectedCategories((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const handleSelectAll = () => {
    setSelectedCategories({
      tasks: true,
      wiki: true,
      chat: true,
      ai: true,
    });
  };

  const handleDeselectAll = () => {
    setSelectedCategories({
      tasks: false,
      wiki: false,
      chat: false,
      ai: false,
    });
  };

  const confirmedContext = React.useRef(getWorkspaceContext());
  const [review, setReview] = useState<CleanupReview | null>(null);
  const reviewId = React.useRef(0);
  const handleOpenConfirm = () => {
    if (selectedCount === 0) return;
    confirmedContext.current = getWorkspaceContext();
    setConfirmKeyword('');
    setCleanError(null);
    setIsConfirmModalOpen(true);
    setReview(null);
    const id = ++reviewId.current;
    void ApiService.reviewLocalCleanup({ ...selectedCategories, scope }).then(summary => {
      if (id === reviewId.current) setReview(summary);
    }).catch(error => { if (id === reviewId.current) setCleanError(String(error)); });
  };

  const isKeywordValid = review !== null && (confirmKeyword.trim().toUpperCase() === 'CLEAR' || confirmKeyword.trim() === '确认清理');

  const executeCleanup = async () => {
    if (!review || !isKeywordValid || isCleaning) return;
    setIsCleaning(true);
    setCleanError(null);

    const options: ClearDataOptions = {
      ...selectedCategories,
      scope,
    };

    try {
      const target = confirmedContext.current;
      if (!target || target.userId !== currentUserId || !sameWorkspace(target)) throw new Error('WORKSPACE_CHANGED');
      if (options.wiki) {
        const { wikiCleanupBlocked } = await import('./wiki/wikiPersistence');
        if (wikiCleanupBlocked(target, options.scope === 'all')) {
          throw new Error(tr('settings:cleanup.pendingWiki'));
        }
      }
      if (!sameWorkspace(target)) throw new Error('WORKSPACE_CHANGED');
      const result = await ApiService.clearLocalData(options, currentUserId, review);
      try {
        clearSelectedCaches(options, target);
        if (options.wiki) {
          const { clearCachedWikiAssets } = await import('./wiki/wikiAssetStore');
          await clearCachedWikiAssets(target, options.scope === 'all');
        }
      } catch {
        result.message += ` ${tr('settings:cleanup.cachePending')}`;
      }
      if (options.wiki && result.filesPending !== undefined && result.filesPending !== 0) {
        result.message += ` ${tr('settings:cleanup.filesPending')}`;
      }

      // Notify caller (e.g. task list reload)
      if (onCleanupFinished) {
        try {
          await onCleanupFinished();
        } catch {
          // ignore error in background callback
        }
      }

      window.dispatchEvent(
        new CustomEvent('lanmind:data_cleared', { detail: options })
      );

      setCleanupResult(result);
      setIsConfirmModalOpen(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('CLEANUP_REVIEW_CHANGED')) setReview(null);
      setCleanError(msg.includes('CLEANUP_REVIEW_CHANGED') ? tr('settings:cleanup.reviewChanged') : msg || tr('settings:cleanup.cleanFailed'));
    } finally {
      setIsCleaning(false);
    }
  };

  return (
    <div className="space-y-6 w-full pb-10 animate-in fade-in duration-200">
      {/* Overview Header Card */}
      <div className="settings-card relative overflow-hidden rounded-2xl border border-edge bg-card p-5 shadow-sm">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-danger/12 text-danger flex items-center justify-center border border-danger/25 shadow-inner">
              <Trash2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-main tracking-tight flex items-center gap-2">
                {tr('settings:cleanup.title')}
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-danger/12 text-danger border border-danger/25">
                  {tr('settings:cleanup.dangerBadge')}
                </span>
              </h2>
              <p className="text-xs text-sub mt-0.5">
                {tr('settings:cleanup.subtitle')}
              </p>
            </div>
          </div>

          {/* Scope Selector */}
          <div className="glass-segments flex items-center bg-hover/70 border border-edge p-1 rounded-full text-xs font-medium self-stretch sm:self-auto">
            <UiGlassButton
              type="button"
              onClick={() => setScope('current')}
              aria-pressed={scope === 'current'}
              className={`flex-1 sm:flex-initial px-3.5 py-1.5 rounded-full transition-all ${
                scope === 'current'
                  ? 'bg-accent text-on-accent shadow-soft font-semibold'
                  : 'text-sub hover:text-main'
              }`}
            >
              {tr('settings:cleanup.currentWorkspace')}
            </UiGlassButton>
            <UiGlassButton
              type="button"
              onClick={() => setScope('all')}
              aria-pressed={scope === 'all'}
              data-tone="danger"
              className={`flex-1 sm:flex-initial px-3.5 py-1.5 rounded-full transition-all ${
                scope === 'all'
                  ? 'bg-danger-solid text-on-solid shadow-soft font-semibold'
                  : 'text-sub hover:text-main'
              }`}
            >
              {tr('settings:cleanup.allLocalData')}
            </UiGlassButton>
          </div>
        </div>

        {scope === 'all' && (
          <div className="mt-4 flex items-center gap-2 text-xs text-danger bg-danger/10 border border-danger/20 px-3.5 py-2 rounded-xl">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {tr('settings:cleanup.allWorkspacesWarning')}
            </span>
          </div>
        )}
      </div>

      {/* Result Banner if already cleaned */}
      {cleanupResult && (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-emerald-600 dark:text-emerald-400">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold">{tr('settings:cleanup.completed')}</h3>
                <p className="text-xs text-sub mt-1 leading-relaxed">
                  {cleanupResult.message}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2 text-[11px]">
                  {cleanupResult.tasksDeleted > 0 && (
                    <span className="px-2 py-0.5 bg-canvas/80 border border-edge rounded-md">
                      {tr('settings:cleanup.tasksCount', { count: cleanupResult.tasksDeleted })}
                    </span>
                  )}
                  {cleanupResult.wikiDocumentsDeleted > 0 && (
                    <span className="px-2 py-0.5 bg-canvas/80 border border-edge rounded-md">
                      {tr('settings:cleanup.wikiCount', { count: cleanupResult.wikiDocumentsDeleted })}
                    </span>
                  )}
                  {cleanupResult.chatMessagesDeleted > 0 && (
                    <span className="px-2 py-0.5 bg-canvas/80 border border-edge rounded-md">
                      {tr('settings:cleanup.chatCount', { count: cleanupResult.chatMessagesDeleted })}
                    </span>
                  )}
                  {cleanupResult.aiConversationsDeleted > 0 && (
                    <span className="px-2 py-0.5 bg-canvas/80 border border-edge rounded-md">
                      {tr('settings:cleanup.aiCount', { count: cleanupResult.aiConversationsDeleted, msgCount: cleanupResult.aiMessagesDeleted })}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCleanupResult(null)}
              className="text-sub hover:text-main p-1 rounded-lg hover:bg-canvas/50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Category Selection Section */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-sub" />
            <h3 className="text-sm font-semibold text-main">{tr('settings:cleanup.categorySelection')}</h3>
            <span className="text-[11px] text-sub">
              {tr('settings:cleanup.selectedCount', { count: selectedCount, total: categories.length })}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSelectAll}
              disabled={isAllSelected}
              className="ui-cancel-button text-xs px-3 py-1 rounded-full disabled:opacity-45"
            >
              {tr('settings:cleanup.selectAll')}
            </button>
            <button
              type="button"
              onClick={handleDeselectAll}
              disabled={selectedCount === 0}
              className="ui-cancel-button text-xs px-3 py-1 rounded-full disabled:opacity-45"
            >
              {tr('settings:cleanup.deselectAll')}
            </button>
          </div>
        </div>

        {/* 4 Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-4 gap-4 w-full">
          {categories.map((item) => {
            const isChecked = selectedCategories[item.id];
            const IconComponent = item.icon;

            return (
              <div
                key={item.id}
                role="checkbox"
                aria-checked={isChecked}
                tabIndex={0}
                onClick={() => handleToggleCategory(item.id)}
                onKeyDown={(e) => {
                  if (isComposingKeyboardEvent(e.nativeEvent)) return;
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    handleToggleCategory(item.id);
                  }
                }}
                className={`settings-card group relative flex flex-col justify-between p-4 rounded-xl border text-left cursor-pointer transition-all ${
                  isChecked
                    ? 'border-accent/65 bg-card/85 shadow-sm ring-1 ring-accent/35'
                    : 'border-edge bg-card/60 hover:border-subtle hover:bg-hover/50'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
                          isChecked
                            ? 'bg-accent text-on-accent shadow-soft'
                            : 'bg-hover text-sub group-hover:text-main'
                        }`}
                      >
                        <IconComponent className="w-4 h-4" />
                      </div>
                      <span className="text-sm font-semibold text-main">
                        {item.title}
                      </span>
                    </div>

                    <div
                      className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors ${
                        isChecked
                          ? 'border-accent bg-accent text-on-accent'
                          : 'border-edge-strong bg-hover/70'
                      }`}
                    >
                      {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                    </div>
                  </div>

                  <p className="text-xs text-sub leading-relaxed">
                    {item.description}
                  </p>
                </div>

                <div className="mt-3.5 flex items-center justify-between pt-2.5 border-t border-edge/60">
                  <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-hover/70 border border-edge text-sub">
                    {item.tag}
                  </span>
                  <span className="text-[11px] text-sub">
                    {isChecked ? tr('settings:cleanup.selected') : tr('settings:cleanup.unselected')}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Danger Zone Execution Card */}
      <div className="settings-card rounded-2xl border border-danger/35 bg-danger/10 p-5 sm:p-6 w-full">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-danger/15 text-danger flex items-center justify-center shrink-0 border border-danger/25">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-danger">
                {tr('settings:cleanup.dangerZoneTitle')}
              </h3>
              <p className="text-xs text-sub mt-0.5 leading-relaxed">
                {tr('settings:cleanup.dangerZoneDesc')}
              </p>
            </div>
          </div>

          <UiGlassButton
            type="button"
            onClick={handleOpenConfirm}
            disabled={selectedCount === 0}
            className="w-full sm:w-auto shrink-0 flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-danger-solid hover:brightness-110 text-on-solid font-semibold text-xs shadow-sm transition-all disabled:opacity-40 disabled:cursor-not-allowed hover:shadow-md"
          >
            <Trash2 className="w-4 h-4" />
            <span>{tr('settings:cleanup.executeButton', { count: selectedCount })}</span>
          </UiGlassButton>
        </div>
      </div>

      {/* Confirmation Modal */}
      {isConfirmModalOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4 backdrop-blur-sm sm:p-6 animate-in fade-in duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div data-glass-surface="dialog" role="dialog" aria-modal="true" aria-labelledby={`${confirmInputId}-title`} aria-busy={isCleaning}
              className="ui-dialog-fit glass-panel flex w-full max-w-md flex-col overflow-hidden rounded-2xl border border-edge bg-surface shadow-popover animate-in zoom-in-95 duration-150">
              {/* Header */}
              <header className="flex shrink-0 items-start justify-between gap-3 border-b border-edge px-5 py-4">
                <div className="flex items-center gap-3 text-danger">
                  <div className="w-10 h-10 rounded-xl bg-danger/12 border border-danger/25 flex items-center justify-center">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 id={`${confirmInputId}-title`} className="text-base font-bold text-main">
                      {tr('settings:cleanup.modalTitle')}
                    </h3>
                    <p className="text-xs text-sub mt-0.5">
                      {tr('settings:cleanup.modalSubtitle')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsConfirmModalOpen(false)}
                  disabled={isCleaning}
                  className="ui-modal-close-btn"
                  aria-label={tr('common:header.close')}
                >
                  <X className="w-4 h-4" />
                </button>
              </header>

              <div className="ui-dialog-body space-y-4 p-5">
                {/* Selected items summary */}
                <div className="settings-card space-y-2 rounded-xl bg-card/60 border border-edge p-3.5 text-xs">
                  <div className="flex items-center justify-between text-sub border-b border-edge/60 pb-2">
                    <span>{tr('settings:cleanup.scopeLabel')}</span>
                    <span className="font-semibold text-main">
                      {scope === 'all' ? tr('settings:cleanup.allWorkspaces') : tr('settings:cleanup.currentWorkspace')}
                    </span>
                  </div>
                  <div className="text-sub pt-1">
                    <span className="block mb-1.5 font-medium text-main">{tr('settings:cleanup.itemsToClean')}</span>
                    <ul className="space-y-1 pl-4 list-disc text-danger">
                      {selectedCategories.tasks && <li>{tr('settings:cleanup.itemTasks')}</li>}
                      {selectedCategories.wiki && <li>{tr('settings:cleanup.itemWiki')}</li>}
                      {selectedCategories.chat && <li>{tr('settings:cleanup.itemChat')}</li>}
                      {selectedCategories.ai && <li>{tr('settings:cleanup.itemAi')}</li>}
                    </ul>
                  </div>
                </div>

                {review && (review.local > 0 || review.pending > 0) && (
                  <p className="text-xs text-danger">{tr('settings:cleanup.syncRisk', { local: review.local, pending: review.pending })}</p>
                )}
                {/* Error prompt if any */}
                {cleanError && (
                  <div className="p-3 rounded-xl bg-danger/10 border border-danger/25 text-danger text-xs">
                    {cleanError}
                  </div>
                )}

                {/* Confirmation Input */}
                <div className="space-y-2">
                  <label
                    htmlFor={confirmInputId}
                    className="block text-xs font-medium text-main"
                  >
                    {tr('settings:cleanup.confirmKeywordPrompt')}
                  </label>
                  <input
                    id={confirmInputId}
                    type="text"
                    value={confirmKeyword}
                    onChange={(e) => setConfirmKeyword(e.target.value)}
                    placeholder={tr('settings:cleanup.confirmKeywordPlaceholder')}
                    disabled={isCleaning}
                    autoFocus
                    className="w-full px-3.5 py-2.5 rounded-xl border border-edge bg-canvas text-main text-xs focus:outline-hidden focus:ring-2 focus:ring-danger/50 focus:border-danger font-mono transition-all"
                  />
                </div>
              </div>

              {/* Action buttons */}
              <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-edge px-5 py-3">
                <button
                  type="button"
                  onClick={() => setIsConfirmModalOpen(false)}
                  disabled={isCleaning}
                  className="ui-cancel-button px-4 py-2 rounded-full text-xs font-medium"
                >
                  {tr('settings:cleanup.cancel')}
                </button>
                <UiGlassButton
                  type="button"
                  onClick={executeCleanup}
                  disabled={!isKeywordValid || isCleaning}
                  className="flex items-center gap-2 px-5 py-2 rounded-xl bg-danger hover:bg-danger/90 text-white text-xs font-bold shadow-sm transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isCleaning ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 motion-safe:animate-spin" />
                      <span>{tr('settings:cleanup.cleaning')}</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{tr('settings:cleanup.confirmExecute')}</span>
                    </>
                  )}
                </UiGlassButton>
              </footer>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
