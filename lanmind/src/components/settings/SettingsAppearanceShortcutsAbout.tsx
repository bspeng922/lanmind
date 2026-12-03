/**
 * SettingsAppearanceShortcutsAbout — Appearance theme selector, global shortcuts recorder, and About tabs.
 *
 * CALLING SPEC:
 *   <SettingsThemeTab ... />
 *   <SettingsShortcutsTab ... />
 *   <SettingsAboutTab desktopAvailable={boolean} appVersion={string | null} />
 */

import React, { useId } from 'react';
import {
  AlertCircle,
  Check,
  Info,
  Keyboard,
  Layers,
  Monitor,
  Palette,
  ShieldCheck,
  Sliders,
  Sparkles,
  Wifi,
  Zap,
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { tr } from '../../i18n';
import { localizeMessage } from '../../i18n/messages';
import type { ThemeConfig, ThemePreference } from '../../types';
import type { AppIconConfig, AppIconId } from '../../utils/appIcon';
import { DEFAULT_SHORTCUTS, type ShortcutItem } from '../ShortcutModal';
import { UiSwitch } from '../ui/UiSwitch';

const GlassEffectSetting = () => {
  const { glassEffectEnabled, setGlassEffectEnabled } = useTheme();
  const id = useId();

  return (
    <label htmlFor={`${id}-switch`} className="settings-card flex w-full cursor-pointer items-center justify-between gap-5 rounded-xl border border-edge bg-canvas/60 p-4 transition-colors hover:border-subtle hover:bg-hover/50">
      <span className="flex min-w-0 items-center gap-3">
        <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-feature/10 text-feature">
          <Layers className="h-4 w-4" />
        </span>
        <span className="min-w-0">
          <span id={`${id}-title`} className="block text-xs font-bold text-main">{tr('settings:settingsModal.glassEffect')}</span>
          <span id={`${id}-description`} className="mt-1 block text-meta leading-4 text-sub">
            {tr('settings:settingsModal.glassEffectDescription')}
          </span>
        </span>
      </span>
      <UiSwitch
        id={`${id}-switch`}
        checked={glassEffectEnabled}
        ariaLabelledBy={`${id}-title`}
        ariaDescribedBy={`${id}-description`}
        onChange={setGlassEffectEnabled}
      />
    </label>
  );
};

interface SettingsThemeTabProps {
  themePreference: ThemePreference;
  allThemes: ThemeConfig[];
  onSetThemeId: (id: ThemePreference) => void;
  currentTheme: ThemeConfig;
  availableIcons: AppIconConfig[];
  iconId: AppIconId;
  onSetIconTheme: (id: AppIconId) => void;
}

export const SettingsThemeTab: React.FC<SettingsThemeTabProps> = ({
  themePreference,
  allThemes,
  onSetThemeId,
  currentTheme,
  availableIcons,
  iconId,
  onSetIconTheme,
}) => (
  <div className="space-y-4">
    <div>
      <h3 className="text-sm font-bold text-main flex items-center gap-2">
        <Palette className="w-4 h-4 text-feature" /> {tr('settings:settingsModal.appearance')}
      </h3>
      <p className="text-xs text-sub mt-1">
        {tr('settings:settingsModal.chooseAThemeChangesApplyImmediatelyAnd')}
      </p>
    </div>

    <div className="settings-card flex w-full items-center justify-between gap-5 rounded-xl border border-edge bg-canvas/60 p-4 text-left transition-colors hover:border-subtle hover:bg-hover/50">
      <span className="flex min-w-0 items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-info/10 text-info">
          <Monitor className="h-4 w-4" />
        </span>
        <span className="min-w-0">
          <span className="block text-xs font-bold text-main">{tr('settings:settingsModal.followSystem')}</span>
          <span className="mt-1 block text-meta leading-4 text-sub">
            {tr('settings:settingsModal.useTitaniumLightInLightModeAnd')}
          </span>
        </span>
      </span>
      <UiSwitch
        checked={themePreference === 'system'}
        label={tr('settings:settingsModal.followSystem')}
        onChange={() => onSetThemeId(themePreference === 'system' ? currentTheme.id : 'system')}
      />
    </div>

    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {allThemes.map((theme) => {
        const isSelected = themePreference === theme.id;
        const accentColor = theme.accentColor || 'var(--accent)';
        return (
          <button
            key={theme.id}
            type="button"
            onClick={() => onSetThemeId(theme.id)}
            style={
              isSelected
                ? { borderColor: accentColor, boxShadow: `0 8px 24px color-mix(in srgb, ${accentColor} 15%, transparent)` }
                : undefined
            }
            className={`settings-card p-3.5 rounded-xl border text-left transition-all duration-200 relative group flex flex-col justify-between ${
              isSelected ? 'bg-card/90 ring-1' : 'bg-canvas/60 border-edge hover:border-subtle hover:bg-hover/50'
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center space-x-2.5">
                  <div
                    className="w-4 h-4 rounded-full flex-shrink-0 border border-edge-strong"
                    style={{ background: theme.previewColor, boxShadow: 'inset 0 1px 2px rgba(0, 0, 0, 0.14), 0 0 0 0.5px var(--border-subtle)' }}
                  />
                  <span className="text-xs font-bold text-main group-hover:text-info transition-colors">
                    {theme.name}
                  </span>
                </div>
                {isSelected && (
                  <span
                    className="w-4 h-4 rounded-full text-on-solid flex items-center justify-center text-caption shadow-panel"
                    style={{ backgroundColor: accentColor }}
                  >
                    <Check className="w-2.5 h-2.5" />
                  </span>
                )}
              </div>
              <p className="text-meta text-sub line-clamp-2 leading-relaxed">{theme.description}</p>
            </div>
          </button>
        );
      })}
    </div>

    <GlassEffectSetting />

    <div className="pt-4 border-t border-edge">
      <div className="mb-3">
        <h4 className="text-xs font-bold text-main flex items-center gap-2">
          <Zap className="w-3.5 h-3.5 text-info" />
          {tr('settings:appIcon.title')}
        </h4>
        <p className="text-meta text-sub mt-0.5">{tr('settings:appIcon.description')}</p>
      </div>

      <div className="flex flex-wrap gap-2.5">
        {availableIcons.map((icon) => {
          const isSelected = iconId === icon.id;
          return (
            <button
              key={icon.id}
              type="button"
              onClick={() => onSetIconTheme(icon.id)}
              title={icon.name}
              aria-label={icon.name}
              className={`settings-card relative p-2 rounded-xl border transition-all cursor-pointer flex items-center justify-center ${
                isSelected
                  ? 'bg-card/90 border-accent ring-2 ring-accent/40 shadow-sm scale-105'
                  : 'bg-canvas/60 border-edge hover:border-subtle hover:bg-hover hover:scale-105'
              }`}
            >
              <div
                className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 shadow-soft"
                style={{ background: icon.gradient, boxShadow: `0 3px 10px ${icon.glow}` }}
              >
                <Zap className="w-4 h-4 text-white" />
              </div>
              {isSelected && (
                <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-white shadow-xs">
                  <Check className="w-2.5 h-2.5" />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  </div>
);

interface SettingsShortcutsTabProps {
  localShortcuts: ShortcutItem[];
  recordingId: string | null;
  shortcutSavedSuccess: boolean;
  shortcutSaveError: string;
  onStartRecord: (id: string) => void;
  onRecordKeyDown: (e: React.KeyboardEvent, id: string) => void;
}

export const SettingsShortcutsTab: React.FC<SettingsShortcutsTabProps> = ({
  localShortcuts,
  recordingId,
  shortcutSavedSuccess,
  shortcutSaveError,
  onStartRecord,
  onRecordKeyDown,
}) => (
  <div className="space-y-4">
    <div>
      <h3 className="text-sm font-bold text-main flex items-center gap-2">
        <Keyboard className="w-4 h-4 text-warning" /> {tr('settings:settingsModal.globalKeyboardShortcuts')}
      </h3>
      <p className="text-xs text-sub mt-1">
        {tr('settings:settingsModal.selectAShortcutButtonAndPressA')}
        <span className="text-warning font-mono">{tr('settings:settingsModal.ctrlAltKey')}</span>{' '}
        {tr('settings:settingsModal.or')}
        <span className="text-warning font-mono">{tr('settings:settingsModal.altKey')}</span>
        {tr('settings:settingsModal.toAvoidCommonSystemAndApplicationShortcuts')}
      </p>
    </div>

    <div className="space-y-2.5 pt-1">
      {localShortcuts.map((item) => {
        const isRecording = recordingId === item.id;
        return (
          <div
            key={item.id}
            className={`settings-card p-3 rounded-xl border flex items-center justify-between transition-all ${
              isRecording ? 'border-warning/60 bg-warning/10 ring-1 ring-warning' : 'bg-canvas/60 border-edge hover:bg-hover/40'
            }`}
          >
            <div className="space-y-0.5">
              <div className="text-xs font-bold text-main">
                {DEFAULT_SHORTCUTS.find((shortcut) => shortcut.id === item.id)?.name || item.name}
              </div>
              <div className="text-meta text-sub">
                {DEFAULT_SHORTCUTS.find((shortcut) => shortcut.id === item.id)?.description || item.description}
              </div>
            </div>

            <button
              type="button"
              data-shortcut-recording={isRecording ? 'true' : undefined}
              onClick={() => onStartRecord(item.id)}
              onKeyDown={isRecording ? (e) => onRecordKeyDown(e, item.id) : undefined}
              autoFocus={isRecording}
              className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-bold transition-all min-w-[100px] text-center ${
                isRecording
                  ? 'motion-safe:animate-pulse border-warning/60 bg-warning/30 font-bold text-main'
                  : 'theme-btn-secondary hover:border-warning/40 text-warning'
              }`}
            >
              {isRecording ? tr('settings:settingsModal.pressAShortcut') : item.keyLabel}
            </button>
          </div>
        );
      })}
    </div>

    {shortcutSavedSuccess && (
      <div className="p-2.5 bg-success/10 border border-success/40 text-success rounded-xl flex items-center gap-2 font-medium text-xs">
        <Check className="w-4 h-4 text-success" />
        <span>{tr('settings:settingsModal.shortcutsSavedAndApplied')}</span>
      </div>
    )}
    {shortcutSaveError && (
      <div className="p-2.5 bg-danger/10 border border-danger/40 text-danger rounded-xl flex items-start gap-2 font-medium text-xs">
        <AlertCircle className="w-4 h-4 text-danger flex-shrink-0" />
        <span>{localizeMessage(shortcutSaveError)}</span>
      </div>
    )}
  </div>
);

export const SettingsAboutTab: React.FC<{ desktopAvailable: boolean; appVersion: string | null }> = ({
  desktopAvailable,
  appVersion,
}) => (
  <div className="space-y-4 animate-in fade-in duration-200">
    <div>
      <h3 className="text-sm font-bold text-main flex items-center gap-2">
        <Info className="w-4 h-4 text-info" /> {tr('settings:settingsModal.about2')}
      </h3>
      <p className="text-xs text-sub mt-1">{tr('settings:settingsModal.applicationInformationAndFeatures')}</p>
    </div>

    <div className="settings-card p-4 bg-canvas/80 border border-edge rounded-2xl flex items-start space-x-4">
      <div className="w-12 h-12 rounded-2xl bg-accent flex items-center justify-center shadow-soft flex-shrink-0 mt-0.5">
        <Zap className="w-7 h-7 text-on-accent" />
      </div>
      <div className="space-y-1.5 min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="text-base font-extrabold text-main">{tr('settings:settingsModal.lanmind')}</h4>
          <span className="rounded-md border border-subtle bg-surface px-2 py-0.5 font-mono text-caption font-semibold text-sub">
            {appVersion
              ? appVersion === 'unknown'
                ? tr('settings:settingsModal.unknownVersion')
                : `v${appVersion}`
              : desktopAvailable
                ? tr('settings:settingsModal.readingVersion')
                : tr('settings:settingsModal.webPreview')}
          </span>
        </div>
        <p className="text-xs text-sub leading-relaxed">{tr('settings:settingsModal.taskManagementOverYourLanWithLocal')}</p>
      </div>
    </div>

    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
      <div className="settings-card p-3 bg-canvas/50 border border-edge/80 rounded-xl space-y-1">
        <div className="flex items-center space-x-2 text-success text-xs font-bold">
          <Wifi className="w-3.5 h-3.5" />
          <span>{tr('settings:settingsModal.lanCollaboration')}</span>
        </div>
        <p className="text-meta text-sub leading-normal">{tr('settings:settingsModal.automaticPeerDiscoveryAndIncrementalSyncWithout')}</p>
      </div>
      <div className="settings-card p-3 bg-canvas/50 border border-edge/80 rounded-xl space-y-1">
        <div className="flex items-center space-x-2 text-feature text-xs font-bold">
          <Sparkles className="w-3.5 h-3.5" />
          <span>{tr('settings:settingsModal.aiTools')}</span>
        </div>
        <p className="text-meta text-sub leading-normal">{tr('settings:settingsModal.connectAModelApiForTaskAnalysis')}</p>
      </div>
      <div className="settings-card p-3 bg-canvas/50 border border-edge/80 rounded-xl space-y-1">
        <div className="flex items-center space-x-2 text-info text-xs font-bold">
          <Sliders className="w-3.5 h-3.5" />
          <span>{tr('settings:settingsModal.viewsAndCollaboration')}</span>
        </div>
        <p className="text-meta text-sub leading-normal">{tr('settings:settingsModal.listKanbanCalendarAndTimelineViewsWith')}</p>
      </div>
      <div className="settings-card p-3 bg-canvas/50 border border-edge/80 rounded-xl space-y-1">
        <div className="flex items-center space-x-2 text-warning text-xs font-bold">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>{tr('settings:settingsModal.localData')}</span>
        </div>
        <p className="text-meta text-sub leading-normal">{tr('settings:settingsModal.tasksAndMessagesAreStoredLocallyWork')}</p>
      </div>
    </div>
  </div>
);
