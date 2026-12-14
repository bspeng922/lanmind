import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { tr } from '../i18n';
import { APP_TOAST_EVENT, CLEAR_EXPORT_TOAST_EVENT, type AppToastDetail } from '../utils/toast';
import { OpenExportFolderButton } from './common/OpenExportFolderButton';

export const AppToastHost: React.FC = () => {
  const [toast, setToast] = useState<AppToastDetail | null>(null);
  const [exportToast, setExportToast] = useState<AppToastDetail | null>(null);
  const [exportHasFocus, setExportHasFocus] = useState(false);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    const handleToast = (event: Event) => {
      const detail = (event as CustomEvent<AppToastDetail>).detail;
      if (!detail?.message) return;
      if (detail.isExport) {
        previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setExportHasFocus(false);
        setExportToast(detail);
        return;
      }
      if (timer !== undefined) window.clearTimeout(timer);
      setToast(detail);
      timer = window.setTimeout(() => {
        setToast((current) => (current?.id === detail.id ? null : current));
      }, Math.max(800, detail.durationMs || 2200));
    };
    const clearExportToast = () => {
      setExportToast(null);
      setExportHasFocus(false);
      previousFocus.current = null;
    };
    window.addEventListener(APP_TOAST_EVENT, handleToast);
    window.addEventListener(CLEAR_EXPORT_TOAST_EVENT, clearExportToast);
    return () => {
      window.removeEventListener(APP_TOAST_EVENT, handleToast);
      window.removeEventListener(CLEAR_EXPORT_TOAST_EVENT, clearExportToast);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!exportToast || exportHasFocus) return;
    const timer = window.setTimeout(() => {
      setExportToast((current) => (current?.id === exportToast.id ? null : current));
    }, exportToast.durationMs);
    return () => window.clearTimeout(timer);
  }, [exportToast, exportHasFocus]);

  const dismissExportToast = (id: number, button: HTMLButtonElement) => {
    if (document.activeElement === button) previousFocus.current?.focus({ preventScroll: true });
    setExportToast((current) => (current?.id === id ? null : current));
  };

  if (typeof document === 'undefined') return null;
  const announcement = toast ?? exportToast;

  return createPortal(
    <div
      className="pointer-events-none fixed bottom-6 left-1/2 z-[160] flex w-max max-w-full -translate-x-1/2 flex-col items-center gap-2 px-4"
    >
      <span role="status" className="sr-only">{announcement?.message}</span>
      {[toast, exportToast].map((item) => {
        if (!item) return null;
        const Icon = item.tone === 'error' ? AlertCircle : item.tone === 'info' ? Info : CheckCircle2;
        const iconClass = item.tone === 'error' ? 'text-danger' : item.tone === 'info' ? 'text-accent-text' : 'text-success';
        return (
          <div
            key={item.id}
            onFocus={item.isExport ? () => setExportHasFocus(true) : undefined}
            onBlur={item.isExport ? (event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setExportHasFocus(false);
            } : undefined}
            data-glass-surface="popover" className="app-toast flex max-w-full flex-wrap items-center gap-2 rounded-xl border border-edge bg-elevated px-3.5 py-2 text-xs font-medium text-main shadow-popover motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-150"
          >
            <Icon className={`h-4 w-4 shrink-0 ${iconClass}`} aria-hidden="true" />
            <span>{item.message}</span>
            <OpenExportFolderButton path={item.filePath} onOpened={(button) => dismissExportToast(item.id, button)} />
            {item.isExport && (
              <button type="button" className="pointer-events-auto rounded p-1 text-sub hover:bg-hover hover:text-main" aria-label={tr('common:fileTransfer.dismissNotification')} onClick={(event) => dismissExportToast(item.id, event.currentTarget)}>
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        );
      })}
    </div>,
    document.body,
  );
};
