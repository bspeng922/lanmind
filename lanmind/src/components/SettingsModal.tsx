/**
 * SettingsModal — Slim settings navigation shell routing tabs to dedicated feature panels.
 *
 * CALLING SPEC:
 *   <SettingsModal
 *     isOpen={boolean}
 *     embedded={boolean}
 *     defaultTab={SettingsTab}
 *     shortcuts={ShortcutItem[]}
 *     onSaveShortcuts={(list) => Promise<void>}
 *     currentUserId={string}
 *     onTasksImported={() => Promise<void>}
 *     ...
 *   />
 */

import './ai/ai-v2.css';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import {
  Bot,
  Clock,
  Cpu,
  Download,
  Globe,
  Info,
  Keyboard,
  Loader2,
  Palette,
  Puzzle,
  RotateCcw,
  Server,
  Settings,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { tr, useLocale } from '../i18n';
import { localizeMessage } from '../i18n/messages';
import { featureForSetting } from '../modules/registry';
import { useFeatures } from '../modules/state';
import { ApiService } from '../services/api';
import type { LocalDirectory, Project, User, WeekStartDay, Workspace } from '../types';
import { useAppIcon } from '../utils/appIcon';
import { getStoredWeekStartDay, setStoredWeekStartDay } from '../utils/calendarGrid';
import { getNotificationSettings, setNotificationSettings } from '../utils/notificationSettings';
import {
  getNotificationSoundSettings,
  previewNotificationSound,
  setNotificationSoundSettings,
  type NotificationSoundTone,
} from '../utils/notificationSound';
import { getStoredRestDays, setStoredRestDays } from '../utils/restDays';
import { clearExportNotice } from '../utils/toast';
import { AgentSettingsPanel } from './ai/AgentSettingsPanel';
import { AI, type Catalog } from './ai/aiClient';
import { ModelProvidersPanel } from './ai/ModelProvidersPanel';
import { ScheduleSettingsPanel } from './ai/ScheduleSettingsPanel';
import { SettingsCleanupPanel } from './SettingsCleanupPanel';
import { SettingsExportPanel } from './SettingsExportPanel';
import { SettingsImportPanel } from './SettingsImportPanel';
import { DEFAULT_SHORTCUTS, type ShortcutItem } from './ShortcutModal';
import { FeatureManagementPanel } from './settings/FeatureManagementPanel';
import {
  SettingsAboutTab,
  SettingsShortcutsTab,
  SettingsThemeTab,
} from './settings/SettingsAppearanceShortcutsAbout';
import { SettingsBasicTab } from './settings/SettingsBasicTab';
import { SettingsMcpServerTab, SettingsWebTab } from './settings/SettingsIntegrationTabs';
import { useSettingsServices } from './settings/useSettingsServices';

export type SettingsTab =
  | 'features'
  | 'basic'
  | 'theme'
  | 'shortcuts'
  | 'llm'
  | 'models'
  | 'skills'
  | 'mcp'
  | 'schedules'
  | 'web'
  | 'mcp_server'
  | 'about'
  | 'imports'
  | 'exports'
  | 'cleanup';

interface SettingsModalProps {
  isOpen: boolean;
  onClose?: () => void;
  shortcuts: ShortcutItem[];
  onSaveShortcuts: (newShortcuts: ShortcutItem[]) => Promise<void>;
  currentUserId: string;
  onTasksImported: () => Promise<void>;
  defaultTab?: SettingsTab;
  embedded?: boolean;
  workspace?: Workspace | null;
  users?: User[];
  currentUser?: User | null;
  projects?: Project[];
  onWorkspaceUpdated?: (next: Workspace) => void;
  localDirectory?: LocalDirectory;
  onLocalDirectoryChange?: (dir: LocalDirectory) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose = () => {},
  shortcuts,
  onSaveShortcuts,
  currentUserId,
  onTasksImported,
  defaultTab = 'basic',
  embedded = false,
  workspace = null,
  users = [],
  projects = [],
}) => {
  useLocale();
  const { currentTheme, themePreference, setThemeId, allThemes } = useTheme();
  const features = useFeatures();
  const { iconId, setIconTheme, availableIcons } = useAppIcon();
  const [activeTab, setActiveTab] = useState<SettingsTab>(defaultTab === 'llm' ? 'models' : defaultTab);
  useLayoutEffect(() => { clearExportNotice(); }, [activeTab, isOpen]);
  const desktopAvailable = isTauri();
  const [aiCatalog, setAiCatalog] = useState<Catalog>({ schemaVersion: 2, connections: [], defaults: {} });

  const [showSidebarTaskCounts, setShowSidebarTaskCounts] = useState(
    () => localStorage.getItem('lanmind_show_sidebar_task_counts') !== 'false',
  );
  const [showLunarCalendar, setShowLunarCalendar] = useState(
    () => localStorage.getItem('lanmind_show_lunar') !== 'false',
  );
  const [weekStartDay, setWeekStartDay] = useState<WeekStartDay>(getStoredWeekStartDay);
  const [restDays, setRestDays] = useState<number[]>(getStoredRestDays);

  const [notificationSoundSettings, setNotificationSoundState] = useState(getNotificationSoundSettings);
  const [notificationDurationSettings, setNotificationDurationSettings] = useState(getNotificationSettings);
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [testingNotification, setTestingNotification] = useState(false);
  const [testNotificationResult, setTestNotificationResult] = useState<string | null>(null);
  const [testNotificationFailed, setTestNotificationFailed] = useState(false);
  useEffect(() => {
    if (!testNotificationResult) return;
    const timer = window.setTimeout(() => setTestNotificationResult(null), 3500);
    return () => window.clearTimeout(timer);
  }, [testNotificationResult]);

  const [localShortcuts, setLocalShortcuts] = useState<ShortcutItem[]>(shortcuts);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [shortcutSavedSuccess, setShortcutSavedSuccess] = useState(false);
  const [shortcutSaveError, setShortcutSaveError] = useState('');

  const contentAreaRef = useRef<HTMLDivElement>(null);
  const prevIsOpenRef = useRef(false);

  const svc = useSettingsServices({
    isOpen,
    desktopAvailable,
    currentUserId,
    onTasksImported,
  });

  useEffect(() => {
    if ((isOpen || embedded) && features.ai) {
      void AI.call<Catalog>('catalog').then(setAiCatalog).catch(() => {});
    }
  }, [isOpen, embedded, features.ai, activeTab]);

  useEffect(() => {
    const owner = featureForSetting(activeTab);
    if (owner && !features[owner]) setActiveTab('features');
  }, [activeTab, features]);

  useEffect(() => {
    if (isOpen && !prevIsOpenRef.current) {
      setActiveTab(defaultTab === 'llm' ? 'models' : defaultTab);
      setLocalShortcuts(shortcuts);
      setRecordingId(null);
      setShortcutSaveError('');
      svc.refreshOnOpen();
      setNotificationDurationSettings(getNotificationSettings());
    }
    prevIsOpenRef.current = isOpen;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, defaultTab]);

  useEffect(() => {
    if (!recordingId) setLocalShortcuts(shortcuts);
  }, [shortcuts, recordingId]);

  useEffect(() => {
    if (!isOpen || embedded || recordingId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, embedded, recordingId, onClose]);

  const handleSelectWeekStartDay = (value: WeekStartDay) => {
    setWeekStartDay(value);
    setStoredWeekStartDay(value);
  };

  const handleToggleRestDay = (day: number) => {
    const next = restDays.includes(day) ? restDays.filter((item) => item !== day) : [...restDays, day];
    setRestDays(setStoredRestDays(next));
  };

  const handleToggleLunarCalendar = () => {
    const next = !showLunarCalendar;
    setShowLunarCalendar(next);
    localStorage.setItem('lanmind_show_lunar', String(next));
    window.dispatchEvent(new CustomEvent('lanmind-lunar-change', { detail: next }));
  };

  const handleToggleSidebarTaskCounts = () => {
    const next = !showSidebarTaskCounts;
    setShowSidebarTaskCounts(next);
    localStorage.setItem('lanmind_show_sidebar_task_counts', String(next));
    window.dispatchEvent(new Event('lanmind-sidebar-counts-change'));
  };

  const handleToggleNotificationSound = () => {
    const nextEnabled = !notificationSoundSettings.enabled;
    setNotificationSoundSettings({ enabled: nextEnabled });
    setNotificationSoundState((prev) => ({ ...prev, enabled: nextEnabled }));
  };

  const handleSelectNotificationTone = (tone: NotificationSoundTone) => {
    setNotificationSoundSettings({ tone });
    setNotificationSoundState((prev) => ({ ...prev, tone }));
  };

  const handlePreviewTone = (tone: NotificationSoundTone) => {
    previewNotificationSound(tone);
    setIsPlayingPreview(true);
    setTimeout(() => setIsPlayingPreview(false), 1100);
  };

  const handleToggleAutoDismiss = () => {
    setNotificationDurationSettings(
      setNotificationSettings({ autoDismiss: !notificationDurationSettings.autoDismiss }),
    );
  };

  const handleDurationSecondsChange = (seconds: number) => {
    setNotificationDurationSettings(setNotificationSettings({ durationSeconds: seconds }));
  };

  const handleSendTestNotification = async () => {
    setTestNotificationFailed(false);
    setTestingNotification(true);
    setTestNotificationResult(null);
    try {
      if (desktopAvailable) {
        await ApiService.showNotificationWindow({
          id: `test:${Date.now()}`,
          kind: 'reminder',
          title: tr('settings:settingsModal.testReminder'),
          body: tr('settings:settingsModal.notificationsAndSoundAreWorkingDueJust'),
          createdAt: new Date().toISOString(),
          themeId: currentTheme.id,
          themePreference,
        });
        setTestNotificationResult(tr('settings:settingsModal.testNotificationSent'));
      } else {
        previewNotificationSound(notificationSoundSettings.tone);
        setTestNotificationResult(tr('settings:settingsModal.testSoundPlayedInTheBrowser'));
      }
    } catch (err) {
      setTestNotificationFailed(true);
      setTestNotificationResult(
        tr('settings:settingsModal.couldNotSend', { value0: err instanceof Error ? err.message : String(err) }),
      );
    } finally {
      setTestingNotification(false);
    }
  };

  const copyText = async (value: string) => {
    await navigator.clipboard.writeText(value);
  };

  const saveShortcutsList = async (list: ShortcutItem[]) => {
    setShortcutSaveError('');
    try {
      await onSaveShortcuts(list);
      setShortcutSavedSuccess(true);
      setTimeout(() => setShortcutSavedSuccess(false), 1500);
    } catch (error) {
      setShortcutSaveError(error instanceof Error ? error.message : String(error));
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;

    const ctrlKey = e.ctrlKey || e.metaKey;
    const altKey = e.altKey;
    const shiftKey = e.shiftKey;
    const code = e.code;

    const parts: string[] = [];
    if (ctrlKey) parts.push('Ctrl');
    if (altKey) parts.push('Alt');
    if (shiftKey) parts.push('Shift');

    let keyDisplay = e.key.toUpperCase();
    if (code === 'Space') keyDisplay = 'Space';
    else if (code.startsWith('Key')) keyDisplay = code.replace('Key', '');
    else if (code.startsWith('Digit')) keyDisplay = code.replace('Digit', '');
    else if (code.startsWith('Numpad')) keyDisplay = code.replace('Numpad', 'Num');
    else if (keyDisplay === 'PROCESS' || keyDisplay === 'UNIDENTIFIED') {
      if (code.startsWith('Key')) keyDisplay = code.replace('Key', '');
      else if (code.startsWith('Digit')) keyDisplay = code.replace('Digit', '');
      else keyDisplay = code;
    }

    parts.push(keyDisplay);
    const updated = localShortcuts.map((item) =>
      item.id === id ? { ...item, ctrlKey, altKey, shiftKey, code, keyLabel: parts.join(' + ') } : item,
    );
    setLocalShortcuts(updated);
    setRecordingId(null);
    void saveShortcutsList(updated);
  };

  const handleResetDefaults = () => {
    setLocalShortcuts(DEFAULT_SHORTCUTS);
    void saveShortcutsList(DEFAULT_SHORTCUTS);
  };

  if (!isOpen && !embedded) return null;

  const menuGroups: {
    id: string;
    label: string;
    items: { id: SettingsTab; label: string; icon: React.ComponentType<{ className?: string }> }[];
  }[] = [
    {
      id: 'general',
      label: tr('settings:settingsModal.groupGeneral'),
      items: [
        { id: 'basic', label: tr('settings:settingsModal.general'), icon: Settings },
        { id: 'theme', label: tr('settings:settingsModal.appearance'), icon: Palette },
        { id: 'shortcuts', label: tr('settings:settingsModal.keyboardShortcuts'), icon: Keyboard },
        { id: 'features', label: tr('settings:features.title'), icon: Puzzle },
      ],
    },
    {
      id: 'data',
      label: tr('settings:settingsModal.groupData'),
      items: [
        { id: 'imports', label: tr('settings:settingsModal.dataImports'), icon: Upload },
        { id: 'exports', label: tr('settings:settingsModal.dataExports'), icon: Download },
        { id: 'cleanup', label: tr('settings:settingsModal.dataCleanup'), icon: Trash2 },
      ],
    },
    {
      id: 'ai',
      label: tr('settings:settingsModal.groupAi'),
      items: [
        { id: 'models', label: tr('settings:settingsModal.modelProviders'), icon: Sparkles },
        { id: 'skills', label: tr('settings:settingsModal.skills'), icon: Bot },
        { id: 'mcp', label: tr('settings:settingsModal.mcp'), icon: Cpu },
        { id: 'schedules', label: tr('settings:settingsModal.schedules'), icon: Clock },
      ],
    },
    {
      id: 'integration',
      label: tr('settings:settingsModal.groupIntegration'),
      items: [
        { id: 'web', label: tr('settings:settingsModal.webAccess'), icon: Globe },
        { id: 'mcp_server', label: tr('settings:settingsModal.mcpServer'), icon: Server },
      ],
    },
    {
      id: 'about',
      label: tr('settings:settingsModal.groupAbout'),
      items: [{ id: 'about', label: tr('settings:settingsModal.about'), icon: Info }],
    },
  ];

  const activeTitle = (() => {
    switch (activeTab) {
      case 'features': return tr('settings:features.title');
      case 'theme': return tr('settings:settingsModal.appearance');
      case 'shortcuts': return tr('settings:settingsModal.keyboardShortcuts');
      case 'imports': return tr('settings:settingsModal.dataImports');
      case 'exports': return tr('settings:settingsModal.dataExports');
      case 'cleanup': return tr('settings:settingsModal.dataCleanup');
      case 'models':
      case 'llm': return tr('settings:settingsModal.modelProviders');
      case 'skills': return tr('settings:settingsModal.skillsTitle');
      case 'mcp': return tr('settings:settingsModal.mcpTitle');
      case 'schedules': return tr('settings:settingsModal.schedulesTitle');
      case 'web': return tr('settings:settingsModal.webAccess');
      case 'mcp_server': return tr('settings:settingsModal.mcpServer');
      case 'about': return tr('settings:settingsModal.about');
      default: return tr('settings:settingsModal.general');
    }
  })();

  const navList = (
    <nav
      aria-label={tr('settings:settingsModal.settingsCategories')}
      className="settings-navigation sidebar-scroll shrink-0 overflow-y-auto border-r border-edge bg-canvas/60 px-2 py-3 select-none"
    >
      {menuGroups
        .filter((group) => group.items.some((item) => { const owner = featureForSetting(item.id); return !owner || features[owner]; }))
        .map((group) => (
          <div key={group.id} className="settings-nav-group mb-2 last:mb-0">
            <div className="settings-nav-label font-semibold text-quiet">{group.label}</div>
            <div className="settings-nav-items space-y-0.5">
              {group.items
                .filter((item) => { const owner = featureForSetting(item.id); return !owner || features[owner]; })
                .map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => setActiveTab(item.id)}
                      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold transition-colors ${
                        isActive ? 'bg-accent/12 text-accent-text' : 'text-sub hover:bg-hover hover:text-main'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="min-w-0 truncate">{item.label}</span>
                    </button>
                  );
                })}
            </div>
          </div>
        ))}
    </nav>
  );

  const contentShell = (content: React.ReactNode) => (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface">
      <div ref={contentAreaRef} aria-label={activeTitle} className="settings-content-scroll min-h-0 flex-1 overflow-y-auto bg-canvas/40">
        <div className="settings-content">{content}</div>
      </div>
      <div className="settings-footer flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-edge bg-surface text-meta">
        {activeTab === 'shortcuts' ? (
          <button
            type="button"
            onClick={handleResetDefaults}
            className="flex items-center gap-1.5 rounded-lg border border-subtle bg-surface px-3 py-1.5 text-sub transition-colors hover:bg-hover hover:text-main"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{tr('settings:settingsModal.restoreDefaultShortcuts')}</span>
          </button>
        ) : activeTab === 'theme' ? (
          <div className="text-meta text-sub">
            {tr('settings:settingsModal.currentTheme')}
            <span className="font-bold text-main">{currentTheme.name}</span>
            {themePreference === 'system' && <span>{tr('settings:settingsModal.followSystem2')}</span>}
          </div>
        ) : activeTab === 'imports' || activeTab === 'exports' || activeTab === 'cleanup' ? (
          <div className="flex items-center gap-1.5 text-meta text-sub">
            <span className="h-2 w-2 rounded-full bg-accent" />
            <span>{tr('settings:settingsModal.localDataPrivacyNote')}</span>
          </div>
        ) : activeTab === 'mcp_server' || activeTab === 'web' ? (
          <div className="text-meta text-sub">{tr('settings:settingsModal.changesApplyImmediatelyAndPersistAcrossRestarts')}</div>
        ) : (
          <div className="flex items-center gap-1.5 text-meta text-sub">
            <span className="h-2 w-2 rounded-full bg-success" />
            <span>{tr('settings:settingsModal.lanmind2')}</span>
          </div>
        )}
      </div>
    </div>
  );

  const settingsContent = (
    <>
      {activeTab === 'features' && <FeatureManagementPanel />}
      {activeTab === 'basic' && (
        <SettingsBasicTab
          desktopAvailable={desktopAvailable}
          autostartEnabled={svc.autostartEnabled}
          autostartLoading={svc.autostartLoading}
          autostartError={svc.autostartError}
          onToggleAutostart={() => void svc.handleToggleAutostart()}
          showSidebarTaskCounts={showSidebarTaskCounts}
          onToggleSidebarTaskCounts={handleToggleSidebarTaskCounts}
          showLunarCalendar={showLunarCalendar}
          onToggleLunarCalendar={handleToggleLunarCalendar}
          weekStartDay={weekStartDay}
          onSelectWeekStartDay={handleSelectWeekStartDay}
          restDays={restDays}
          onToggleRestDay={handleToggleRestDay}
          notificationSoundSettings={notificationSoundSettings}
          onToggleNotificationSound={handleToggleNotificationSound}
          onSelectNotificationTone={handleSelectNotificationTone}
          isPlayingPreview={isPlayingPreview}
          onPreviewTone={handlePreviewTone}
          notificationDurationSettings={notificationDurationSettings}
          onToggleAutoDismiss={handleToggleAutoDismiss}
          onDurationSecondsChange={handleDurationSecondsChange}
          testingNotification={testingNotification}
          testNotificationResult={testNotificationResult}
          testNotificationFailed={testNotificationFailed}
          onSendTestNotification={() => void handleSendTestNotification()}
          showCompletedDesktopTasks={svc.showCompletedDesktopTasks}
          onToggleShowCompletedDesktopTasks={svc.handleToggleShowCompletedDesktopTasks}
          desktopCalOpacity={svc.desktopCalOpacity}
          onDesktopCalOpacityChange={svc.handleDesktopCalOpacityChange}
        />
      )}
      {activeTab === 'theme' && (
        <SettingsThemeTab
          themePreference={themePreference}
          allThemes={allThemes}
          onSetThemeId={setThemeId}
          currentTheme={currentTheme}
          availableIcons={availableIcons}
          iconId={iconId}
          onSetIconTheme={setIconTheme}
        />
      )}
      {activeTab === 'shortcuts' && (
        <SettingsShortcutsTab
          localShortcuts={localShortcuts}
          recordingId={recordingId}
          shortcutSavedSuccess={shortcutSavedSuccess}
          shortcutSaveError={shortcutSaveError}
          onStartRecord={setRecordingId}
          onRecordKeyDown={handleKeyDown}
        />
      )}
      {(activeTab === 'models' || activeTab === 'llm') && <ModelProvidersPanel />}
      {activeTab === 'skills' && <AgentSettingsPanel tab="skills" catalog={aiCatalog} />}
      {activeTab === 'mcp' && <AgentSettingsPanel tab="mcp" catalog={aiCatalog} />}
      {activeTab === 'schedules' && <ScheduleSettingsPanel catalog={aiCatalog} />}
      {activeTab === 'web' && (
        <SettingsWebTab
          webStatus={svc.webStatus}
          webEnabled={svc.webEnabled}
          webBindAddress={svc.webBindAddress}
          webPort={svc.webPort}
          webPassword={svc.webPassword}
          webReadOnly={svc.webReadOnly}
          webPasswordVisible={svc.webPasswordVisible}
          webPasswordLoading={svc.webPasswordLoading}
          webPasswordCopied={svc.webPasswordCopied}
          webSaving={svc.webSaving}
          webError={svc.webError}
          webSaved={svc.webSaved}
          onMarkChanged={svc.markWebChanged}
          onSetWebEnabled={svc.setWebEnabled}
          onSetWebBindAddress={svc.setWebBindAddress}
          onSetWebPort={svc.setWebPort}
          onSetWebPassword={svc.setWebPassword}
          onSetWebReadOnly={svc.setWebReadOnly}
          onSetWebPasswordVisible={svc.setWebPasswordVisible}
          onToggleWebPassword={() => void svc.toggleWebPassword()}
          onCopyWebPassword={() => void svc.copyWebPassword()}
          onSaveWeb={() => void svc.handleSaveWeb()}
          onCopyText={(val) => void copyText(val)}
        />
      )}
      {activeTab === 'mcp_server' && (
        <SettingsMcpServerTab
          mcpStatus={svc.mcpStatus}
          mcpEnabled={svc.mcpEnabled}
          mcpPort={svc.mcpPort}
          mcpTokenVisible={svc.mcpTokenVisible}
          mcpSaving={svc.mcpSaving}
          mcpError={svc.mcpError}
          mcpSaved={svc.mcpSaved}
          onToggleMcp={(next) => void svc.handleToggleMcp(next)}
          onSetMcpPort={svc.setMcpPort}
          onPortBlur={() => void svc.handlePortBlur()}
          onToggleTokenVisible={() => svc.setMcpTokenVisible((v) => !v)}
          onRotateMcpToken={() => void svc.handleRotateMcpToken()}
          onCopyText={(val) => void copyText(val)}
        />
      )}
      {activeTab === 'about' && <SettingsAboutTab desktopAvailable={desktopAvailable} appVersion={svc.appVersion} />}
      {desktopAvailable && (activeTab === 'imports' || activeTab === 'exports') && (
        <div className="mb-5 space-y-2 rounded-xl border border-edge bg-surface p-4">
          <button
            type="button"
            disabled={svc.dataOperation !== null}
            onClick={() => void (activeTab === 'imports' ? svc.handleImportTasks() : svc.handleExportTasks())}
            className="flex items-center gap-2 rounded-lg border border-edge px-3 py-2 text-xs font-semibold text-main hover:bg-hover disabled:opacity-50"
          >
            {svc.dataOperation === (activeTab === 'imports' ? 'import' : 'export') ? (
              <Loader2 className="h-4 w-4 motion-safe:animate-spin" />
            ) : activeTab === 'imports' ? (
              <Upload className="h-4 w-4" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            {activeTab === 'imports' ? tr('settings:settingsModal.importTasks2') : tr('settings:settingsModal.exportTasks2')}
          </button>
          <p className="text-xs text-sub">
            {activeTab === 'imports' ? tr('settings:settingsModal.chooseALanmindTaskDataFile') : tr('settings:settingsModal.saveVisibleTasks')}
          </p>
          {svc.dataResult?.operation === (activeTab === 'imports' ? 'import' : 'export') && (
            <div role={svc.dataResult.success ? 'status' : 'alert'} className={`flex flex-wrap items-center gap-2 text-xs ${svc.dataResult.success ? 'text-success' : 'text-danger'}`}>
              <span>{localizeMessage(svc.dataResult.message)}</span>
            </div>
          )}
        </div>
      )}
      {activeTab === 'imports' && <SettingsImportPanel key={workspace?.id} projects={projects || []} currentUserId={currentUserId} />}
      {activeTab === 'exports' && (
        <SettingsExportPanel key={workspace?.id} projects={projects || []} users={users || []} currentUserId={currentUserId} />
      )}
      {activeTab === 'cleanup' && <SettingsCleanupPanel currentUserId={currentUserId} onCleanupFinished={onTasksImported} />}
    </>
  );

  if (embedded) {
    return (
      <div className="settings-shell flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-canvas text-main">
        <div className="settings-layout overflow-hidden">
          {navList}
          {contentShell(settingsContent)}
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4 backdrop-blur-sm"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={tr('settings:settingsModal.settings')}
        className="settings-shell settings-dialog flex flex-col overflow-hidden rounded-2xl border border-edge bg-surface shadow-popover animate-in fade-in zoom-in-95 duration-150"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-edge bg-surface px-6 py-3">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-info" />
            <h2 className="text-sm font-bold text-main">{tr('settings:settingsModal.settings')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="ui-modal-close-btn"
            title={tr('settings:settingsModal.closeSettingsEsc')}
            aria-label={tr('settings:settingsModal.closeSettings')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="settings-layout overflow-hidden">
          {navList}
          {contentShell(settingsContent)}
        </div>
      </div>
    </div>
  );
};
