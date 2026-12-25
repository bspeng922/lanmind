import test from 'node:test';
import assert from 'node:assert/strict';
import type { Task } from '../types';
import { resolveTaskGroup } from './taskGrouping';
import { normalizeTaskLayout } from './taskLayout';

const makeTask = (id: string, dueDate?: string, status: Task['status'] = 'todo'): Task => ({
  id,
  title: `Task ${id}`,
  description: '',
  status,
  priority: 'P3',
  creatorId: 'u1',
  assigneeId: 'u1',
  projectId: undefined,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  isShared: false,
  sharedWith: [],
  subtasks: [],
  tags: [],
  version: 1,
  dueDate,
});

const priorityLabels = {
  P1: 'Urgent',
  P2: 'High',
  P3: 'Normal',
  P4: 'Low',
};

test('normalizeTaskLayout accepts day and week groupMode options', () => {
  assert.equal(normalizeTaskLayout({ groupMode: 'day' }).groupMode, 'day');
  assert.equal(normalizeTaskLayout({ groupMode: 'week' }).groupMode, 'week');
});

test('resolveTaskGroup orders date groups chronologically and puts unscheduled last', () => {
  const opts = {
    groupMode: 'date' as const,
    states: [],
    users: [],
    todayKey: '2026-12-01',
    weekStartDay: 'monday' as const,
    priorityLabels,
  };
  const overdue = resolveTaskGroup(makeTask('1', '2026-11-29'), opts);
  const today = resolveTaskGroup(makeTask('2', '2026-12-01'), opts);
  const tomorrow = resolveTaskGroup(makeTask('3', '2026-12-02'), opts);
  const future = resolveTaskGroup(makeTask('4', '2026-12-10'), opts);
  const none = resolveTaskGroup(makeTask('5', undefined), opts);

  assert.ok(overdue.sortRank < today.sortRank);
  assert.ok(today.sortRank < tomorrow.sortRank);
  assert.ok(tomorrow.sortRank < future.sortRank);
  assert.ok(future.sortRank < none.sortRank);
});

test('resolveTaskGroup groups tasks by exact day in chronological order', () => {
  const opts = {
    groupMode: 'day' as const,
    states: [],
    users: [],
    todayKey: '2026-12-01',
    weekStartDay: 'monday' as const,
    priorityLabels,
  };
  const d1 = resolveTaskGroup(makeTask('1', '2026-12-01T09:00'), opts);
  const d2 = resolveTaskGroup(makeTask('2', '2026-12-03'), opts);
  const none = resolveTaskGroup(makeTask('3', undefined), opts);

  assert.equal(d1.key, 'day:2026-12-01');
  assert.equal(d2.key, 'day:2026-12-03');
  assert.equal(none.key, 'day:unscheduled');
  assert.ok(d1.sortRank < d2.sortRank);
  assert.ok(d2.sortRank < none.sortRank);
});

test('resolveTaskGroup respects monday vs sunday week boundaries', () => {
  // 2026-12-06 is a Sunday
  const sundayTask = makeTask('s', '2026-12-06');
  const mondayOpts = {
    groupMode: 'week' as const,
    states: [],
    users: [],
    todayKey: '2026-12-01',
    weekStartDay: 'monday' as const,
    priorityLabels,
  };
  const sundayOpts = {
    ...mondayOpts,
    weekStartDay: 'sunday' as const,
  };

  const underMonday = resolveTaskGroup(sundayTask, mondayOpts);
  const underSunday = resolveTaskGroup(sundayTask, sundayOpts);

  // Under Monday-start week, 2026-12-06 belongs to week starting 2026-11-30
  assert.equal(underMonday.key, 'week:2026-11-30');
  // Under Sunday-start week, 2026-12-06 starts a new week
  assert.equal(underSunday.key, 'week:2026-12-06');
});

test('local day and date bucket use the same instant across midnight', () => {
  const task = makeTask('1', '2026-12-06T17:00:00Z');
  const instant = new Date(task.dueDate!);
  const todayKey = `2026-12-${String(instant.getDate()).padStart(2,'0')}`;
  const opts = { states: [], users: [], todayKey, weekStartDay: 'monday' as const, priorityLabels };
  assert.equal(resolveTaskGroup(task, { ...opts, groupMode:'day' }).key, `day:${todayKey}`);
  assert.equal(resolveTaskGroup(task, { ...opts, groupMode:'date' }).key, 'date:today');
});
