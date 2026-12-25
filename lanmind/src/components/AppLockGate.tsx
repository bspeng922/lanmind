import { UiGlassButton } from './ui/UiGlassButton';
import { localizeMessage } from '../i18n/messages';
import { tr, useLocale } from "../i18n";
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Eye, EyeOff, Loader2, LockKeyhole, Minus, ShieldAlert, ShieldCheck, Sparkles, X } from 'lucide-react';
import { ApiService, AppLockStatus } from '../services/api';
import { useTheme } from '../context/ThemeContext';
import { StartupLockView } from './AppStartupReady';
import { LanMindLogo } from './LanMindLogo';
import { isMacOSDesktop } from '../utils/platform';
import { MacTitleBar } from './MacTitleBar';

export const APP_LOCK_STATE_EVENT = 'app-lock://state';

export const AppLockGate: React.FC<{ children: React.ReactNode; primary?: boolean; desktop?: boolean; deferUntilUnlock?: boolean; onReady?: (view: StartupLockView) => void }> = ({ children, primary = true, desktop = isTauri(), deferUntilUnlock = false, onReady }) => {
  useLocale();
  const { currentTheme } = useTheme();
  const nativeTitleBar = primary && isMacOSDesktop();
  // Delay the first native bootstrap. Subsequent locks keep the mounted editor
  // and its unsaved draft behind the inert overlay.
  const [unlockedOnce, setUnlockedOnce] = useState(false);
  const [status, setStatus] = useState<AppLockStatus | null>(null);
  const [loadError, setLoadError] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const statusRef = useRef(status);
  const passwordRef = useRef<HTMLInputElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef(false);
  const lifecycleRef = useRef(0);
  const startupDeadlineRef = useRef(0);
  const requestRef = useRef<{ lifecycle: number; promise: Promise<void> } | null>(null);
  const apply = useCallback((next: AppLockStatus) => {
    if (!activeRef.current) return;
    // A delayed activity/poll reply must not undo a newer native lock event.
    if (statusRef.current && next.revision < statusRef.current.revision) return;
    statusRef.current = next;
    if (!next.locked) setUnlockedOnce(true);
    setStatus((previous) => previous && JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    setLoadError('');
  }, []);
  const refresh = useCallback(() => {
    const lifecycle = lifecycleRef.current;
    if (requestRef.current?.lifecycle === lifecycle) return requestRef.current.promise;
    const promise = (async () => {
      try {
        const next = await ApiService.getAppLockStatus();
        if (lifecycle === lifecycleRef.current) apply(next);
      } catch (reason) {
        if (activeRef.current && lifecycle === lifecycleRef.current && (statusRef.current || Date.now() >= startupDeadlineRef.current)) {
          setLoadError(String(reason instanceof Error ? reason.message : reason));
        }
      }
    })().finally(() => { if (requestRef.current?.promise === promise) requestRef.current = null; });
    requestRef.current = { lifecycle, promise };
    return promise;
  }, [apply]);

  useEffect(() => {
    if (!desktop) return;
    activeRef.current = true;
    lifecycleRef.current++;
    startupDeadlineRef.current = Date.now() + 5000;
    void refresh();
    let disposed = false;
    let unlisten: (() => void) | undefined;
    if (isTauri()) {
      void listen<AppLockStatus>(APP_LOCK_STATE_EVENT, (event) => apply(event.payload)).then((fn) => {
        if (disposed) fn(); else unlisten = fn;
      }).catch(() => {});
    }
    const custom = (event: Event) => apply((event as CustomEvent<AppLockStatus>).detail);
    const resume = () => { if (document.visibilityState === 'visible') void refresh(); };
    if (!isTauri()) window.addEventListener(APP_LOCK_STATE_EVENT, custom);
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', resume);
    // Also query periodically while visible so a missed native event cannot reveal a locked app.
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 1000);
    let lastActivitySent = -Infinity;
    const activity = (event: Event) => {
      if (!event.isTrusted || !statusRef.current?.enabled || statusRef.current.locked) return;
      const now = Date.now();
      if (now - lastActivitySent < 250) return;
      lastActivitySent = now;
      void ApiService.recordAppActivity().then(apply).catch(() => void refresh());
    };
    const events = ['pointerdown', 'pointermove', 'keydown', 'input', 'wheel', 'touchstart'] as const;
    events.forEach((name) => document.addEventListener(name, activity, { capture: true, passive: true }));
    return () => {
      activeRef.current = false;
      lifecycleRef.current++;
      disposed = true;
      unlisten?.();
      window.clearInterval(poll);
      window.removeEventListener(APP_LOCK_STATE_EVENT, custom);
      window.removeEventListener('focus', resume);
      document.removeEventListener('visibilitychange', resume);
      events.forEach((name) => document.removeEventListener(name, activity, true));
    };
  }, [desktop, apply, refresh]);

  const blocked = desktop && (!status || status.locked || Boolean(loadError));
  const initializing = desktop && !status && !loadError;
  useEffect(() => {
    if (!initializing) onReady?.(loadError ? 'error' : status?.locked ? 'locked' : 'unlocked');
  }, [initializing, loadError, status?.locked, onReady]);
  useEffect(() => {
    if (!blocked) { setPassword(''); setError(''); setVisible(false); return; }
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousInert = new Map<HTMLElement, boolean>();
    const shield = () => {
      for (const node of Array.from(document.body.children)) {
        if (!(node instanceof HTMLElement) || node.id === 'app-splash' || node === overlayRef.current || node.contains(overlayRef.current)) continue;
        if (!previousInert.has(node)) previousInert.set(node, node.inert);
        node.inert = true;
      }
    };
    shield();
    const observer = new MutationObserver(shield);
    observer.observe(document.body, { childList: true });
    passwordRef.current?.focus();
    return () => {
      observer.disconnect();
      previousInert.forEach((inert, node) => { node.inert = inert; });
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [blocked, Boolean(status?.locked), Boolean(loadError)]);

  const handleKeyModifier = (event: React.KeyboardEvent) => {
    if (event.getModifierState) {
      setCapsLock(event.getModifierState('CapsLock'));
    }
  };

  const unlock = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || !password) return;
    setBusy(true); setError('');
    try { apply(await ApiService.unlockApp(password)); }
    catch (reason) { setError(String(reason instanceof Error ? reason.message : reason)); setPassword(''); passwordRef.current?.focus(); }
    finally { setBusy(false); }
  };

  return <>
    <div className="contents" inert={blocked || undefined} aria-hidden={blocked || undefined}>
      {(!desktop || !deferUntilUnlock || unlockedOnce) && children}
    </div>
    {blocked && createPortal(<div ref={overlayRef} data-theme={currentTheme.id} data-app-lock-initializing={initializing || undefined} className={`app-lock-gate fixed inset-0 flex min-h-0 flex-col text-main overflow-hidden select-none ${initializing && !primary ? 'bg-transparent' : 'bg-canvas'}`} style={{ zIndex: 2147483646 }} role={initializing ? undefined : 'dialog'} aria-modal={initializing ? undefined : true} aria-label={initializing ? undefined : tr("settings:appLockGate.applicationLock")} onKeyDown={(event) => { event.stopPropagation(); if (event.key === 'Escape') event.preventDefault(); }}>
      {/* Ambient background glow layers */}
      {!(initializing && !primary) && (
        <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden" aria-hidden="true">
          <div className="absolute left-1/2 top-1/3 -translate-x-1/2 -translate-y-1/2 h-[500px] w-[500px] rounded-full bg-info/10 blur-[100px]" />
          <div className="absolute right-1/4 bottom-1/4 h-[350px] w-[350px] rounded-full bg-accent/8 blur-[90px]" />
        </div>
      )}

      {!initializing && <>
      {nativeTitleBar && <MacTitleBar />}
      {primary && !nativeTitleBar && <div className="app-lock-topbar flex h-12 shrink-0 items-center justify-between border-b border-edge/80 bg-surface/80 backdrop-blur-md px-4" data-tauri-drag-region>
        <div className="flex items-center gap-2.5" data-tauri-drag-region>
          <LanMindLogo size="sm" showText subtitle={tr("settings:appLockGate.lanmind")} />
          <span className="hidden sm:inline-flex items-center gap-1 rounded-full border border-info/25 bg-info/10 px-2 py-0.5 text-[11px] font-medium text-info ml-2">
            <ShieldCheck className="h-3 w-3" />{tr("settings:appLockGate.securelyLocked")}</span>
        </div>
        {isTauri() && <div className="flex gap-1 items-center">
          <button type="button" title={tr("settings:appLockGate.minimize")} aria-label={tr("settings:appLockGate.minimizeLockedWindow")} className="window-control-button flex h-8 w-8 items-center justify-center rounded-md" onClick={() => void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow().minimize())}><Minus className="h-4 w-4" /></button>
          <button type="button" title={tr("settings:appLockGate.close")} aria-label={tr("settings:appLockGate.closeLockedWindow")} className="window-control-button window-control-button-close flex h-8 w-8 items-center justify-center rounded-md" onClick={() => void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow().close())}><X className="h-4 w-4" /></button>
        </div>}
      </div>}
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-4 sm:p-6">
        <div data-glass-surface="dialog" className="app-lock-card w-full max-w-[400px] rounded-2xl border border-edge bg-card p-6 sm:p-7 shadow-popover relative">
          <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-info/30 to-transparent" aria-hidden="true" />
          
          <div className="mb-5 flex items-center justify-center">
            <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-info/20 via-accent/15 to-feature/10 text-info border border-info/30 shadow-lg shadow-info/10">
              <LockKeyhole className="h-7 w-7" />
              <div className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-surface border border-edge text-success shadow-xs">
                <ShieldCheck className="h-3 w-3" />
              </div>
            </div>
          </div>

          <h1 className="text-xl font-bold tracking-tight text-center text-main">
            {loadError ? tr("settings:appLockGate.couldNotReadTheLockStatus") : status ? tr("settings:appLockGate.applicationLocked") : tr("settings:appLockGate.readingLockStatus")}
          </h1>

          {!status || loadError ? (
            <div className="mt-4 text-center text-xs text-sub">
              {loadError ? (
                <>
                  <p role="alert" className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-danger font-medium">{localizeMessage(loadError)}</p>
                  <button className="ui-cancel-button mt-4 rounded-xl px-4 py-2 font-medium" onClick={() => void refresh()}>{tr("settings:appLockGate.reload")}</button>
                </>
              ) : (
                <div className="flex flex-col items-center gap-2 py-4">
                  <Loader2 className="h-6 w-6 motion-safe:animate-spin text-info" />
                  <span className="text-quiet text-xs">{tr("settings:appLockGate.checkingSecurityStatus")}</span>
                </div>
              )}
            </div>
          ) : primary ? (
            <form onSubmit={unlock} className="mt-3 space-y-4">
              <p className="text-center text-xs leading-5 text-sub">{tr("settings:appLockGate.enterYourPasswordToContinueUsingLanmind")}</p>
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label htmlFor="app-unlock-password" className="block text-xs font-semibold text-sub">{tr("settings:appLockGate.unlockPassword")}</label>
                  {capsLock && <span className="text-[11px] font-medium text-warning motion-safe:animate-pulse">{tr("settings:appLockGate.capsLockIsOn")}</span>}
                </div>
                <div className="relative flex items-center group">
                  <LockKeyhole className="pointer-events-none absolute left-3.5 h-4 w-4 text-quiet transition-colors group-focus-within:text-info" />
                  <input
                    ref={passwordRef}
                    id="app-unlock-password"
                    aria-label={tr("settings:appLockGate.unlockPassword")}
                    type={visible ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    maxLength={128}
                    disabled={busy}
                    onKeyDown={handleKeyModifier}
                    onKeyUp={handleKeyModifier}
                    onChange={(event) => { setPassword(event.target.value); setError(''); }}
                    placeholder={tr("settings:appLockGate.enterUnlockPassword")}
                    className="h-11 w-full min-w-0 rounded-xl border border-subtle bg-input pl-10 pr-11 text-sm shadow-inner transition-all focus:border-info focus:outline-none focus:ring-2 focus:ring-info/20"
                  />
                  <button
                    type="button"
                    aria-label={visible ? tr("settings:appLockGate.hideUnlockPassword") : tr("settings:appLockGate.showUnlockPassword")}
                    title={visible ? tr("settings:appLockGate.hidePassword") : tr("settings:appLockGate.showPassword")}
                    className="project-toolbar-icon absolute right-2 hover:bg-hover rounded-lg p-1"
                    onClick={() => setVisible(!visible)}
                  >
                    {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              {error && <p role="alert" className="rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2 text-xs font-medium text-danger animate-in fade-in">{localizeMessage(error)}</p>}
              <UiGlassButton
                type="submit"
                disabled={busy || !password}
                className="theme-btn-primary flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold shadow-lg shadow-info/20 transition-all active:scale-[0.99] disabled:opacity-50"
              >
                {busy ? <><Loader2 className="h-4 w-4 motion-safe:animate-spin" />{tr("settings:appLockGate.unlocking")}</> : tr("settings:appLockGate.unlock")}
              </UiGlassButton>
            </form>
          ) : (
            <div className="mt-4 space-y-4 text-center text-xs text-sub">
              <div className="rounded-xl border border-edge bg-canvas/60 p-4">
                <ShieldAlert className="h-5 w-5 text-warning mx-auto mb-2" />
                <p className="font-medium text-main">{tr("settings:appLockGate.enterYourPasswordInTheMainWindow")}</p>
                <p className="mt-1 text-[11px] text-quiet">{tr("settings:appLockGate.unlockingTheMainWindowAlsoUnlocksAll")}</p>
              </div>
              <UiGlassButton
                type="button"
                className="theme-btn-primary flex h-10 w-full items-center justify-center rounded-xl px-4 text-sm font-semibold shadow-md"
                onClick={() => void invoke('reveal_main_window')}
              >
                {tr("settings:appLockGate.openMainWindow")}</UiGlassButton>
            </div>
          )}
        </div>
      </div>
      </>}
    </div>, document.body)}
  </>;
};
