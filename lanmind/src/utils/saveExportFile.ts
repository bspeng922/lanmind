import { isTauri } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';
import { writeFile } from '@tauri-apps/plugin-fs';

export async function saveExportFile(data: Uint8Array | Blob, filename: string, mime: string): Promise<{ path: string | null } | null> {
  if (isTauri()) {
    const extension = filename.split('.').pop()!;
    const path = await save({ defaultPath: filename, filters: [{ name: extension.toUpperCase(), extensions: [extension] }] });
    if (!path) return null;
    await writeFile(path, data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data);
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
