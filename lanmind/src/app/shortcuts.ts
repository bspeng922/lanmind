/**
 * shortcuts.ts — Default keyboard shortcut definitions, persistence, and matching helpers.
 *
 * CALLING SPEC:
 *   loadSavedShortcuts() -> ShortcutItem[]
 *   globalShortcutBindings(items) -> Array<{ action: string; accelerator: string }>
 *   validateShortcutConflicts(items) -> void (throws on duplicate signature)
 *   matchesShortcutEvent(event, item) -> boolean
 */
import { tr } from '../i18n';

export interface ShortcutItem {
  id: string;
  name: string;
  description: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  code: string;
  keyLabel: string;
}

export const DEFAULT_SHORTCUTS: ShortcutItem[] = [
  {
    id: 'quickAdd',
    get name() { return tr('settings:shortcutModal.quickAddTask'); },
    get description() { return tr('settings:shortcutModal.openQuickCaptureEvenWhenTheApp'); },
    ctrlKey: true,
    altKey: false,
    shiftKey: true,
    code: 'Space',
    keyLabel: 'Ctrl + Shift + Space',
  },
  {
    id: 'toggleRightPanel',
    get name() { return tr('settings:shortcutModal.toggleLanNodesPanel'); },
    get description() { return tr('settings:shortcutModal.expandOrCollapseLanNodesAndMembers'); },
    ctrlKey: false,
    altKey: true,
    shiftKey: false,
    code: 'KeyN',
    keyLabel: 'Alt + N',
  },
  {
    id: 'toggleRiskScanner',
    get name() { return tr('settings:shortcutModal.toggleRiskAnalysis'); },
    get description() { return tr('settings:shortcutModal.openOrCloseTaskRiskAnalysis'); },
    ctrlKey: false,
    altKey: true,
    shiftKey: false,
    code: 'KeyR',
    keyLabel: 'Alt + R',
  },
  {
    id: 'toggleTheme',
    get name() { return tr('settings:shortcutModal.changeTheme'); },
    get description() { return tr('settings:shortcutModal.openAppearanceSettings'); },
    ctrlKey: false,
    altKey: true,
    shiftKey: false,
    code: 'KeyT',
    keyLabel: 'Alt + T',
  },
  {
    id: 'openReportStudio',
    get name() { return tr('settings:shortcutModal.openWorkReports'); },
    get description() { return tr('settings:shortcutModal.openReportAndPresentationGeneration'); },
    ctrlKey: true,
    altKey: true,
    shiftKey: false,
    code: 'KeyW',
    keyLabel: 'Ctrl + Alt + W',
  },
  {
    id: 'openToday',
    get name() { return tr('settings:shortcutModal.openTodaySSchedule'); },
    get description() { return tr('settings:shortcutModal.viewTodaySTasks'); },
    ctrlKey: true,
    altKey: true,
    shiftKey: false,
    code: 'KeyD',
    keyLabel: 'Ctrl + Alt + D',
  },
  {
    id: 'openInbox',
    get name() { return tr('settings:shortcutModal.openAllTasks'); },
    get description() { return tr('settings:shortcutModal.viewAndManageAllTasks'); },
    ctrlKey: true,
    altKey: true,
    shiftKey: false,
    code: 'KeyI',
    keyLabel: 'Ctrl + Alt + I',
  },
  {
    id: 'openCalendar',
    get name() { return tr('settings:shortcutModal.openCalendar'); },
    get description() { return tr('settings:shortcutModal.viewScheduledTasks'); },
    ctrlKey: true,
    altKey: true,
    shiftKey: false,
    code: 'KeyC',
    keyLabel: 'Ctrl + Alt + C',
  },
  {
    id: 'openSettings',
    get name() { return tr('settings:shortcutModal.openSettings'); },
    get description() { return tr('settings:shortcutModal.openAppearanceModelShortcutAndDataSettings'); },
    ctrlKey: true,
    altKey: true,
    shiftKey: false,
    code: 'Comma',
    keyLabel: 'Ctrl + Alt + ,',
  },
  {
    id: 'openAiChat',
    get name() { return tr('settings:shortcutModal.openAiChat'); },
    get description() { return tr('settings:shortcutModal.openAiChatDesc'); },
    ctrlKey: true,
    altKey: true,
    shiftKey: false,
    code: 'KeyA',
    keyLabel: 'Ctrl + Alt + A',
  },
  {
    id: 'openLanChat',
    get name() { return tr('settings:shortcutModal.openLanChat'); },
    get description() { return tr('settings:shortcutModal.openLanChatDesc'); },
    ctrlKey: true,
    altKey: true,
    shiftKey: false,
    code: 'KeyL',
    keyLabel: 'Ctrl + Alt + L',
  },
  {
    id: 'openWiki',
    get name() { return tr('settings:shortcutModal.openWiki'); },
    get description() { return tr('settings:shortcutModal.openWikiDesc'); },
    ctrlKey: true,
    altKey: true,
    shiftKey: false,
    code: 'KeyK',
    keyLabel: 'Ctrl + Alt + K',
  },
  {
    id: 'openCommandPalette',
    get name() { return tr('settings:shortcutModal.openCommandPalette'); },
    get description() { return tr('settings:shortcutModal.openCommandPaletteDesc'); },
    ctrlKey: true,
    altKey: false,
    shiftKey: false,
    code: 'KeyK',
    keyLabel: 'Ctrl + K',
  },
  {
    id: 'openOpticalTransfer',
    get name() { return tr('settings:shortcutModal.openOpticalTransfer'); },
    get description() { return tr('settings:shortcutModal.openOpticalTransferDesc'); },
    ctrlKey: true,
    altKey: true,
    shiftKey: false,
    code: 'KeyO',
    keyLabel: 'Ctrl + Alt + O',
  },
];

const GLOBAL_SHORTCUT_IDS = new Set(['quickAdd']);

export const loadSavedShortcuts = (): ShortcutItem[] => {
  const saved = localStorage.getItem('p2p_studio_shortcuts');
  if (!saved) return DEFAULT_SHORTCUTS;
  try {
    const parsed = JSON.parse(saved) as ShortcutItem[];
    if (!Array.isArray(parsed)) return DEFAULT_SHORTCUTS;
    return DEFAULT_SHORTCUTS.map((fallback) => {
      const stored = parsed.find((item) => item.id === fallback.id);
      if (!stored) return fallback;
      const isLegacyQuickAdd =
        stored.id === 'quickAdd' &&
        stored.code === 'Space' &&
        stored.altKey &&
        !stored.ctrlKey &&
        !stored.shiftKey;
      return isLegacyQuickAdd
        ? fallback
        : {
          ...fallback,
          ...stored,
          name: fallback.name,
          description: fallback.description,
        };
    });
  } catch {
    return DEFAULT_SHORTCUTS;
  }
};

export const globalShortcutBindings = (items: ShortcutItem[]) =>
  items
    .filter((item) => GLOBAL_SHORTCUT_IDS.has(item.id))
    .map((item) => ({
      action: item.id,
      accelerator: item.keyLabel,
    }));

const shortcutSignature = (item: ShortcutItem): string =>
  `${item.ctrlKey ? '1' : '0'}:${item.altKey ? '1' : '0'}:${item.shiftKey ? '1' : '0'}:${item.code}`;

export const validateShortcutConflicts = (items: ShortcutItem[]): void => {
  const seen = new Map<string, string>();
  for (const item of items) {
    const sig = shortcutSignature(item);
    const existing = seen.get(sig);
    if (existing) {
      throw new Error(`快捷键 ${item.keyLabel} 与其他操作重复`);
    }
    seen.set(sig, item.id);
  }
};

export const matchesShortcutEvent = (event: KeyboardEvent, item: ShortcutItem): boolean => {
  const ctrlOrMeta = event.ctrlKey || event.metaKey;
  if (ctrlOrMeta !== item.ctrlKey) return false;
  if (event.altKey !== item.altKey) return false;
  if (event.shiftKey !== item.shiftKey) return false;
  if (item.code) {
    if (event.code === item.code) return true;
    // Fallback for synthetic keyboard events (e.g. automated tests) where `code` may be empty
    if (!event.code) {
      const normalizedKey = event.key.length === 1 ? event.key.toUpperCase() : event.key;
      if (item.code === 'Space' && (event.key === ' ' || event.key === 'Spacebar')) return true;
      if (item.code === 'Comma' && event.key === ',') return true;
      if (item.code === `Key${normalizedKey}` || item.code === `Digit${normalizedKey}`) return true;
    }
    return false;
  }
  return false;
};
