const DATE_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/i;

export function splitTaskDueDate(value: string | null | undefined): {
  date: string;
  time: string;
} {
  const parsed = parseTaskDateTime(value);
  if (!parsed) return { date: '', time: '' };
  const [date, time = ''] = formatLocalTaskDateTime(parsed, Boolean(value?.match(DATE_TIME_PATTERN)?.[4])).split('T');
  return { date, time };
}

export function combineTaskDueDate(date: string, time: string): string | null {
  if (!date) return null;
  return time ? `${date}T${time}` : date;
}

export function parseTaskDateTime(value: string | null | undefined): Date | null {
  if (!value) return null;
  const match = value.match(DATE_TIME_PATTERN);
  if (!match) return null;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, offset] = match;
  const year = Number(yearText);
  const month = Number(monthText) - 1;
  const day = Number(dayText);
  const hour = Number(hourText || 0);
  const minute = Number(minuteText || 0);
  const second = Number(secondText || 0);
  const calendar = new Date(0);
  calendar.setUTCFullYear(year, month, day);
  if (calendar.getUTCMonth() !== month || calendar.getUTCDate() !== day ||
      hour > 23 || minute > 59 || second > 59) return null;

  if (offset) {
    const instant = new Date(value.replace(' ', 'T'));
    return Number.isNaN(instant.getTime()) ? null : instant;
  }
  const local = new Date(0);
  local.setFullYear(year, month, day);
  local.setHours(hour, minute, second, 0);
  return local;
}

export function startOfNextLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
}

export function isTaskUpcoming(dueDate: string | null | undefined, today: string): boolean {
  const date = splitTaskDueDate(dueDate).date;
  return Boolean(date && date > today);
}

/** The first instant a task is overdue. All-day tasks expire at the following local midnight. */
export function taskOverdueAt(dueDate: string | null | undefined): number | null {
  const due = parseTaskDateTime(dueDate);
  if (!due) return null;
  return dueDate?.match(DATE_TIME_PATTERN)?.[4] ? due.getTime() + 1 : startOfNextLocalDay(due).getTime();
}

export function isTaskOverdue(dueDate: string | null | undefined, now = new Date()): boolean {
  const overdueAt = taskOverdueAt(dueDate);
  return overdueAt !== null && overdueAt <= now.getTime();
}

export function formatLocalTaskDateTime(date: Date, includeTime = true): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const datePart = `${year}-${month}-${day}`;
  if (!includeTime) return datePart;
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${datePart}T${hour}:${minute}`;
}

export function formatTaskDueDate(value: string | null | undefined): string {
  const parts = splitTaskDueDate(value);
  if (!parts.date) return '';
  return parts.time ? `${parts.date} ${parts.time}` : parts.date;
}

export function calculateReminderTime(
  dueDate: string | null | undefined,
  minutesBefore: number | null
): string | null {
  if (minutesBefore === null) return null;
  const due = parseTaskDateTime(dueDate);
  if (!due || !splitTaskDueDate(dueDate).time) return null;
  return formatLocalTaskDateTime(new Date(due.getTime() - minutesBefore * 60_000));
}

export function inferReminderMinutes(
  dueDate: string | null | undefined,
  reminderTime: string | null | undefined
): number | null {
  const due = parseTaskDateTime(dueDate);
  const reminder = parseTaskDateTime(reminderTime);
  if (!due || !reminder) return null;
  const minutes = Math.round((due.getTime() - reminder.getTime()) / 60_000);
  return minutes >= 0 ? minutes : null;
}
