/**
 * useTaskReminders.ts — Schedules due/upcoming task reminder notifications without timer churn on idle polls.
 */
import { useEffect, useMemo } from 'react';
import { tr } from '../i18n';
import type { Task } from '../types';
import { formatTaskDueDate, parseTaskDateTime } from '../utils/taskDateTime';
import { scopedStorageKey } from '../utils/workspaceContext';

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
  const reminderSignature = useMemo(
    () =>
      tasks
        .filter((task) => task.status !== 'completed' && task.assigneeId === currentUserId && task.reminderTime)
        .map((task) => `${task.id}|${task.title}|${task.dueDate || ''}|${task.reminderTime || ''}`)
        .join('\n'),
    [tasks, currentUserId],
  );

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;

    const checkTaskReminders = async () => {
      const now = new Date();
      let sentKeys: string[] = [];
      try {
        const saved = JSON.parse(localStorage.getItem(scopedStorageKey(SENT_REMINDERS_KEY)) || '[]');
        if (Array.isArray(saved)) sentKeys = saved.filter((item): item is string => typeof item === 'string');
      } catch {
        sentKeys = [];
      }
      const sent = new Set(sentKeys);
      const dueTasks = tasks.filter((task) => {
        if (task.status === 'completed' || task.assigneeId !== currentUserId || !task.reminderTime) {
          return false;
        }
        const reminderAt = parseTaskDateTime(task.reminderTime);
        const dueAt = parseTaskDateTime(task.dueDate);
        if (!reminderAt || reminderAt > now) return false;
        if (dueAt && now.getTime() > dueAt.getTime() + 15 * 60_000) return false;
        return !sent.has(`${task.id}:${task.reminderTime}`);
      });
      if (dueTasks.length === 0 || cancelled) return;

      for (const task of dueTasks) {
        const key = `${task.id}:${task.reminderTime}`;
        const dueAt = parseTaskDateTime(task.dueDate);
        const reminderAt = parseTaskDateTime(task.reminderTime);
        const isDueNow = Boolean(dueAt && reminderAt && dueAt.getTime() === reminderAt.getTime());
        const title = isDueNow ? tr('common:app.taskDueReminder') : tr('common:app.taskDueSoon');
        const body = tr('common:app.due', { value0: task.title, value1: formatTaskDueDate(task.dueDate) });
        try {
          if (await showDesktopNotification(title, body, 'reminder')) sent.add(key);
        } catch (error) {
          console.error('Failed to send task reminder', error);
        }
      }
      if (!cancelled) {
        localStorage.setItem(scopedStorageKey(SENT_REMINDERS_KEY), JSON.stringify(Array.from(sent).slice(-500)));
      }
    };

    const scheduleNextCheck = async () => {
      if (cancelled) return;
      await checkTaskReminders();
      if (cancelled) return;
      const now = Date.now();
      const nextReminderAt = tasks
        .filter((task) => task.status !== 'completed' && task.assigneeId === currentUserId)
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
  }, [reminderSignature, currentUserId, showDesktopNotification]);
}
