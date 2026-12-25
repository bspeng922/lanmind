/** Workspace-scoped binary cache. Public viewers always use revocable server URLs. */
import { createId } from '../../utils/createId';
import { cleanupFeature, getWorkspaceContext, scopedStorageKey, type WorkspaceContext } from '../../utils/workspaceContext';
const DB_NAME = 'lanmind_wiki_assets_v1';
const STORE = 'scoped-assets';
interface StoredAssetRecord {
    key: string;
    scope: string;
    path: string;
    blob: Blob;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    createdAt: number;
}
const objectUrlCache = new Map<string, {
    url: string;
    path: string;
}>();
// Keep only strings after eviction, so old editor callbacks can still canonicalize URLs.
const canonicalUrls = new Map<string, string>();
let dbPromise: Promise<IDBDatabase> | null = null;
let exportsInProgress = 0;
const scopeKey = () => scopedStorageKey('wiki-assets');
const publicShare = () => typeof location !== 'undefined' ? new URLSearchParams(location.search).get('share') : null;
const publicView = () => typeof location !== 'undefined' && ['wiki', 'share'].some(key => new URLSearchParams(location.search).has(key));
const assetKey = (path: string, scope = scopeKey()) => JSON.stringify([scope, path]);
function candidates(path: string): string[] {
    path = path.replace(/^(?:\.\.?\/)+/, '').replace(/^\/+/, '');
    try {
        return [...new Set([path, decodeURIComponent(path.replace(/%(?![\da-f]{2})/gi, '%25'))])];
    }
    catch {
        return [path];
    }
}
export function encodeWikiAssetPath(path: string): string {
    return path.split('/').map(part => encodeURIComponent(part)
        .replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16)}`)).join('/');
}
function serverUrl(path: string): string {
    const clean = candidates(path).at(-1)!.split('/').map(part => encodeURIComponent(part)).join('/');
    const share = publicShare();
    return `/${clean}${share ? `?share=${encodeURIComponent(share)}` : ''}`;
}
export function canonicalizeWikiAssetUrls(markdown: string): string {
    for (const [url, path] of canonicalUrls)
        if (markdown.includes(url))
            markdown = markdown.split(url).join(path);
    return markdown;
}
function getDb(): Promise<IDBDatabase> {
    if (!dbPromise)
        dbPromise = new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, 3);
            req.onupgradeneeded = () => {
                const store = req.result.objectStoreNames.contains(STORE)
                    ? req.transaction!.objectStore(STORE)
                    : req.result.createObjectStore(STORE, { keyPath: 'key' });
                if (!store.indexNames.contains('scope')) store.createIndex('scope', 'scope');
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => { dbPromise = null; reject(req.error); };
        });
    return dbPromise;
}
// Some WebKit data stores cannot persist Blob objects (including private
// sessions). Keep supporting the original representation on reads.
function decoded(record: StoredAssetRecord): StoredAssetRecord {
    const value: unknown = record.blob;
    return value instanceof ArrayBuffer
        ? { ...record, blob: new Blob([value], { type: record.mimeType }) }
        : record;
}
async function records(scope = scopeKey()): Promise<StoredAssetRecord[]> {
    const db = await getDb();
    return new Promise((resolve, reject) => {
        const req = db.transaction(STORE).objectStore(STORE).index('scope').getAll(scope);
        req.onsuccess = () => resolve((req.result as StoredAssetRecord[]).map(decoded));
        req.onerror = () => reject(req.error);
    });
}
async function put(record: StoredAssetRecord): Promise<void> {
    try {
        await persistRecord(record);
    } catch (error) {
        // Retry only a serialization failure. Quota and I/O errors must surface.
        if (error instanceof DOMException && !['DataCloneError', 'UnknownError', 'DataError'].includes(error.name)) throw error;
        await persistRecord({ ...record, blob: await record.blob.arrayBuffer() });
    }
}
async function persistRecord(record: StoredAssetRecord | (Omit<StoredAssetRecord,'blob'> & { blob: ArrayBuffer })): Promise<void> {
    const db = await getDb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
    });
}

export async function listCachedWikiAssetPaths(): Promise<Set<string>> {
    const scope = scopeKey();
    const db = await getDb();
    return new Promise((resolve, reject) => {
        const req = db.transaction(STORE).objectStore(STORE).index('scope').getAllKeys(scope);
        req.onsuccess = () => {
            try {
                resolve(new Set(req.result.map(key => JSON.parse(String(key))[1])));
            } catch (error) {
                reject(error);
            }
        };
        req.onerror = () => reject(req.error);
    });
}

export async function readCachedWikiAsset(path: string): Promise<Blob | null> {
    const scope = scopeKey();
    const record = await load(path, scope);
    return scope === scopeKey() && record?.blob instanceof Blob ? record.blob : null;
}
async function load(path: string, scope = scopeKey()): Promise<StoredAssetRecord | null> {
    if (publicView())
        return null;
    const db = await getDb();
    for (const candidate of candidates(path)) {
        const record = await new Promise<StoredAssetRecord | null>((resolve, reject) => {
            const req = db.transaction(STORE).objectStore(STORE).get(assetKey(candidate, scope));
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error);
        });
        if (record)
            return decoded(record);
    }
    // Legacy records are quarantined. Claim only references in the original user's
    // scoped pages/history, never by filename alone or from a public share.
    if (scope !== scopeKey()) return null;
    const context = getWorkspaceContext();
    if (context && context.workspaceId === context.originalWorkspaceId && context?.userId === context?.originalUserId && db.objectStoreNames.contains('assets')) {
        const prefix = scopedStorageKey('', context);
        const texts = Object.keys(localStorage).filter(k => k.startsWith(prefix)).map(k => localStorage.getItem(k) || '');
        for (const candidate of candidates(path)) {
            if (!texts.some(text => text.includes(candidate)))
                continue;
            const legacy = await new Promise<StoredAssetRecord | null>(resolve => {
                const req = db.transaction('assets').objectStore('assets').get(candidate);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => resolve(null);
            });
            if (legacy) {
                const record = decoded({ ...legacy, scope, key: assetKey(candidate, scope) });
                await put(record);
                return record;
            }
        }
    }
    return null;
}
function cacheUrl(path: string, blob: Blob, scope: string): string {
    const key = assetKey(path, scope);
    const cached = objectUrlCache.get(key);
    if (cached)
        return cached.url;
    const url = URL.createObjectURL(blob);
    objectUrlCache.set(key, { url, path });
    canonicalUrls.set(url, encodeWikiAssetPath(path));
    return url;
}
/** Release detached preview URLs without interrupting mounted editors or exports. */
export function releaseUnusedWikiAssetUrls(force = false): void {
    if (exportsInProgress || objectUrlCache.size === 0)
        return;
    const mounted = new Set(typeof document === 'undefined' ? [] : Array.from(document.querySelectorAll('[src],[href]')).flatMap(n => [n.getAttribute('src'), n.getAttribute('href')]));
    for (const [key, { url }] of objectUrlCache)
        if (force || !mounted.has(url)) {
            URL.revokeObjectURL(url);
            objectUrlCache.delete(key);
        }
}
if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => releaseUnusedWikiAssetUrls(true));
    window.addEventListener('workspace:invalidated', () => releaseUnusedWikiAssetUrls(true));
    window.setInterval(() => releaseUnusedWikiAssetUrls(), 10000);
}
type ReportFileProgress = import('../../hooks/useFileProgress').ReportFileProgress;
type AssetProgress = (loaded?: number, total?: number) => void;

function uploadAsset(url: string, blob: Blob, onProgress: AssetProgress): Promise<void> {
    return new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        onProgress(0, blob.size);
        request.upload.onprogress = (event) => {
            if (event.lengthComputable) onProgress(event.loaded, event.total);
        };
        request.upload.onload = () => onProgress();
        request.onload = () => {
            if (request.status >= 200 && request.status < 300) resolve();
            else reject(new Error(`Asset upload failed (${request.status})`));
        };
        request.onerror = request.onabort = () => reject(new Error('Asset upload failed'));
        request.open('POST', url);
        request.send(blob);
    });
}
export async function persistAssetToBackend(path: string, blob: Blob, scope = scopeKey(), onProgress?: AssetProgress): Promise<void> {
    if (publicView())
        throw new Error('Public viewers cannot upload assets');
    if (scope !== scopeKey())
        throw new Error('Workspace changed');
    const name = candidates(path).at(-1)!.replace(/^assets\//, '');
    if ('__TAURI_INTERNALS__' in window) {
        const { invoke } = await import('../../services/api');
        const { blobToDataUrl } = await import('../../utils/fileTransfer');
        onProgress?.(0, blob.size);
        const dataUrl = await blobToDataUrl(blob, onProgress);
        const base64Content = dataUrl.slice(dataUrl.indexOf(',') + 1);
        if (scope !== scopeKey())
            throw new Error('Workspace changed');
        onProgress?.();
        await invoke('save_wiki_asset', { name, base64Content });
    }
    else {
        const url = `/api/wiki/assets/${encodeURIComponent(name)}`;
        if (onProgress) return uploadAsset(url, blob, onProgress);
        const res = await fetch(url, { method: 'POST', body: blob });
        if (!res.ok)
            throw new Error(`Asset upload failed (${res.status})`);
    }
}
export async function syncWikiDocumentAssets(markdown: string, report?: ReportFileProgress, isCurrent = () => true): Promise<void> {
    const scope = scopeKey();
    const { renderWikiMarkdown } = await import('./wikiMarkdown');
    const host = document.createElement('div');
    host.innerHTML = renderWikiMarkdown(markdown);
    const paths = new Set(Array.from(host.querySelectorAll('img[src],a[href]')).map(n => n.getAttribute(n.tagName === 'IMG' ? 'src' : 'href') || '').filter(p => /^(?:\.\.?\/)*assets\//.test(p)));
    for (const [index, path] of Array.from(paths).entries()) {
        if (!isCurrent()) return;
        const record = await load(path, scope);
        if (!isCurrent()) return;
        if (record) {
            const position = { name: record.fileName, index: index + 1, count: paths.size };
            report?.(position);
            await persistAssetToBackend(record.path, record.blob, scope, report && ((loaded, total) => report({ ...position, loaded, total })));
        }
        else if (!await getWikiAssetBlob(path))
            throw new Error(`Attachment unavailable: ${path}`);
        if (scope !== scopeKey())
            throw new Error('Workspace changed');
    }
}
export function sanitizeAssetFileName(raw: string): string { return raw.trim().replace(/[\\/:*?"<>|\r\n]/g, '_').replace(/\s+/g, '_') || 'file'; }
export async function saveWikiAsset(blob: File | Blob, originalName?: string, onProgress?: AssetProgress): Promise<{
    assetPath: string;
    fileName: string;
    sizeBytes: number;
}> {
    if (publicView())
        throw new Error('Public viewers cannot upload assets');
    const scope = scopeKey();
    const fileName = sanitizeAssetFileName(originalName || (blob instanceof File ? blob.name : 'asset.bin'));
    const path = `assets/asset_${createId()}_${fileName}`;
    await put({ key: assetKey(path, scope), scope, path, blob, fileName, mimeType: blob.type || 'application/octet-stream', sizeBytes: blob.size, createdAt: Date.now() });
    try {
        await persistAssetToBackend(path, blob, scope, onProgress);
    } catch (error) {
        console.warn('Attachment upload will be retried before sharing', error);
    }
    return { assetPath: path, fileName, sizeBytes: blob.size };
}
export async function getWikiAssetBlob(path: string): Promise<Blob | null> {
    const scope = scopeKey();
    try {
        const local = await load(path, scope).catch(() => null);
        if (scope !== scopeKey())
            return null;
        if (local)
            return local.blob;
        if (!publicView() && '__TAURI_INTERNALS__' in window) {
            const { invoke } = await import('../../services/api');
            const data = await invoke<string>('read_wiki_asset', { name: candidates(path).at(-1)!.replace(/^assets\//, '') });
            if (scope !== scopeKey())
                return null;
            const ext = path.split('.').at(-1)?.toLowerCase() || '';
            const mime: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };
            return new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: mime[ext] || 'application/octet-stream' });
        }
        const res = await fetch(serverUrl(path));
        if (res.ok && scope === scopeKey() && (!/text\/html/i.test(res.headers.get('content-type') || '') || res.headers.has('content-disposition')))
            return await res.blob();
    }
    catch (error) {
        console.warn('Could not load Wiki attachment', error);
    }
    return null;
}
export async function getWikiAssetUrl(path: string): Promise<string | null> {
    // Revocation is checked by the host for every public request; never use IDB.
    if (publicView())
        return serverUrl(path);
    const scope = scopeKey();
    for (const candidate of candidates(path)) {
        const cached = objectUrlCache.get(assetKey(candidate, scope));
        if (cached)
            return cached.url;
    }
    const blob = await getWikiAssetBlob(path);
    if (scope !== scopeKey() || !blob)
        return null;
    return cacheUrl(candidates(path).at(-1)!, blob, scope);
}
export async function convertDataUrlToWikiAsset(dataUrl: string, defaultName = 'image.png'): Promise<{
    assetPath: string;
    blob: Blob;
}> {
    const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match)
        throw new Error('Invalid data URL');
    const blob = new Blob([Uint8Array.from(atob(match[2]), c => c.charCodeAt(0))], { type: match[1] });
    return { assetPath: (await saveWikiAsset(blob, defaultName)).assetPath, blob };
}
export async function getAllWikiAssets(): Promise<Map<string, Blob>> {
    if (publicView())
        return new Map();
    const scope = scopeKey();
    exportsInProgress++;
    try {
        const assets = await records(scope);
        if (scope !== scopeKey() || publicView()) throw new Error('Workspace changed');
        return new Map(assets.map(r => [r.path, r.blob]));
    }
    finally {
        exportsInProgress--;
    }
}

export async function clearCachedWikiAssets(scope: WorkspaceContext, all: boolean) {
    if (typeof indexedDB === 'undefined') return;
    const db = await getDb();
    const matches = (key: string) => cleanupFeature(key, scope, all) === 'wiki-assets';
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);
        const req = store.index('scope').openKeyCursor();
        req.onsuccess = () => {
            const cursor = req.result;
            if (!cursor) return;
            if (matches(String(cursor.key))) store.delete(cursor.primaryKey);
            cursor.continue();
        };
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
    });
    for (const [key, { url }] of objectUrlCache) {
        if (!matches(JSON.parse(key)[0])) continue;
        URL.revokeObjectURL(url);
        objectUrlCache.delete(key);
        canonicalUrls.delete(url);
    }
}
