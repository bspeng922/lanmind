/**
 * taskGrouping — Pure task list grouping resolvers (by date bucket, day, week, priority, status, tag, assignee).
 *
 * CALLING SPEC:
 *   resolveTaskGroup(task, { groupMode, states, users, todayKey, weekStartDay, priorityLabels })
 *     -> { key: string; label: string; sortRank: string }
 *
 * TOOL CONTRACT:
 *   - Deterministic and pure; date/week labels follow todayKey and weekStartDay ('monday' | 'sunday')
 *   - Chronological sortRank for date/day/week groups with unscheduled items placed last
 */

import { currentLocale } from '../i18n/core';
import { tr } from '../i18n';
import type { Priority, Task, User, WeekStartDay, WorkItemState } from '../types';
import { formatYMD, getIsoWeekNumber, getWeekDays } from './calendarGrid';
import { parseTaskDateTime } from './taskDateTime';
import type { TaskGroupMode } from './taskLayout';
import { isCancelled, isCompleted, resolveTaskStateName } from './workItemState';

export interface TaskGroupMeta {
  key: string;
  label: string;
  sortRank: string;
}

export interface ResolveTaskGroupOptions {
  groupMode: TaskGroupMode;
  states: WorkItemState[];
  users: User[];
  todayKey: string;
  weekStartDay: WeekStartDay;
  priorityLabels: Record<Priority, string>;
}

function addDaysToYmd(ymd: string, offsetDays: number): string {
  const base = parseTaskDateTime(ymd) || new Date();
  return formatYMD(new Date(base.getFullYear(), base.getMonth(), base.getDate() + offsetDays));
}

function formatWeekdayShort(date: Date): string {
  return new Intl.DateTimeFormat(currentLocale(), { weekday: 'short' }).format(date);
}

function formatMonthDayShort(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${m}/${d}`;
}

export function resolveTaskGroup(
  task: Task,
  { groupMode, states, users, todayKey, weekStartDay, priorityLabels }: ResolveTaskGroupOptions,
): TaskGroupMeta {
  if (groupMode === 'none') {
    return { key: 'all', label: '', sortRank: '' };
  }

  if (groupMode === 'priority') {
    const label = `${task.priority} · ${priorityLabels[task.priority]}`;
    return { key: `priority:${task.priority}`, label, sortRank: `1:${task.priority}` };
  }

  if (groupMode === 'status') {
    const label = resolveTaskStateName(task, states);
    return { key: `status:${label}`, label, sortRank: `1:${label}` };
  }

  if (groupMode === 'tag') {
    const firstTag = task.tags?.[0];
    const label = firstTag ? `#${firstTag}` : tr('tasks:listView.noTags');
    return {
      key: firstTag ? `tag:${firstTag}` : 'tag:__none__',
      label,
      sortRank: firstTag ? `1:${firstTag}` : '9:',
    };
  }

  if (groupMode === 'assignee') {
    const name = task.assigneeId
      ? users.find((user) => user.id === task.assigneeId)?.nickname || task.assigneeId
      : tr('tasks:listView.unassigned');
    return {
      key: task.assigneeId ? `assignee:${task.assigneeId}` : 'assignee:__none__',
      label: name,
      sortRank: task.assigneeId ? `1:${name}` : '9:',
    };
  }

  if (groupMode === 'date') {
    if (!task.dueDate) {
      return { key: 'date:unscheduled', label: tr('tasks:listView.unscheduled'), sortRank: '9:' };
    }
    const date = task.dueDate.slice(0, 10);
    const tomorrowKey = addDaysToYmd(todayKey, 1);
    if (date < todayKey && !isCompleted(task, states) && !isCancelled(task, states)) {
      return { key: 'date:overdue', label: tr('tasks:listView.overdue'), sortRank: '0:' };
    }
    if (date === todayKey) {
      return { key: 'date:today', label: tr('tasks:listView.today'), sortRank: `1:${date}` };
    }
    if (date === tomorrowKey) {
      return { key: 'date:tomorrow', label: tr('tasks:listView.tomorrow'), sortRank: `2:${date}` };
    }
    return { key: `date:${date}`, label: date, sortRank: `3:${date}` };
  }

  if (groupMode === 'day') {
    if (!task.dueDate) {
      return { key: 'day:unscheduled', label: tr('tasks:listView.unscheduled'), sortRank: '9:' };
    }
    const dateKey = task.dueDate.slice(0, 10);
    const dateObj = parseTaskDateTime(dateKey) || new Date();
    const tomorrowKey = addDaysToYmd(todayKey, 1);
    const weekday = formatWeekdayShort(dateObj);
    const relative =
      dateKey === todayKey
        ? `${tr('tasks:listView.today')} · ${weekday}`
        : dateKey === tomorrowKey
          ? `${tr('tasks:listView.tomorrow')} · ${weekday}`
          : weekday;
    return {
      key: `day:${dateKey}`,
      label: `${dateKey} (${relative})`,
      sortRank: `1:${dateKey}`,
    };
  }

  // groupMode === 'week'
  if (!task.dueDate) {
    return { key: 'week:unscheduled', label: tr('tasks:listView.unscheduled'), sortRank: '9:' };
  }
  const dateObj = parseTaskDateTime(task.dueDate) || new Date();
  const weekDays = getWeekDays(dateObj, weekStartDay);
  const weekStartKey = formatYMD(weekDays[0]);
  const weekEnd = weekDays[6];
  const weekNum = getIsoWeekNumber(weekDays[3] || weekDays[0]);

  const todayDate = parseTaskDateTime(todayKey) || new Date();
  const currentWeekStart = formatYMD(getWeekDays(todayDate, weekStartDay)[0]);
  const lastWeekStart = addDaysToYmd(currentWeekStart, -7);
  const nextWeekStart = addDaysToYmd(currentWeekStart, 7);

  let tag = '';
  if (weekStartKey === currentWeekStart) tag = ` · ${tr('tasks:listView.thisWeek')}`;
  else if (weekStartKey === nextWeekStart) tag = ` · ${tr('tasks:listView.nextWeek')}`;
  else if (weekStartKey === lastWeekStart) tag = ` · ${tr('tasks:listView.lastWeek')}`;

  const rangeText = `${weekStartKey} ~ ${formatMonthDayShort(weekEnd)}`;
  const weekHeading = tr('tasks:listView.weekLabel', { week: weekNum, range: rangeText });
  return {
    key: `week:${weekStartKey}`,
    label: `${weekHeading}${tag}`,
    sortRank: `1:${weekStartKey}`,
  };
}
