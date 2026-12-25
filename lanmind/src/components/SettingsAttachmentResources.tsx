import { useCallback, useEffect, useRef, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { FolderOpen, RefreshCw, Trash2 } from 'lucide-react';
import { localizedError, tr } from '../i18n';
import type { FileProgress } from '../hooks/useFileProgress';
import { ApiService, type AttachmentResource } from '../services/api';
import { formatFileSize } from '../utils/fileTransfer';
import { getWorkspaceContext, sameWorkspace, type WorkspaceContext } from '../utils/workspaceContext';
import { FileOperationProgress } from './common/FileOperationProgress';
import { ThemeCheckbox } from './ThemeCheckbox';
import { UiGlassButton } from './ui/UiGlassButton';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { extractWikiAssetFileName } from './wiki/wikiAssetHelper';
import { encodeWikiAssetPath, listCachedWikiAssetPaths, readCachedWikiAsset } from './wiki/wikiAssetStore';

type Status = 'missing' | 'pending' | 'unreferenced';
type Entry = AttachmentResource & { cached: boolean; displayName: string };
type Scan = { directory: string; entries: Entry[] };
type Operation = 'scanning' | 'restoring' | 'cleaning';
type CleanupRequest = {
  scope: WorkspaceContext;
  selection: { id: string; fingerprint: string }[];
};

const statuses: Status[] = ['missing', 'pending', 'unreferenced'];
const buttonClass = 'theme-btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs';

function protectedWikiTexts(scope: WorkspaceContext): string[] {
  const prefix = 'lanmind:v3:ws:' + encodeURIComponent(scope.workspaceId) + ':user:';
  const values: string[] = [];
  for (const storage of [localStorage, sessionStorage]) {
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (!key) continue;
      const feature = key.slice(prefix.length).split(':')[1];
      const scoped = key.startsWith(prefix) && (feature?.startsWith('lanmind_wiki_documents')
        || feature === 'wiki-revisions' || feature === 'wiki-editor-draft');
      const migratedFrom = key === 'lanmind_wiki_documents_v2_' + scope.workspaceId
        || (scope.workspaceId === scope.originalWorkspaceId && /^lanmind_wiki_documents_v[12]$/.test(key));
      if (scoped || migratedFrom) {
        const value = storage.getItem(key);
        if (value) values.push(value);
      }
    }
  }
  return values;
}

function attachmentStatus(entry: Entry): Status {
  if (entry.status === 'remote' || entry.cached) return 'pending';
  return entry.status;
}

function resourceError(error: unknown): string {
  const message = error instanceof Error ? error.message : error;
  if (message === 'ATTACHMENT_FILE_MISMATCH') return tr('settings:attachmentResources.fileMismatch');
  if (message === 'ATTACHMENT_FILE_UNAVAILABLE') return tr('settings:attachmentResources.fileUnavailable');
  if (message === 'ATTACHMENT_PATH_UNAVAILABLE') return tr('settings:attachmentResources.pathUnavailable');
  if (message === 'ATTACHMENT_CACHE_UNAVAILABLE') return tr('settings:attachmentResources.cacheUnavailable');
  return localizedError(error).message;
}

type Props = {
  onOpenSource?: (source: NonNullable<AttachmentResource['source']>) => void;
};

export function SettingsAttachmentResources({ onOpenSource }: Props) {
  const [scan, setScan] = useState<Scan | null>(null);
  const [operation, setOperation] = useState<Operation | null>(null);
  const [progress, setProgress] = useState<FileProgress>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [cleanupRequest, setCleanupRequest] = useState<CleanupRequest | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const busy = useRef(false);
  const desktop = isTauri();

  const load = useCallback(async (scope: WorkspaceContext) => {
    const [result, cached] = await Promise.all([
      ApiService.scanAttachmentResources(scope, protectedWikiTexts(scope)),
      listCachedWikiAssetPaths().catch(() => new Set<string>()),
    ]);
    if (!sameWorkspace(scope)) return;
    setScan({
      directory: result.directory,
      entries: result.entries.map(entry => {
        const assetPath = 'assets/' + entry.name;
        const displayName = entry.wiki ? extractWikiAssetFileName(encodeWikiAssetPath(assetPath)) : entry.name;
        return {
          ...entry,
          cached: entry.wiki && entry.status === 'missing' && cached.has(assetPath),
          displayName,
          storageName: entry.storageName ?? (displayName !== entry.name ? entry.name : null),
        };
      }),
    });
    setSelected(new Set());
  }, []);

  const run = useCallback(async (phase: Operation, action: (scope: WorkspaceContext) => Promise<void>) => {
    const scope = getWorkspaceContext();
    if (!scope || busy.current) return;
    busy.current = true;
    setError('');
    setNotice('');
    setProgress({});
    setOperation(phase);
    try {
      await action(scope);
    } catch (problem) {
      if (sameWorkspace(scope)) setError(resourceError(problem));
    } finally {
      busy.current = false;
      setOperation(null);
    }
  }, []);

  const refresh = useCallback(() => run('scanning', load), [run, load]);
  useEffect(() => {
    if (desktop) void refresh();
  }, [desktop, refresh]);

  const reveal = async (directory: string, entry?: Entry) => {
    try {
      const scope = getWorkspaceContext();
      if (!scope) return;
      if (entry) await ApiService.revealAttachmentDirectory(scope, entry.id);
      else await ApiService.showItemInFolder(directory);
    } catch (problem) {
      setError(resourceError(problem));
    }
  };

  const restore = (entry: Entry, fromCache: boolean) => run('restoring', async scope => {
    const { displayName } = entry;
    setProgress({ name: displayName });
    if (fromCache) {
      const blob = await readCachedWikiAsset('assets/' + entry.name).catch(() => null);
      if (!sameWorkspace(scope)) return;
      if (!blob) {
        await load(scope).catch(() => {});
        throw new Error('ATTACHMENT_CACHE_UNAVAILABLE');
      }
      await ApiService.restoreAttachmentResourceFromCache(scope, entry.id, blob, (loaded, total) => {
        setProgress({ name: displayName, loaded, total });
      });
    } else {
      const path = await open({ title: tr('settings:attachmentResources.chooseFile', { name: displayName }) });
      if (!path || !sameWorkspace(scope)) return;
      await ApiService.restoreAttachmentResource(scope, entry.id, { kind: 'file', path });
    }
    if (!sameWorkspace(scope)) return;
    setNotice(tr('settings:attachmentResources.restored', { name: displayName }));
    await load(scope);
  });

  const eligible = (scan?.entries ?? []).filter(entry => entry.status === 'unreferenced' && entry.fingerprint);
  const requestCleanup = (entries: Entry[]) => {
    const scope = getWorkspaceContext();
    if (!scope || busy.current) return;
    const selection = entries.flatMap(entry => entry.fingerprint ? [{ id: entry.id, fingerprint: entry.fingerprint }] : []);
    if (selection.length) setCleanupRequest({ scope, selection });
  };
  const confirmCleanup = () => {
    if (!cleanupRequest) return;
    setCleanupRequest(null);
    if (!sameWorkspace(cleanupRequest.scope)) return;
    void run('cleaning', async scope => {
      const result = await ApiService.cleanAttachmentResources(scope, protectedWikiTexts(scope), cleanupRequest.selection);
      if (!sameWorkspace(scope)) return;
      setNotice(tr('settings:attachmentResources.cleaned', result));
      await load(scope);
    });
  };

  const toggle = (id: string, checked: boolean) => setSelected(previous => {
    const next = new Set(previous);
    if (checked) next.add(id);
    else next.delete(id);
    return next;
  });

  const disabled = operation !== null;
  return (
    <div className="w-full space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-main">{tr('settings:settingsModal.attachmentResources')}</h2>
          <p className="mt-1 text-xs text-sub">{tr('settings:attachmentResources.description')}</p>
        </div>
        {desktop && <div className="flex flex-wrap gap-2">
          {scan && <button type="button" className={buttonClass} disabled={disabled} onClick={() => void reveal(scan.directory)}>
            <FolderOpen aria-hidden="true" className="h-4 w-4" />{tr('settings:attachmentResources.openResources')}
          </button>}
          <UiGlassButton type="button" className={buttonClass + ' glass-primary'} disabled={disabled} onClick={() => void refresh()}>
            <RefreshCw aria-hidden="true" className="h-4 w-4" />{tr('settings:attachmentResources.scan')}
          </UiGlassButton>
        </div>}
      </header>

      {!desktop && <p className="text-xs text-sub">{tr('settings:attachmentResources.desktopOnly')}</p>}
      {operation && <FileOperationProgress progress={progress} label={tr('settings:attachmentResources.' + operation)} />}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      {notice && <p role="status" className="text-xs text-success">{notice}</p>}
      {scan && scan.entries.length === 0 && <p role="status" className="settings-card rounded-xl border border-edge bg-surface p-5 text-sm text-sub">
        {tr('settings:attachmentResources.empty')}
      </p>}

      {scan && statuses.map(status => {
        const entries = scan.entries.filter(entry => attachmentStatus(entry) === status);
        if (entries.length === 0) return null;
        return (
          <section key={status} className="settings-card overflow-hidden rounded-xl border border-edge bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-edge px-4 py-3">
              <h3 className="text-sm font-semibold text-main">{tr('settings:attachmentResources.' + status, { count: entries.length })}</h3>
              {status === 'unreferenced' && eligible.length > 0 && <div className="flex flex-wrap gap-2">
                <button type="button" className={buttonClass} disabled={disabled || selected.size === 0}
                  onClick={event => { event.currentTarget.focus(); requestCleanup(eligible.filter(entry => selected.has(entry.id))); }}>
                  {tr('settings:attachmentResources.cleanSelected', { count: selected.size })}
                </button>
                <button type="button" className={buttonClass + ' text-danger'} disabled={disabled} onClick={event => { event.currentTarget.focus(); requestCleanup(eligible); }}>
                  <Trash2 aria-hidden="true" className="h-4 w-4" />{tr('settings:attachmentResources.cleanAll')}
                </button>
              </div>}
            </div>
            <ul className="divide-y divide-edge">
              {entries.map(entry => (
                <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <div className="flex min-w-0 flex-[1_1_16rem] items-start gap-3">
                    {status === 'unreferenced' && entry.fingerprint &&
                      <ThemeCheckbox checked={selected.has(entry.id)} disabled={disabled} ariaLabel={entry.displayName}
                        onChange={checked => toggle(entry.id, checked)} />}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-main" title={entry.displayName}>{entry.displayName}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-sub">
                        {entry.source && (onOpenSource
                          ? <button type="button" className="max-w-full break-all text-left text-accent hover:underline" disabled={disabled}
                              onClick={() => { if (entry.source) onOpenSource(entry.source); }}>
                              {entry.source.title || tr('settings:attachmentResources.wiki')}
                            </button>
                          : <span>{entry.source.title}</span>)}
                        {!entry.source && entry.wiki && <span>{tr('settings:attachmentResources.wiki')}</span>}
                        {entry.sizeBytes !== null && <span>{formatFileSize(entry.sizeBytes)}</span>}
                        {entry.status === 'remote' && <span>{tr('settings:attachmentResources.remoteFile')}</span>}
                        {entry.cached && <span>{tr('settings:attachmentResources.cachedFile')}</span>}
                      </div>
                      {entry.storageName && <p className="mt-1 truncate text-caption text-quiet select-text" title={entry.storageName}>
                        {tr('settings:attachmentResources.storageName', { name: entry.storageName })}
                      </p>}
                    </div>
                  </div>
                  <div className="flex max-w-full shrink-0 flex-wrap gap-2">
                    <button type="button" className={buttonClass} disabled={disabled}
                      onClick={() => void reveal(scan.directory, entry)}>
                      {tr('settings:attachmentResources.openFolder')}
                    </button>
                    {entry.restorable && entry.cached && <button type="button" className={buttonClass} disabled={disabled}
                      onClick={() => void restore(entry, true)}>{tr('settings:attachmentResources.restoreCache')}</button>}
                    {entry.restorable && <button type="button" className={buttonClass} disabled={disabled}
                      onClick={() => void restore(entry, false)}>{tr('settings:attachmentResources.restoreFile')}</button>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {cleanupRequest && <ConfirmDialog
        open
        danger
        title={tr('settings:attachmentResources.confirmTitle')}
        message={tr('settings:attachmentResources.confirmMessage', { count: cleanupRequest.selection.length })}
        confirmLabel={tr('settings:attachmentResources.confirmClean')}
        cancelLabel={tr('settings:cleanup.cancel')}
        onConfirm={confirmCleanup}
        onCancel={() => setCleanupRequest(null)}
      />}
    </div>
  );
}
