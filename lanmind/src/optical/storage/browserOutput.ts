import type { OpticalReceiverSession } from '../core/receive';

const OUTPUT_DIRECTORY = 'lanmind-optical-downloads';

export function supportsBrowserOutput(): boolean {
  return typeof navigator.storage?.getDirectory === 'function'
    && typeof globalThis.FileSystemFileHandle?.prototype.createWritable === 'function';
}

export async function prepareBrowserOutput(session: Pick<OpticalReceiverSession, 'writeFile'>) {
  const root = await navigator.storage.getDirectory();
  const directory = await root.getDirectoryHandle(OUTPUT_DIRECTORY, { create: true });
  const expireBefore = Date.now() - 24 * 60 * 60 * 1000;
  const entries = (directory as FileSystemDirectoryHandle & { keys?(): AsyncIterable<string> }).keys?.();
  if (entries) {
    for await (const old of entries) {
      if (/^\d+-[\w-]+$/.test(old) && Number(old.split('-')[0]) < expireBefore) {
        await directory.removeEntry(old).catch(() => {});
      }
    }
  }
  const key = `${Date.now()}-${crypto.randomUUID()}`;
  const remove = () => directory.removeEntry(key).catch(() => {});
  try {
    const handle = await directory.getFileHandle(key, { create: true });
    const result = await session.writeFile(await handle.createWritable());
    const url = URL.createObjectURL(await handle.getFile());
    return {
      url, name: result.name,
      dispose() {
        URL.revokeObjectURL(url);
        void remove();
      },
    };
  } catch (error) {
    await remove();
    throw error;
  }
}
