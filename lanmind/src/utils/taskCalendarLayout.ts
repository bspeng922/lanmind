import { Task } from '../types';
import { expandTaskOccurrences, TaskOccurrence } from './recurrence';
import { compareTasks, matchesTaskDate, matchesTaskFields, ProjectLayout } from './taskLayout';
import { splitTaskDueDate } from './taskDateTime';

export function selectCalendarTasks(tasks: Task[], layout: ProjectLayout, search: string, start: string, end: string, now = new Date()) {
  const candidates = tasks.filter((task) => matchesTaskFields(task, layout, search));
  const tasksByDate = new Map<string, TaskOccurrence[]>();
  const startsByDate = new Map<string, TaskOccurrence[]>();
  for (const task of candidates) {
    const startDate = splitTaskDueDate(task.startDate);
    const dueDate = splitTaskDueDate(task.dueDate).date;
    if (startDate.time && startDate.date >= start && startDate.date <= end
      && startDate.date !== dueDate && matchesTaskDate(task, layout.dateFilter, now)) {
      const starts = startsByDate.get(startDate.date) ?? [];
      starts.push({ task, dateKey: startDate.date, dueDate: task.dueDate || '', isVirtual: false });
      startsByDate.set(startDate.date, starts);
    }
    for (const occurrence of expandTaskOccurrences(task, start, end)) {
      if (!matchesTaskDate({ ...task, dueDate: occurrence.dueDate }, layout.dateFilter, now)) continue;
      const items = tasksByDate.get(occurrence.dateKey) || [];
      items.push(occurrence);
      tasksByDate.set(occurrence.dateKey, items);
    }
  }
  for (const items of tasksByDate.values()) {
    items.sort((a, b) => compareTasks({ ...a.task, dueDate: a.dueDate }, { ...b.task, dueDate: b.dueDate }, layout));
  }
  const undated = candidates.filter((task) => !task.dueDate && matchesTaskDate(task, layout.dateFilter, now))
    .sort((a, b) => compareTasks(a, b, layout));
  return { tasksByDate, startsByDate, undated };
}
