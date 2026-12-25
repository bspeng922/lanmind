import { Unzip, UnzipInflate, zipSync } from 'fflate';
import mammoth from 'mammoth/mammoth.browser';

// Count actual streamed output and rebuild the package from the checked entries.
// Both renderers must see exactly the same data as the budget check.
const MiB = 1024 * 1024;
function checkedPackage(buffer: ArrayBuffer): Uint8Array {
  if (buffer.byteLength > 32 * MiB) throw new Error('size');
  const entries: Record<string, Uint8Array> = Object.create(null);
  const names = new Set<string>();
  let total = 0;
  let unfinished = 0;
  const zip = new Unzip(file => {
    const name = file.name;
    const key = name.toLowerCase();
    if (!name || names.has(key) || names.size >= 2048 || name.includes('\\') || name.startsWith('/') || name.split('/').includes('..')) throw new Error('entry');
    names.add(key);
    if (name.endsWith('/')) return;
    const max = key.endsWith('.xml') ? 8 * MiB : 24 * MiB;
    if ((file.originalSize ?? 0) > max) throw new Error('size');
    let size = 0;
    unfinished++;
    const chunks: Uint8Array[] = [];
    file.ondata = (error, data, final) => {
      if (error) throw error;
      size += data.length;
      total += data.length;
      if (size > max || total > 64 * MiB) throw new Error('size');
      chunks.push(data);
      if (!final) return;
      const bytes = new Uint8Array(size);
      let pos = 0;
      for (const chunk of chunks) { bytes.set(chunk, pos); pos += chunk.length; }
      if (key.endsWith('.xml')) {
        let tags = 0;
        for (const byte of bytes) if (byte === 60 && ++tags > 150000) throw new Error('complexity');
      }
      entries[name] = bytes;
      unfinished--;
    };
    file.start();
  });
  zip.register(UnzipInflate);
  const input = new Uint8Array(buffer);
  for (let offset = 0; offset < input.length; offset += 8192) {
    zip.push(input.subarray(offset, offset + 8192), offset + 8192 >= input.length);
  }
  if (unfinished || !entries['word/document.xml'] || !entries['[Content_Types].xml']) throw new Error('format');
  return zipSync(entries, { level: 0 });
}

self.onmessage = async ({ data }: MessageEvent<{ buffer: ArrayBuffer; flow: boolean }>) => {
  try {
    const bytes = checkedPackage(data.buffer);
    if (data.flow) {
      const result = await mammoth.convertToHtml({ arrayBuffer: bytes.buffer });
      self.postMessage({ html: result.value });
    } else {
      self.postMessage({ buffer: bytes.buffer }, { transfer: [bytes.buffer] });
    }
  } catch {
    self.postMessage({ failed: true });
  }
};
