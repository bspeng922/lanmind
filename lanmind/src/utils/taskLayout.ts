import { scopedStorageKey } from "./workspaceContext";
import { currentLocale } from '../i18n/core';
import { useEffect, useState } from 'react';
import { Priority, StateGroup, Task } from '../types';
import { LEGACY_STATUS_GROUP, STATE_GROUPS, legacyStatusToGroup, resolveTaskGroup } from './workItemState';
import { formatLocalTaskDateTime, isTaskOverdue, isTaskUpcoming, parseTaskDateTime, splitTaskDueDate, startOfNextLocalDay, taskOverdueAt } from './taskDateTime';

export type ProjectView = 'project' | 'kanban' | 'calendar' | 'timeline';
export type TaskGroupMode = 'none' | 'date' | 'day' | 'week' | 'priority' | 'status' | 'tag' | 'assignee';
export type TaskSortMode = 'startDate' | 'dueDate' | 'priority' | 'createdAt' | 'updatedAt' | 'title';
export type ProjectDateFilter = 'today' | 'tomorrow' | 'upcoming' | 'overdue' | 'unscheduled';
export type TaskFilterField = 'priorityFilter' | 'statusFilter' | 'dateFilter' | 'tagFilter' | 'assigneeFilter' | 'projectFilter';

/**
 * 状态筛选项。
 *
 * 支持两种写法，因为布局偏好按「用户 + 项目」存储，而全局作用域会跨项目：
 *   - 状态 id（例如 `state-proj-1-started-in-progress`）：精确匹配某个自定义状态；
 *   - `group:<组>`（例如 `group:started`）：匹配状态组，用于跨项目的全局筛选，
 *     也用于承接状态模型迁移前的旧偏好。
 */
export type StatusFilterValue = string;

/** 生成状态组筛选项的取值。 */
export const groupFilterValue = (group: StateGroup): StatusFilterValue => `group:${group}`;

/** 从状态组筛选项里取出组名；不是组筛选项时返回 null。 */
export const parseGroupFilterValue = (value: StatusFilterValue): StateGroup | null => {
  if (!value.startsWith('group:')) return null;
  const group = value.slice('group:'.length);
  return STATE_GROUPS.includes(group as StateGroup) ? (group as StateGroup) : null;
};

export interface ProjectLayout {
  view: ProjectView;
  groupMode: TaskGroupMode;
  sortMode: TaskSortMode;
  sortDirection: 'asc' | 'desc';
  showCompleted: boolean;
  hideCompletedInKanban: boolean;
  priorityFilter: Priority[];
  /** 状态筛选项，见 `StatusFilterValue`。 */
  statusFilter: StatusFilterValue[];
  dateFilter: ProjectDateFilter[];
  tagFilter: string[];
  assigneeFilter: string[];
  projectFilter: (string | null)[];
}
export const EMPTY_TASK_FILTERS = {
  showCompleted: false, priorityFilter: [] as Priority[], statusFilter: [] as StatusFilterValue[],
  dateFilter: [] as ProjectDateFilter[], tagFilter: [] as string[], assigneeFilter: [] as string[], projectFilter: [] as (string | null)[],
};
export const DEFAULT_PROJECT_LAYOUT: ProjectLayout = {
  view: 'project', groupMode: 'none', sortMode: 'dueDate', sortDirection: 'asc', hideCompletedInKanban: false, ...EMPTY_TASK_FILTERS,
};
export const TASK_FILTER_FIELDS: TaskFilterField[] = ['dateFilter', 'priorityFilter', 'statusFilter', 'tagFilter', 'assigneeFilter', 'projectFilter'];
const validValues = {
  view: ['project', 'kanban', 'calendar', 'timeline'],
  groupMode: ['none', 'date', 'day', 'week', 'priority', 'status', 'tag', 'assignee'],
  sortMode: ['startDate', 'dueDate', 'priority', 'createdAt', 'updatedAt', 'title'],
  priorityFilter: ['P1', 'P2', 'P3', 'P4'],
  dateFilter: ['today', 'tomorrow', 'upcoming', 'overdue', 'unscheduled'],
};
export const defaultSortDirection = (mode: TaskSortMode) => mode === 'title' || mode === 'dueDate' ? 'asc' : 'desc';

/**
 * 规范状态筛选项。
 * 迁移前的偏好里存的是旧的硬编码状态值，这里把它们转成对应的状态组筛选项，
 * 而不是丢弃——否则已保存筛选条件的用户会突然看到全部工作项。
 */
const normalizeStatusFilter = (values: unknown[]): StatusFilterValue[] => {
  const clean: StatusFilterValue[] = [];
  for (const value of values) {
    if (typeof value !== 'string' || !value) continue;
    if (parseGroupFilterValue(value)) clean.push(value);
    // 用 hasOwnProperty 而不是 `in`：后者会沿原型链查找，Object.prototype 上的键
    // （toString、constructor 等）会被误判为旧状态值，进而生成解析不出组名的状态筛选项。
    else if (Object.prototype.hasOwnProperty.call(LEGACY_STATUS_GROUP, value)) clean.push(groupFilterValue(legacyStatusToGroup(value)));
    else clean.push(value);
  }
  return [...new Set(clean)];
};

// Accept both the original single-value preferences and the current arrays.
export function normalizeTaskLayout(value: unknown): ProjectLayout {
  const saved = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const next = { ...DEFAULT_PROJECT_LAYOUT };
  for (const field of ['view', 'groupMode'] as const) {
    if (validValues[field].includes(saved[field] as string)) Object.assign(next, { [field]: saved[field] });
  }
  if (validValues.sortMode.includes(saved.sortMode as string)) {
    next.sortMode = saved.sortMode as TaskSortMode;
    next.sortDirection = saved.sortDirection === 'asc' || saved.sortDirection === 'desc'
      ? saved.sortDirection
      : defaultSortDirection(next.sortMode);
  }
  next.showCompleted = saved.showCompleted === true;
  next.hideCompletedInKanban = saved.hideCompletedInKanban === true;
  for (const field of TASK_FILTER_FIELDS) {
    const raw = saved[field];
    const values = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
    if (field === 'statusFilter') {
      Object.assign(next, { statusFilter: normalizeStatusFilter(values) });
      continue;
    }
    const allowed = field in validValues ? validValues[field as 'priorityFilter' | 'dateFilter'] : undefined;
    const clean = values.filter((item) => allowed ? allowed.includes(item) : field === 'projectFilter' ? item === null || typeof item === 'string' && item.length > 0 : typeof item === 'string' && (field === 'assigneeFilter' || item.length > 0));
    Object.assign(next, { [field]: [...new Set(clean)] });
  }
  return next;
}
const TASK_LAYOUT_CHANGE_EVENT = 'lanmind-task-layout-change';
function loadProjectLayout(key: string): ProjectLayout {
  try { return normalizeTaskLayout(JSON.parse(localStorage.getItem(scopedStorageKey(key)) || '{}')); }
  catch { return normalizeTaskLayout(null); }
}
export function useTaskLayout(userId: string, projectId: string | null) {
  const key = `lanmind_task_layout:${userId}:${projectId || 'all'}`;
  const [stored, setStored] = useState(() => ({ key, layout: loadProjectLayout(key) }));
  useEffect(() => {
    const handleChange = (event: Event) => {
      const detail = (event as CustomEvent<{ key: string; layout: ProjectLayout }>).detail;
      if (detail.key === key) setStored(detail);
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) setStored({ key, layout: loadProjectLayout(key) });
    };
    window.addEventListener(TASK_LAYOUT_CHANGE_EVENT, handleChange);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(TASK_LAYOUT_CHANGE_EVENT, handleChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, [key]);
  const layout = stored.key === key ? stored.layout : loadProjectLayout(key);
  const updateLayout = (patch: Partial<ProjectLayout>) => {
    // Avoid stale patches from separate consumers of the same preferences.
    const next = normalizeTaskLayout({ ...loadProjectLayout(key), ...patch });
    localStorage.setItem(scopedStorageKey(key), JSON.stringify(next));
    setStored({ key, layout: next });
    window.dispatchEvent(new CustomEvent(TASK_LAYOUT_CHANGE_EVENT, { detail: { key, layout: next } }));
  };
  return { layout, updateLayout };
}

// Share a single timer across the view's tasks and refresh after the application resumes.
export function useTaskClock(tasks?: readonly Task[]) {
  const [clock, setClock] = useState(() => {
    const now = new Date();
    return { now, today: formatLocalTaskDateTime(now, false) };
  });
  useEffect(() => {
    let timer: number | undefined;
    const refresh = () => {
      window.clearTimeout(timer);
      if (document.visibilityState === 'hidden') return;
      const now = new Date();
      const today = formatLocalTaskDateTime(now, false);
      setClock((previous) => tasks || previous.today !== today ? { now, today } : previous);

      const time = now.getTime();
      let nextRefresh = startOfNextLocalDay(now).getTime();
      for (const task of tasks ?? []) {
        const overdueAt = taskOverdueAt(task.dueDate);
        if (overdueAt !== null && overdueAt > time && overdueAt < nextRefresh) nextRefresh = overdueAt;
      }
      timer = window.setTimeout(refresh, Math.min(30_000, Math.max(1, nextRefresh - Date.now())));
    };
    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [tasks]);
  return clock;
}

export function useTaskToday(): string {
  return useTaskClock().today;
}
export function showsCompletedTasks(layout: ProjectLayout, view = layout.view) {
  return view === 'kanban' ? !layout.hideCompletedInKanban : layout.showCompleted;
}
export function hasTaskCompletionFilter(layout: ProjectLayout, view = layout.view) {
  return !layout.statusFilter.length && (view === 'kanban' ? layout.hideCompletedInKanban : layout.showCompleted);
}
export function resetTaskFilters(layout: ProjectLayout, view = layout.view): Partial<ProjectLayout> {
  return view === 'kanban'
    ? { ...EMPTY_TASK_FILTERS, showCompleted: layout.showCompleted, hideCompletedInKanban: false }
    : EMPTY_TASK_FILTERS;
}
export function countTaskFilters(layout: ProjectLayout, view = layout.view) {
  return TASK_FILTER_FIELDS.filter((field) => layout[field].length > 0).length + Number(hasTaskCompletionFilter(layout, view));
}
export function isDefaultTaskSort(layout: ProjectLayout) {
  return layout.sortMode === DEFAULT_PROJECT_LAYOUT.sortMode && layout.sortDirection === DEFAULT_PROJECT_LAYOUT.sortDirection;
}
export function countTaskLayoutSettings(layout: ProjectLayout, view = layout.view) {
  return countTaskFilters(layout, view) + Number(!isDefaultTaskSort(layout)) + Number(view === 'project' && layout.groupMode !== 'none');
}
export function matchesTaskFields(task: Task, layout: ProjectLayout, searchQuery = '', view = layout.view): boolean {
  const query = searchQuery.trim().toLocaleLowerCase();
  if (task.parentTaskId) return false;
  if (query && ![task.title, task.description, ...(task.tags || [])].some((value) => value?.toLocaleLowerCase().includes(query))) return false;
  if (layout.priorityFilter.length && !layout.priorityFilter.includes(task.priority)) return false;
  const group = resolveTaskGroup(task);
  if (layout.statusFilter.length) {
    // 状态筛选项可以是具体状态 id，也可以是状态组令牌，两者其一命中即通过。
    const matched = layout.statusFilter.some((value) => {
      const filterGroup = parseGroupFilterValue(value);
      return filterGroup ? filterGroup === group : value === task.stateId;
    });
    if (!matched) return false;
  } else if (group === 'cancelled' || group === 'completed' && !showsCompletedTasks(layout, view)) return false;
  if (layout.tagFilter.length && !task.tags?.some((tag) => layout.tagFilter.includes(tag))) return false;
  if (layout.assigneeFilter.length && !layout.assigneeFilter.includes(task.assigneeId || '')) return false;
  if (layout.projectFilter.length && !layout.projectFilter.includes(task.projectId || null)) return false;
  return true;
}
export function matchesTaskDate(task: Pick<Task, 'dueDate' | 'startDate' | 'status' | 'stateId' | 'stateGroup'>, filters: ProjectDateFilter[], now = new Date()): boolean {
  if (!filters.length) return true;
  const today = formatLocalTaskDateTime(now, false);
  const tomorrow = formatLocalTaskDateTime(startOfNextLocalDay(now), false);
  const date = splitTaskDueDate(task.dueDate).date;
  return filters.some((filter) => {
    switch (filter) {
      case 'today': return date === today;
      case 'tomorrow': return date === tomorrow;
      case 'upcoming': return isTaskUpcoming(task.dueDate, today);
      case 'overdue': {
        const group = resolveTaskGroup(task);
        return group !== 'completed' && group !== 'cancelled' && isTaskOverdue(task.dueDate, now);
      }
      case 'unscheduled': return !task.startDate && !task.dueDate;
    }
  });
}
export function compareTasks(left: Task, right: Task, layout: Pick<ProjectLayout, 'sortMode' | 'sortDirection'>): number {
  const { sortMode, sortDirection } = layout;
  const isTaskDate = sortMode === 'dueDate' || sortMode === 'startDate';
  const a = isTaskDate ? parseTaskDateTime(left[sortMode])?.getTime() : left[sortMode];
  const b = isTaskDate ? parseTaskDateTime(right[sortMode])?.getTime() : right[sortMode];
  const aMissing = a == null || a === '';
  const bMissing = b == null || b === '';
  if (aMissing || bMissing) return Number(aMissing) - Number(bMissing) || left.id.localeCompare(right.id);
  const order = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), currentLocale());
  return (sortDirection === 'desc' ? -1 : 1) * order || left.id.localeCompare(right.id);
}
export function filterTasksByLayout(tasks: Task[], layout: ProjectLayout, searchQuery: string, now = new Date(), view = layout.view): Task[] {
  return tasks.filter((task) => matchesTaskFields(task, layout, searchQuery, view) && matchesTaskDate(task, layout.dateFilter, now))
    .sort((left, right) => compareTasks(left, right, layout));
}
