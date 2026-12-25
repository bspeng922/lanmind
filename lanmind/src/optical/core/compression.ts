import { compress, decompress, init } from '@bokuweb/zstd-wasm';

let ready: Promise<void> | undefined;

async function ensureReady(): Promise<void> {
  ready ??= (async () => {
    let timer: ReturnType<typeof globalThis.setTimeout> | undefined;
    try {
      await Promise.race([
        init(),
        new Promise<never>((_, reject) => {
          timer = globalThis.setTimeout(() => reject(new Error('ZSTD_INIT_TIMEOUT')), 15_000);
        }),
      ]);
    } finally {
      if (timer !== undefined) globalThis.clearTimeout(timer);
    }
  })().catch((error) => {
    ready = undefined;
    throw error;
  });
  await ready;
}

export async function zstdCompress(bytes: Uint8Array): Promise<Uint8Array> {
  await ensureReady();
  return new Uint8Array(compress(bytes, 3));
}

export async function zstdDecompress(bytes: Uint8Array, expectedLength: number): Promise<Uint8Array> {
  // Validate the frame before the WASM wrapper allocates its output. Unknown
  // lengths use the block budget. Declared lengths must match it exactly.
  if (!Number.isSafeInteger(expectedLength) || expectedLength < 1 || expectedLength > 4 * 1024 * 1024 ||
      bytes.length < 6 || bytes.length > 4 * 1024 * 1024 + 16) throw new Error('DECOMPRESS_FAILED');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const flags = bytes[4];
  const single = (flags & 32) !== 0;
  const offset = (single ? 5 : 6) + [0, 1, 2, 4][flags & 3];
  const size = [single ? 1 : 0, 2, 4, 8][flags >>> 6];
  if (view.getUint32(0, true) !== 0xfd2fb528 || (flags & 8) || offset + size + 3 > bytes.length) {
    throw new Error('DECOMPRESS_FAILED');
  }
  if (size) {
    const declared = size === 1 ? bytes[offset] : size === 2 ? view.getUint16(offset, true) + 256 : view.getUint32(offset, true);
    if (declared !== expectedLength || (size === 8 && view.getUint32(offset + 4, true))) throw new Error('DECOMPRESS_FAILED');
  }
  await ensureReady();
  const result = new Uint8Array(decompress(bytes, { defaultHeapSize: expectedLength }));
  if (result.length !== expectedLength) throw new Error('DECOMPRESS_FAILED');
  return result;
}

export async function chooseCompression(raw: Uint8Array): Promise<{ compression: 0 | 1; bytes: Uint8Array }> {
  try {
    const compressed = await zstdCompress(raw);
    const minimumSavings = Math.max(64, Math.ceil(raw.length * 0.01));
    if (compressed.length <= raw.length - minimumSavings) return { compression: 1, bytes: compressed };
  } catch (cause) {
    console.warn('zstd compression unavailable, falling back to raw uncompressed block:', cause);
  }
  return { compression: 0, bytes: raw.slice() };
}
