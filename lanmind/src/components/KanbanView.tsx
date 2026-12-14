import { scopedStorageKey } from "../utils/workspaceContext";
import { tr, useLocale } from "../i18n";
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTheme } from '../context/ThemeContext';
import { StateGroup, Task, Project, WorkItemState } from '../types';
import { formatRecurrenceLabel } from '../utils/recurrence';
import { formatTaskDueDate, isTaskOverdue } from '../utils/taskDateTime';
import { PriorityFlag } from './PriorityFlag';
import { IssueIdentifier } from './workitem/IssueIdentifier';
import { MemberAvatar } from './workitem/MemberAvatar';
import { LabelPill } from './workitem/LabelPill';
import { TaskSourceLabel } from './task/TaskSourceLabel';
import { filterTasksByLayout, groupFilterValue, ProjectLayout, useTaskClock } from '../utils/taskLayout';
import {
  BLOCKED_STATE_NAME,
  resolveTaskGroup,
  sortStates,
  STATE_GROUPS,
} from '../utils/workItemState';
import { TaskFilterContext } from './TaskLayoutPanel';
import { TaskFilterButton } from './TaskFilterButton';
import { TaskFilterSummary } from './TaskFilterSummary';
import { Plus, CheckCircle2, Clock, AlertOctagon, Circle, MoveRight, Calendar, Repeat, Paperclip, X } from 'lucide-react';

/** 一个看板列。有状态定义时按状态成列，否则按状态组成列。 */
interface KanbanColumn {
  id: string;
  group: StateGroup;
  title: string;
  state: WorkItemState | null;
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
}

/** 状态图标按状态组决定；阻塞是 started 组下的独立状态，单独识别。 */
function iconForGroup(group: StateGroup, stateName?: string) {
  if (group === 'started' && stateName === BLOCKED_STATE_NAME) return AlertOctagon;
  switch (group) {
    case 'completed': return CheckCircle2;
    case 'started': return Clock;
    case 'cancelled': return X;
    default: return Circle;
  }
}

const PRIORITY_TITLE_KEYS: Record<Task['priority'], string> = {
  P1: 'tasks:listView.p1Urgent',
  P2: 'tasks:listView.p2High',
  P3: 'tasks:listView.p3Normal',
  P4: 'tasks:listView.p4Low',
};

const getTaskAttachmentsCount = (task: Task): number => {
  if (task.attachments?.length) return task.attachments.length;
  try {
    const saved = JSON.parse(localStorage.getItem(scopedStorageKey(`lanmind_task_attachments:${task.id}`)) || '[]');
    return Array.isArray(saved) ? saved.length : 0;
  } catch {
    return 0;
  }
};

interface KanbanViewProps extends TaskFilterContext {
  tasks: Task[];
  projects: Project[];
  /** 当前作用域的状态列表。为空时按状态组成列。 */
  states?: WorkItemState[];
  onUpdateTaskState: (taskId: string, stateId: string) => void;
  onOpenCreateTaskWithState: (stateId: string) => void;
  onOpenEditTask: (task: Task) => void;
  canEditTask: (task: Task) => boolean;
  readOnly?: boolean;
  layout?: ProjectLayout;
  onLayoutChange?: (patch: Partial<ProjectLayout>) => void;
  searchQuery?: string;
}

export const KanbanView: React.FC<KanbanViewProps> = ({
  tasks,
  projects,
  states = [],
  onUpdateTaskState,
  onOpenCreateTaskWithState,
  onOpenEditTask,
  canEditTask,
  readOnly = false,
  layout,
  onLayoutChange,
  searchQuery = '',
  scope = 'task',
  users,
  currentUserId,
}) => {
  const { locale } = useLocale();
  const { currentTheme } = useTheme();
  const { now } = useTaskClock(tasks);
  const visibleTasks = useMemo(() => layout ? filterTasksByLayout(tasks, layout, searchQuery, now, 'kanban') : tasks, [tasks, layout, searchQuery, now, locale]);
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const userById = useMemo(() => new Map((users || []).map((u) => [u.id, u])), [users]);
  const pendingMove = useRef<{ id: string; targetColumnId: string } | null>(null);
  const [hiddenNotice, setHiddenNotice] = useState(false);
  /**
   * 看板列由当前作用域的状态列表生成。
   * 项目作用域使用该项目的自定义状态；全局作用域跨多个项目，退回按 5 个标准状态组生成列。
   */
  const columns: KanbanColumn[] = useMemo(() => {
    if (scope === 'project' && states.length) {
      // 在项目作用域内，先按 id 去重，再按状态组排序生成列
      const uniqueStates = Array.from(new Map(states.map((s) => [s.id, s])).values());
      return sortStates(uniqueStates).map((state) => ({
        id: state.id,
        group: state.group,
        title: state.name,
        state,
        icon: iconForGroup(state.group, state.name),
      }));
    }
    // 全局/跨项目作用域，严格展示 5 个标准状态组列，杜绝多项目 Backlog 重复堆叠
    return STATE_GROUPS.map((group) => ({
      id: groupFilterValue(group),
      group,
      title: tr(`tasks:stateGroup.${group}`),
      state: null,
      icon: iconForGroup(group),
    }));
  }, [states, scope, locale]);

  /** 解析一个工作项落在哪一列。有状态定义时按状态 id 匹配，否则回退按状态组匹配。 */
  const columnForTask = (task: Task): KanbanColumn | undefined => {
    if (scope === 'project' && states.length) {
      const byId = columns.find((column) => column.id === task.stateId);
      if (byId) return byId;
    }
    const group = resolveTaskGroup(task, states);
    return columns.find((column) => column.group === group);
  };

  useEffect(() => {
    const pending = pendingMove.current;
    if (!pending) return;
    const task = tasks.find((item) => item.id === pending.id);
    if (!task) return;
    const landedIn = columnForTask(task)?.id;
    // 列归属与目标一致说明更新已生效，此时再判断是否被当前筛选隐藏。
    if (landedIn === pending.targetColumnId) {
      setHiddenNotice(!visibleTasks.some((item) => item.id === pending.id));
      pendingMove.current = null;
    }
  }, [tasks, visibleTasks, columns, states]);

  /** 移动工作项到目标列。目标列是状态组令牌时，交由上层解析为该组的状态。 */
  const moveTask = (id: string, targetColumnId: string) => {
    pendingMove.current = { id, targetColumnId };
    setHiddenNotice(false);
    onUpdateTaskState(id, targetColumnId);
  };
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [moveMenu, setMoveMenu] = useState<{
    task: Task;
    top: number;
    left: number;
    openUp: boolean;
  } | null>(null);

  const openMoveMenu = (event: React.MouseEvent<HTMLButtonElement>, task: Task) => {
    event.stopPropagation();
    if (!canEditTask(task)) return;
    if (moveMenu?.task.id === task.id) {
      setMoveMenu(null);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const menuWidth = 156;
    const menuHeight = Math.min(260, Math.max(80, columns.length * 34 + 16));
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const openUp = spaceBelow < menuHeight && spaceAbove > spaceBelow;
    const top = openUp
      ? Math.max(8, rect.top - menuHeight - 4)
      : Math.min(window.innerHeight - menuHeight - 8, rect.bottom + 4);
    const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.right - menuWidth));
    setMoveMenu({ task, top, left, openUp });
  };

  useEffect(() => {
    if (!moveMenu) return;
    const taskId = moveMenu.task.id;
    const handleOutside = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      const isInsideMenu = target.closest(`[data-kanban-move-menu="${taskId}"]`);
      const isMenuButton = target.closest(`[data-kanban-move-btn="${taskId}"]`);
      if (!isInsideMenu && !isMenuButton) {
        setMoveMenu(null);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setMoveMenu(null);
      }
    };
    const handleViewportChange = () => setMoveMenu(null);
    document.addEventListener('pointerdown', handleOutside, true);
    document.addEventListener('keydown', handleEscape);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      document.removeEventListener('pointerdown', handleOutside, true);
      document.removeEventListener('keydown', handleEscape);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [moveMenu]);

  const didDragRef = useRef(false);
  const pointerDragRef = useRef<{
    pointerId: number;
    taskId: string;
    sourceColumnId: string;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);

  /** 解析指针下的看板列。返回列 id（状态 id 或状态组令牌）。 */
  const columnAtPoint = (x: number, y: number) =>
    document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>('[data-kanban-column]')
      ?.dataset.kanbanColumn;

  const clearPointerDrag = () => {
    pointerDragRef.current = null;
    setDraggedTaskId(null);
    setDropTarget(null);
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>, task: Task) => {
    if (readOnly || event.button !== 0 || !canEditTask(task)) return;
    const current = columnForTask(task);
    if (!current) return;
    pointerDragRef.current = {
      pointerId: event.pointerId,
      taskId: task.id,
      sourceColumnId: current.id,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = pointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    if (!drag.moved && distance < 6) return;
    drag.moved = true;
    didDragRef.current = true;
    setDraggedTaskId(drag.taskId);
    setDropTarget(columnAtPoint(event.clientX, event.clientY) || null);
    event.preventDefault();
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = pointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const targetColumnId = columnAtPoint(event.clientX, event.clientY);
    if (drag.moved && targetColumnId && targetColumnId !== drag.sourceColumnId) {
      moveTask(drag.taskId, targetColumnId);
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const moved = drag.moved;
    clearPointerDrag();
    if (moved) {
      window.setTimeout(() => {
        didDragRef.current = false;
      }, 0);
    } else {
      didDragRef.current = false;
    }
  };

  return (
    <div className="kanban-view flex-1 flex min-h-0 flex-col bg-canvas text-main overflow-hidden">
      {/* Kanban Header — omit redundant sub-header inside project view where ProjectToolbar is shown */}
      {scope === 'task' && (
        <div className="kanban-toolbar bg-surface border-b border-edge px-4 py-2.5 flex flex-wrap gap-2 items-center justify-between">
          <h2 className="min-w-0 text-sm font-semibold text-main flex flex-wrap items-center gap-2">
            {tr("tasks:kanbanView.kanbanBoard")}
            <span className="text-xs font-normal text-quiet">{tr("tasks:kanbanView.dragTasksBetweenStatusColumns")}</span>
          </h2>
          {layout && onLayoutChange && <TaskFilterButton tasks={tasks} layout={layout} onLayoutChange={onLayoutChange} projects={projects} users={users} currentUserId={currentUserId} activeView="kanban" />}
        </div>
      )}
      {layout && <TaskFilterSummary tasks={tasks} layout={layout} onLayoutChange={onLayoutChange} projects={projects} users={users} currentUserId={currentUserId} scope={scope} activeView="kanban" />}
      {hiddenNotice && <div role="status" className="flex shrink-0 items-center justify-between gap-2 px-4 py-2 text-xs text-info">{tr('tasks:kanbanView.hiddenByFilter')}<button type="button" aria-label={tr('common:header.close')} onClick={() => setHiddenNotice(false)}><X className="h-3.5 w-3.5" /></button></div>}
      {visibleTasks.length === 0 && <p role="status" className="shrink-0 px-4 py-3 text-xs text-quiet">{tr('tasks:taskLayoutPanel.noMatches')}</p>}

      {/* Kanban Board Columns Container */}
      <div className="kanban-board">
        {columns.map((col) => {
          const colTasks = visibleTasks.filter((t) => columnForTask(t)?.id === col.id);
          const Icon = col.icon;
          const colColor = col.state?.color ?? `var(--state-${col.group})`;

          return (
            <div
              key={col.id}
              data-kanban-column={col.id}
              data-kanban-status={col.group === 'started' ? 'in_progress' : col.group === 'unstarted' ? 'todo' : col.group === 'cancelled' ? 'abandoned' : col.group}
              style={{ '--kanban-column-color': colColor } as React.CSSProperties}
              className={`kanban-column border border-edge rounded-xl bg-surface/85 p-2.5 flex min-h-0 min-w-0 flex-col transition-colors ${
                dropTarget === col.id && draggedTaskId ? 'ring-2 ring-accent/70 border-accent/50' : ''
              }`}
            >
              {/* Column Header */}
              <div className="mb-2 flex min-h-8 shrink-0 items-center justify-between gap-2 px-1 pb-1.5 border-b border-subtle">
                <div className="flex min-w-0 items-center gap-2">
                  <Icon className="h-3.5 w-3.5 flex-shrink-0" style={{ color: colColor }} />
                  <span className="truncate text-xs font-semibold text-main">{col.title}</span>
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-1.5 font-mono text-[11px] tabular-nums text-sub">
                    {colTasks.length}
                  </span>
                </div>
                <button
                  hidden={readOnly}
                  onClick={() => onOpenCreateTaskWithState(col.id)}
                  className="flex h-6 w-6 items-center justify-center rounded-md text-sub transition-colors hover:bg-hover hover:text-main"
                  title={tr("tasks:kanbanView.createATaskIn", { value0: col.title })}
                  aria-label={tr("tasks:kanbanView.createATaskIn", { value0: col.title })}
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Kanban Task Cards */}
              <div className="flex-1 min-h-0 min-w-0 space-y-2 overflow-y-auto pr-0.5">
                {colTasks.map((task) => {
                  const project = task.projectId ? projectById.get(task.projectId) : undefined;
                  const assignee = task.assigneeId ? userById.get(task.assigneeId) : undefined;
                  const taskGroup = resolveTaskGroup(task, states);
                  const overdue = taskGroup !== 'completed' && taskGroup !== 'cancelled' && isTaskOverdue(task.dueDate, now);
                  const primaryTag = task.tags && task.tags.length > 0 ? task.tags[0] : null;

                  return (
                    <div
                      key={task.id}
                      data-task-id={task.id}
                      onPointerDown={(event) => handlePointerDown(event, task)}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      onPointerCancel={() => {
                        didDragRef.current = false;
                        clearPointerDrag();
                      }}
                      onClick={() => {
                        if (!didDragRef.current) onOpenEditTask(task);
                      }}
                      className={`kanban-card group theme-glow-card relative ${canEditTask(task) ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'} flex flex-col justify-between gap-2.5 rounded-lg border border-edge bg-card p-3 text-left shadow-soft transition-[border-color,box-shadow,opacity,transform] hover:border-edge-strong hover:shadow-panel ${
                        draggedTaskId === task.id ? 'opacity-50 scale-[0.98]' : ''
                      }`}
                    >
                      {/* Top Row: Identifier, Project Dot, Move Button */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {project?.color && (
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: project.color }}
                              title={project.name}
                            />
                          )}
                          <IssueIdentifier taskId={task.id} project={project} size="sm" />
                        </div>
                        <button
                          type="button"
                          data-kanban-move-btn={task.id}
                          onPointerDown={(event) => event.stopPropagation()}
                          onClick={(event) => openMoveMenu(event, task)}
                          disabled={!canEditTask(task)}
                          className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded text-quiet opacity-70 group-hover:opacity-100 transition-opacity hover:bg-hover hover:text-main disabled:cursor-not-allowed disabled:opacity-30"
                          title={tr("tasks:kanbanView.moveTaskToAnotherStatus")}
                          aria-label={tr("tasks:kanbanView.moveTask", { value0: task.title })}
                        >
                          <MoveRight className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {/* Title */}
                      <span className="text-[13px] font-semibold leading-snug text-main group-hover:text-accent-text transition-colors line-clamp-2">
                        {task.title}
                      </span>
                      <TaskSourceLabel task={task} currentUserId={currentUserId} />

                      {/* Card Footer: Assignee, Tags, Due Date, Priority */}
                      <div className="flex items-center justify-between text-[11px] text-sub pt-1.5 border-t border-subtle">
                        <div className="flex items-center gap-2 min-w-0 overflow-hidden">
                          <MemberAvatar user={assignee} size="sm" showPresence={true} />
                          {primaryTag && <LabelPill label={primaryTag} size="xs" />}
                          {task.dueDate && (
                            <span
                              className={`flex shrink-0 items-center gap-1 whitespace-nowrap font-mono tabular-nums text-[11px] ${
                                overdue ? 'text-danger font-semibold' : 'text-quiet'
                              }`}
                            >
                              <Calendar className="w-3 h-3" />
                              <span>{formatTaskDueDate(task.dueDate)}</span>
                            </span>
                          )}
                        </div>

                        <span
                          className="inline-flex shrink-0 items-center select-none"
                          title={tr(PRIORITY_TITLE_KEYS[task.priority] ?? PRIORITY_TITLE_KEYS.P4)}
                          aria-label={tr(PRIORITY_TITLE_KEYS[task.priority] ?? PRIORITY_TITLE_KEYS.P4)}
                        >
                          <PriorityFlag priority={task.priority} />
                        </span>
                      </div>
                    </div>
                  );
                })}

                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => onOpenCreateTaskWithState(col.id)}
                    className="flex w-full items-center gap-1.5 rounded-lg py-1.5 px-2 text-xs text-quiet hover:text-main hover:bg-hover transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{tr("tasks:kanbanView.createATaskIn", { value0: col.title })}</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {moveMenu && createPortal(
        <div data-glass-surface="popover"
          role="menu"
          data-theme={currentTheme.id}
          data-kanban-move-menu={moveMenu.task.id}
          aria-label={tr("tasks:kanbanView.moveTaskToAnotherStatus")}
          style={{
            position: 'fixed',
            top: moveMenu.top,
            left: moveMenu.left,
            zIndex: 9999,
            transition: 'none',
          }}
          className={`min-w-36 rounded-xl border border-edge bg-elevated p-1.5 shadow-popover motion-safe:animate-in fade-in zoom-in-95 duration-100 select-none ${
            moveMenu.openUp ? 'origin-bottom-right' : 'origin-top-right'
          }`}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          {columns
            .filter((targetColumn) => targetColumn.id !== columnForTask(moveMenu.task)?.id)
            .map((targetColumn) => (
              <button
                key={targetColumn.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  if (!canEditTask(moveMenu.task)) return;
                  moveTask(moveMenu.task.id, targetColumn.id);
                  setMoveMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-main bg-transparent transition-colors hover:bg-hover hover:text-main focus:bg-hover focus:outline-none"
              >
                <targetColumn.icon className="h-3.5 w-3.5 text-sub" />
                <span>{targetColumn.title}</span>
              </button>
            ))}
        </div>,
        document.body,
      )}
    </div>
  );
};
