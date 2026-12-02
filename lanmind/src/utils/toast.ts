import { tr } from '../i18n';

export type ToastTone = 'success' | 'info' | 'error';

export interface AppToastDetail {
  id: number;
  message: string;
  tone: ToastTone;
  durationMs: number;
  filePath?: string;
  isExport?: boolean;
}

export const APP_TOAST_EVENT = 'lanmind:toast';
export const CLEAR_EXPORT_TOAST_EVENT = 'lanmind:clear-export-toast';
export const EXPORT_NOTICE_DURATION_MS = 8000;

let nextToastId = 1;
let exportPage = 0;

export function showToast(
  message: string,
  tone: ToastTone = 'success',
  durationMs = 2200,
): void {
  if (typeof window === 'undefined' || !message.trim()) return;
  const detail: AppToastDetail = {
    id: nextToastId++,
    message,
    tone,
    durationMs,
  };
  window.dispatchEvent(new CustomEvent<AppToastDetail>(APP_TOAST_EVENT, { detail }));
}

export function clearExportNotice(): void {
  exportPage++;
  window.dispatchEvent(new Event(CLEAR_EXPORT_TOAST_EVENT));
}

export function beginExportNotice() {
  const page = exportPage;
  return (path: string | null, message = tr('common:fileTransfer.exportSaved')) => {
    if (page !== exportPage) return;
    const detail: AppToastDetail = {
      id: nextToastId++,
      message,
      tone: 'success',
      durationMs: EXPORT_NOTICE_DURATION_MS,
      filePath: path ?? undefined,
      isExport: true,
    };
    window.dispatchEvent(new CustomEvent<AppToastDetail>(APP_TOAST_EVENT, { detail }));
  };
}
