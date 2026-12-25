import { tr } from '../i18n/core';
import { isTauri } from '@tauri-apps/api/core';
import { selectNativePath } from './nativeSelection';

/**
 * Automatically format file size with appropriate dynamic units (B, KB, MB, GB).
 */
export function formatFileSize(bytes: number | undefined | null): string {
  if (!bytes || bytes <= 0 || isNaN(bytes)) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

type ReadProgress = (loaded: number, total: number) => void;

function readBlob(blob: Blob, method: 'readAsDataURL' | 'readAsText', onProgress?: ReadProgress): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Unexpected file reader result'));
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read blob'));
    reader.onabort = () => reject(reader.error || new Error('File reading cancelled'));
    if (onProgress) reader.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded, event.total);
    };
    reader[method](blob);
  });
}

export function blobToDataUrl(blob: Blob, onProgress?: ReadProgress): Promise<string> {
  return readBlob(blob, 'readAsDataURL', onProgress);
}

export function blobToText(blob: Blob, onProgress?: ReadProgress): Promise<string> {
  return readBlob(blob, 'readAsText', onProgress);
}

/**
 * Universal file download function that works in both desktop Tauri (native save dialog + disk write)
 * and web browser (Blob + Object URL fallback).
 */
export async function downloadFile(dataUrl: string | undefined, name: string): Promise<string | null> {
  if (!dataUrl) {
    alert(tr("common:fileTransfer.invalidFileData"));
    return null;
  }

  if (isTauri()) {
    try {
      let resolvedUrl = dataUrl;
      if (!dataUrl.startsWith('data:')) {
        const url = new URL(dataUrl, location.href);
        if (!['blob:', 'https:', 'http:'].includes(url.protocol)) throw new Error('Unsupported file source');
        const resp = await fetch(url, { credentials: 'omit', redirect: 'error' });
        if (!resp.ok) throw new Error('download failed');
        resolvedUrl = await blobToDataUrl(await resp.blob());
      }

      const destination = await selectNativePath('save_file_to_path', {
        defaultPath: name,
        title: tr("common:fileTransfer.saveFile", { value0: name }),
      });
      if (!destination) return null; // User cancelled

      const { invoke } = await import('../services/api');
      await invoke('save_file_to_path', {
        dataUrl: resolvedUrl,
        destinationPath: destination,
      });

      return destination;
    } catch (err: any) {
      console.error('Download file failed', err);
      alert(err?.message || tr("common:fileTransfer.couldNotSaveFile"));
      throw err;
    }
  }

  // Browser fallback
  try {
    if (dataUrl.startsWith('data:')) {
      const commaIdx = dataUrl.indexOf(',');
      const header = dataUrl.slice(0, commaIdx);
      const raw = dataUrl.slice(commaIdx + 1);
      const mime = header.match(/:(.*?);/)?.[1] || 'application/octet-stream';
      const binaryStr = atob(raw);
      const len = binaryStr.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: mime });
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = name;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      return name;
    }

    const response = await fetch(dataUrl);
    if (!response.ok) throw new Error('download failed');
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = name;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    return name;
  } catch {
    alert(tr('common:fileTransfer.couldNotSaveFile'));
    return null;
  }
}
