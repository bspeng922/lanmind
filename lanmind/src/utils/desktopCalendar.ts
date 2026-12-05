import type { Task } from '../types';
import { expandTaskOccurrences, type TaskOccurrence } from './recurrence';

// Zero means the wallpaper calendar has no colored surface at all.  Keeping
// this as a supported value is important for the pinned-to-desktop mode:
// users can still raise the value when they need more contrast.
export const DESKTOP_CALENDAR_MIN_OPACITY = 0;
export const DESKTOP_CALENDAR_MAX_OPACITY = 100;
export const DESKTOP_CALENDAR_DEFAULT_OPACITY = 0;
export const DESKTOP_CALENDAR_SHOW_COMPLETED_KEY = 'lanmind_desktop_cal_show_completed';
export const DESKTOP_CALENDAR_THEME_TONE_KEY = 'lanmind_desktop_cal_theme_tone';
export const DESKTOP_CALENDAR_MIN_WIDTH = 520;
export const DESKTOP_CALENDAR_MIN_HEIGHT = 420;

export const DESKTOP_CALENDAR_CUSTOM_COLOR_KEY = 'lanmind_desktop_cal_custom_color';
export const DESKTOP_CALENDAR_DEFAULT_CUSTOM_COLOR = '#0f172a';

export type DesktopCalendarTone = 'system' | 'custom';

export function normalizeDesktopCalendarThemeTone(value: unknown): DesktopCalendarTone {
  if (value === 'custom') {
    return 'custom';
  }
  if (value === 'dark') {
    return 'custom';
  }
  return 'system';
}

export function normalizeDesktopCalendarCustomColor(value: unknown): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed)) {
      if (trimmed.length === 4) {
        return (
          '#' +
          trimmed[1] +
          trimmed[1] +
          trimmed[2] +
          trimmed[2] +
          trimmed[3] +
          trimmed[3]
        ).toLowerCase();
      }
      return trimmed.toLowerCase();
    }
  }
  return DESKTOP_CALENDAR_DEFAULT_CUSTOM_COLOR;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const normalized = normalizeDesktopCalendarCustomColor(hex);
  const r = parseInt(normalized.slice(1, 3), 16);
  const g = parseInt(normalized.slice(3, 5), 16);
  const b = parseInt(normalized.slice(5, 7), 16);
  return { r, g, b };
}

export function isLightColor(hex: string): boolean {
  const { r, g, b } = hexToRgb(hex);
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 140;
}


export function isValidDesktopCalendarSize(width: number, height: number): boolean {
  return Number.isFinite(width)
    && Number.isFinite(height)
    && width >= DESKTOP_CALENDAR_MIN_WIDTH
    && height >= DESKTOP_CALENDAR_MIN_HEIGHT;
}

const PRIORITY_ORDER: Record<string, number> = {
  P1: 1,
  P2: 2,
  P3: 3,
  P4: 4,
};

export function normalizeDesktopCalendarOpacity(
  value: unknown,
  fallback = DESKTOP_CALENDAR_DEFAULT_OPACITY,
): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  // If historical value was stored as a 0-1 float (e.g. 0.85), convert to 0-100 percentage:
  const normalized = (parsed > 0 && parsed <= 1) ? Math.round(parsed * 100) : Math.round(parsed);
  return Math.max(
    DESKTOP_CALENDAR_MIN_OPACITY,
    Math.min(DESKTOP_CALENDAR_MAX_OPACITY, normalized),
  );
}

export function sortDesktopCalendarOccurrences<T extends {
  dueDate: string;
  task: { status: string; priority?: string };
}>(occurrences: T[], showCompleted = true): T[] {
  return occurrences
    .filter(({ task }) => task.status !== 'abandoned' && (showCompleted || task.status !== 'completed'))
    .sort((left, right) => left.dueDate.localeCompare(right.dueDate)
      || (PRIORITY_ORDER[left.task.priority || 'P4'] || 99) - (PRIORITY_ORDER[right.task.priority || 'P4'] || 99));
}

export function desktopCalendarTasksByDate(tasks: Task[], start: string, end: string, showCompleted: boolean) {
  const byDate = new Map<string, TaskOccurrence[]>();
  for (const task of tasks) {
    for (const occurrence of expandTaskOccurrences(task, start, end)) {
      const items = byDate.get(occurrence.dateKey) ?? [];
      items.push(occurrence);
      byDate.set(occurrence.dateKey, items);
    }
  }
  for (const [date, items] of byDate) {
    byDate.set(date, sortDesktopCalendarOccurrences(items, showCompleted));
  }
  return byDate;
}
