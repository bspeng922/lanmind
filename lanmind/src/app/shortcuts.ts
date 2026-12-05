/**
 * shortcuts.ts — Default keyboard shortcut definitions, persistence, and matching helpers.
 *
 * CALLING SPEC:
 *   loadSavedShortcuts() -> ShortcutItem[]
 *   globalShortcutBindings(items) -> Array<{ action: string; accelerator: string }>
 *   validateShortcutConflicts(items) -> void (throws when shortcuts overlap)
 *   matchesShortcutEvent(event, item) -> boolean
 */
import { tr } from '../i18n';
import { isComposingKeyboardEvent } from '../utils/keyboard';
import { isMacOS } from '../utils/platform';

export interface ShortcutItem {
  id: string;
  name: string;
  description: string;
  ctrlKey: boolean;
  metaKey?: boolean;
  altKey: boolean;
  shiftKey: boolean;
  code: string;
  keyLabel: string;
}

const macPlatform = isMacOS();

export const DEFAULT_SHORTCUTS: ShortcutItem[] = [
  {
    id: 'quickAdd',
    get name() { return tr('settings:shortcutModal.quickAddTask'); },
    get description() { return tr('settings:shortcutModal.openQuickCaptureEvenWhenTheApp'); },
    ctrlKey: !macPlatform,
    metaKey: macPlatform || undefined,
    altKey: false,
    shiftKey: true,
    code: 'Space',
    keyLabel: macPlatform ? 'Command + Shift + Space' : 'Ctrl + Shift + Space',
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
        stored.metaKey === undefined &&
        stored.code === 'Space' &&
        stored.altKey &&
        !stored.ctrlKey &&
        !stored.shiftKey;
      if (isLegacyQuickAdd) return fallback;
      const shortcut = { ...fallback, ...stored, name: fallback.name, description: fallback.description };
      // Older macOS settings stored Command as the platform-neutral "Ctrl" modifier.
      if (macPlatform && stored.id === 'quickAdd' && stored.metaKey === undefined) {
        shortcut.ctrlKey = false;
        shortcut.metaKey = stored.ctrlKey;
        shortcut.keyLabel = shortcut.keyLabel.replace(/\bCtrl\b/g, 'Command');
      }
      return shortcut;
    });
  } catch {
    return DEFAULT_SHORTCUTS;
  }
};

export function recordShortcut(event: KeyboardEvent) {
  if (isComposingKeyboardEvent(event) || !event.code ||
      ['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)) {
    return null;
  }

  const mac = isMacOS();
  const ctrlKey = event.ctrlKey || (!mac && event.metaKey);
  const metaKey = mac ? event.metaKey : undefined;
  const { altKey, shiftKey, code } = event;
  const parts: string[] = [];
  if (ctrlKey) parts.push(mac ? 'Control' : 'Ctrl');
  if (metaKey) parts.push('Command');
  if (altKey) parts.push('Alt');
  if (shiftKey) parts.push('Shift');
  const key = /^(Key[A-Z]|Digit[0-9])$/.test(code)
    ? code.replace(/^(Key|Digit)/, '')
    : code;
  parts.push(key);
  return { ctrlKey, metaKey, altKey, shiftKey, code, keyLabel: parts.join(' + ') };
}

export const globalShortcutBindings = (items: ShortcutItem[]) =>
  items
    .filter((item) => GLOBAL_SHORTCUT_IDS.has(item.id))
    .map((item) => ({
      action: item.id,
      accelerator: item.keyLabel,
    }));

function matchesShortcutModifiers(event: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey'>, item: ShortcutItem): boolean {
  if (item.metaKey !== undefined) {
    return event.ctrlKey === item.ctrlKey && event.metaKey === item.metaKey;
  }
  return (event.ctrlKey || event.metaKey) === item.ctrlKey;
}

export const validateShortcutConflicts = (items: ShortcutItem[]): void => {
  const modifierPairs = [
    { ctrlKey: false, metaKey: false }, { ctrlKey: true, metaKey: false },
    { ctrlKey: false, metaKey: true }, { ctrlKey: true, metaKey: true },
  ];
  for (const [index, item] of items.entries()) {
    if (items.slice(0, index).some((previous) =>
      previous.code === item.code && previous.altKey === item.altKey &&
      previous.shiftKey === item.shiftKey && modifierPairs.some((event) =>
        matchesShortcutModifiers(event, previous) && matchesShortcutModifiers(event, item),
      ),
    )) {
      throw new Error(`快捷键 ${item.keyLabel} 与其他操作重复`);
    }
  }
};

export const matchesShortcutEvent = (event: KeyboardEvent, item: ShortcutItem): boolean => {
  if (!matchesShortcutModifiers(event, item)) return false;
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
