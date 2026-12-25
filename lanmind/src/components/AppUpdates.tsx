import { Channel, invoke } from '@tauri-apps/api/core';
import { ArrowDownToLine, CircleCheck, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { tr, useLocale } from '../i18n';
import { isComposingKeyboardEvent } from '../utils/keyboard';
import { getWorkspaceContext } from '../utils/workspaceContext';
import { UiGlassButton } from './ui/UiGlassButton';

export type UpdateStatus =
  | { phase: 'hidden' | 'busy' | 'current' | 'failed' }
  | { phase: 'downloading'; version: string; received: number; total: number | null }
  | { phase: 'verifying'; version: string }
  | { phase: 'ready'; version: string; ticket: string };

export interface UpdateClient {
  check: (notify: (status: UpdateStatus) => void) => Promise<UpdateStatus>;
  install: (ticket: string) => Promise<void>;
}

const nativeClient: UpdateClient = {
  check(notify) {
    const progress = new Channel<UpdateStatus>();
    progress.onmessage = notify;
    return invoke('check_app_update', { progress });
  },
  install: ticket => invoke('install_app_update', { ticket }),
};

const hidden: UpdateStatus = { phase: 'hidden' };
const UpdateView = createContext<{ status: UpdateStatus; checking: boolean; action: () => void } | null>(null);

function UpdateProgressBar({ label, percent }: { label: string; percent?: number }) {
  return <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
    className="h-1.5 w-full overflow-hidden rounded-full bg-accent/15">
    <div className={`h-full rounded-full bg-accent ${percent === undefined ? 'update-progress-indeterminate' : 'motion-safe:transition-[width]'}`}
      style={{ width: percent === undefined ? '36%' : `${percent}%` }} />
  </div>;
}

function DownloadProgress({ status }: { status: UpdateStatus }) {
  if (status.phase !== 'downloading' && status.phase !== 'verifying') return null;
  const percent = status.phase === 'downloading' && status.total
    ? Math.min(100, Math.floor(100 * status.received / status.total)) : undefined;
  const label = status.phase === 'verifying' ? tr('settings:update.verifying') : tr('settings:update.downloading');
  return <div className="space-y-2 text-xs text-main">
    <div className="flex items-center gap-2"><ArrowDownToLine className="h-4 w-4 text-info" />{label} · v{status.version}
      <span className="ml-auto font-mono tabular-nums text-sub">{percent !== undefined ? `${percent}%` : status.phase === 'downloading' ? `${(status.received / 1048576).toFixed(1)} MiB` : null}</span>
    </div>
    <UpdateProgressBar label={label} percent={percent} />
  </div>;
}

export function AboutUpdates() {
  useLocale();
  const view = useContext(UpdateView);
  if (!view || view.status.phase === 'hidden') return null;
  const { status, checking, action } = view;
  const ready = status.phase === 'ready';
  return <div className="settings-card rounded-2xl border border-edge bg-canvas/80 p-4 text-xs">
    {status.phase === 'downloading' || status.phase === 'verifying' ? <DownloadProgress status={status} /> :
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-sub"><RefreshCw className={`h-4 w-4 text-info ${checking ? 'motion-safe:animate-spin' : ''}`} />
          {ready ? tr('settings:update.ready', { version: status.version }) : status.phase === 'failed' ? tr('settings:update.failed') : tr('settings:update.current')}
        </span>
        <button type="button" disabled={checking} className="glass-action rounded-lg border border-subtle px-3 py-1.5 text-main hover:bg-hover" onClick={action}>
          {ready ? tr('settings:update.review') : tr('settings:update.check')}
        </button>
      </div>}
  </div>;
}

function UpdateDialog({ version, checking, installing, error, dismiss, confirm }: {
  version: string; checking: boolean; installing: boolean; error: string; dismiss: () => void; confirm: () => void;
}) {
  const title = useId();
  const description = useId();
  const later = useRef<HTMLButtonElement>(null);
  const install = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const focus = document.activeElement;
    return () => { if (focus instanceof HTMLElement && focus.isConnected) focus.focus(); };
  }, []);
  useEffect(() => { (installing ? dialog.current : later.current)?.focus(); }, [installing]);
  return createPortal(<div className="fixed inset-0 z-[150] flex items-center justify-center bg-overlay p-5 backdrop-blur-sm"
    onPointerDown={event => { if (event.currentTarget === event.target) event.preventDefault(); }}>
    <div data-glass-surface="dialog" role="dialog" ref={dialog} tabIndex={-1} aria-modal="true" aria-busy={installing}
      aria-labelledby={title} aria-describedby={description}
      className="w-full max-w-sm rounded-2xl border border-edge bg-surface p-5 text-main shadow-popover outline-none"
      onKeyDown={event => {
        event.stopPropagation();
        if (isComposingKeyboardEvent(event.nativeEvent)) return;
        if (event.key === 'Escape' && !installing) dismiss();
        if (event.key === 'Tab') {
          event.preventDefault();
          if (!installing) (event.target === later.current ? install.current : later.current)?.focus();
        }
      }}>
      <div className="mb-4 flex items-center gap-3">
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-accent/10 text-info">
          {installing ? <Loader2 className="h-5 w-5 motion-safe:animate-spin" /> : <CircleCheck className="h-5 w-5" />}
        </span>
        <div><h2 id={title} className="text-base font-bold">{installing ? tr('settings:update.installing') : tr('settings:update.ready', { version })}</h2>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-success"><ShieldCheck className="h-3.5 w-3.5" />{tr('settings:update.verified')}</p>
        </div>
      </div>
      <p id={description} className="text-sm leading-6 text-sub">{installing ? tr('settings:update.restarting') : tr('settings:update.confirm')}</p>
      {error && <p className="mt-2 text-xs text-danger" role="alert">{error}</p>}
      {installing ? <div className="mt-5"><UpdateProgressBar label={tr('settings:update.installing')} /></div> :
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" ref={later} className="glass-action rounded-lg border border-subtle px-3 py-2 text-xs text-sub hover:bg-hover" onClick={dismiss}>{tr('settings:update.later')}</button>
          <UiGlassButton type="button" ref={install} disabled={checking} className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-on-accent hover:opacity-90 disabled:opacity-50" onClick={confirm}>{tr('settings:update.install')}</UiGlassButton>
        </div>}
    </div>
  </div>, document.body);
}

export function AppUpdates({ enabled, children, client = nativeClient }: {
  enabled: boolean; children: React.ReactNode; client?: UpdateClient;
}) {
  useLocale();
  const [status, setStatus] = useState<UpdateStatus>(hidden);
  const [checking, setChecking] = useState(false);
  const [open, setOpen] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState('');
  const dismissed = useRef('');
  const running = useRef(false);
  const committing = useRef(false);
  const epoch = useRef(0);
  const retry = useRef<number | undefined>(undefined);
  const check = useCallback(async function refresh() {
    if (!enabled || running.current || !navigator.onLine) return;
    window.clearTimeout(retry.current);
    if (committing.current) {
      // Preserve a reconnect or unlock that occurred during installation.
      retry.current = window.setTimeout(refresh, 10000);
      return;
    }
    const request = ++epoch.current;
    running.current = true;
    setChecking(true);
    let delay = 6 * 60 * 60 * 1000;
    try {
      const next = await client.check(progress => {
        if (request === epoch.current && running.current) setStatus(progress);
      });
      if (request !== epoch.current) return;
      if (next.phase === 'busy') { delay = 10000; return; }
      if (next.phase === 'hidden') delay = 15 * 60 * 1000;
      setStatus(next);
      setOpen(next.phase === 'ready' && dismissed.current !== next.version);
      setError('');
    } catch {
      if (request === epoch.current) { setStatus(hidden); setOpen(false); }
      delay = 15 * 60 * 1000;
    } finally {
      if (request === epoch.current) {
        running.current = false;
        setChecking(false);
        retry.current = window.setTimeout(refresh, delay);
      }
    }
  }, [client, enabled]);
  useEffect(() => {
    if (!enabled) return;
    const reset = () => {
      window.clearTimeout(retry.current);
      epoch.current++;
      running.current = false;
      if (!committing.current) { setStatus(hidden); setOpen(false); setChecking(false); }
    };
    retry.current = window.setTimeout(check, 1800);
    window.addEventListener('online', check);
    window.addEventListener('offline', reset);
    return () => {
      reset();
      window.removeEventListener('online', check);
      window.removeEventListener('offline', reset);
    };
  }, [check, enabled]);
  const confirm = async () => {
    if (committing.current || running.current || status.phase !== 'ready') return;
    committing.current = true;
    const request = epoch.current;
    const interrupted = () => {
      if (request === epoch.current && navigator.onLine) return false;
      committing.current = false;
      setStatus(hidden);
      setOpen(false);
      return true;
    };
    setError('');
    try {
      const scope = getWorkspaceContext();
      const canClose = window.dispatchEvent(new Event('lanmind:prepare-update', { cancelable: true }));
      const blocked = !canClose || (scope && (await import('./wiki/wikiPersistence')).wikiCleanupBlocked(scope, true));
      if (interrupted()) return;
      if (blocked) {
        committing.current = false;
        setError(tr('settings:update.saveFirst'));
        return;
      }
      setInstalling(true);
      await client.install(status.ticket);
    } catch {
      setInstalling(false);
      if (interrupted()) return;
      committing.current = false;
      setError(tr('settings:update.installFailed'));
    }
  };
  return <UpdateView.Provider value={enabled ? { status, checking, action: () => status.phase === 'ready' ? setOpen(true) : void check() } : null}>
    {children}
    {enabled && (status.phase === 'downloading' || status.phase === 'verifying') &&
      <div data-glass-surface="dialog" className="pointer-events-none fixed bottom-5 right-5 z-[95] w-72 max-w-[90vw] rounded-xl border border-edge bg-surface p-4 shadow-popover" role="status">
        <DownloadProgress status={status} />
      </div>}
    {enabled && open && status.phase === 'ready' && <UpdateDialog version={status.version} checking={checking} installing={installing} error={error}
      dismiss={() => { if (!committing.current) { dismissed.current = status.version; setOpen(false); setError(''); } }} confirm={() => void confirm()} />}
  </UpdateView.Provider>;
}
