import { tr } from '../i18n';

export type ToastTone = 'success' | 'info' | 'error';

export interface AppToastDetail {
  id: number;
  message: string;
  tone: ToastTone;
  durationMs: number;
  filePath?: string;
}

export const APP_TOAST_EVENT = 'lanmind:toast';

let nextToastId = 1;

export function showToast(
  message: string,
  tone: ToastTone = 'success',
  durationMs = 2200,
  filePath?: string,
): void {
  if (typeof window === 'undefined' || !message.trim()) return;
  const detail: AppToastDetail = {
    id: nextToastId++,
    message,
    tone,
    durationMs,
    filePath,
  };
  window.dispatchEvent(new CustomEvent<AppToastDetail>(APP_TOAST_EVENT, { detail }));
}

export function showExportSaved(path: string | null, message = tr('common:fileTransfer.exportSaved')): void {
  showToast(message, 'success', 2200, path ?? undefined);
}
