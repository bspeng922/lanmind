import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { tr } from '../i18n';
import { APP_TOAST_EVENT, type AppToastDetail } from '../utils/toast';
import { OpenExportFolderButton } from './common/OpenExportFolderButton';

export const AppToastHost: React.FC = () => {
  const [toast, setToast] = useState<AppToastDetail | null>(null);
  const [exportToast, setExportToast] = useState<AppToastDetail | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    const handleToast = (event: Event) => {
      const detail = (event as CustomEvent<AppToastDetail>).detail;
      if (!detail?.message) return;
      if (detail.filePath) {
        previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setExportToast(detail);
        return;
      }
      if (timer !== undefined) window.clearTimeout(timer);
      setToast(detail);
      timer = window.setTimeout(() => {
        setToast((current) => (current?.id === detail.id ? null : current));
      }, Math.max(800, detail.durationMs || 2200));
    };
    window.addEventListener(APP_TOAST_EVENT, handleToast);
    return () => {
      window.removeEventListener(APP_TOAST_EVENT, handleToast);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);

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
          <div key={item.id} className="flex max-w-full flex-wrap items-center gap-2 rounded-xl border border-edge bg-elevated px-3.5 py-2 text-xs font-medium text-main shadow-popover motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-150">
            <Icon className={`h-4 w-4 shrink-0 ${iconClass}`} aria-hidden="true" />
            <span>{item.message}</span>
            <OpenExportFolderButton path={item.filePath} />
            {item.filePath && (
              <button type="button" className="pointer-events-auto rounded p-1 text-sub hover:bg-hover hover:text-main" aria-label={tr('common:fileTransfer.dismissNotification')} onClick={(event) => {
                if (document.activeElement === event.currentTarget) previousFocus.current?.focus({ preventScroll: true });
                setExportToast(null);
              }}>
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
