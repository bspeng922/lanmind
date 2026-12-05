/**
 * useTaskReminders.ts — Schedules due/upcoming task reminder notifications without timer churn on idle polls.
 */
import { useEffect, useMemo, useRef } from 'react';
import { tr } from '../i18n';
import type { Task } from '../types';
import { formatTaskDueDate, parseTaskDateTime } from '../utils/taskDateTime';
import { getWorkspaceContext, sameWorkspace, scopedStorageKey } from '../utils/workspaceContext';

import { isPending } from '../utils/workItemState';

const SENT_REMINDERS_KEY = 'lanmind_sent_task_reminders_v2';

type NotifyFn = (
  title: string,
  body: string,
  kind: 'assignment' | 'message' | 'reminder',
) => Promise<boolean>;

export function useTaskReminders(
  tasks: Task[],
  currentUserId: string,
  showDesktopNotification: NotifyFn,
) {
  const { workspaceId, userId, revision } = getWorkspaceContext() ?? {};
  const scope = useMemo(() => workspaceId && userId && revision !== undefined
    ? { workspaceId, userId, revision } : null, [workspaceId, userId, revision]);
  const storageKey = scopedStorageKey(SENT_REMINDERS_KEY, scope);
  const delivered = useRef(new Map<string, Set<string>>());
  const inFlight = useRef(new Set<string>());
  const reminderSignature = useMemo(
    () =>
      tasks
        .filter((task) => isPending(task) && task.assigneeId === currentUserId && task.reminderTime)
        .map((task) => `${task.id}|${task.title}|${task.dueDate || ''}|${task.reminderTime || ''}`)
        .join('\n'),
    [tasks, currentUserId],
  );

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    const active = () => !cancelled && (scope ? sameWorkspace(scope) : getWorkspaceContext() === null);
    const sent = delivered.current.get(storageKey) ?? new Set<string>();
    delivered.current.set(storageKey, sent);
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey) || '[]');
      if (Array.isArray(saved)) {
        for (const key of saved) if (typeof key === 'string') sent.add(key);
      }
    } catch { /* Continue with the in-memory record. */ }

    const checkTaskReminders = async () => {
      const now = new Date();
      const dueTasks = tasks.filter((task) => {
        if (!isPending(task) || task.assigneeId !== currentUserId || !task.reminderTime) {
          return false;
        }
        const reminderAt = parseTaskDateTime(task.reminderTime);
        const dueAt = parseTaskDateTime(task.dueDate);
        if (!reminderAt || reminderAt > now) return false;
        if (dueAt && now.getTime() > dueAt.getTime() + 15 * 60_000) return false;
        return !sent.has(`${task.id}:${task.reminderTime}`);
      });
      for (const task of dueTasks) {
        if (!active()) break;
        const key = `${task.id}:${task.reminderTime}`;
        const requestKey = storageKey + ':' + key;
        if (sent.has(key) || inFlight.current.has(requestKey)) continue;
        inFlight.current.add(requestKey);
        const dueAt = parseTaskDateTime(task.dueDate);
        const reminderAt = parseTaskDateTime(task.reminderTime);
        const isDueNow = Boolean(dueAt && reminderAt && dueAt.getTime() === reminderAt.getTime());
        const title = isDueNow ? tr('common:app.taskDueReminder') : tr('common:app.taskDueSoon');
        const body = tr('common:app.due', { value0: task.title, value1: formatTaskDueDate(task.dueDate) });
        try {
          if (await showDesktopNotification(title, body, 'reminder')) {
            sent.add(key);
            if (sent.size > 500) sent.delete(sent.values().next().value!);
            try { localStorage.setItem(storageKey, JSON.stringify([...sent])); }
            catch { /* Retain the delivery in memory when storage is unavailable. */ }
          }
        } catch (error) {
          console.error('Failed to send task reminder', error);
        } finally {
          inFlight.current.delete(requestKey);
        }
      }
    };

    const scheduleNextCheck = async () => {
      if (!active()) return;
      await checkTaskReminders();
      if (!active()) return;
      const now = Date.now();
      const nextReminderAt = tasks
        .filter((task) => isPending(task) && task.assigneeId === currentUserId)
        .map((task) => parseTaskDateTime(task.reminderTime)?.getTime())
        .filter((value): value is number => typeof value === 'number' && value > now)
        .sort((left, right) => left - right)[0];
      const delay = nextReminderAt ? Math.max(250, Math.min(60_000, nextReminderAt - now)) : 60_000;
      timer = window.setTimeout(() => void scheduleNextCheck(), delay);
    };

    void scheduleNextCheck();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [reminderSignature, currentUserId, showDesktopNotification, scope, storageKey]);
}
