/**
 * useSettingsServices — Manages desktop autostart, calendar config, MCP, Web server, and app version state.
 *
 * CALLING SPEC:
 *   const svc = useSettingsServices({ isOpen, desktopAvailable, activeOpenRef });
 */

import { useEffect, useRef, useState } from 'react';
import { getVersion } from '@tauri-apps/api/app';
import { tr } from '../../i18n';
import { ApiService, type McpStatus, type WebStatus } from '../../services/api';
import {
  DESKTOP_CALENDAR_DEFAULT_OPACITY,
  DESKTOP_CALENDAR_SHOW_COMPLETED_KEY,
  normalizeDesktopCalendarOpacity,
} from '../../utils/desktopCalendar';

interface UseSettingsServicesOptions {
  isOpen: boolean;
  desktopAvailable: boolean;
}

export function useSettingsServices({
  isOpen,
  desktopAvailable,
}: UseSettingsServicesOptions) {
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;

  const [autostartEnabled, setAutostartEnabled] = useState(false);
  const [autostartLoading, setAutostartLoading] = useState(false);
  const [autostartError, setAutostartError] = useState('');
  const [appVersion, setAppVersion] = useState<string | null>(null);

  const [showCompletedDesktopTasks, setShowCompletedDesktopTasks] = useState<boolean>(
    () => localStorage.getItem(DESKTOP_CALENDAR_SHOW_COMPLETED_KEY) !== 'false',
  );
  const [desktopCalOpacity, setDesktopCalOpacity] = useState<number>(() =>
    normalizeDesktopCalendarOpacity(localStorage.getItem('lanmind_desktop_cal_opacity') ?? DESKTOP_CALENDAR_DEFAULT_OPACITY),
  );

  const [mcpStatus, setMcpStatus] = useState<McpStatus | null>(null);
  const [mcpEnabled, setMcpEnabled] = useState(false);
  const [mcpPort, setMcpPort] = useState(45992);
  const [mcpTokenVisible, setMcpTokenVisible] = useState(false);
  const [mcpSaving, setMcpSaving] = useState(false);
  const [mcpError, setMcpError] = useState('');
  const [mcpSaved, setMcpSaved] = useState(false);

  const [webStatus, setWebStatus] = useState<WebStatus | null>(null);
  const [webEnabled, setWebEnabled] = useState(false);
  const [webBindAddress, setWebBindAddress] = useState<'0.0.0.0' | '127.0.0.1'>('0.0.0.0');
  const [webPort, setWebPort] = useState(45993);
  const [webPassword, setWebPassword] = useState('');
  const [webReadOnly, setWebReadOnly] = useState(true);
  const [webPasswordVisible, setWebPasswordVisible] = useState(false);
  const [webPasswordLoading, setWebPasswordLoading] = useState(false);
  const [webPasswordCopied, setWebPasswordCopied] = useState(false);
  const webPasswordCopiedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const webDirtyRef = useRef(false);
  const webRevisionRef = useRef(0);
  const webSavedPasswordRef = useRef('');
  const [webSaving, setWebSaving] = useState(false);
  const [webError, setWebError] = useState('');
  const [webSaved, setWebSaved] = useState(false);

  const markWebChanged = () => {
    webDirtyRef.current = true;
    webRevisionRef.current += 1;
    setWebSaved(false);
    setWebPasswordCopied(false);
  };

  const applyMcpStatus = (status: McpStatus) => {
    setMcpStatus(status);
    setMcpEnabled(status.enabled);
    setMcpPort(status.port);
  };

  const loadAutostart = async () => {
    if (!desktopAvailable) return;
    setAutostartLoading(true);
    setAutostartError('');
    try {
      setAutostartEnabled(await ApiService.getAutostartEnabled());
    } catch (error) {
      setAutostartError(error instanceof Error ? error.message : String(error));
    } finally {
      setAutostartLoading(false);
    }
  };

  const loadDesktopCalendarConfig = async () => {
    if (!desktopAvailable) return;
    try {
      const config = await ApiService.getDesktopCalendarConfig();
      if (typeof config?.showCompleted === 'boolean') {
        setShowCompletedDesktopTasks(config.showCompleted);
        localStorage.setItem(DESKTOP_CALENDAR_SHOW_COMPLETED_KEY, String(config.showCompleted));
      }
      if (typeof config?.opacity === 'number') {
        const normalized = normalizeDesktopCalendarOpacity(config.opacity);
        setDesktopCalOpacity(normalized);
        localStorage.setItem('lanmind_desktop_cal_opacity', String(normalized));
      }
    } catch (error) {
      console.warn('Failed to load desktop calendar config', error);
    }
  };

  const loadMcpStatus = async () => {
    try {
      setMcpError('');
      applyMcpStatus(await ApiService.getMcpStatus());
    } catch (error) {
      setMcpError(error instanceof Error ? error.message : String(error));
    }
  };

  const applyWebStatus = (status: WebStatus) => {
    setWebStatus(status);
    setWebEnabled(status.enabled);
    setWebBindAddress(status.bindAddress);
    setWebPort(status.port);
    setWebReadOnly(status.readOnly);
    setWebPassword('');
    webSavedPasswordRef.current = '';
  };

  const loadWebStatus = async () => {
    if (!desktopAvailable) return;
    try {
      setWebError('');
      const status = await ApiService.getWebStatus();
      if (webDirtyRef.current) setWebStatus(status);
      else applyWebStatus(status);
    } catch (error) {
      setWebError(error instanceof Error ? error.message : String(error));
    }
  };

  const refreshOnOpen = () => {
    void loadAutostart();
    void loadDesktopCalendarConfig();
    void loadMcpStatus();
    void loadWebStatus();
    setWebPasswordVisible(false);
  };

  useEffect(() => {
    if (!isOpen) return;
    if (!desktopAvailable) {
      setAppVersion(null);
      return;
    }
    let active = true;
    getVersion()
      .then((version) => { if (active) setAppVersion(version); })
      .catch((error) => {
        console.error('Failed to read application version', error);
        if (active) setAppVersion('unknown');
      });
    return () => { active = false; };
  }, [isOpen, desktopAvailable]);

  const handleToggleAutostart = async () => {
    if (!desktopAvailable || autostartLoading) return;
    const requested = !autostartEnabled;
    setAutostartLoading(true);
    setAutostartError('');
    try {
      const applied = await ApiService.setAutostartEnabled(requested);
      setAutostartEnabled(applied);
      if (applied !== requested) {
        setAutostartError(tr('settings:settingsModal.couldNotApplyStartupSettingsPleaseTry'));
      }
    } catch (error) {
      setAutostartError(error instanceof Error ? error.message : String(error));
    } finally {
      setAutostartLoading(false);
    }
  };

  const handleDesktopCalOpacityChange = (val: number) => {
    const clamped = normalizeDesktopCalendarOpacity(val);
    setDesktopCalOpacity(clamped);
    localStorage.setItem('lanmind_desktop_cal_opacity', String(clamped));
    window.dispatchEvent(new CustomEvent('lanmind-desktop-cal-opacity-change', { detail: clamped }));
    void ApiService.setDesktopCalendarOpacity(clamped);
  };

  const handleToggleShowCompletedDesktopTasks = () => {
    const next = !showCompletedDesktopTasks;
    setShowCompletedDesktopTasks(next);
    localStorage.setItem(DESKTOP_CALENDAR_SHOW_COMPLETED_KEY, String(next));
    window.dispatchEvent(new CustomEvent('lanmind-desktop-cal-show-completed-change', { detail: next }));
    void ApiService.setDesktopCalendarShowCompleted(next);
  };

  const handleSaveMcp = async (customEnabled?: boolean, customPort?: number, allowLan = mcpStatus?.allowLan) => {
    const targetEnabled = customEnabled !== undefined ? customEnabled : mcpEnabled;
    const targetPort = customPort !== undefined ? customPort : mcpPort;
    setMcpSaving(true);
    setMcpError('');
    try {
      applyMcpStatus(await ApiService.updateMcpConfig(targetEnabled, targetPort, allowLan));
      setMcpSaved(true);
      setTimeout(() => setMcpSaved(false), 1500);
    } catch (error) {
      setMcpError(error instanceof Error ? error.message : String(error));
    } finally {
      setMcpSaving(false);
    }
  };

  const handleToggleMcp = async (nextEnabled: boolean, allowLan?: boolean) => {
    await handleSaveMcp(nextEnabled, mcpPort, allowLan);
  };

  const handlePortBlur = async () => {
    if (Number.isInteger(mcpPort) && mcpPort >= 1024 && mcpPort <= 65535 && mcpPort !== mcpStatus?.port) {
      await handleSaveMcp(mcpEnabled, mcpPort);
    }
  };

  const handleRotateMcpToken = async () => {
    setMcpSaving(true);
    setMcpError('');
    try {
      applyMcpStatus(await ApiService.rotateMcpToken());
      setMcpTokenVisible(true);
      setMcpSaved(true);
      setTimeout(() => setMcpSaved(false), 1500);
    } catch (error) {
      setMcpError(error instanceof Error ? error.message : String(error));
    } finally {
      setMcpSaving(false);
    }
  };

  const handleSaveWeb = async (enabled = webEnabled) => {
    if (webSaving || !webDirtyRef.current) return;
    if (!Number.isInteger(webPort) || webPort < 1024 || webPort > 65535) {
      setWebError(tr('settings:settingsModal.portMustBeBetween1024And65535'));
      return;
    }
    if (webPassword && webPassword.trim().length < 8) {
      setWebError(tr('settings:settingsModal.accessPasswordMustContainAtLeast8'));
      return;
    }
    if (enabled && !webStatus?.passwordConfigured && webPassword.trim().length < 8) {
      setWebError(tr('settings:settingsModal.setAnAccessPasswordOfAtLeast'));
      return;
    }
    setWebSaving(true);
    const revision = webRevisionRef.current;
    webDirtyRef.current = false;
    setWebError('');
    try {
      const status = await ApiService.updateWebConfig({
        enabled,
        bindAddress: webBindAddress,
        port: webPort,
        readOnly: webReadOnly,
        ...(webPassword.trim() && webPassword !== webSavedPasswordRef.current ? { password: webPassword } : {}),
      });
      setWebStatus(status);
      webSavedPasswordRef.current = webPassword;
      if (revision === webRevisionRef.current) setWebSaved(true);
      setTimeout(() => setWebSaved(false), 1800);
    } catch (error) {
      setWebError(error instanceof Error ? error.message : String(error));
    } finally {
      setWebSaving(false);
    }
  };

  const readWebPassword = async (): Promise<string | undefined> => {
    if (webPassword) return webPassword;
    if (!webStatus?.passwordConfigured) return undefined;
    const revision = webRevisionRef.current;
    setWebPasswordLoading(true);
    try {
      const password = await ApiService.getWebPassword();
      if (revision !== webRevisionRef.current || !isOpenRef.current) return;
      if (password === null) {
        setWebError(tr('settings:settingsModal.theOldPasswordWasStoredOnlyAs'));
        return;
      }
      webSavedPasswordRef.current = password;
      setWebPassword(password);
      setWebError('');
      return password;
    } catch (error) {
      setWebError(error instanceof Error ? error.message : String(error));
    } finally {
      setWebPasswordLoading(false);
    }
  };

  const toggleWebPassword = async () => {
    if (webPasswordVisible) { setWebPasswordVisible(false); return; }
    if (!webStatus?.passwordConfigured && !webPassword) { setWebPasswordVisible(true); return; }
    const password = await readWebPassword();
    if (password !== undefined) setWebPasswordVisible(true);
  };

  const copyWebPassword = async () => {
    const revision = webRevisionRef.current;
    setWebPasswordCopied(false);
    const password = await readWebPassword();
    if (password === undefined || revision !== webRevisionRef.current || !isOpenRef.current) return;
    try {
      await navigator.clipboard.writeText(password);
      if (revision !== webRevisionRef.current || !isOpenRef.current) return;
      setWebError('');
      setWebPasswordCopied(true);
      clearTimeout(webPasswordCopiedTimer.current);
      webPasswordCopiedTimer.current = setTimeout(() => setWebPasswordCopied(false), 1800);
    } catch {
      setWebError(tr('settings:settingsModal.couldNotCopyThePasswordRetryOr'));
    }
  };

  useEffect(() => () => clearTimeout(webPasswordCopiedTimer.current), []);

  useEffect(() => {
    if (!webDirtyRef.current || !webStatus || webSaving) return;
    const timer = window.setTimeout(() => void handleSaveWeb(), 650);
    return () => window.clearTimeout(timer);
  }, [webEnabled, webBindAddress, webPort, webPassword, webReadOnly, webSaving, webStatus]);

  return {
    autostartEnabled,
    autostartLoading,
    autostartError,
    appVersion,
    showCompletedDesktopTasks,
    desktopCalOpacity,
    mcpStatus,
    mcpEnabled,
    mcpPort,
    mcpTokenVisible,
    mcpSaving,
    mcpError,
    mcpSaved,
    webStatus,
    webEnabled,
    webBindAddress,
    webPort,
    webPassword,
    webReadOnly,
    webPasswordVisible,
    webPasswordLoading,
    webPasswordCopied,
    webSaving,
    webError,
    webSaved,
    setMcpPort,
    setMcpTokenVisible,
    setWebEnabled,
    setWebBindAddress,
    setWebPort,
    setWebPassword,
    setWebReadOnly,
    setWebPasswordVisible,
    markWebChanged,
    refreshOnOpen,
    handleToggleAutostart,
    handleDesktopCalOpacityChange,
    handleToggleShowCompletedDesktopTasks,
    handleToggleMcp,
    handlePortBlur,
    handleRotateMcpToken,
    handleSaveWeb,
    toggleWebPassword,
    copyWebPassword,
  };
}
