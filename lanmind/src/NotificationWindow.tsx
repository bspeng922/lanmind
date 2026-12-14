import { UiGlassButton } from './components/ui/UiGlassButton';
import { tr, useLocale, currentLocale } from "./i18n";
import { ApiService } from './services/api';
import { featureEnabled, useFeatures } from './modules/state';
/**
 * NotificationWindow — Desktop toast notification popup component with theme synchronization.
 *
 * CALLING SPEC:
 *   <NotificationWindow />
 *
 * TOOL CONTRACT / SIDE EFFECTS:
 *   - Fully synchronizes with active theme tokens (Navy Slate, Aurora Purple, Cyber Emerald, Warm Amber, Titanium Light).
 *   - Listens to 'notification://show' and 'notification://dismiss-current' Tauri events.
 *   - Calls Tauri invoke('notification_window_ready') on mount.
 *   - Calls Tauri invoke('reveal_main_window') when clicking "查看任务" / "打开应用".
 *   - Auto-dismisses with configurable countdown duration (default 10s, 3-30s, pauses on hover, supports manual close mode).
 *   - Plays a harmonious chime upon arrival.
 *   - When in standalone browser mode, provides interactive demo cards & theme switcher.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke, ensureWorkspaceContext } from './services/api';
import { getWorkspaceContext } from './utils/workspaceContext';
import { emit, emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  AlarmClock,
  ArrowRight,
  Bell,
  CheckCircle2,
  ChevronDown,
  Clock,
  Clock3,
  MessageSquare,
  Pause,
  Sparkles,
  X,
} from 'lucide-react';
import { useTheme } from './context/ThemeContext';
import { UiGlass } from './components/ui/UiGlass';
import { ThemeId, ThemePreference } from './types';
import { playNotificationSound } from './utils/notificationSound';
import {
  NotificationSettings,
  NOTIFICATION_SETTINGS_CHANGED_EVENT,
  getNotificationSettings,
} from './utils/notificationSettings';
import {
  NotificationKind,
  DesktopNotification,
  NotificationAppearance,
  getNotificationAppearance,
  parseNotificationContent,
  SnoozeOption,
  SNOOZE_OPTIONS,
  DEMO_NOTIFICATIONS,
} from './utils/notificationAppearance';

export type { NotificationKind, DesktopNotification, SnoozeOption };
export { getNotificationAppearance, parseNotificationContent, SNOOZE_OPTIONS, playNotificationSound };

const isTauriEnv = (): boolean =>
  typeof window !== 'undefined' &&
  Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);

const isTestReminder = (item: DesktopNotification) => item.kind === 'reminder' && item.id.startsWith('test:');

export function NotificationWindow() {
  const { locale } = useLocale();
  const enabledFeatures = useFeatures();
  const contentRef = useRef<HTMLDivElement>(null);
  const { currentTheme, setThemeId, allThemes } = useTheme();
  const [notificationSettings, setNotificationSettingsState] = useState<NotificationSettings>(() =>
    getNotificationSettings(),
  );
  const [notifications, setNotifications] = useState<DesktopNotification[]>(() =>
    isTauriEnv() ? [] : DEMO_NOTIFICATIONS,
  );
  const progressRef = useRef<HTMLDivElement>(null);
  const durationMs = Math.max(3, notificationSettings.durationSeconds) * 1000;
  const remainingMs = useRef(durationMs);
  const [secondsLeft, setSecondsLeft] = useState(notificationSettings.durationSeconds);
  useEffect(() => {
    if (!enabledFeatures.chat) setNotifications(items => items.filter(item => item.kind !== 'message' && item.feature !== 'chat'));
  }, [enabledFeatures.chat]);
  const [isPaused, setIsPaused] = useState(false);
  const [isSnoozeOpen, setIsSnoozeOpen] = useState(false);
  const snoozeRef = useRef<HTMLDivElement>(null);

  const countdownPaused = isPaused || isSnoozeOpen;

  // Synchronize notification settings changes across windows in real time
  useEffect(() => {
    const handleLocalChange = (e: Event) => {
      const customEvent = e as CustomEvent<NotificationSettings>;
      if (customEvent.detail) {
        setNotificationSettingsState(customEvent.detail);
      } else {
        setNotificationSettingsState(getNotificationSettings());
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key?.startsWith('lanmind_notification_')) {
        setNotificationSettingsState(getNotificationSettings());
      }
    };

    window.addEventListener(NOTIFICATION_SETTINGS_CHANGED_EVENT, handleLocalChange);
    window.addEventListener('storage', handleStorage);

    let unlistenTauri: (() => void) | undefined;
    if (isTauriEnv()) {
      void listen<NotificationSettings>('notification://settings-changed', (event) => {
        if (event.payload) {
          setNotificationSettingsState(event.payload);
        } else {
          setNotificationSettingsState(getNotificationSettings());
        }
      }).then((unlisten) => {
        unlistenTauri = unlisten;
      });
    }

    return () => {
      window.removeEventListener(NOTIFICATION_SETTINGS_CHANGED_EVENT, handleLocalChange);
      window.removeEventListener('storage', handleStorage);
      unlistenTauri?.();
    };
  }, []);

  // Click outside listener to dismiss snooze dropdown
  useEffect(() => {
    if (!isSnoozeOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (snoozeRef.current && !snoozeRef.current.contains(event.target as Node)) {
        setIsSnoozeOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, [isSnoozeOpen]);

  const current = notifications[0];
  const pluginNotice = current?.kind === 'plugin';
  const hasPluginActions = pluginNotice && Boolean(current.actions?.length);
  const [pluginReply, setPluginReply] = useState<{ id: string; pending: boolean; error?: string }>();
  const replyingRef = useRef<string | null>(null);
  const removeNotification = useCallback((id: string) => {
    setNotifications(items => items.filter(item => item.id !== id));
  }, []);

  const respondToPlugin = useCallback(async (id: string, actionId: string | null) => {
    if (replyingRef.current) return;
    replyingRef.current = id;
    setPluginReply({ id, pending: true });
    try {
      await invoke('respond_plugin_notification', { id, actionId });
      removeNotification(id);
      setPluginReply(undefined);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('PLUGIN_NOTIFICATION_STALE')) {
        removeNotification(id);
        setPluginReply(undefined);
      } else {
        setPluginReply({ id, pending: false, error: tr('common:notificationWindow.pluginActionFailed') });
      }
    } finally {
      replyingRef.current = null;
    }
  }, [removeNotification]);

  const hadNotifications = useRef(false);

  useEffect(() => {
    if (notifications.length > 0) {
      hadNotifications.current = true;
      return;
    }

    // Hiding a native window need not produce a DOM mouseleave. A subsequent
    // popup must not inherit the previous popup's paused countdown or menu.
    setIsPaused(false);
    setIsSnoozeOpen(false);
    if (hadNotifications.current && isTauriEnv()) {
      void getCurrentWindow().hide()
        .catch((error) => console.error('Failed to hide notification window', error));
    }
    hadNotifications.current = false;
  }, [notifications.length]);

  const dismiss = useCallback(() => {
    setIsSnoozeOpen(false);
    setNotifications((prev) => prev.slice(1));
  }, []);
  const dismissCurrent = useRef(dismiss);
  useEffect(() => {
    dismissCurrent.current = current?.kind === 'plugin'
      ? () => void respondToPlugin(current.id, null)
      : dismiss;
  }, [current, dismiss, respondToPlugin]);

  const handleSnooze = useCallback(
    async (minutes: number) => {
      if (!current) return;
      setIsSnoozeOpen(false);
      if (isTauriEnv()) {
        try {
          await emit('notification://snooze', {
            id: current.id,
            title: current.title,
            body: current.body,
            kind: current.kind,
            conversation: current.conversation,
            mentioned: current.mentioned,
            workspaceId: current.workspaceId,
            workspaceRevision: current.workspaceRevision,
            snoozeMinutes: minutes,
          });
        } catch (error) {
          console.warn('Failed to emit snooze event', error);
        }
      } else {
        const snoozedItem = { ...current };
        window.setTimeout(() => {
          setNotifications((prev) => [...prev, snoozedItem]);
        }, minutes * 60 * 1000);
      }
      dismiss();
    },
    [current, dismiss],
  );

  const handleOpenMain = useCallback(async () => {
    try {
      if (isTauriEnv()) {
        await invoke('reveal_main_window');
        if (current?.conversation) {
          await emitTo('main', 'chat://open_conversation', {
            ...current.conversation,
            workspaceId: current.workspaceId,
            workspaceRevision: current.workspaceRevision,
          });
        }
      } else {
        window.alert(tr("common:notificationWindow.requestedMainWindowFocus"));
      }
    } catch (error) {
      console.warn('Failed to reveal main window', error);
    }
    if (current) removeNotification(current.id);
  }, [current, removeNotification]);

  const seenNotificationIds = useRef<Set<string>>(new Set());

  const handleNotification = useCallback(async (payload: DesktopNotification) => {
    if (!payload || !payload.id) return;
    if (payload.expiresAt !== undefined && payload.expiresAt <= Date.now()) return;
    if (!featureEnabled('chat') && (payload.kind === 'message' || payload.feature === 'chat')) return;
    let scope = getWorkspaceContext();
    if (isTauriEnv() && !scope) {
      try {
        scope = await ensureWorkspaceContext();
      } catch {
        // ignore
      }
    }
    if (isTauriEnv() && scope && payload.workspaceId && (payload.workspaceId !== scope.workspaceId || (typeof payload.workspaceRevision === 'number' && payload.workspaceRevision !== scope.revision))) {
      return;
    }
    if (seenNotificationIds.current.has(payload.id)) return;
    seenNotificationIds.current.add(payload.id);
    if (seenNotificationIds.current.size > 200) {
      const arr = Array.from(seenNotificationIds.current);
      seenNotificationIds.current = new Set(arr.slice(-100));
    }

    const requestedTheme = payload.themePreference || payload.themeId;
    if (requestedTheme) {
      setThemeId(requestedTheme);
    }
    const testReminder = isTestReminder(payload);
    if (testReminder || payload.kind === 'plugin') setIsSnoozeOpen(false);
    setNotifications((prev) => {
      if (prev.some((n) => n.id === payload.id)) return prev;
      if (testReminder) return [payload, ...prev.filter((item) => !isTestReminder(item)).slice(0, 49)];
      if (payload.kind === 'plugin' && payload.actions?.length) return [payload, ...prev.slice(0, 49)];
      if (prev.length === 50 && isTestReminder(prev[0])) return [prev[0], ...prev.slice(2), payload];
      return [...prev, payload].slice(-50);
    });
    try {
      playNotificationSound();
    } catch (err) {
      console.warn('Failed to play notification sound', err);
    }
  }, [setThemeId]);

  // Tauri events listener
  useEffect(() => {
    if (!isTauriEnv()) return;

    let disposed = false;
    const appWindow = getCurrentWindow();
    let unlistenWindowShow: (() => void) | undefined;
    let unlistenShow: (() => void) | undefined;
    let unlistenDismiss: (() => void) | undefined;
    let unlistenDismissById: (() => void) | undefined;

    const setupListeners = async () => {
      try {
        await ensureWorkspaceContext();
      } catch {
        // ignore
      }
      // Register both scopes before notifying Rust that the window is ready.
      // This closes the startup race where queued reminders were emitted while
      // the hidden WebView was still installing its event listener.
      const [disposeWindowShow, disposeShow, disposeDismiss, disposeDismissById] = await Promise.all([
        appWindow.listen<DesktopNotification>('notification://show', (event) => {
          if (!disposed) handleNotification(event.payload);
        }),
        listen<DesktopNotification>('notification://show', (event) => {
          if (!disposed) handleNotification(event.payload);
        }),
        listen('notification://dismiss-current', () => dismissCurrent.current()),
        appWindow.listen<string>('notification://dismiss-by-id', ({ payload }) => {
          seenNotificationIds.current.add(payload);
          removeNotification(payload);
        }),
      ]);
      if (disposed) {
        disposeWindowShow();
        disposeShow();
        disposeDismiss();
        disposeDismissById();
        return;
      }
      unlistenWindowShow = disposeWindowShow;
      unlistenShow = disposeShow;
      unlistenDismiss = disposeDismiss;
      unlistenDismissById = disposeDismissById;

      try {
        await invoke('notification_window_ready');
      } catch (error) {
        console.warn('Failed to notify notification window ready', error);
      }

      // Proactively pull any pending notifications (closes race during startup/sleep)
      try {
        const pending = await invoke<DesktopNotification[]>('get_pending_notifications');
        if (Array.isArray(pending) && !disposed) {
          pending.forEach((item) => handleNotification(item));
        }
      } catch (error) {
        console.warn('Failed to get pending notifications', error);
      }
    };

    void setupListeners().catch((error) =>
      console.error('Failed to initialize notification window', error),
    );

    return () => {
      disposed = true;
      unlistenWindowShow?.();
      unlistenShow?.();
      unlistenDismiss?.();
      unlistenDismissById?.();
    };
  }, [handleNotification, removeNotification]);

  // Periodic fallback check when in desktop environment to ensure zero event loss
  useEffect(() => {
    if (!isTauriEnv()) return;
    let disposed = false;
    let timerId: number | undefined;
    const poll = async () => {
      if (disposed) return;
      try {
        const pending = await invoke<DesktopNotification[]>('get_pending_notifications');
        if (!disposed && Array.isArray(pending) && pending.length > 0) {
          pending.forEach((item) => handleNotification(item));
        }
      } catch {
        // silent fallback
      }
      if (!disposed) {
        const delay = document.visibilityState === 'visible' ? 1500 : 5000;
        timerId = window.setTimeout(() => void poll(), delay);
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (timerId !== undefined) window.clearTimeout(timerId);
        void poll();
      }
    };
    timerId = window.setTimeout(() => void poll(), document.visibilityState === 'visible' ? 1500 : 5000);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      disposed = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [handleNotification]);

  // Receiving content and revealing the native window are separate operations.
  // In particular, polling can recover an event after the window was hidden.
  useEffect(() => {
    if (!current || !isTauriEnv()) return;
    void invoke('reveal_notification_window')
      .catch((error) => console.error('Failed to reveal notification window', error));
  }, [current?.id, notifications.length]);

  // Auto-dismiss countdown timer
  useEffect(() => {
    if (!current?.expiresAt) return;
    const timer = window.setTimeout(() => removeNotification(current.id), Math.max(0, current.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [current?.id, current?.expiresAt, removeNotification]);

  useEffect(() => {
    remainingMs.current = durationMs;
    if (progressRef.current) progressRef.current.style.transform = 'scaleX(1)';
    setSecondsLeft(Math.ceil(durationMs / 1000));
  }, [current?.id, hasPluginActions, notificationSettings.autoDismiss, durationMs]);

  // Only the seconds label needs React updates. The bar can run on the compositor.
  useEffect(() => {
    if (!current || hasPluginActions || !notificationSettings.autoDismiss || countdownPaused) return;
    const deadline = performance.now() + remainingMs.current;
    const bar = progressRef.current;
    const scale = (ms: number) => `scaleX(${ms / durationMs})`;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const animation = reduceMotion ? undefined : bar?.animate?.(
      [{ transform: scale(remainingMs.current) }, { transform: scale(0) }],
      { duration: remainingMs.current, easing: 'linear', fill: 'forwards' },
    );
    let timer: number;
    const tick = () => {
      const left = Math.max(0, deadline - performance.now());
      if (left === 0) {
        dismissCurrent.current();
        return;
      }
      const seconds = Math.ceil(left / 1000);
      setSecondsLeft(seconds);
      if (bar && !animation) bar.style.transform = scale(left);
      timer = window.setTimeout(tick, Math.ceil(left - (seconds - 1) * 1000));
    };
    tick();
    return () => {
      clearTimeout(timer);
      remainingMs.current = Math.max(0, deadline - performance.now());
      animation?.cancel();
      if (bar) bar.style.transform = scale(remainingMs.current);
    };
  }, [current?.id, hasPluginActions, notificationSettings.autoDismiss, countdownPaused, durationMs]);

  useEffect(() => {
    const content = contentRef.current;
    if (!content || !isTauriEnv()) return;
    let lastHeight = 0;
    const measure = () => {
      const snoozeHeight = isSnoozeOpen ? 236 : 0;
      const height = Math.max(210, Math.ceil(Math.max(content.scrollHeight, snoozeHeight)) + 12);
      if (height !== lastHeight) { lastHeight = height; void ApiService.resizeNotificationWindow(height).catch(() => {}); }
    };
    const observer = new ResizeObserver(measure);
    observer.observe(content); measure();
    return () => observer.disconnect();
  }, [current?.id, notifications.length, locale, isSnoozeOpen]);

  if (!current) {
    return (
      <div
        className="flex h-screen w-screen items-center justify-center bg-transparent p-2 text-xs"
        style={{ color: 'var(--text-sub)' }}
      >
        {!isTauriEnv() && (
          <button
            type="button"
            onClick={() => setNotifications(DEMO_NOTIFICATIONS)}
            className="theme-btn-secondary px-3 py-1.5 text-xs rounded-lg"
          >
            {tr("common:notificationWindow.reloadDemoNotification")}</button>
        )}
      </div>
    );
  }

  const appearance = getNotificationAppearance(current.kind);
  const { Icon } = appearance;
  const { headline, dueMeta, detail } = parseNotificationContent(current);

  const createdAt = new Date(current.createdAt);
  const timeStr = Number.isNaN(createdAt.getTime())
    ? tr("common:notificationWindow.justNow")
    : createdAt.toLocaleTimeString(currentLocale(), { hour: '2-digit', minute: '2-digit' });

  return (
    <main
      className="relative flex h-screen w-screen select-none flex-col overflow-hidden p-1.5 bg-transparent"
      onPointerMove={isPaused ? undefined : event => {
        // Revealing a new notification beneath a stationary cursor can synthesize an enter.
        if (event.pointerType === 'mouse') setIsPaused(true);
      }}
      onPointerLeave={() => setIsPaused(false)}
      data-tauri-drag-region
    >
      {/* Outer border & subtle glow wrapper (strictly contains radial lighting & avoids clipping artifacts) */}
      <UiGlass
        variant="regular"
        ref={contentRef}
        className="notification-content notification-card relative flex min-h-[198px] w-full flex-col justify-between rounded-2xl border border-edge bg-surface text-main p-3.5 transition-all duration-300"
        style={{
          '--notification-shadow-glow': appearance.shadowGlow,
          boxShadow: `var(--panel-shadow), 0 0 16px -2px ${appearance.shadowGlow}`,
        } as React.CSSProperties}
      >
        {/* Decorative radial lighting safely contained inside the card */}
        <div
          className="pointer-events-none absolute inset-0 opacity-70 transition-all duration-500 rounded-2xl"
          style={{
            background: appearance.radialGradient,
          }}
        />

        {/* Top Header Row */}
        <div className="relative z-30 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {/* Type badge with glowing indicator */}
            <div
              className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium tracking-wide ${appearance.badgeClass}`}
            >
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full motion-safe:animate-ping rounded-full bg-current opacity-75" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-current" />
              </span>
              <span>{current.mentioned ? tr('common:notificationWindow.chatMention') : appearance.badgeLabel}</span>
            </div>

            {/* Time badge */}
            <span className="text-[11px]" style={{ color: 'var(--text-sub)' }}>{timeStr}</span>

            {/* Stack count indicator */}
            {notifications.length > 1 && (
              <span
                className="flex items-center gap-1 rounded-full px-2 py-0.2 text-[10px] font-medium"
                style={{
                  backgroundColor: 'var(--bg-hover)',
                  color: 'var(--text-main)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <Sparkles className="h-3 w-3" style={{ color: 'var(--accent)' }} />
                <span>{tr("common:notificationWindow.more", { value0: notifications.length - 1 })}</span>
              </span>
            )}
          </div>

          {/* Right Header: Snooze Dropdown + Close Button */}
          <div className="flex items-center gap-1.5">
            {/* Snooze Dropdown */}
            {!pluginNotice && <div ref={snoozeRef} className="relative z-40">
              <button
                type="button"
                onClick={() => setIsSnoozeOpen((prev) => !prev)}
                className={`notification-snooze-trigger flex items-center gap-1 rounded-lg border border-subtle px-2 py-0.5 text-[11px] font-medium transition-all ${
                  isSnoozeOpen ? 'bg-hover text-main' : 'bg-card/85 text-sub'
                }`}
                title={tr("common:notificationWindow.chooseSnoozeDuration")}
                aria-expanded={isSnoozeOpen}
              >
                <Clock className="h-3 w-3" />
                <span>{tr("common:notificationWindow.snooze")}</span>
                <ChevronDown className={`h-3 w-3 transition-transform duration-150 ${isSnoozeOpen ? 'rotate-180' : ''}`} />
              </button>

              {isSnoozeOpen && (
                <UiGlass
                  variant="regular"
                  className="notification-snooze-menu absolute right-0 top-full z-50 mt-1 min-w-[116px] overflow-hidden rounded-xl border border-edge bg-surface p-1 shadow-popover animate-in fade-in zoom-in-95 duration-100"
                >
                  {SNOOZE_OPTIONS.map((opt) => (
                    <button
                      key={opt.minutes}
                      type="button"
                      onClick={() => void handleSnooze(opt.minutes)}
                      className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs font-medium transition-colors hover:bg-hover"
                      style={{ color: 'var(--text-main)' }}
                    >
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </UiGlass>
              )}
            </div>}

            {/* Close button */}
            <button
              type="button"
              onClick={() => dismissCurrent.current()}
              disabled={pluginNotice && pluginReply?.pending}
              className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-hover"
              style={{ color: 'var(--text-sub)' }}
              title={tr("common:notificationWindow.dismissNotification")}
              aria-label={tr("common:notificationWindow.dismissNotification")}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Content Body Area: Compact framed task card */}
        <UiGlass
          variant="clear"
          className="notification-inner-card relative z-10 my-auto flex items-center gap-3 rounded-xl border border-subtle/80 bg-card/70 px-3 py-2.5 shadow-soft transition-all"
        >
          {/* Main icon with ringing micro-animation */}
          <div
            className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${appearance.iconBg}`}
          >
            {current.kind === 'reminder' && (
              <span className="pointer-events-none absolute -inset-0.5 rounded-xl border border-amber-500/30 motion-safe:animate-ping opacity-25" />
            )}
            <Icon
              className={`h-5 w-5 ${appearance.iconClass} ${
                current.kind === 'reminder' ? 'animate-alarm-ring' : ''
              }`}
            />
          </div>

          <div className="min-w-0 flex-1" aria-live={pluginNotice ? 'polite' : undefined} aria-atomic={pluginNotice || undefined}>
            {pluginNotice && current.source && (
              <p className="mb-1 truncate text-[11px] text-sub" title={current.source}>
                {current.sender ? `${current.source} · ${current.sender}` : current.source}
              </p>
            )}
            {/* Primary Headline / Task Title */}
            <h1
              className="line-clamp-2 text-[13px] font-semibold leading-snug"
              style={{ color: 'var(--text-main)' }}
              title={headline}
            >
              {headline}
            </h1>

            {/* Due date pill or detail line */}
            <div className="mt-1 flex flex-wrap items-center gap-2">
              {dueMeta && (
                <div
                  className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: 'var(--accent-subtle)',
                    borderColor: 'color-mix(in srgb, var(--accent) 30%, transparent)',
                    color: 'var(--accent)',
                  }}
                >
                  <Clock3 className="h-3 w-3" />
                  <span>{tr("common:notificationWindow.due", { value0: dueMeta })}</span>
                </div>
              )}

              {detail && (
                <p
                  className={pluginNotice ? 'whitespace-pre-wrap break-words text-xs' : 'line-clamp-1 text-xs'}
                  style={{ color: 'var(--text-sub)' }}
                  title={detail}
                >
                  {detail}
                </p>
              )}
            </div>
          </div>
        </UiGlass>

        {/* Bottom Section: Action Bar & Integrated Progress Bar */}
        <div className="relative z-10 flex flex-col pt-0.5">
          {/* Footer Actions Row */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
            {/* Left: Pause / Countdown status */}
            <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-sub)' }}>
              {pluginReply?.id === current.id && pluginReply.error ? (
                <span role="status">{pluginReply.error}</span>
              ) : hasPluginActions ? (
                <span role="status">{pluginReply?.pending
                  ? tr('common:notificationWindow.pluginActionPending')
                  : tr('common:notificationWindow.pluginActionsAvailable')}</span>
              ) : !notificationSettings.autoDismiss ? (
                <span className="flex items-center gap-1 opacity-85 font-medium" title={tr("common:notificationWindow.manualDismissalIsEnabled")}>
                  <Clock className="h-3.5 w-3.5 opacity-70" />
                  <span>{tr("common:notificationWindow.waitingForDismissal")}</span>
                </span>
              ) : isPaused || isSnoozeOpen ? (
                <span className="flex items-center gap-1 font-medium" style={{ color: 'var(--accent)' }}>
                  <Pause className="h-3.5 w-3.5" />
                  <span>{isSnoozeOpen ? tr("common:notificationWindow.chooseSnoozeDuration2") : tr("common:notificationWindow.pausedWhileHovering")}</span>
                </span>
              ) : (
                <span className="flex items-center gap-1 font-medium">
                  <Clock className="h-3 w-3 opacity-60" />
                  <span>{tr("common:notificationWindow.closesInS", { value0: secondsLeft })}</span>
                </span>
              )}
            </div>

            {/* Right: Actions */}
            <div className="flex shrink-0 items-center gap-2">
              {pluginNotice ? (hasPluginActions ? current.actions?.map((action, index) => (
                <UiGlassButton
                  key={action.id}
                  type="button"
                  onClick={() => void respondToPlugin(current.id, action.id)}
                  disabled={pluginReply?.pending}
                  className={index === (current.actions?.length ?? 0) - 1
                    ? 'theme-btn-primary rounded-lg px-3 py-1.5 text-xs font-semibold shadow-soft'
                    : 'ui-cancel-button rounded-lg px-3 py-1.5 text-xs font-medium'}
                >
                  {action.label}
                </UiGlassButton>
              )) : (
                <button type="button" className="ui-cancel-button rounded-lg px-3 py-1.5 text-xs"
                  onClick={() => dismissCurrent.current()} disabled={pluginReply?.pending}>
                  {tr("common:notificationWindow.dismiss")}
                </button>
              )) : <>
              <button
                type="button"
                onClick={dismiss}
                className="ui-cancel-button px-3 py-1.5 text-xs rounded-lg font-medium"
              >
                {tr("common:notificationWindow.dismiss")}</button>
              <UiGlassButton
                type="button"
                onClick={handleOpenMain}
                className="theme-btn-primary flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold shadow-soft"
              >
                <span>{tr(current.kind === 'message' ? 'common:notificationWindow.viewMessage' : 'common:notificationWindow.viewTask')}</span>
                <ArrowRight className="h-3 w-3" />
              </UiGlassButton>
              </>}
            </div>
          </div>

          {/* Elegant Countdown Progress Bar */}
          {!hasPluginActions && notificationSettings.autoDismiss && (
            <div className="mt-2.5 w-full">
              <div
                className="relative h-[3.5px] w-full overflow-hidden rounded-full"
                style={{ backgroundColor: 'color-mix(in srgb, var(--border-subtle) 75%, transparent)' }}
              >
                <div
                  ref={progressRef}
                  className="h-full origin-left rounded-full"
                  style={{
                    background: appearance.progressGradient,
                    boxShadow: isPaused
                      ? `0 0 8px ${appearance.borderGlow}`
                      : `0 0 6px ${appearance.shadowGlow}`,
                  }}
                />
              </div>
            </div>
          )}
        </div>
      </UiGlass>

      {/* Standalone browser mode: Mini theme test dock */}
      {!isTauriEnv() && (
        <div className="mt-2 flex items-center justify-center gap-1 text-[10px]">
          <span className="text-sub mr-1">{tr("common:notificationWindow.testTheme")}</span>
          {allThemes.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={currentTheme.id === t.id}
              onClick={() => setThemeId(t.id)}
              className={`glass-choice px-1.5 py-0.5 rounded border transition-all ${
                currentTheme.id === t.id
                  ? 'border-blue-400 bg-blue-500/20 text-info font-bold'
                  : 'border-subtle bg-card text-sub hover:text-main'
              }`}
            >
              {t.name}
            </button>
          ))}
        </div>
      )}
    </main>
  );
}
