import { isPending } from './workItemState';
import { tr } from "../i18n/core";
import { RecurrenceRule, RecurrenceType, RecurrenceWeekday, Task } from '../types';
import {
  formatLocalTaskDateTime,
  parseTaskDateTime,
  startOfNextLocalDay,
} from './taskDateTime';

export interface TaskOccurrence {
  task: Task;
  dateKey: string;
  dueDate: string;
  isVirtual: boolean;
}

const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const WEEKDAY_LABELS: Record<RecurrenceWeekday, string> = {
  get 1() { return tr("calendar:recurrence.monday"); },
  get 2() { return tr("calendar:recurrence.tuesday"); },
  get 3() { return tr("calendar:recurrence.wednesday"); },
  get 4() { return tr("calendar:recurrence.thursday"); },
  get 5() { return tr("calendar:recurrence.friday"); },
  get 6() { return tr("calendar:recurrence.saturday"); },
  get 7() { return tr("calendar:recurrence.sunday"); },
};

function isoWeekday(date: Date): RecurrenceWeekday {
  return (date.getUTCDay() === 0 ? 7 : date.getUTCDay()) as RecurrenceWeekday;
}

function positiveInteger(value: unknown, fallback: number, max = 999): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= max ? parsed : fallback;
}

function ruleTime(rule: RecurrenceRule, fallback: Date): [number, number] {
  const value = rule.timeOfDay;
  if (value && TIME_PATTERN.test(value)) {
    const [hour, minute] = value.split(':').map(Number);
    return [hour, minute];
  }
  return [fallback.getUTCHours(), fallback.getUTCMinutes()];
}

function atRuleTime(date: Date, rule: RecurrenceRule, fallback: Date): Date {
  const [hour, minute] = ruleTime(rule, fallback);
  return wallDate(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), hour, minute);
}

function lastDayOfMonth(year: number, monthIndex: number): number {
  return wallDate(year, monthIndex + 1, 0).getUTCDate();
}

function monthOccurrence(
  year: number,
  monthIndex: number,
  dayOfMonth: number,
  rule: RecurrenceRule,
  fallback: Date
): Date {
  const day = Math.min(dayOfMonth, lastDayOfMonth(year, monthIndex));
  return atRuleTime(wallDate(year, monthIndex, day), rule, fallback);
}

function mondayOf(date: Date): Date {
  const monday = wallDate(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  monday.setUTCDate(monday.getUTCDate() - (isoWeekday(monday) - 1));
  return monday;
}

// Encode calendar fields on a UTC axis so day arithmetic is independent of DST.
function wallDate(year: number, month: number, day: number, hour = 0, minute = 0): Date {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  date.setUTCHours(hour, minute);
  return date;
}

function recurrenceOffset(dueDate: string | null | undefined): string {
  return dueDate?.match(/(Z|[+-]\d{2}:\d{2})$/i)?.[0].toUpperCase() ?? '';
}

function toWallTime(instant: Date, offset: string): Date {
  if (offset === 'Z') return instant;
  if (offset) {
    const minutes = (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(4))) * (offset[0] === '-' ? -1 : 1);
    return new Date(instant.getTime() + minutes * 60_000);
  }
  return new Date(instant.getTime() - instant.getTimezoneOffset() * 60_000);
}

function recurrenceAnchor(dueDate: string | null | undefined, instant: Date): Date {
  // Calendar dates without offsets already contain the intended wall-clock fields.
  const wall = dueDate && !recurrenceOffset(dueDate)
    ? parseTaskDateTime(dueDate.length === 10 ? `${dueDate}T00:00Z` : `${dueDate}Z`)
    : null;
  return wall || toWallTime(instant, recurrenceOffset(dueDate));
}

function serializeOccurrence(date: Date, includeTime: boolean, offset: string): string {
  if (!Number.isFinite(date.getTime())) return '';
  const iso = date.toISOString();
  return offset || includeTime ? iso.slice(0, 16) + offset : iso.slice(0, 10);
}

export function normalizeRecurrenceRule(
  recurrence: RecurrenceType,
  value: RecurrenceRule | null | undefined,
  dueDate?: string | null
): RecurrenceRule | null {
  if (recurrence === 'none') return null;

  const anchor = recurrenceAnchor(dueDate, parseTaskDateTime(dueDate) || new Date());
  const dueTime = dueDate && dueDate.length > 10
    ? serializeOccurrence(anchor, true, '').slice(11) : '';
  const interval = positiveInteger(value?.interval, 1);
  const timeOfDay = value?.timeOfDay === null
    ? null
    : value?.timeOfDay && TIME_PATTERN.test(value.timeOfDay)
      ? value.timeOfDay
      : dueTime || null;
  const base: RecurrenceRule = { interval, timeOfDay };

  if (recurrence === 'weekly') {
    const requestedDays = Array.isArray(value?.daysOfWeek) ? value.daysOfWeek : [];
    const days = Array.from(
      new Set(
        requestedDays.filter(
          (day): day is RecurrenceWeekday => Number.isInteger(day) && day >= 1 && day <= 7
        )
      )
    ).sort((left, right) => left - right);
    return { ...base, daysOfWeek: days.length > 0 ? days : [isoWeekday(anchor)] };
  }

  if (recurrence === 'monthly') {
    return { ...base, dayOfMonth: positiveInteger(value?.dayOfMonth, anchor.getUTCDate(), 31) };
  }

  if (recurrence === 'yearly') {
    const monthOfYear = positiveInteger(value?.monthOfYear, anchor.getUTCMonth() + 1, 12);
    return {
      ...base,
      monthOfYear,
      dayOfMonth: positiveInteger(value?.dayOfMonth, anchor.getUTCDate(), 31),
    };
  }

  return base;
}

/** Align a user-provided start boundary to the nearest matching occurrence. */
export function alignDueDateToRecurrence(
  dueDate: string | null | undefined,
  recurrence: RecurrenceType,
  value?: RecurrenceRule | null
): string {
  const boundary = recurrenceAnchor(dueDate, parseTaskDateTime(dueDate) || new Date());
  const fixedOffset = recurrenceOffset(dueDate);
  const rule = normalizeRecurrenceRule(recurrence, value, dueDate);
  if (!rule) return dueDate || serializeOccurrence(boundary, false, fixedOffset);

  if (recurrence === 'daily') {
    let candidate = atRuleTime(boundary, rule, boundary);
    if (candidate < boundary) candidate.setUTCDate(candidate.getUTCDate() + 1);
    return serializeOccurrence(candidate, Boolean(rule.timeOfDay), fixedOffset);
  }

  if (recurrence === 'weekly') {
    const selected = rule.daysOfWeek || [isoWeekday(boundary)];
    for (let offset = 0; offset <= 7; offset += 1) {
      const date = wallDate(boundary.getUTCFullYear(), boundary.getUTCMonth(), boundary.getUTCDate() + offset);
      if (!selected.includes(isoWeekday(date))) continue;
      const candidate = atRuleTime(date, rule, boundary);
      if (candidate >= boundary) return serializeOccurrence(candidate, Boolean(rule.timeOfDay), fixedOffset);
    }
  }

  if (recurrence === 'monthly') {
    const targetDay = rule.dayOfMonth || boundary.getUTCDate();
    for (let offset = 0; offset <= 1; offset += 1) {
      const targetMonth = wallDate(boundary.getUTCFullYear(), boundary.getUTCMonth() + offset, 1);
      const candidate = monthOccurrence(
        targetMonth.getUTCFullYear(),
        targetMonth.getUTCMonth(),
        targetDay,
        rule,
        boundary
      );
      if (candidate >= boundary) return serializeOccurrence(candidate, Boolean(rule.timeOfDay), fixedOffset);
    }
  }

  if (recurrence === 'yearly') {
    const month = (rule.monthOfYear || boundary.getUTCMonth() + 1) - 1;
    const day = rule.dayOfMonth || boundary.getUTCDate();
    for (let offset = 0; offset <= 1; offset += 1) {
      const candidate = monthOccurrence(boundary.getUTCFullYear() + offset, month, day, rule, boundary);
      if (candidate >= boundary) return serializeOccurrence(candidate, Boolean(rule.timeOfDay), fixedOffset);
    }
  }

  return serializeOccurrence(boundary, Boolean(rule.timeOfDay), fixedOffset);
}

function calendarDayNumber(date: Date): number {
  const utc = new Date(0);
  utc.setUTCFullYear(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return utc.getTime() / 86_400_000;
}

function nextOccurrenceDate(
  anchor: Date,
  recurrence: RecurrenceType,
  rule: RecurrenceRule,
  after: Date
): Date {
  const interval = rule.interval;
  if (recurrence === 'daily') {
    const elapsedDays = calendarDayNumber(after) - calendarDayNumber(anchor);
    const step = Math.max(1, Math.floor(elapsedDays / interval));
    const day = new Date(anchor);
    day.setUTCDate(day.getUTCDate() + step * interval);
    let candidate = atRuleTime(day, rule, anchor);
    if (candidate <= after) {
      day.setUTCDate(day.getUTCDate() + interval);
      candidate = atRuleTime(day, rule, anchor);
    }
    return candidate;
  }

  if (recurrence === 'weekly') {
    const selected = rule.daysOfWeek || [isoWeekday(anchor)];
    const monday = mondayOf(anchor);
    const cycleDays = interval * 7;
    const elapsedDays = calendarDayNumber(after) - calendarDayNumber(monday);
    const firstCycle = Math.max(0, Math.floor(elapsedDays / cycleDays));
    for (let cycle = firstCycle; cycle <= firstCycle + 1; cycle += 1) {
      for (const weekday of selected) {
        const day = new Date(monday);
        day.setUTCDate(day.getUTCDate() + cycle * cycleDays + weekday - 1);
        const candidate = atRuleTime(day, rule, anchor);
        if (candidate > after && candidate > anchor) return candidate;
      }
    }
  }

  const targetDay = rule.dayOfMonth || anchor.getUTCDate();
  if (recurrence === 'monthly') {
    const elapsedMonths = (after.getUTCFullYear() - anchor.getUTCFullYear()) * 12 + after.getUTCMonth() - anchor.getUTCMonth();
    const step = Math.max(1, Math.floor(elapsedMonths / interval));
    const candidate = monthOccurrence(anchor.getUTCFullYear(), anchor.getUTCMonth() + step * interval, targetDay, rule, anchor);
    return candidate > after ? candidate : monthOccurrence(anchor.getUTCFullYear(), anchor.getUTCMonth() + (step + 1) * interval, targetDay, rule, anchor);
  }

  if (recurrence === 'yearly') {
    const month = (rule.monthOfYear || anchor.getUTCMonth() + 1) - 1;
    const step = Math.max(1, Math.floor((after.getUTCFullYear() - anchor.getUTCFullYear()) / interval));
    const candidate = monthOccurrence(anchor.getUTCFullYear() + step * interval, month, targetDay, rule, anchor);
    return candidate > after ? candidate : monthOccurrence(anchor.getUTCFullYear() + (step + 1) * interval, month, targetDay, rule, anchor);
  }

  return new Date(NaN);
}

export function expandTaskOccurrences(
  task: Task,
  rangeStart: string,
  rangeEnd: string
): TaskOccurrence[] {
  const anchor = parseTaskDateTime(task.dueDate);
  const start = parseTaskDateTime(rangeStart);
  const lastDay = parseTaskDateTime(rangeEnd);
  const end = lastDay ? startOfNextLocalDay(lastDay) : null;
  if (!anchor || !start || !end) return [];

  const recurrence = isPending(task) ? task.recurrence || 'none' : 'none';
  if (recurrence === 'none') {
    if (anchor < start || anchor >= end) return [];
    const dateKey = formatLocalTaskDateTime(anchor, false);
    return [{ task, dateKey, dueDate: task.dueDate!, isVirtual: false }];
  }

  const rule = normalizeRecurrenceRule(recurrence, task.recurrenceRule, task.dueDate);
  if (!rule) return [];
  const offset = recurrenceOffset(task.dueDate);
  const wallAnchor = recurrenceAnchor(task.dueDate, anchor);
  const includeTime = Boolean(rule.timeOfDay || (task.dueDate?.length ?? 0) > 10);
  const occurrences: TaskOccurrence[] = [];
  let wall = anchor >= start ? wallAnchor
    : nextOccurrenceDate(wallAnchor, recurrence, rule, toWallTime(new Date(start.getTime() - 1), offset));
  let isVirtual = anchor < start;
  while (Number.isFinite(wall.getTime())) {
    const dueDate = isVirtual ? serializeOccurrence(wall, includeTime, offset) : task.dueDate!;
    const actual = parseTaskDateTime(dueDate);
    if (!actual || actual >= end) break;
    if (actual >= start) {
      occurrences.push({ task, dateKey: formatLocalTaskDateTime(actual, false), dueDate, isVirtual });
    }
    wall = nextOccurrenceDate(wallAnchor, recurrence, rule, wall);
    isVirtual = true;
  }
  return occurrences;
}

export function calculateNextDueDate(
  currentDueDate: string | null | undefined,
  recurrence: RecurrenceType,
  recurrenceRule?: RecurrenceRule | null,
  after: Date | string = new Date()
): string {
  if (!recurrence || recurrence === 'none') {
    return currentDueDate || formatLocalTaskDateTime(new Date(), false);
  }

  const baseDate = parseTaskDateTime(currentDueDate) || new Date();
  if (isNaN(baseDate.getTime())) {
    const today = new Date();
    return formatLocalTaskDateTime(today, false);
  }

  const rule = normalizeRecurrenceRule(recurrence, recurrenceRule, currentDueDate);
  if (!rule) return currentDueDate || formatLocalTaskDateTime(baseDate, false);
  const requestedBoundary = typeof after === 'string' ? parseTaskDateTime(after) : after;
  const boundary = requestedBoundary && requestedBoundary > baseDate ? requestedBoundary : baseDate;
  const offset = recurrenceOffset(currentDueDate);
  const anchor = recurrenceAnchor(currentDueDate, baseDate);
  let wall = nextOccurrenceDate(anchor, recurrence, rule, toWallTime(boundary, offset));
  const includeTime = Boolean(rule.timeOfDay || (currentDueDate?.length ?? 0) > 10);
  let due = serializeOccurrence(wall, includeTime, offset);
  const actual = parseTaskDateTime(due);
  if (actual && actual <= boundary) {
    wall = nextOccurrenceDate(anchor, recurrence, rule, wall);
    due = serializeOccurrence(wall, includeTime, offset);
  }
  return due || currentDueDate || formatLocalTaskDateTime(baseDate, false);
}

export const RECURRENCE_LABELS: Record<RecurrenceType, string> = {
  get none() { return tr("calendar:recurrence.doesNotRepeat"); },
  get daily() { return tr("calendar:recurrence.daily"); },
  get weekly() { return tr("calendar:recurrence.weekly"); },
  get monthly() { return tr("calendar:recurrence.monthly"); },
  get yearly() { return tr("calendar:recurrence.yearly"); },
};

export function formatRecurrenceLabel(
  recurrence: RecurrenceType | null | undefined,
  recurrenceRule?: RecurrenceRule | null,
  dueDate?: string | null
): string {
  const type = recurrence && ['daily', 'weekly', 'monthly', 'yearly'].includes(recurrence)
    ? recurrence
    : 'none';
  const rule = normalizeRecurrenceRule(type, recurrenceRule, dueDate);
  if (!rule) return RECURRENCE_LABELS.none;

  const interval = rule.interval;
  let label = '';
  if (type === 'daily') {
    label = interval === 1 ? tr("calendar:recurrence.daily2") : tr("calendar:recurrence.everyDays", { value0: interval });
  } else if (type === 'weekly') {
    const days = rule.daysOfWeek || [];
    const dayLabel = days.length === 5 && days.every((day, index) => day === index + 1)
      ? tr("calendar:recurrence.mondayToFriday")
      : days.map((day) => WEEKDAY_LABELS[day]).join('、');
    if (interval === 1 && days.length === 1) label = tr("calendar:recurrence.every", { value0: dayLabel });
    else if (interval === 1) label = tr("calendar:recurrence.everyWeekOn", { value0: dayLabel });
    else label = tr("calendar:recurrence.everyWeeksOn", { value0: interval, value1: dayLabel });
  } else if (type === 'monthly') {
    label = interval === 1
      ? tr("calendar:recurrence.monthlyOnDay", { value0: rule.dayOfMonth })
      : tr("calendar:recurrence.everyMonthsOnDay", { value0: interval, value1: rule.dayOfMonth });
  } else if (type === 'yearly') {
    label = interval === 1
      ? tr("calendar:recurrence.yearlyOn", { value0: rule.monthOfYear, value1: rule.dayOfMonth })
      : tr("calendar:recurrence.everyYearsOn", { value0: interval, value1: rule.monthOfYear, value2: rule.dayOfMonth });
  }
  return rule.timeOfDay ? `${label} ${rule.timeOfDay}` : label;
}
