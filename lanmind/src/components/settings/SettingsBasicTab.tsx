/**
 * SettingsBasicTab — General, Notifications, and Desktop Calendar preferences tab.
 *
 * CALLING SPEC:
 *   <SettingsBasicTab ... />
 */

import React from 'react';
import {
  AlertCircle,
  Bell,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  ListFilter,
  Loader2,
  Monitor,
  Power,
  Settings,
  Sparkles,
  Timer,
  Volume2,
} from 'lucide-react';
import { tr } from '../../i18n';
import { localizeMessage } from '../../i18n/messages';
import type { WeekStartDay } from '../../types';
import { DESKTOP_CALENDAR_MAX_OPACITY, DESKTOP_CALENDAR_MIN_OPACITY } from '../../utils/desktopCalendar';
import {
  DEFAULT_NOTIFICATION_DURATION_SECONDS,
  MAX_NOTIFICATION_DURATION_SECONDS,
  MIN_NOTIFICATION_DURATION_SECONDS,
} from '../../utils/notificationSettings';
import type { NotificationSoundTone } from '../../utils/notificationSound';
import { AppLockSettings } from '../AppLockSettings';
import { LanguageSelect } from '../LanguageSelect';
import { ThemeSelect, type ThemeSelectOption } from '../ThemeSelect';
import { WindowCloseSettings } from '../WindowCloseSettings';

const NOTIFICATION_TONE_OPTIONS: ThemeSelectOption[] = [
  { value: 'chime', get label() { return tr('settings:settingsModal.chimeDefault'); }, tone: 'amber' },
  { value: 'gentle', get label() { return tr('settings:settingsModal.gentle'); }, tone: 'emerald' },
  { value: 'classic', get label() { return tr('settings:settingsModal.classicBell'); }, tone: 'blue' },
  { value: 'cyber', get label() { return tr('settings:settingsModal.digital'); }, tone: 'rose' },
];

interface SettingsBasicTabProps {
  desktopAvailable: boolean;
  autostartEnabled: boolean;
  autostartLoading: boolean;
  autostartError: string;
  onToggleAutostart: () => void;
  showSidebarTaskCounts: boolean;
  onToggleSidebarTaskCounts: () => void;
  showLunarCalendar: boolean;
  onToggleLunarCalendar: () => void;
  weekStartDay: WeekStartDay;
  onSelectWeekStartDay: (value: WeekStartDay) => void;
  restDays: number[];
  onToggleRestDay: (day: number) => void;
  notificationSoundSettings: { enabled: boolean; tone: NotificationSoundTone };
  onToggleNotificationSound: () => void;
  onSelectNotificationTone: (tone: NotificationSoundTone) => void;
  isPlayingPreview: boolean;
  onPreviewTone: (tone: NotificationSoundTone) => void;
  notificationDurationSettings: { autoDismiss: boolean; durationSeconds: number };
  onToggleAutoDismiss: () => void;
  onDurationSecondsChange: (seconds: number) => void;
  testingNotification: boolean;
  testNotificationResult: string | null;
  testNotificationFailed: boolean;
  onSendTestNotification: () => void;
  showCompletedDesktopTasks: boolean;
  onToggleShowCompletedDesktopTasks: () => void;
  desktopCalOpacity: number;
  onDesktopCalOpacityChange: (val: number) => void;
}

export const SettingsBasicTab: React.FC<SettingsBasicTabProps> = ({
  desktopAvailable,
  autostartEnabled,
  autostartLoading,
  autostartError,
  onToggleAutostart,
  showSidebarTaskCounts,
  onToggleSidebarTaskCounts,
  showLunarCalendar,
  onToggleLunarCalendar,
  weekStartDay,
  onSelectWeekStartDay,
  restDays,
  onToggleRestDay,
  notificationSoundSettings,
  onToggleNotificationSound,
  onSelectNotificationTone,
  isPlayingPreview,
  onPreviewTone,
  notificationDurationSettings,
  onToggleAutoDismiss,
  onDurationSecondsChange,
  testingNotification,
  testNotificationResult,
  testNotificationFailed,
  onSendTestNotification,
  showCompletedDesktopTasks,
  onToggleShowCompletedDesktopTasks,
  desktopCalOpacity,
  onDesktopCalOpacityChange,
}) => (
  <div className="space-y-6 animate-in fade-in duration-200">
    <div>
      <h3 className="flex items-center gap-2 text-sm font-bold text-main">
        <Settings className="h-4 w-4 text-info" /> {tr('settings:settingsModal.general')}
      </h3>
      <p className="mt-1 text-xs text-sub">
        {tr('settings:settingsModal.manageStartupWindowBehaviorAndTaskData')}
      </p>
    </div>

    <section aria-labelledby="general-settings-heading" className="general-settings space-y-3">
      <div>
        <h4 id="general-settings-heading" className="flex items-center gap-2 text-xs font-bold text-main">
          <Power className="h-3.5 w-3.5 text-success" /> {tr('settings:settingsModal.general2')}
        </h4>
      </div>

      <div className="settings-language-row flex items-center justify-between gap-5 rounded-xl border border-edge bg-canvas/60 p-4">
        <div className="min-w-0">
          <div className="text-xs font-bold text-main">{tr('settings:language.label')}</div>
          <p className="mt-1 text-meta leading-5 text-sub">{tr('settings:language.description')}</p>
        </div>
        <LanguageSelect />
      </div>

      <div className="flex items-center justify-between gap-5 rounded-xl border border-edge bg-canvas/60 p-4">
        <div className="min-w-0">
          <div className="text-xs font-bold text-main">{tr('settings:settingsModal.launchAtStartup')}</div>
          <p className="mt-1 text-meta leading-5 text-sub">
            {tr('settings:settingsModal.startLanmindInTheTrayWhenYou')}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={autostartEnabled}
          aria-label={tr('settings:settingsModal.launchAtStartup')}
          disabled={!desktopAvailable || autostartLoading}
          onClick={onToggleAutostart}
          className="ui-switch"
          data-state={autostartEnabled ? 'checked' : 'unchecked'}
        >
          <span className="ui-switch-thumb">
            {autostartLoading && <Loader2 className="h-3 w-3 motion-safe:animate-spin text-quiet" />}
          </span>
        </button>
      </div>
      {!desktopAvailable && (
        <p className="text-meta text-quiet">{tr('settings:settingsModal.startupIsOnlyAvailableInTheDesktop')}</p>
      )}
      {autostartError && (
        <div className="flex items-start gap-2 rounded-xl border border-danger/40 bg-danger/10 p-2.5 text-xs text-danger">
          <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
          <span>{localizeMessage(autostartError)}</span>
        </div>
      )}

      <WindowCloseSettings available={desktopAvailable} />

      <div className="flex items-center justify-between gap-5 rounded-xl border border-edge bg-canvas/60 p-4">
        <div className="min-w-0">
          <div className="text-xs font-bold text-main flex items-center gap-1.5">
            <ListFilter className="h-3.5 w-3.5 text-info" />
            {tr('settings:settingsModal.showUnfinishedTaskCounts')}
          </div>
          <p className="mt-1 text-meta leading-5 text-sub">
            {tr('settings:settingsModal.showCountsBesideTaskViewsAndProjects')}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={showSidebarTaskCounts}
          aria-label={tr('settings:settingsModal.showUnfinishedTaskCounts')}
          onClick={onToggleSidebarTaskCounts}
          className="ui-switch"
          data-state={showSidebarTaskCounts ? 'checked' : 'unchecked'}
        >
          <span className="ui-switch-thumb" />
        </button>
      </div>

      <div className="flex items-center justify-between gap-5 rounded-xl border border-edge bg-canvas/60 p-4">
        <div className="min-w-0">
          <div className="text-xs font-bold text-main flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 text-success" />
            {tr('settings:settingsModal.showLunarDatesAndSolarTerms')}
          </div>
          <p className="mt-1 text-meta leading-5 text-sub">
            {tr('settings:settingsModal.showLunarDatesSolarTermsAndTraditional')}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={showLunarCalendar}
          aria-label={tr('settings:settingsModal.showLunarDatesAndSolarTerms')}
          onClick={onToggleLunarCalendar}
          className="ui-switch"
          data-state={showLunarCalendar ? 'checked' : 'unchecked'}
        >
          <span className="ui-switch-thumb" />
        </button>
      </div>

      <div className="flex items-center justify-between gap-5 rounded-xl border border-edge bg-canvas/60 p-4">
        <div className="min-w-0">
          <div className="text-xs font-bold text-main flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 text-info" />
            {tr('settings:settingsModal.firstDayOfWeek')}
          </div>
          <p className="mt-1 text-meta leading-5 text-sub">
            {tr('settings:settingsModal.applyToCalendarsAndDatePickers')}
          </p>
        </div>
        <div className="flex items-center rounded-lg border border-edge bg-surface p-1">
          <button
            type="button"
            onClick={() => onSelectWeekStartDay('monday')}
            className={`px-3 py-1 text-xs font-semibold rounded-md transition-all ${
              weekStartDay === 'monday' ? 'bg-accent text-on-accent shadow-soft' : 'text-sub hover:text-main'
            }`}
          >
            {tr('settings:settingsModal.mondayRecommended')}
          </button>
          <button
            type="button"
            onClick={() => onSelectWeekStartDay('sunday')}
            className={`px-3 py-1 text-xs font-semibold rounded-md transition-all ${
              weekStartDay === 'sunday' ? 'bg-accent text-on-accent shadow-soft' : 'text-sub hover:text-main'
            }`}
          >
            {tr('settings:settingsModal.sunday')}
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-edge bg-canvas/60 p-4">
        <div className="mb-3">
          <div className="text-xs font-bold text-main">{tr('settings:settingsModal.restDays')}</div>
          <p className="mt-1 text-meta leading-5 text-sub">
            {tr('settings:settingsModal.markRestDaysInCalendarsTimelinesAnd')}
          </p>
        </div>
        <div className="grid grid-cols-7 gap-1.5">
          {[
            [tr('settings:settingsModal.mon'), 1],
            [tr('settings:settingsModal.tue'), 2],
            [tr('settings:settingsModal.wed'), 3],
            [tr('settings:settingsModal.thu'), 4],
            [tr('settings:settingsModal.fri'), 5],
            [tr('settings:settingsModal.sat'), 6],
            [tr('settings:settingsModal.sun'), 7],
          ].map(([label, value]) => {
            const day = value as number;
            const selected = restDays.includes(day);
            return (
              <button
                key={day}
                type="button"
                aria-pressed={selected}
                onClick={() => onToggleRestDay(day)}
                className={`rounded-md border py-2 text-meta font-semibold transition-colors ${
                  selected
                    ? 'border-warning/50 bg-warning/10 text-warning'
                    : 'border-subtle bg-surface text-sub hover:bg-hover hover:text-main'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <AppLockSettings />
    </section>

    <section aria-labelledby="notification-sound-settings-heading" className="space-y-3">
      <div>
        <h4 id="notification-sound-settings-heading" className="flex items-center gap-2 text-xs font-bold text-main">
          <Bell className="h-3.5 w-3.5 text-warning" /> {tr('settings:settingsModal.notificationsAndSound')}
        </h4>
      </div>

      <div className="flex items-center justify-between gap-5 rounded-xl border border-edge bg-canvas/60 p-4">
        <div className="min-w-0">
          <div className="text-xs font-bold text-main flex items-center gap-1.5">
            <Volume2 className="h-3.5 w-3.5 text-warning" />
            {tr('settings:settingsModal.enableNotificationSound')}
          </div>
          <p className="mt-1 text-meta leading-5 text-sub">
            {tr('settings:settingsModal.playASoundForTaskRemindersAnd')}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={notificationSoundSettings.enabled}
          aria-label={tr('settings:settingsModal.enableNotificationSound')}
          onClick={onToggleNotificationSound}
          className="ui-switch"
          data-state={notificationSoundSettings.enabled ? 'checked' : 'unchecked'}
        >
          <span className="ui-switch-thumb" />
        </button>
      </div>

      <div className="flex items-center justify-between gap-5 rounded-xl border border-edge bg-canvas/60 p-4">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold text-main">{tr('settings:settingsModal.notificationSound')}</div>
          <p className="mt-1 text-meta leading-5 text-sub">
            {tr('settings:settingsModal.chooseAndPreviewANotificationSound')}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <ThemeSelect
            ariaLabel={tr('settings:settingsModal.chooseNotificationSound')}
            value={notificationSoundSettings.tone}
            options={NOTIFICATION_TONE_OPTIONS}
            onChange={(val) => onSelectNotificationTone(val as NotificationSoundTone)}
            disabled={!notificationSoundSettings.enabled}
            width="168px"
          />
          <button
            type="button"
            onClick={() => onPreviewTone(notificationSoundSettings.tone)}
            disabled={!notificationSoundSettings.enabled}
            className={`theme-btn-secondary relative flex h-8 w-8 items-center justify-center rounded-lg transition-all ${
              isPlayingPreview ? 'border-warning/70 text-warning bg-warning/10 shadow-soft' : ''
            }`}
            title={tr('settings:settingsModal.previewSound')}
            aria-label={tr('settings:settingsModal.previewSound')}
          >
            {isPlayingPreview && (
              <svg className="absolute inset-0 h-full w-full pointer-events-none animate-audio-arc text-warning" viewBox="0 0 32 32" fill="none">
                <circle cx="16" cy="16" r="13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="26 56" />
              </svg>
            )}
            <Volume2 className={`h-4 w-4 transition-transform duration-200 ${isPlayingPreview ? 'text-warning scale-105' : 'text-sub'}`} />
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between gap-5 rounded-xl border border-edge bg-canvas/60 p-4">
        <div className="min-w-0">
          <div className="text-xs font-bold text-main flex items-center gap-1.5">
            <Timer className="h-3.5 w-3.5 text-warning" />
            {tr('settings:settingsModal.automaticallyCloseNotifications')}
          </div>
          <p className="mt-1 text-meta leading-5 text-sub">
            {tr('settings:settingsModal.closeNotificationsWhenTheTimerEndsOtherwise')}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={notificationDurationSettings.autoDismiss}
          aria-label={tr('settings:settingsModal.automaticallyCloseNotifications')}
          onClick={onToggleAutoDismiss}
          className="ui-switch"
          data-state={notificationDurationSettings.autoDismiss ? 'checked' : 'unchecked'}
        >
          <span className="ui-switch-thumb" />
        </button>
      </div>

      <div
        className={`rounded-xl border border-edge bg-canvas/60 p-4 space-y-3 transition-opacity ${
          notificationDurationSettings.autoDismiss ? 'opacity-100' : 'opacity-60'
        }`}
      >
        <div className="flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-main flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-warning" />
              {tr('settings:settingsModal.autoCloseDuration')}
            </span>
            <span className="mt-0.5 block text-meta text-sub">
              {notificationDurationSettings.autoDismiss
                ? tr('settings:settingsModal.showFor330SecondsHoverTo')
                : tr('settings:settingsModal.notificationsStayOpenUntilYouCloseThem')}
            </span>
          </div>
          <span className="font-mono text-xs font-bold text-warning">
            {notificationDurationSettings.autoDismiss
              ? tr('settings:settingsModal.seconds', { value0: notificationDurationSettings.durationSeconds })
              : tr('settings:settingsModal.keepOpen')}
          </span>
        </div>

        <div className="relative pt-1">
          <input
            type="range"
            min={MIN_NOTIFICATION_DURATION_SECONDS}
            max={MAX_NOTIFICATION_DURATION_SECONDS}
            step="1"
            disabled={!notificationDurationSettings.autoDismiss}
            value={notificationDurationSettings.durationSeconds}
            onChange={(e) => onDurationSecondsChange(Number(e.target.value))}
            className="w-full h-1.5 bg-card rounded-lg appearance-none cursor-pointer accent-[var(--warning)] disabled:cursor-not-allowed disabled:opacity-40"
          />
          <div className="relative mt-1 h-4 text-caption text-quiet font-mono select-none">
            <span className="absolute left-0">{tr('settings:settingsModal.3s')}</span>
            <span
              className="absolute -translate-x-1/2 text-center"
              style={{
                left: `${
                  ((DEFAULT_NOTIFICATION_DURATION_SECONDS - MIN_NOTIFICATION_DURATION_SECONDS) /
                    (MAX_NOTIFICATION_DURATION_SECONDS - MIN_NOTIFICATION_DURATION_SECONDS)) *
                  100
                }%`,
              }}
            >
              {tr('settings:settingsModal.10s')}
              <span className="text-[9px] opacity-75">{tr('settings:settingsModal.default')}</span>
            </span>
            <span
              className="absolute -translate-x-1/2 text-center"
              style={{
                left: `${
                  ((20 - MIN_NOTIFICATION_DURATION_SECONDS) /
                    (MAX_NOTIFICATION_DURATION_SECONDS - MIN_NOTIFICATION_DURATION_SECONDS)) *
                  100
                }%`,
              }}
            >
              {tr('settings:settingsModal.20s')}
            </span>
            <span className="absolute right-0 text-right">{tr('settings:settingsModal.30s')}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-caption text-sub mr-1">{tr('settings:settingsModal.quickOptions')}</span>
          {[3, 5, 10, 15, 20, 30].map((sec) => {
            const isSelected =
              notificationDurationSettings.autoDismiss && notificationDurationSettings.durationSeconds === sec;
            const isDefault = sec === DEFAULT_NOTIFICATION_DURATION_SECONDS;
            return (
              <button
                key={sec}
                type="button"
                disabled={!notificationDurationSettings.autoDismiss}
                onClick={() => onDurationSecondsChange(sec)}
                className={`px-2 py-0.5 rounded text-meta font-mono transition-all border ${
                  isSelected
                    ? 'border-warning/50 bg-warning/15 font-bold text-warning'
                    : 'bg-surface/80 border-edge text-sub hover:text-main hover:border-subtle disabled:opacity-50'
                }`}
              >
                {tr('settings:settingsModal.s', { value0: sec, value1: isDefault ? tr('common:labels.defaultSuffix') : '' })}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center justify-between gap-5 rounded-xl border border-edge bg-canvas/60 p-4">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold text-main flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-warning" />
            {tr('settings:settingsModal.testNotification')}
          </div>
          <p className="mt-1 text-meta leading-5 text-sub">
            {tr('settings:settingsModal.sendATestNotificationToTheBottom')}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            type="button"
            disabled={testingNotification}
            onClick={onSendTestNotification}
            className="theme-btn-secondary px-3 py-1.5 text-xs rounded-lg flex items-center gap-1.5 transition-all"
            title={tr('settings:settingsModal.sendTestNotification')}
          >
            {testingNotification ? (
              <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" />
            ) : (
              <Bell className="h-3.5 w-3.5 text-warning" />
            )}
            <span>{testingNotification ? tr('settings:settingsModal.sending') : tr('settings:settingsModal.sendTest')}</span>
          </button>
        </div>
      </div>
      <div role="status">
        {testNotificationResult && (
          <div className={`flex items-start gap-2 rounded-xl border p-2.5 text-xs ${
            testNotificationFailed
              ? 'border-danger/40 bg-danger/10 text-danger'
              : 'border-success/40 bg-success/10 text-success'
          }`}>
            {testNotificationFailed ? (
              <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
            )}
            <span>{localizeMessage(testNotificationResult)}</span>
          </div>
        )}
      </div>
    </section>

    <section aria-labelledby="desktop-calendar-settings-heading" className="space-y-3">
      <div>
        <h4 id="desktop-calendar-settings-heading" className="flex items-center gap-2 text-xs font-bold text-main">
          <Monitor className="h-3.5 w-3.5 text-info" /> {tr('settings:settingsModal.desktopCalendar')}
        </h4>
      </div>

      <div className="flex items-center justify-between gap-5 rounded-xl border border-edge bg-canvas/60 p-4">
        <div className="min-w-0">
          <div className="text-xs font-bold text-main flex items-center gap-1.5">
            <Eye className="h-3.5 w-3.5 text-info" />
            {tr('settings:settingsModal.showCompletedTasks')}
          </div>
          <p className="mt-1 text-meta leading-5 text-sub">
            {tr('settings:settingsModal.showCompletedTasksAfterUnfinishedTasksWith')}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={showCompletedDesktopTasks}
          aria-label={tr('settings:settingsModal.showCompletedTasksInDesktopCalendar')}
          onClick={onToggleShowCompletedDesktopTasks}
          className="ui-switch"
          data-state={showCompletedDesktopTasks ? 'checked' : 'unchecked'}
        >
          <span className="ui-switch-thumb" />
        </button>
      </div>

      <div className="rounded-xl border border-edge bg-canvas/60 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <span className="block text-xs font-bold text-main">
              {tr('settings:settingsModal.desktopCalendarBackgroundOpacity')}
            </span>
            <span className="mt-0.5 block text-meta text-sub">
              {tr('settings:settingsModal.adjustTheBackgroundOnly0IsFully')}
            </span>
          </div>
          <span className="font-mono text-xs font-bold text-info">{desktopCalOpacity}%</span>
        </div>
        <input
          type="range"
          min={DESKTOP_CALENDAR_MIN_OPACITY}
          max={DESKTOP_CALENDAR_MAX_OPACITY}
          step="1"
          value={desktopCalOpacity}
          onChange={(e) => onDesktopCalOpacityChange(Number(e.target.value))}
          className="w-full h-1.5 bg-card rounded-lg appearance-none cursor-pointer accent-[var(--info)]"
        />
        <div className="flex items-center justify-between gap-2 text-caption text-quiet font-mono">
          <button
            type="button"
            onClick={() => onDesktopCalOpacityChange(0)}
            className={`transition-colors ${desktopCalOpacity === 0 ? 'text-info font-bold' : 'hover:text-sub'}`}
          >
            {tr('settings:settingsModal.0TransparentDefault')}
          </button>
          <button
            type="button"
            onClick={() => onDesktopCalOpacityChange(30)}
            className={`transition-colors ${desktopCalOpacity === 30 ? 'text-info font-bold' : 'hover:text-sub'}`}
          >
            {tr('settings:settingsModal.30')}
          </button>
          <button
            type="button"
            onClick={() => onDesktopCalOpacityChange(60)}
            className={`transition-colors ${desktopCalOpacity === 60 ? 'text-info font-bold' : 'hover:text-sub'}`}
          >
            {tr('settings:settingsModal.60')}
          </button>
          <button
            type="button"
            onClick={() => onDesktopCalOpacityChange(100)}
            className={`transition-colors ${desktopCalOpacity === 100 ? 'text-info font-bold' : 'hover:text-sub'}`}
          >
            {tr('settings:settingsModal.darkBackground', { value0: DESKTOP_CALENDAR_MAX_OPACITY })}
          </button>
        </div>
      </div>
    </section>
  </div>
);
