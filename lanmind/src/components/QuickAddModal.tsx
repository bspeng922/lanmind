import { UiGlassButton } from './ui/UiGlassButton';
import { isComposingKeyboardEvent } from '../utils/keyboard';
import { tr, useLocale } from "../i18n";
/**
 * QuickAddModal — Natural Language Fast Task Creation Modal & Window
 *
 * CALLING SPEC:
 *   <QuickAddModal
 *     isOpen={boolean}
 *     onClose={() => ...}
 *     projects={Project[]}
 *     users={User[]}
 *     currentUser={User}
 *     onTaskCreated={() => ...}
 *     standalone={boolean}
 *   />
 */

import React, { useEffect, useId, useRef, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { currentMonitor, getCurrentWindow, LogicalPosition, LogicalSize } from '@tauri-apps/api/window';
import { Project, User, QuickParseResult } from '../types';
import { ApiService } from '../services/api';
import { calculateReminderTime, combineTaskDueDate, formatTaskDueDate, splitTaskDueDate } from '../utils/taskDateTime';
import {
  alignDueDateToRecurrence,
  formatRecurrenceLabel,
  normalizeRecurrenceRule,
} from '../utils/recurrence';
import { heuristicParseTask } from '../utils/quickParseHeuristic';
import { expandQuickCapture, MAX_QUICK_CAPTURE_TASKS, parseLocalQuickCapture, type QuickCapturePreview } from '../utils/quickCapture';
import { useFeatures } from '../modules/state';
import { UiGlass } from './ui/UiGlass';
import {
  Sparkles,
  ChevronDown,
  X,
  Calendar,
  Clock,
  Flag,
  Folder,
  Zap,
  UserRound,
  Repeat2,
  Pencil,
  Check,
} from 'lucide-react';

interface QuickAddModalProps {
  isOpen: boolean;
  onClose: () => void;
  projects: Project[];
  users: User[];
  currentUser: User;
  onTaskCreated?: () => void;
  standalone?: boolean;
  inputRef?: React.RefObject<HTMLTextAreaElement | null>;
}

const QUICK_SUGGESTIONS = [
  ['meetingTomorrowAt3pm', 'architectureReviewTomorrowAt3pmP1'],
  ['weeklyReportOnMondayAt9am', 'submitProjectReportEveryMondayAt9am'],
  ['p1ProductionFix', 'urgentFixTheProductionSyncIssueP1'],
  ['integrationDueFriday', 'finishLanIntegrationThisFridayAt5pm'],
] as const;

type Capture = { input: string; result: QuickCapturePreview; ai: boolean };
type TaskEdit = { index: number; title: string; date: string; time: string };

export const QuickAddModal: React.FC<QuickAddModalProps> = ({
  isOpen,
  onClose,
  projects,
  users,
  currentUser,
  onTaskCreated,
  standalone = false,
  inputRef,
}) => {
  const { locale } = useLocale();
  const aiEnabled = useFeatures().ai;
  const [inputText, setInputText] = useState('');
  const [capture, setCapture] = useState<Capture | null>(null);
  const [changes, setChanges] = useState<Partial<Record<number, QuickParseResult | null>>>({});
  const [editing, setEditing] = useState<TaskEdit | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const savingRef = useRef(false);
  const inputId = useId();
  const headingId = useId();
  const contentRef = useRef<HTMLDivElement>(null);
  const defaultInputRef = useRef<HTMLTextAreaElement>(null);
  const textareaRef = inputRef ?? defaultInputRef;
  const lastPosRef = useRef<{ x: number; y: number } | null>(null);
  const input = inputText.trim();
  const currentCapture = capture?.input === input ? capture : null;
  const parsing = Boolean(input && !currentCapture);
  const usingAi = currentCapture?.ai ?? (aiEnabled && isTauri());
  const result = currentCapture?.result;
  const originalTasks = result && 'tasks' in result ? result.tasks : [];
  const multiple = originalTasks.length > 1;
  const tasks = originalTasks.flatMap((task, index) => changes[index] === null ? [] : [{ index, task: changes[index] ?? task }]);
  const captureError = result && 'error' in result ? result.error : null;
  const previewError = captureError === 'tooMany'
    ? tr('common:quickAddModal.tooManyTasks', { value0: MAX_QUICK_CAPTURE_TASKS })
    : captureError === 'emptyRange'
      ? tr('common:quickAddModal.noRemindersInRange')
      : captureError ? tr('common:quickAddModal.clarifyTaskSchedule') : '';

  const updateInput = (text: string) => {
    setInputText(text);
    if (text.trim() === input) return;
    setCapture(null);
    setChanges({});
    setEditing(null);
    setSaveError('');
  };

  const startEditing = (task: QuickParseResult, index: number) => {
    setEditing({ index, title: task.title, ...splitTaskDueDate(task.reminderTime || task.dueDate) });
    setSaveError('');
  };

  const finishEditing = () => {
    if (!editing || !editing.title.trim() || (editing.time && !editing.date)) return;
    const original = changes[editing.index] ?? originalTasks[editing.index];
    const dueDate = combineTaskDueDate(editing.date, editing.time);
    setChanges({ ...changes, [editing.index]: {
      ...original, title: editing.title.trim(), dueDate, reminderTime: editing.time ? dueDate : null,
    } });
    setEditing(null);
  };

  // Preload quick add window position for instant zero-latency drag start
  useEffect(() => {
    if (standalone && isTauri()) {
      ApiService.getQuickAddPosition()
        .then((pos) => {
          if (pos) lastPosRef.current = pos;
        })
        .catch(() => {});
    }
  }, [standalone]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isComposingKeyboardEvent(event)) return;
      if (event.key === 'Escape' && !savingRef.current) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !input) return;

    const local = parseLocalQuickCapture(input, projects, users);
    const fallback = () => local ?? { tasks: [heuristicParseTask(input, projects, users)] };
    if (!aiEnabled || !isTauri() || input.length <= 2 || (local && (!('error' in local) || local.error !== 'clarify'))) {
      setCapture({ input, result: fallback(), ai: false });
      return;
    }

    let cancelled = false;
    const timeout = window.setTimeout(async () => {
      try {
        const batch = await ApiService.quickParseTasks(input);
        if (!cancelled) setCapture({ input, result: expandQuickCapture(batch), ai: true });
      } catch {
        if (!cancelled) setCapture({ input, result: fallback(), ai: false });
      }
    }, 450);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [input, isOpen, projects, users, aiEnabled]);

  useEffect(() => {
    const content = contentRef.current;
    if (!standalone || !isOpen || !isTauri() || !content) return;

    const appWindow = getCurrentWindow();
    let lastHeight = 0;
    const resizeToContent = () => {
      const measured = Math.max(content.scrollHeight, Math.ceil(content.getBoundingClientRect().height));
      const height = Math.min(580, measured);
      if (height === lastHeight) return;
      lastHeight = height;

      void (async () => {
        const monitor = await currentMonitor();
        const workArea = monitor?.workArea;
        const scale = monitor?.scaleFactor || 1;
        const width = Math.min(700, workArea ? workArea.size.width / scale - 16 : 700);
        const fittedHeight = Math.min(height, workArea ? workArea.size.height / scale - 16 : height);
        await appWindow.setSize(new LogicalSize(Math.max(1, width), Math.max(1, fittedHeight)));
        if (workArea) {
          const position = await appWindow.outerPosition();
          const left = workArea.position.x / scale + 8;
          const top = workArea.position.y / scale + 8;
          const x = Math.max(left, Math.min(position.x / scale, left + workArea.size.width / scale - width - 16));
          const y = Math.max(top, Math.min(position.y / scale, top + workArea.size.height / scale - fittedHeight - 16));
          await appWindow.setPosition(new LogicalPosition(x, y));
        }
      })().catch((error) => console.error('Failed to resize quick add window', error));
    };

    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resizeToContent) : undefined;
    observer?.observe(content);
    resizeToContent();
    return () => observer?.disconnect();
  }, [standalone, isOpen, parsing, currentCapture, changes, editing, saveError, locale]);

  if (!isOpen) return null;

  const handleDragPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!standalone || event.button !== 0 || !isTauri()) return;
    const target = event.target as HTMLElement;
    if (target.closest('button, input, textarea, select, a, [data-no-drag]')) return;

    event.preventDefault();
    const currentTarget = event.currentTarget;
    const pointerId = event.pointerId;

    try {
      currentTarget.setPointerCapture(pointerId);
    } catch {
      // ignore
    }

    const startScreenX = event.screenX;
    const startScreenY = event.screenY;

    const startDragWithPos = (startPos: { x: number; y: number }) => {
      let rafId: number | null = null;
      let pendingPos: { x: number; y: number } | null = null;

      const onPointerMove = (moveEvt: PointerEvent) => {
        const dx = (moveEvt.screenX - startScreenX) * window.devicePixelRatio;
        const dy = (moveEvt.screenY - startScreenY) * window.devicePixelRatio;
        const nextX = Math.round(startPos.x + dx);
        const nextY = Math.round(startPos.y + dy);
        pendingPos = { x: nextX, y: nextY };
        lastPosRef.current = pendingPos;

        if (rafId === null) {
          rafId = requestAnimationFrame(() => {
            rafId = null;
            if (pendingPos) {
              void ApiService.setQuickAddPosition(pendingPos.x, pendingPos.y);
            }
          });
        }
      };

      const cleanup = () => {
        currentTarget.removeEventListener('pointermove', onPointerMove);
        currentTarget.removeEventListener('pointerup', onPointerUp);
        currentTarget.removeEventListener('pointercancel', onPointerUp);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);

        try {
          if (currentTarget.hasPointerCapture(pointerId)) {
            currentTarget.releasePointerCapture(pointerId);
          }
        } catch {
          // ignore
        }

        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        if (pendingPos) {
          void ApiService.setQuickAddPosition(pendingPos.x, pendingPos.y);
        }
      };

      const onPointerUp = () => {
        cleanup();
      };

      currentTarget.addEventListener('pointermove', onPointerMove);
      currentTarget.addEventListener('pointerup', onPointerUp);
      currentTarget.addEventListener('pointercancel', onPointerUp);
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
    };

    if (lastPosRef.current) {
      startDragWithPos(lastPosRef.current);
    } else {
      void ApiService.getQuickAddPosition().then((pos) => {
        if (pos) {
          lastPosRef.current = pos;
          startDragWithPos(pos);
        }
      });
    }
  };

  const handleSubmit = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    if (!tasks.length || editing || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError('');
    try {
      const payloads = tasks.map(({ task }) => {
        const recurrence = task.recurrence ?? 'none';
        let dueDate = task.reminderTime || task.dueDate;
        let reminderTime = task.reminderTime || null;
        const recurrenceRule = normalizeRecurrenceRule(recurrence, task.recurrenceRule, dueDate);
        if (recurrence !== 'none') {
          dueDate = alignDueDateToRecurrence(dueDate, recurrence, recurrenceRule);
          if (reminderTime) reminderTime = calculateReminderTime(dueDate, 0);
        }
        const projectName = task.projectName?.trim().toLowerCase();
        const assigneeName = task.assigneeName?.trim().toLowerCase();
        const matches = (name: string, candidate: string) => {
          candidate = candidate.toLowerCase();
          return candidate === name || candidate.includes(name) || name.includes(candidate);
        };
        const project = projectName ? projects.find((item) => matches(projectName, item.name)) : undefined;
        const assignee = assigneeName ? users.find((user) =>
          [user.nickname, user.username, user.id].some((name) => matches(assigneeName, name))
        ) : undefined;
        return {
          title: task.title,
          description: tr('common:quickAddModal.quickCaptureOriginalInput', { value0: inputText }),
          priority: task.priority,
          status: 'todo' as const,
          dueDate,
          reminderTime,
          recurrence,
          recurrenceRule,
          creatorId: currentUser.id,
          assigneeId: assignee?.id ?? currentUser.id,
          projectId: project?.id ?? null,
          isShared: Boolean(project),
          sharedWith: [],
          subtasks: [],
          tags: task.tags?.length ? task.tags : [tr('common:quickAddModal.quickCapture')],
        };
      });
      if (payloads.length === 1) await ApiService.createTask(payloads[0], currentUser.id);
      else await ApiService.createTasks(payloads, currentUser.id);
      onTaskCreated?.();
      updateInput('');
      onClose();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : String(error));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const quickAddContent = (
    <>
      <header
        onPointerDown={handleDragPointerDown}
        className={'mx-5 flex shrink-0 items-center justify-between gap-2 border-b border-edge py-3 select-none sm:mx-6' + (standalone ? ' cursor-move' : '')}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent-text">
            <Zap className="size-5" aria-hidden="true" />
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
            <h2 id={headingId} className="text-base font-bold text-main">
              {tr('common:quickAddModal.quickAddTask')}
            </h2>
            <span className="quick-add-chip bg-accent/10 text-accent-text">
              <Sparkles className="size-3" aria-hidden="true" />
              {tr(usingAi ? 'common:quickAddModal.aiAnalysis' : 'common:quickAddModal.ruleBasedCapture')}
            </span>
          </div>
        </div>
        <button type="button" onClick={onClose} disabled={saving} className="ui-modal-close-btn shrink-0"
          title={tr('common:quickAddModal.closeWindow')} aria-label={tr('common:quickAddModal.closeWindow')}>
          <X className="size-4" aria-hidden="true" />
        </button>
      </header>

      <form onSubmit={handleSubmit} aria-busy={saving} className="flex min-h-0 flex-[1_1_auto] flex-col">
        <div className="quick-add-body min-h-0 space-y-3.5 px-5 py-4 sm:px-6">
          <div className="quick-add-input-panel relative rounded-xl border px-3.5 py-2.5">
            <label htmlFor={inputId} className="sr-only">{tr('common:quickAddModal.quickAddTask')}</label>
            <textarea
              id={inputId}
              name="taskInput"
              ref={textareaRef}
              autoFocus={!standalone || !isTauri()}
              rows={2}
              value={inputText}
              readOnly={saving}
              aria-invalid={previewError ? true : undefined}
              aria-describedby={previewError ? `${inputId}-error` : undefined}
              onChange={(e) => updateInput(e.target.value)}
              onKeyDown={(e) => {
                if (isComposingKeyboardEvent(e.nativeEvent)) return;
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  const form = e.currentTarget.form;
                  if (typeof form?.requestSubmit === 'function') form.requestSubmit();
                  else void handleSubmit(e);
                }
              }}
              placeholder={tr("common:quickAddModal.eGDiscussProjectArchitectureWithAlex")}
              className="quick-add-textarea block w-full resize-none border-0 bg-transparent py-1 pr-8 text-sm leading-6 text-main outline-none"
            />
            {inputText && (
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  updateInput('');
                  textareaRef.current?.focus();
                }}
                className="ui-modal-close-btn absolute right-1.5 top-1.5"
                aria-label={tr("common:quickAddModal.clearInput")}
                title={tr("common:quickAddModal.clearInput")}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            {!standalone && !inputText && (
              <details className="group mt-1.5">
                <summary className="ms-auto flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-md border border-transparent px-2.5 py-1 text-xs font-medium text-sub hover:bg-hover hover:text-main focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent group-open:border-accent/30 group-open:bg-accent/10 group-open:text-accent-text [&::-webkit-details-marker]:hidden">
                  {tr('common:quickAddModal.tryAnExample')}
                  <ChevronDown className="size-3 shrink-0 motion-safe:transition-transform group-open:rotate-180" aria-hidden="true" />
                </summary>
                <ul className="mt-2 grid gap-1.5 border-t border-edge pt-2 sm:grid-cols-2">
                  {QUICK_SUGGESTIONS.map(([label, value]) => (
                    <li key={label}>
                      <button type="button" className="theme-btn-secondary h-full w-full justify-start rounded-md px-2.5 py-1.5 text-start text-xs"
                        onClick={() => {
                          updateInput(tr('common:quickAddModal.' + value));
                          textareaRef.current?.focus();
                        }}>
                        {tr('common:quickAddModal.' + label)}
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
          {parsing && (
            <div role="status" className="text-xs text-sub flex items-center space-x-2 motion-safe:animate-pulse py-0.5">
              <Sparkles className="w-3.5 h-3.5 text-warning" />
              <span>{tr("common:quickAddModal.extractingTimeAssigneeAndPriority")}</span>
            </div>
          )}

          {/* Parsed Preview Card */}
          {previewError && <p id={`${inputId}-error`} role="status" className="text-xs text-danger">{previewError}</p>}
          {saveError && <p role="alert" className="text-xs text-danger">{saveError}</p>}
          {tasks.length > 0 && (
            <div className="space-y-2">
              <p role="status" className="flex items-center gap-1.5 text-xs font-medium text-sub">
                <Sparkles className="size-3.5" aria-hidden="true" />
                {tr('common:quickAddModal.parsedTaskCount', { value0: tasks.length })}
              </p>
              <ul
                aria-label={tr('common:quickAddModal.taskPreview')}
                tabIndex={multiple ? 0 : undefined}
                className="quick-add-preview-list space-y-2 rounded-lg"
              >
                {tasks.map(({ task: parsedPreview, index }) => {
                  const time = formatTaskDueDate(parsedPreview.reminderTime || parsedPreview.dueDate);
                  const taskLabel = [parsedPreview.title, time].filter(Boolean).join(' · ');
                  return (
                    <li key={index} className="quick-add-preview-card rounded-lg px-3 py-2">
                      <div className="flex items-start gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-main [overflow-wrap:anywhere]">
                            {parsedPreview.title || tr("common:quickAddModal.untitledTask")}
                          </p>
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            {parsedPreview.dueDate && parsedPreview.dueDate !== parsedPreview.reminderTime && (
                              <span className="quick-add-chip bg-info/12 text-info">
                                <Calendar className="w-3 h-3" />
                                <span>{formatTaskDueDate(parsedPreview.dueDate)}</span>
                              </span>
                            )}

                            {parsedPreview.reminderTime && (
                              <span className="quick-add-chip bg-info/12 text-info">
                                <Clock className="w-3 h-3" />
                                <span>{formatTaskDueDate(parsedPreview.reminderTime)}</span>
                              </span>
                            )}

                            <span
                              className={`quick-add-chip ${
                                parsedPreview.priority === 'P1'
                                  ? 'bg-danger/12 text-danger'
                                  : parsedPreview.priority === 'P2'
                                  ? 'bg-warning/12 text-warning'
                                  : parsedPreview.priority === 'P4'
                                  ? 'bg-surface text-sub'
                                  : 'bg-info/12 text-info'
                              }`}
                            >
                              <Flag className="size-3" aria-hidden="true" />
                              {parsedPreview.priority === 'P1' ? tr('tasks:taskModal.p1Urgent') : parsedPreview.priority}
                            </span>

                            {parsedPreview.projectName && (
                              <span className="quick-add-chip bg-feature/12 text-feature">
                                <Folder className="w-3 h-3" />
                                <span>{parsedPreview.projectName}</span>
                              </span>
                            )}

                            {parsedPreview.assigneeName && (
                              <span className="quick-add-chip bg-success/12 text-success">
                                <UserRound className="w-3 h-3" />
                                <span>{parsedPreview.assigneeName}</span>
                              </span>
                            )}

                            {parsedPreview.recurrence && parsedPreview.recurrence !== 'none' && (
                              <span className="quick-add-chip bg-warning/12 text-warning">
                                <Repeat2 className="w-3 h-3" />
                                <span>
                                  {formatRecurrenceLabel(
                                    parsedPreview.recurrence,
                                    parsedPreview.recurrenceRule,
                                    parsedPreview.reminderTime || parsedPreview.dueDate
                                  )}
                                </span>
                              </span>
                            )}
                          </div>
                        </div>
                        {multiple && (
                          <div className="flex shrink-0 items-center gap-1">
                            <button type="button" className="ui-modal-close-btn" disabled={saving || Boolean(editing)}
                              onClick={() => startEditing(parsedPreview, index)}
                              title={tr('tasks:taskModal.editTask')}
                              aria-label={tr('common:quickAddModal.editPreviewTask', { value0: taskLabel })}>
                              <Pencil className="size-3.5" />
                            </button>
                            {tasks.length > 1 && (
                              <button type="button" className="ui-modal-close-btn" disabled={saving || Boolean(editing)}
                                onClick={() => { setChanges({ ...changes, [index]: null }); setSaveError(''); }}
                                title={tr('common:quickAddModal.removeFromPreview')}
                                aria-label={tr('common:quickAddModal.removePreviewTask', { value0: taskLabel })}>
                                <X className="size-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                      {editing?.index === index && (
                        <div className="mt-2 flex flex-wrap items-end gap-2 text-xs">
                          <label className="flex min-w-28 flex-1 flex-col gap-1 text-sub">
                            {tr('common:quickAddModal.previewTitle')}
                            <input autoFocus type="text" name="previewTitle" value={editing.title} className="min-w-0 rounded border border-edge bg-surface px-2 py-1 text-main"
                              onChange={(event) => setEditing({ ...editing, title: event.target.value })} />
                          </label>
                          <label className="flex flex-col gap-1 text-sub">
                            {tr('tasks:taskModal.dueDate')}
                            <input type="date" name="previewDate" value={editing.date} className="rounded border border-edge bg-surface px-2 py-1 text-main"
                              onChange={(event) => setEditing({ ...editing, date: event.target.value, time: event.target.value ? editing.time : '' })} />
                          </label>
                          <label className="flex flex-col gap-1 text-sub">
                            {tr('common:quickAddModal.previewReminderTime')}
                            <input type="time" name="previewTime" value={editing.time} disabled={!editing.date} className="rounded border border-edge bg-surface px-2 py-1 text-main"
                              onChange={(event) => setEditing({ ...editing, time: event.target.value })} />
                          </label>
                          <button type="button" className="ui-modal-close-btn" onClick={finishEditing} disabled={!editing.title.trim()}
                            title={tr('tasks:taskEditor.saveChanges')} aria-label={tr('tasks:taskEditor.saveChanges')}>
                            <Check className="size-4" />
                          </button>
                          <button type="button" className="ui-modal-close-btn" onClick={() => setEditing(null)}
                            title={tr('common:quickAddModal.cancel')} aria-label={tr('common:quickAddModal.cancel')}>
                            <X className="size-4" />
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
        <footer className="mx-5 flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-edge py-3 sm:mx-6">
          <div className="flex items-center gap-2 text-xs text-sub">
            <kbd className="rounded-md border border-edge bg-hover px-2 py-1 font-mono text-xs text-main">Enter ↵</kbd>
            <span>{tr('common:quickAddModal.createNow')}</span>
          </div>
          <div className="task-footer-actions ml-auto flex-wrap justify-end">
            <button type="button" onClick={onClose} disabled={saving}
              className="ui-cancel-button disabled:opacity-50">
              {tr('common:quickAddModal.cancel')}
            </button>
            <UiGlassButton type="submit" disabled={!tasks.length || saving || Boolean(editing)}
              className="theme-btn-primary">
              {saving ? tr('tasks:taskModal.saving') : tasks.length > 1
                ? tr('common:quickAddModal.createTasks', { value0: tasks.length })
                : tr('common:quickAddModal.createTask')}
            </UiGlassButton>
          </div>
        </footer>
      </form>
    </>
  );

  const cardClassName = 'quick-add-card flex w-full flex-col bg-surface text-main' + (standalone ? ''
    : ' quick-add-modal-card ui-dialog-fit max-w-[700px] overflow-hidden rounded-2xl border border-edge shadow-popover animate-in fade-in zoom-in-95 duration-150');

  return (
    <div
      className={`${
        standalone
          ? 'quick-add-host-shell fixed inset-0 overflow-x-hidden overflow-y-auto rounded-2xl bg-surface'
          : 'fixed inset-0 z-50 flex items-start justify-center bg-overlay p-3 pt-5 backdrop-blur-sm sm:p-5 sm:pt-[min(10vh,5rem)]'
      }`}
      onClick={!standalone ? (e) => e.stopPropagation() : undefined}
    >
      {standalone ? (
        <UiGlass data-glass-surface="dialog" variant="regular" ref={contentRef} className={cardClassName}>
          {quickAddContent}
        </UiGlass>
      ) : (
        <div data-glass-surface="dialog"
          ref={contentRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={headingId}
          className={cardClassName}
        >
          {quickAddContent}
        </div>
      )}
    </div>
  );
};
