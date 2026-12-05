import type { Project, QuickParseBatch, QuickParseResult, User } from '../types';
import { heuristicParseTask } from './quickParseHeuristic';

export const MAX_QUICK_CAPTURE_TASKS = 500;

export type QuickCapturePreview =
  | { tasks: QuickParseResult[] }
  | { error: 'clarify' | 'emptyRange' | 'tooMany' };

const RELATIVE_DAY = '大后天|今天|明天|后天';
const DAY_PERIOD = '早上|上午|中午|下午|晚上';
const CLOCK_TIME = '\\d{1,2}(?:\\s*点(?:\\s*(?:半|\\d{1,2}\\s*分?))?|[:：]\\d{2})';
const CLOCK = `(?:(?:${DAY_PERIOD})\\s*)?${CLOCK_TIME}`;
const REMIND_ME = '(?:提醒(?:一下)?我?(?:一下)?|[喊叫]我(?:一下)?)\\s*';
const HOURLY = '每(?:个)?(?:整点|小时)';
const HOURLY_MINUTE = `${HOURLY}\\s*(?:的\\s*)?(?:第\\s*)?(\\d{1,2})\\s*分(?:钟)?`;
const hourlyMarker = new RegExp(HOURLY_MINUTE);
const hourlyWindow = new RegExp(`^(${RELATIVE_DAY})?\\s*(?:从\\s*)?(${CLOCK})\\s*(?:到|至|[-–—~～])\\s*(${RELATIVE_DAY})?\\s*(${CLOCK})\\s*(?:之间|期间|为止)?[\\s，,：:；;]*(.+)$`, 's');
const hourlyClause = new RegExp(`^${HOURLY_MINUTE}\\s*${REMIND_ME}(.+)$`);
const pairedInput = new RegExp(`^(${RELATIVE_DAY})?\\s*(.+?)\\s*分别\\s*(?:${REMIND_ME})?(.*)$`);
const pairedClock = new RegExp(`^(?:(${RELATIVE_DAY})\\s*)?(${CLOCK})$`);
const conjunction = /\s*(?:以及|和|与|及|、|，|,)\s*/;
const timedReminder = new RegExp(
  `(?:^([^，,；;]*?)(?<![\\d:：.．])|[，,；;]+)\\s*(${RELATIVE_DAY})?\\s*(${DAY_PERIOD})?\\s*(${CLOCK_TIME}|\\d{1,2}[.．]\\d{2})\\s*${REMIND_ME}`,
  'g',
);
const minuteMs = 60_000;
const hourMs = 60 * minuteMs;

// Use UTC arithmetic as a carrier for local calendar fields without applying a time-zone offset.
function wallClockTimestamp(value: string): number {
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!parts) return NaN;
  const [year, month, day, hour, minute] = parts.slice(1).map(Number);
  const timestamp = Date.UTC(year, month - 1, day, hour, minute);
  return new Date(timestamp).toISOString().slice(0, 16) === value ? timestamp : NaN;
}

export function expandQuickCapture(batch: QuickParseBatch): QuickCapturePreview {
  if (batch.needsClarification || batch.tasks.some(({ title, dueDate, reminderTime }) => {
    const due = dueDate?.length === 10 ? `${dueDate}T00:00` : dueDate;
    return !title.trim()
      || Boolean(due && Number.isNaN(wallClockTimestamp(due)))
      || Boolean(reminderTime && Number.isNaN(wallClockTimestamp(reminderTime)));
  })) return { error: 'clarify' };
  if (batch.tasks.length > MAX_QUICK_CAPTURE_TASKS) return { error: 'tooMany' };
  const scheduled: (QuickParseResult & { reminderTime: string })[] = [];

  for (const { task, startsAt, endsAt, minute } of batch.hourlyReminders) {
    const start = wallClockTimestamp(startsAt);
    const end = wallClockTimestamp(endsAt);
    if (!(start <= end) || !Number.isInteger(minute) || minute < 0 || minute > 59 || !task.title.trim()) {
      return { error: 'clarify' };
    }
    const first = Math.floor(start / hourMs) * hourMs + minute * minuteMs;
    for (let time = first < start ? first + hourMs : first; time <= end; time += hourMs) {
      if (batch.tasks.length + scheduled.length >= MAX_QUICK_CAPTURE_TASKS) return { error: 'tooMany' };
      const at = new Date(time).toISOString().slice(0, 16);
      scheduled.push({ ...task, dueDate: at, reminderTime: at, recurrence: 'none', recurrenceRule: null });
    }
  }

  if (scheduled.length === 0 && batch.hourlyReminders.length) return { error: 'emptyRange' };
  const tasks = [...batch.tasks, ...scheduled.sort((a, b) => a.reminderTime.localeCompare(b.reminderTime))];
  return tasks.length ? { tasks } : { error: 'clarify' };
}

export function parseLocalQuickCapture(
  input: string,
  projects: Project[],
  users: User[],
  now = new Date(),
): QuickCapturePreview | null {
  const parse = (text: string) => heuristicParseTask(text, projects, users, now);
  const at = (day: string, clock: string) => {
    const normalized = clock.replace(/\s/g, '').replace('早上', '上午').replace('：', ':');
    return heuristicParseTask(day + normalized, [], [], now).reminderTime ?? null;
  };

  if (hourlyMarker.test(input)) {
    const window = hourlyWindow.exec(input);
    if (!window) return { error: 'clarify' };
    const [, day = '今天', start, endDay = day, end, instructions] = window;
    const startsAt = at(day, start);
    const endsAt = at(endDay, end);
    const clauses = instructions.split(/[，,；;\n]+/).map((clause) => clause.trim()).filter(Boolean);
    const rules = clauses.map((clause) => hourlyClause.exec(clause)).filter((rule) => rule !== null);
    if (!startsAt || !endsAt || rules.length !== clauses.length) return { error: 'clarify' };
    return expandQuickCapture({
      tasks: [],
      hourlyReminders: rules.map((rule) => ({
        task: parse(rule[2]), startsAt, endsAt, minute: Number(rule[1]),
      })),
      needsClarification: false,
    });
  }

  const paired = pairedInput.exec(input);
  if (paired) {
    const [, commonDay = '今天', times, actions] = paired;
    const clocks = times.trim().split(conjunction).map((clock) => pairedClock.exec(clock));
    if (clocks.some(Boolean)) {
      const titles = actions.trim().split(conjunction);
      if (clocks.length !== titles.length || titles.some((title) => !title)) return { error: 'clarify' };
      if (clocks.length > MAX_QUICK_CAPTURE_TASKS) return { error: 'tooMany' };
      const reminders = clocks.map((clock) => clock && at(clock[1] || commonDay, clock[2]));
      if (!reminders.every((reminder): reminder is string => reminder !== null)) return { error: 'clarify' };
      return { tasks: titles.map((title, index) => ({
        ...parse(title), dueDate: reminders[index], reminderTime: reminders[index],
      })) };
    }
  }

  const lines = input.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length > MAX_QUICK_CAPTURE_TASKS) return { error: 'tooMany' };
  const tasks: QuickParseResult[] = [];
  for (const line of lines) {
    const reminders = Array.from(line.matchAll(timedReminder));
    const context = reminders[0]?.[1]?.trim();
    if (reminders.length < 2 || context === undefined) {
      if (lines.length === 1) return null;
      tasks.push(parse(line));
      continue;
    }
    if (tasks.length + reminders.length > MAX_QUICK_CAPTURE_TASKS) return { error: 'tooMany' };

    let day = '今天';
    let period = '';
    for (const [index, match] of reminders.entries()) {
      const [phrase, , statedDay, statedPeriod, clock] = match;
      day = statedDay ?? day;
      period = statedPeriod ?? period;
      const action = line.slice(match.index + phrase.length, reminders[index + 1]?.index).trim();
      const reminderTime = at(day, period + clock.replace(/[.．]/, ':'));
      if (!action || !reminderTime) return { error: 'clarify' };
      tasks.push({ ...parse(`${context} ${action}`), dueDate: reminderTime, reminderTime });
    }
  }
  if (tasks.length > MAX_QUICK_CAPTURE_TASKS) return { error: 'tooMany' };
  return tasks.length ? { tasks } : null;
}
