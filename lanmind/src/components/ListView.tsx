import { scopedStorageKey } from "../utils/workspaceContext";
import { currentLocale } from "../i18n/core";
import { tr, useLocale } from "../i18n";
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TaskCreateButton } from './TaskCreateButton';
import { Task, Project, User, Priority, WeekStartDay, WorkItemState, TaskAttachment } from '../types';
import { getStoredWeekStartDay, WEEK_START_CHANGE_EVENT } from '../utils/calendarGrid';
import { resolveTaskGroup } from '../utils/taskGrouping';
import { expandTaskOccurrences } from '../utils/recurrence';
import { splitTaskDueDate } from '../utils/taskDateTime';
import { filterTasksByLayout, ProjectLayout, useTaskClock, useTaskLayout } from '../utils/taskLayout';
import {
  defaultStateFor,
  isCancelled,
  isCompleted,
  nextMainPathState,
} from '../utils/workItemState';
import { TaskFilterButton } from './TaskFilterButton';
import { TaskFilterSummary } from './TaskFilterSummary';
import { TaskListCard } from './task/TaskListCard';
import { Trash2, Edit2, Calendar, X, Pin, Layers3, Link2, MoreHorizontal, Copy, History, CheckSquare, Search } from 'lucide-react';
const FilePreviewModal = React.lazy(() => import('./FilePreviewModal').then(({ FilePreviewModal }) => ({ default: FilePreviewModal })));
import { copyTaskReference, taskReferenceMarkdown, taskReferenceUrl } from '../utils/taskLinks';
import { canWriteTask } from '../utils/taskPermissions';
import { showToast } from '../utils/toast';

const PRIORITY_LABELS: Record<Priority, string> = {
  get P1() { return tr("tasks:listView.urgent"); },
  get P2() { return tr("tasks:listView.high"); },
  get P3() { return tr("tasks:listView.normal"); },
  get P4() { return tr("tasks:listView.low"); },
};

interface ListViewProps {
  tasks: Task[];
  allTasks?: Task[];
  projects: Project[];
  users: User[];
  currentUser: User;
  /** 当前作用域的状态列表。为空时按状态组回退渲染。 */
  states?: WorkItemState[];
  onUpdateTask: (id: string, updates: Partial<Task>) => void;
  onDeleteTask: (id: string) => void;
  onOpenCreateTask: () => void;
  onOpenEditTask: (task: Task) => void;
  searchQuery: string;
  onSearchChange?: (query: string) => void;
  selectedProjectId: string | null;
  dateFilter?: string | null;
  onClearDateFilter?: () => void;
  projectLayout?: ProjectLayout;
  onLayoutChange?: (patch: Partial<ProjectLayout>) => void;
  viewTitle?: string;
  onDuplicateTask?: (task: Task) => void;
  onOpenTaskActivity?: (task: Task) => void;
  readOnly?: boolean;
}

export const ListView: React.FC<ListViewProps> = ({
  tasks,
  allTasks = tasks,
  projects,
  users,
  currentUser,
  states = [],
  onUpdateTask,
  onDeleteTask,
  onOpenCreateTask,
  onOpenEditTask,
  searchQuery,
  onSearchChange,
  selectedProjectId,
  dateFilter = null,
  onClearDateFilter,
  projectLayout,
  onLayoutChange,
  viewTitle = tr("tasks:listView.allTasks"),
  onDuplicateTask,
  onOpenTaskActivity,
  readOnly = false,
}) => {
  useLocale();
  const { layout: globalLayout, updateLayout: updateGlobalLayout } = useTaskLayout(currentUser.id, null);
  const layout = projectLayout ?? globalLayout;
  const updateLayout = projectLayout ? onLayoutChange : updateGlobalLayout;
  const { showCompleted, groupMode } = layout;
  const { now, today } = useTaskClock(tasks);
  const [weekStartDay, setWeekStartDay] = useState<WeekStartDay>(getStoredWeekStartDay);
  useEffect(() => {
    const sync = (event: Event) => {
      const next = (event as CustomEvent<WeekStartDay>).detail || getStoredWeekStartDay();
      setWeekStartDay(next === 'sunday' ? 'sunday' : 'monday');
    };
    window.addEventListener(WEEK_START_CHANGE_EVENT, sync);
    return () => window.removeEventListener(WEEK_START_CHANGE_EVENT, sync);
  }, []);
  const [pinnedTaskIds, setPinnedTaskIds] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(scopedStorageKey(`lanmind_task_pins:${currentUser.id}`)) || '[]'));
    } catch {
      return new Set();
    }
  });
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<TaskAttachment | null>(null);
  const [openActionMenuId, setOpenActionMenuId] = useState<string | null>(null);
  const [actionMenuPlacement, setActionMenuPlacement] = useState<'down' | 'up'>('down');
  const [actionMenuMaxHeight, setActionMenuMaxHeight] = useState<number | null>(null);
  const actionMenuRef = useRef<HTMLDivElement>(null);

  const toggleActionMenu = (taskId: string, e: React.MouseEvent<HTMLButtonElement>) => {
    if (openActionMenuId === taskId) {
      setOpenActionMenuId(null);
      return;
    }
    const button = e.currentTarget;
    const rect = button.getBoundingClientRect();
    const scrollParent = button.closest('.overflow-y-auto') as HTMLElement | null;
    const bottomBoundary = scrollParent
      ? Math.min(window.innerHeight, scrollParent.getBoundingClientRect().bottom)
      : window.innerHeight;
    const topBoundary = scrollParent ? Math.max(0, scrollParent.getBoundingClientRect().top) : 0;
    const spaceBelow = bottomBoundary - rect.bottom - 6;
    const spaceAbove = rect.top - topBoundary - 6;
    const openUp = spaceBelow < 320 && spaceAbove > spaceBelow;
    setActionMenuPlacement(openUp ? 'up' : 'down');
    setActionMenuMaxHeight(Math.max(48, Math.floor(openUp ? spaceAbove : spaceBelow)));
    setOpenActionMenuId(taskId);
  };

  useEffect(() => {
    if (!openActionMenuId) return;
    const outside = (event: PointerEvent) => {
      if (!actionMenuRef.current?.contains(event.target as Node)) setOpenActionMenuId(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        actionMenuRef.current?.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')?.focus();
        setOpenActionMenuId(null);
      }
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape);
    };
  }, [openActionMenuId]);

  useEffect(() => {
    if (dateFilter) updateGlobalLayout({ showCompleted: true });
  }, [dateFilter, currentUser.id]);

  useEffect(() => {
    try {
      setPinnedTaskIds(new Set(JSON.parse(localStorage.getItem(scopedStorageKey(`lanmind_task_pins:${currentUser.id}`)) || '[]')));
    } catch {
      setPinnedTaskIds(new Set());
    }
  }, [currentUser.id]);

  const locale = currentLocale();
  const filteredTasks = useMemo(
    () =>
      filterTasksByLayout(tasks, layout, searchQuery, now).filter((task) => {
        if (task.parentTaskId || (selectedProjectId && task.projectId !== selectedProjectId)) return false;
        return (
          !dateFilter ||
          splitTaskDueDate(task.dueDate).date === dateFilter ||
          expandTaskOccurrences(task, dateFilter, dateFilter).length > 0
        );
      }),
    [tasks, layout, searchQuery, now, selectedProjectId, dateFilter, locale],
  );

  const { rows, groupCounts } = useMemo(() => {
    const options = {
      groupMode, states, users, todayKey: today, weekStartDay, priorityLabels: PRIORITY_LABELS,
    };
    const pinGroup = { key: 'pin', label: tr('tasks:listView.pin'), sortRank: '0:' };
    const counts = new Map<string, number>();
    const list = filteredTasks.map(task => {
      const pinned = pinnedTaskIds.has(task.id);
      const group = pinned ? pinGroup : resolveTaskGroup(task, options);
      counts.set(group.key, (counts.get(group.key) ?? 0) + 1);
      return { task, pinned, group };
    });
    // Keep the order already established by filterTasksByLayout within each group.
    if (groupMode !== 'none' || pinnedTaskIds.size) {
      const collator = new Intl.Collator(locale);
      list.sort((left, right) => Number(right.pinned) - Number(left.pinned) ||
        (groupMode === 'none' ? 0 : collator.compare(left.group.sortRank, right.group.sortRank)));
    }
    return { rows: list, groupCounts: counts };
  }, [filteredTasks, groupMode, pinnedTaskIds, users, states, today, weekStartDay, locale]);
  const totalTaskCount = tasks.filter((task) => !task.parentTaskId).length;
  const childrenByTask = useMemo(() => {
    const result = new Map<string, Task[]>();
    for (const task of allTasks) {
      if (!task.parentTaskId) continue;
      const children = result.get(task.parentTaskId) || [];
      children.push(task);
      result.set(task.parentTaskId, children);
    }
    return result;
  }, [allTasks]);

  const togglePinned = (taskId: string) => {
    setPinnedTaskIds((current) => {
      const next = new Set(current);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      localStorage.setItem(scopedStorageKey(`lanmind_task_pins:${currentUser.id}`), JSON.stringify(Array.from(next)));
      return next;
    });
  };

  /**
   * 点击状态图标时沿正常主路径前进一步（未开始 → 进行中 → 已完成 → 未开始），
   * 跳过「已阻塞」与「已放弃」等例外状态；缺少状态定义时不写入。
   */
  const handleAdvanceState = (task: Task) => {
    const next = nextMainPathState(task, states);
    if (next) onUpdateTask(task.id, { stateId: next.id });
  };

  /**
   * 在「已取消」与「未开始」之间切换。
   * 目标状态取自当前作用域的状态列表；列表缺失时不写入，避免产生无效引用。
   */
  const toggleAbandoned = (task: Task) => {
    const projectId = task.projectId ?? null;
    const target = isCancelled(task, states)
      ? defaultStateFor(states, projectId, 'unstarted')
      : defaultStateFor(states, projectId, 'cancelled');
    if (target) onUpdateTask(task.id, { stateId: target.id });
  };

  const copyTaskLink = async (task: Task) => {
    try {
      await copyTaskReference(task);
      showToast(tr('tasks:taskModal.taskLinkCopied'));
    } catch {
      window.prompt(tr("tasks:listView.copyTaskLink"), taskReferenceMarkdown(task, taskReferenceUrl(task)));
    }
    setOpenActionMenuId(null);
  };

  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const attachmentsByTask = useMemo(() => {
    const map = new Map<string, TaskAttachment[]>();
    for (const { task } of rows) {
      if (task.attachments?.length) {
        map.set(task.id, task.attachments);
        continue;
      }
      try {
        const saved = JSON.parse(localStorage.getItem(scopedStorageKey(`lanmind_task_attachments:${task.id}`)) || '[]');
        map.set(task.id, Array.isArray(saved) ? saved : []);
      } catch {
        map.set(task.id, []);
      }
    }
    return map;
  }, [rows]);

  return (
    <div className="task-list-view flex-1 flex min-h-0 min-w-0 flex-col bg-canvas text-main">
      {!selectedProjectId && <div className="task-list-toolbar shrink-0 border-b border-edge bg-surface px-4 py-3 flex items-center justify-between gap-3">
        <div className="task-list-heading flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          {!selectedProjectId && <h2 className="truncate text-base font-semibold text-main">{viewTitle}</h2>}
          {dateFilter && (
            <button
              type="button"
              onClick={onClearDateFilter}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-info/40 bg-info/10 px-2.5 text-xs font-medium text-info transition-colors hover:bg-info/20"
              title={tr("tasks:listView.clearDateFilter")}
            >
              <Calendar className="h-3.5 w-3.5" />
              <span>{tr("tasks:listView.tasksFor", { value0: dateFilter })}</span>
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <div className="task-list-count flex flex-wrap items-center gap-1.5 text-xs text-sub" role="status">
            <span>{rows.length !== totalTaskCount
              ? tr('tasks:listCard.visibleCount', { count: rows.length, total: totalTaskCount })
              : <>{tr("tasks:listView.total")}<strong className="text-main">{rows.length}</strong> {tr("tasks:listView.items")}</>}</span>
            {!selectedProjectId && <>
              <span className="text-quiet">·</span>
              <span className="text-success">{tr("tasks:listView.completed2", { value0: tasks.filter((t) => !t.parentTaskId && isCompleted(t, states)).length })}</span>
            </>}
          </div>
        </div>

        <div className="task-list-actions flex min-w-0 items-center gap-2">
          {onSearchChange && (
            <div className="relative flex items-center">
              <Search className="absolute left-2.5 h-3.5 w-3.5 text-sub pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={tr('tasks:tasks.searchWorkItemsPlaceholder')}
                className="h-8 w-full min-w-28 md:min-w-40 rounded-lg border border-subtle bg-card/70 pl-8 pr-7 text-xs text-main placeholder-sub focus:border-accent/50 focus:bg-surface focus:outline-none transition-colors shadow-inner"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  className="absolute right-2 p-0.5 text-sub hover:text-main rounded"
                  title={tr('common:header.clearSearch')}
                  aria-label={tr('common:header.clearSearch')}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          )}
          {!readOnly && <TaskCreateButton onClick={onOpenCreateTask} />}
          {!selectedProjectId && <TaskFilterButton tasks={tasks} layout={globalLayout} onLayoutChange={updateGlobalLayout} projects={projects} users={users} currentUserId={currentUser.id} activeView="project" />}
        </div>
      </div>}
      <TaskFilterSummary tasks={tasks} layout={layout} onLayoutChange={updateLayout} projects={projects} users={users} currentUserId={currentUser.id} scope={selectedProjectId ? 'project' : 'task'} />

      {/* Task List Items Container */}
      <div className="task-list-scroll flex-1 overflow-y-auto">
        {rows.length === 0 ? (
          <div className="text-center py-16 theme-glow-card rounded-2xl max-w-md mx-auto my-10 p-8 flex flex-col items-center border border-dashed border-subtle/60 shadow-panel">
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center mb-3 shadow-inner"
              style={{ background: 'var(--accent-subtle)', color: 'var(--accent)' }}
            >
              <CheckSquare className="w-6 h-6" />
            </div>
            {tasks.length === 0 ? (
              <>
                <h3 className="text-sm font-semibold text-sub">{projectLayout ? tr("tasks:listView.noTasksMatchTheseCriteria") : tr("tasks:listView.noTasks")}</h3>
                {!projectLayout && <p className="text-xs text-quiet mt-1 max-w-xs leading-relaxed">
                  {tr("tasks:listView.createYourFirstTask")}</p>}
                {!readOnly && !selectedProjectId && <TaskCreateButton onClick={onOpenCreateTask} className="mt-4" />}
              </>
            ) : !showCompleted && !layout.statusFilter.length && tasks.every((t) => isCompleted(t, states)) ? (
              <>
                <h3 className="text-sm font-semibold text-sub">{tr("tasks:listView.allTasksCompleted")}</h3>
                <p className="text-xs text-quiet mt-1 max-w-xs leading-relaxed">
                  {tr("tasks:listView.allTasksInThisListAreComplete")}</p>
                <div className="flex items-center gap-2 mt-4">
                  <button
                    onClick={() => updateLayout?.({ showCompleted: true })}
                    className="glass-action px-4 py-1.5 text-xs font-semibold rounded-lg border border-subtle bg-card text-sub hover:bg-hover hover:text-main transition-colors"
                  >
                    <span>{tr("tasks:listView.viewCompleted")}</span>
                  </button>
                  {!readOnly && !selectedProjectId && <TaskCreateButton onClick={onOpenCreateTask} />}
                </div>
              </>
            ) : (
              <>
                <h3 className="text-sm font-semibold text-sub">{tr("tasks:listView.noMatchingTasks")}</h3>
                <p className="text-xs text-quiet mt-1 max-w-xs leading-relaxed">
                  {tr("tasks:listView.adjustYourSearchOrFiltersOrCreate")}</p>
                {!readOnly && !selectedProjectId && <TaskCreateButton onClick={onOpenCreateTask} className="mt-4" />}
              </>
            )}
          </div>
        ) : (
          rows.map(({ task, group: currentGroup, pinned: isPinned }, taskIndex) => {
            const project = task.projectId ? projectById.get(task.projectId) : undefined;
            const canEdit = !readOnly && !project?.isArchived && canWriteTask(task, currentUser.id, projects);
            const previous = rows[taskIndex - 1];
            const showPinnedDivider = !isPinned && previous?.pinned;
            const showGroupHeader = showPinnedDivider || ((groupMode !== 'none' || isPinned) && currentGroup.key !== previous?.group.key);
            const groupCount = groupCounts.get(currentGroup.key) ?? 0;

            return (
              <React.Fragment key={task.id}>
              {showPinnedDivider && <div role="separator" aria-label={tr("tasks:listView.dividerBetweenPinnedAndOtherTasks")} className="mt-5 border-t border-subtle pt-2" />}
              {showGroupHeader && (
                <div className="flex items-center gap-2 px-1 pb-0.5 pt-2 text-[11px] font-semibold text-sub">
                  {isPinned ? <Pin className="h-3.5 w-3.5 text-warning" /> : <Layers3 className="h-3.5 w-3.5 text-info" />}
                  <span className={isPinned ? 'text-main' : undefined}>{isPinned ? tr("tasks:listView.pinnedTasks") : groupMode === 'none' ? tr("tasks:listView.otherTasks") : currentGroup.label}</span>
                  {(isPinned || groupMode !== 'none') && (
                    <span className={`rounded px-1.5 py-0.5 text-[10px] ${isPinned ? 'bg-warning/10 text-warning' : 'bg-info/10 text-info'}`}>
                      {groupCount}
                    </span>
                  )}
                  <span className="h-px flex-1 bg-edge" />
                </div>
              )}
              <TaskListCard
                task={task}
                now={now}
                project={project}
                projects={projects}
                users={users}
                currentUser={currentUser}
                states={states}
                childTasks={childrenByTask.get(task.id) || []}
                attachments={attachmentsByTask.get(task.id) || []}
                showProject={!selectedProjectId}
                canEdit={canEdit}
                readOnly={readOnly}
                expanded={expandedTaskId === task.id}
                onToggleExpanded={() => setExpandedTaskId(expandedTaskId === task.id ? null : task.id)}
                onAdvanceState={() => handleAdvanceState(task)}
                onOpenTask={onOpenEditTask}
                onUpdateTask={onUpdateTask}
                onPreviewAttachment={setPreviewAttachment}
                actions={<>
                  <button
                    type="button"
                    onClick={() => { setOpenActionMenuId(null); togglePinned(task.id); }}
                    className={`task-card-icon-button transition-colors ${isPinned ? 'text-warning' : 'text-sub hover:text-main'}`}
                    title={tr(isPinned ? 'tasks:listView.unpinTask' : 'tasks:listView.pinnedTasks')}
                    aria-label={tr(isPinned ? 'tasks:listView.unpinTask' : 'tasks:listView.pinnedTasks')}
                    aria-pressed={isPinned}
                  ><Pin className="h-3.5 w-3.5" /></button>
                  {canEdit && <button
                    type="button"
                    onClick={() => { setOpenActionMenuId(null); onOpenEditTask(task); }}
                    className="task-card-icon-button text-sub transition-colors hover:text-main"
                    title={tr('tasks:listView.editTask')}
                    aria-label={tr('tasks:listView.editTask')}
                  ><Edit2 className="h-3.5 w-3.5" /></button>}
                  <div ref={openActionMenuId === task.id ? actionMenuRef : undefined} className="relative">
                    <button
                      type="button"
                      onClick={(e) => toggleActionMenu(task.id, e)}
                      className="text-sub transition-colors hover:text-main"
                      title={tr("tasks:listView.moreActions")}
                      aria-label={tr("tasks:listView.moreActions")}
                      aria-haspopup="menu"
                      aria-expanded={openActionMenuId === task.id}
                    >
                      <MoreHorizontal className="h-3.5 w-3.5" />
                    </button>
                    {openActionMenuId === task.id && (
                      <div data-glass-surface="popover"
                        role="menu"
                        aria-label={tr("tasks:listView.actions", { value0: task.title })}
                        style={{ maxHeight: actionMenuMaxHeight ?? undefined }}
                        className={`absolute right-0 z-20 min-w-44 overflow-y-auto rounded-xl border border-edge bg-elevated p-1.5 shadow-popover motion-safe:animate-in fade-in zoom-in-95 duration-100 select-none ${
                          actionMenuPlacement === 'up'
                            ? 'bottom-full mb-1.5 origin-bottom-right'
                            : 'top-full mt-1.5 origin-top-right'
                        }`}
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => void copyTaskLink(task)}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-main bg-transparent hover:bg-hover focus:bg-hover focus:outline-none transition-colors"
                        >
                          <Link2 className="h-3.5 w-3.5 text-sub" /> {tr("tasks:listView.copyTaskLink")}</button>
                        {canEdit && <button
                          type="button"
                          role="menuitem"
                          onClick={() => { onDuplicateTask?.(task); setOpenActionMenuId(null); }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-main bg-transparent hover:bg-hover focus:bg-hover focus:outline-none transition-colors"
                        >
                          <Copy className="h-3.5 w-3.5 text-sub" /> {tr("tasks:listView.duplicateTask")}</button>}
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => { onOpenTaskActivity?.(task); setOpenActionMenuId(null); }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-main bg-transparent hover:bg-hover focus:bg-hover focus:outline-none transition-colors"
                        >
                          <History className="h-3.5 w-3.5 text-sub" /> {tr("tasks:listView.viewTaskActivity")}</button>
                        {canEdit && <button
                          type="button"
                          role="menuitem"
                          onClick={() => { toggleAbandoned(task); setOpenActionMenuId(null); }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-main bg-transparent hover:bg-hover focus:bg-hover focus:outline-none transition-colors"
                        >
                          <X className="h-3.5 w-3.5 text-sub" /> {isCancelled(task, states) ? tr("tasks:listView.restoreTask") : tr("tasks:listView.abandonTask")}
                        </button>}
                        {canEdit && <><div className="my-1 border-t border-edge" />
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => { setOpenActionMenuId(null); onDeleteTask(task.id); }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-danger bg-transparent hover:bg-danger/10 focus:bg-danger/10 focus:outline-none transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-danger" />
                          <span className="font-semibold text-danger">{tr("tasks:listView.deleteTask")}</span>
                        </button></>}
                      </div>
                    )}
                  </div>
                </>}
              />
              </React.Fragment>
            );
          })
        )}
      </div>
      {previewAttachment && (
        <React.Suspense fallback={null}>
          <FilePreviewModal name={previewAttachment.name} type={previewAttachment.type} dataUrl={previewAttachment.dataUrl} onClose={() => setPreviewAttachment(null)} />
        </React.Suspense>
      )}
    </div>
  );
};
