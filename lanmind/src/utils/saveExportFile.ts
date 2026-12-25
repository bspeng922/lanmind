import { isTauri } from '@tauri-apps/api/core';
import { invoke } from '@tauri-apps/api/core';
import { selectNativePath } from './nativeSelection';

export async function saveExportFile(data: Uint8Array | Blob, filename: string, mime: string): Promise<{ path: string | null } | null> {
  if (isTauri()) {
    const extension = filename.split('.').pop()!;
    const { ensureWorkspaceContext } = await import('../services/api');
    const context = await ensureWorkspaceContext();
    const path = await selectNativePath('save_binary_export', { defaultPath: filename, filters: [{ name: extension.toUpperCase(), extensions: [extension] }] });
    if (!path) return null;
    await invoke('save_binary_export', data instanceof Blob ? await data.arrayBuffer() : data, {
      headers: { 'x-lanmind-path': encodeURIComponent(path), 'x-lanmind-workspace': encodeURIComponent(JSON.stringify(context)) },
    });
    return { path };
  }
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: mime }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return { path: null };
}
