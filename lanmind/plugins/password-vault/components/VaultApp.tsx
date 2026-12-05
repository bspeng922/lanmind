/**
 * VaultApp — Password Vault 3-column workspace (folders, records, details) and session lock wrapper.
 *
 * CALLING SPEC:
 *   <VaultApp users={User[]} currentUserId={string} incomingMessageId={string | null} onShareHandled={() => void} client?={VaultClient} />
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Edit3,
  Folder,
  FolderInput,
  FolderOpen,
  KeyRound,
  LockKeyhole,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  Star,
  Trash2,
} from 'lucide-react';
import { ThemeSelect } from '../../../src/components/ThemeSelect';
import { tr, useLocale } from '../../../src/i18n';
import { useFeatures } from '../../../src/modules/state';
import type { User } from '../../../src/types';
import { coalesceRefresh } from '../../../src/utils/refresh';
import {
  blankEntry,
  defaultPolicy,
  indexVaultFolders,
  useVault,
  vaultClient,
  vaultError,
  type VaultClient,
  type VaultEntry,
  type VaultEntrySummary,
  type VaultFolder,
  type VaultList,
} from '../client';
import { ErrorLine } from './Panels';
import { DetailField, DetailUrls, formatDate, RecordMoreMenu } from './VaultDetailParts';
import { VaultDialogs } from './VaultDialogs';
import { RecoveryKeyModal } from './RecoveryKeyModal';
import { VaultHeaderActions } from './VaultHeaderActions';
import { VaultUnlock } from './VaultUnlock';
import { Button, inputClass } from './ui';

export interface VaultProps {
  key?: string | number;
  users?: User[];
  currentUserId?: string;
  incomingMessageId?: string | null;
  onShareHandled?: () => void;
  client?: VaultClient;
}

export default function VaultApp({ client = vaultClient, ...props }: VaultProps) {
  useLocale();
  const status = useVault(client);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [pendingRecoveryKey, setPendingRecoveryKey] = useState<string | null>(null);
  const [resetNotice, setResetNotice] = useState('');

  useEffect(() => {
    let active = true;
    void client
      .initialize()
      .then(() => {
        if (active) setReady(true);
      })
      .catch((e) => {
        if (active) setError(vaultError(e));
      });
    return () => {
      active = false;
    };
  }, [client]);

  if (error) {
    return (
      <div className="vault-status-view flex h-full items-center justify-center bg-canvas p-8 text-sub" role="alert">
        {error}
      </div>
    );
  }
  if (!ready) {
    return (
      <div className="vault-status-view flex h-full items-center justify-center bg-canvas p-8 text-sub" role="status">
        {tr('vault:loading')}
      </div>
    );
  }
  return (
    <>
      {status.locked ? (
        <VaultUnlock
          client={client}
          configured={status.configured}
          hasHint={Boolean(status.hasHint)}
          hint={status.hint ?? null}
          hasRecoveryKey={Boolean(status.hasRecoveryKey)}
          resetNotice={resetNotice}
          onClearResetNotice={() => setResetNotice('')}
          onRecoveryKeyIssued={(key) => setPendingRecoveryKey(key)}
          onVaultReset={() => {
            setPendingRecoveryKey(null);
            setResetNotice(tr('vault:resetVaultDone'));
          }}
        />
      ) : (
        <Unlocked key={status.sessionVersion} client={client} {...props} />
      )}
      {pendingRecoveryKey && (
        <RecoveryKeyModal
          client={client}
          recoveryKey={pendingRecoveryKey}
          onClose={() => setPendingRecoveryKey(null)}
        />
      )}
    </>
  );
}

const emptyData: VaultList = { entries: [], folders: [], policy: defaultPolicy, idleMinutes: 5 };

function Unlocked({
  client,
  users = [],
  currentUserId = '',
  incomingMessageId,
  onShareHandled,
}: VaultProps & { client: VaultClient }) {
  const enabled = useFeatures();
  const { locale } = useLocale();
  const [data, setData] = useState<VaultList>(emptyData);
  const [view, setView] = useState('all');
  const [query, setQuery] = useState('');
  const [matched, setMatched] = useState<Set<string> | null>(null);
  const [sort, setSort] = useState('updated');
  const [kind, setKind] = useState('all');
  const [selected, setSelected] = useState<string[]>([]);
  const [entry, setEntry] = useState<VaultEntry | null>(null);
  const [edit, setEdit] = useState<VaultEntry | null>(null);
  const [panel, setPanel] = useState<'generator' | 'settings' | 'import' | 'export' | 'share' | 'destroy' | null>(null);
  const [folder, setFolder] = useState<VaultFolder | null>(null);
  const [deleteFolder, setDeleteFolder] = useState<VaultFolder | null>(null);
  const [deleteRecords, setDeleteRecords] = useState(false);
  const [confirm, setConfirm] = useState<'delete' | 'purge' | null>(null);
  const [move, setMove] = useState(false);
  const [moveTo, setMoveTo] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [mutating, setMutating] = useState(false);
  const [loadingEntry, setLoadingEntry] = useState(false);
  const busy = mutating || loadingEntry;
  const selectedIds = useMemo(() => new Set(selected), [selected]);
  const request = useRef(0);
  const currentView = useRef(view);
  currentView.current = view;

  const run = useCallback(async (operation: () => Promise<void>) => {
    setError('');
    setNotice('');
    setMutating(true);
    try {
      await operation();
    } catch (e) {
      setError(vaultError(e));
    } finally {
      setMutating(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const refresh = coalesceRefresh(async () => {
      if (!active) return;
      const next = await client.call<VaultList>('list');
      if (active) setData(next);
    });
    const load = () => {
      void refresh().catch((e) => {
        if (active) setError(vaultError(e));
      });
    };
    load();
    const dispose = client.onChanged(load);
    return () => {
      active = false;
      dispose();
    };
  }, [client]);

  useEffect(() => {
    let last = 0;
    const activity = () => {
      if (Date.now() - last < 10000) return;
      last = Date.now();
      void client.call('activity').catch(() => {});
    };
    window.addEventListener('pointerdown', activity);
    window.addEventListener('keydown', activity);
    return () => {
      window.removeEventListener('pointerdown', activity);
      window.removeEventListener('keydown', activity);
    };
  }, [client]);

  useEffect(() => {
    let active = true;
    if (!query.trim()) {
      setMatched(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void client
        .call<string[]>('search', { query })
        .then((ids) => {
          if (active) setMatched(new Set(ids));
        })
        .catch((e) => {
          if (active) setError(vaultError(e));
        });
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, data, client]);

  useEffect(() => {
    request.current++;
    setLoadingEntry(false);
    setSelected([]);
    setEntry(null);
  }, [view]);

  const folderIndex = useMemo(() => indexVaultFolders(data.folders), [data.folders]);
  const sortedFolders = useMemo(() => [...data.folders].sort((a, b) =>
    folderIndex.path(a.id).localeCompare(folderIndex.path(b.id))), [data.folders, folderIndex]);

  const { counts, folderCounts } = useMemo(() => {
    let total = 0;
    let favorites = 0;
    let unfiled = 0;
    let ssh = 0;
    let trash = 0;
    const directFolderCounts = new Map<string, number>();

    for (const e of data.entries) {
      if (e.deletedAt) {
        trash += 1;
        continue;
      }
      total += 1;
      if (e.favorite) favorites += 1;
      if (!e.folderId) unfiled += 1;
      else directFolderCounts.set(e.folderId, (directFolderCounts.get(e.folderId) ?? 0) + 1);
      if (e.kind === 'ssh') ssh += 1;
    }

    return {
      counts: { all: total, favorites, unfiled, ssh, trash },
      folderCounts: folderIndex.totalCounts(directFolderCounts),
    };
  }, [data.entries, folderIndex]);

  const viewIsFolder = !['all', 'favorites', 'ssh', 'trash', 'unfiled'].includes(view);
  const hasQuery = Boolean(query.trim());
  const orderedEntries = useMemo(() => [...data.entries].sort((a, b) =>
    sort === 'name' ? a.name.localeCompare(b.name) : b.updatedAt.localeCompare(a.updatedAt)), [data.entries, sort]);
  const visible = useMemo(() => {
    const folders = viewIsFolder ? folderIndex.descendants(view) : null;
    return orderedEntries.filter((item) => {
      if ((view === 'trash') !== !!item.deletedAt || (kind !== 'all' && item.kind !== kind)) return false;
      if (view === 'favorites' && !item.favorite) return false;
      if (view === 'ssh' && item.kind !== 'ssh') return false;
      if (view === 'unfiled' && item.folderId) return false;
      if (folders && (!item.folderId || !folders.has(item.folderId))) return false;
      return !hasQuery || matched?.has(item.id);
    });
  }, [folderIndex, orderedEntries, view, viewIsFolder, kind, hasQuery, matched]);

  const openEntry = useCallback((id: string) => {
    const token = ++request.current;
    const view = currentView.current;
    const isCurrent = () => token === request.current && view === currentView.current;
    setEntry(null);
    setError('');
    setNotice('');
    setLoadingEntry(true);
    void client.call<VaultEntry>('get', { id }).then(next => {
      if (isCurrent()) setEntry(next);
    }).catch(error => {
      if (isCurrent()) setError(vaultError(error));
    }).finally(() => {
      if (token === request.current) setLoadingEntry(false);
    });
  }, [client]);

  const toggleFavorite = useCallback(
    async (id: string) => {
      try {
        const summary = await client.call<VaultEntrySummary>('toggleFavorite', { id });
        setEntry(prev => prev?.id === id && summary.revision === prev.revision + 1 ? { ...prev, ...summary } : prev);
      } catch (e) {
        setError(vaultError(e));
      }
    },
    [client],
  );
  const toggleSelected = useCallback((id: string, checked: boolean) => {
    setSelected(ids => checked ? [...ids, id] : ids.filter(current => current !== id));
  }, []);
  const records = useMemo(() => visible.map(item => (
    <VaultRecordRow
      key={item.id}
      item={item}
      active={entry?.id === item.id}
      selected={selectedIds.has(item.id)}
      locale={locale}
      onOpen={openEntry}
      onSelect={toggleSelected}
      onFavorite={toggleFavorite}
    />
  )), [visible, entry?.id, selectedIds, locale, openEntry, toggleSelected, toggleFavorite]);

  const closePanel = useCallback(() => setPanel(null), []);
  const closeEdit = useCallback(() => setEdit(null), []);
  const folderIds = useMemo(
    () => (deleteFolder ? folderIndex.descendants(deleteFolder.id) : new Set<string>()),
    [folderIndex, deleteFolder],
  );
  const title = ['all', 'favorites', 'unfiled', 'ssh', 'trash'].includes(view)
    ? tr(`vault:${view}`)
    : folderIndex.path(view);

  return (
    <div className="vault-workspace flex h-full w-full min-w-0 flex-col overflow-hidden bg-canvas text-main" data-vault>
      <header className="vault-header flex flex-wrap flex-shrink-0 items-center justify-between gap-3 border-b border-edge px-5 py-3.5 bg-canvas">
        <div className="flex min-w-0 flex-[1_1_14rem] items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/15 text-accent border border-accent/20 shrink-0">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-bold tracking-tight text-main [overflow-wrap:anywhere]">{tr('vault:title')}</h1>
            <p className="mt-0.5 text-meta text-sub [overflow-wrap:anywhere]">{tr('vault:subtitle')}</p>
          </div>
        </div>

        <VaultHeaderActions
          onOpenGenerator={() => setPanel('generator')}
          onOpenImport={() => setPanel('import')}
          onOpenExport={() => setPanel('export')}
          onOpenSettings={() => setPanel('settings')}
          onOpenDestroy={() => setPanel('destroy')}
          onLock={() => void run(async () => { await client.call('lock'); })}
        />
      </header>

      <div className="vault-content-region flex min-h-0 min-w-0 flex-1">
        <div className="vault-layout flex min-h-0 min-w-0 flex-1 overflow-hidden">
          <aside
            className="vault-folders sidebar-scroll shrink-0 overflow-y-auto border-r border-edge bg-surface/40 p-2 sm:p-2.5 custom-scrollbar"
            aria-label={tr('vault:folders')}
          >
            <div className="space-y-1">
              {(['all', 'favorites', 'unfiled', 'ssh', 'trash'] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-label={tr(`vault:${id}`)}
                  onClick={() => setView(id)}
                  aria-current={view === id ? 'page' : undefined}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium transition-all ${
                    view === id ? 'bg-accent/15 text-accent font-semibold border border-accent/20' : 'text-sub hover:bg-hover hover:text-main'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {id === 'trash' ? (
                      <Trash2 className="h-3.5 w-3.5 shrink-0" />
                    ) : id === 'favorites' ? (
                      <Star className="h-3.5 w-3.5 shrink-0 text-warning" />
                    ) : id === 'ssh' ? (
                      <KeyRound className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Folder className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="truncate">{tr(`vault:${id}`)}</span>
                  </div>
                  {counts[id] > 0 && (
                    <span
                      aria-hidden="true"
                      className={`ml-1.5 rounded-full px-1.5 py-0.5 text-caption font-semibold ${
                        view === id ? 'bg-accent/20 text-accent' : 'bg-surface text-quiet'
                      }`}
                    >
                      {counts[id]}
                    </span>
                  )}
                </button>
              ))}
            </div>

            <div className="mt-4 pt-3.5 border-t border-edge/60 mb-2 flex items-center justify-between px-2 text-meta font-bold text-sub uppercase tracking-wider">
              <span className="flex items-center gap-1.5">
                <Folder className="h-3 w-3 text-quiet" />
                <span>{tr('vault:folders')}</span>
              </span>
              <button
                type="button"
                aria-label={tr('vault:newFolder')}
                title={tr('vault:newFolder')}
                onClick={() =>
                  setFolder({
                    id: '',
                    name: '',
                    parentId: data.folders.some((f) => f.id === view) ? view : null,
                  })
                }
                className="rounded-lg p-1 text-sub hover:text-main hover:bg-hover transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="space-y-1">
              {sortedFolders.length === 0 ? (
                <div className="px-2.5 py-4 text-center rounded-xl bg-canvas/40 border border-dashed border-edge/60">
                  <p className="text-meta text-quiet">{tr('vault:noFolders')}</p>
                </div>
              ) : (
                sortedFolders.map((f) => {
                  const fullPath = folderIndex.path(f.id);
                  const depth = fullPath.split(' / ').length - 1;
                  const count = folderCounts.get(f.id) || 0;
                  return (
                    <div
                      key={f.id}
                      className={`group flex items-center justify-between rounded-xl transition-all ${
                        view === f.id
                          ? 'bg-accent/15 text-accent font-semibold border border-accent/20 shadow-soft'
                          : 'text-sub hover:bg-hover hover:text-main border border-transparent'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setView(f.id)}
                        title={fullPath}
                        style={{ paddingLeft: `${Math.max(10, depth * 12 + 10)}px` }}
                        className="flex min-w-0 flex-1 items-center gap-2 py-2 pr-1 text-left text-xs"
                      >
                        {view === f.id ? (
                          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-accent" />
                        ) : (
                          <Folder className="h-3.5 w-3.5 shrink-0 text-quiet group-hover:text-sub transition-colors" />
                        )}
                        <span className="truncate">{f.name}</span>
                      </button>
                      <div className="flex items-center shrink-0 pr-1.5 gap-1">
                        {count > 0 && (
                          <span
                            aria-hidden="true"
                            className={`rounded-full px-1.5 py-0.5 text-caption font-semibold ${
                              view === f.id ? 'bg-accent/20 text-accent' : 'bg-surface text-quiet'
                            }`}
                          >
                            {count}
                          </span>
                        )}
                        <button
                          type="button"
                          aria-label={`${tr('vault:renameFolder')}: ${f.name}`}
                          title={tr('vault:renameFolder')}
                          onClick={() => setFolder(f)}
                          className="p-1 text-quiet opacity-0 group-hover:opacity-100 hover:text-main rounded-md hover:bg-surface/80 transition-all"
                        >
                          <Settings className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>

          <section
            data-entry-open={Boolean(entry) || undefined}
            className="vault-record-list sidebar-scroll sidebar-scroll-region flex-col min-w-0 border-r border-edge bg-canvas/30"
          >
            <div className="vault-list-toolbar space-y-3 border-b border-edge p-3.5 bg-canvas/60">
              <div className="vault-list-heading flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="truncate text-xs font-bold uppercase tracking-wider text-main">{title}</h2>
                  <span className="rounded-full bg-accent/15 px-2 py-0.5 text-caption font-semibold text-accent">
                    {visible.length}
                  </span>
                </div>
                <Button primary onClick={() => setEdit(blankEntry(data.folders.some((f) => f.id === view) ? view : null))}>
                  <Plus className="h-3.5 w-3.5" />
                  <span>{tr('vault:newRecord')}</span>
                </Button>
              </div>

              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-quiet" />
                <input
                  aria-label={tr('vault:search')}
                  placeholder={tr('vault:search')}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className={`${inputClass} [--ui-field-padding-start:2rem]`}
                />
              </div>

              <div className="vault-record-filters">
                <ThemeSelect
                  portal
                  ariaLabel={tr('vault:typeFilter')}
                  value={kind}
                  options={[
                    { value: 'all', label: tr('vault:allTypes') },
                    { value: 'login', label: tr('vault:login') },
                    { value: 'ssh', label: tr('vault:sshKey') },
                  ]}
                  onChange={setKind}
                />
                <ThemeSelect
                  portal
                  ariaLabel={tr('vault:sort')}
                  value={sort}
                  options={[
                    { value: 'updated', label: tr('vault:sortUpdated') },
                    { value: 'name', label: tr('vault:sortName') },
                  ]}
                  onChange={setSort}
                />
              </div>

              <div className="flex items-center justify-between pt-0.5">
                <label className="flex items-center gap-2 text-xs text-sub cursor-pointer select-none">
                  <input
                    type="checkbox"
                    aria-label={tr('vault:selectAll')}
                    checked={visible.length > 0 && visible.every((e) => selectedIds.has(e.id))}
                    onChange={(e) => setSelected(e.target.checked ? visible.map((e) => e.id) : [])}
                    className="accent-accent h-3.5 w-3.5 rounded cursor-pointer"
                  />
                  <span>{tr('vault:selected', { count: selected.length })}</span>
                </label>
                {selected.length > 0 && view !== 'trash' && (
                  <Button onClick={() => setMove(true)}>
                    <FolderInput className="h-3.5 w-3.5" />
                    <span>{tr('vault:move')}</span>
                  </Button>
                )}
              </div>
            </div>

            <div className="vault-record-items sidebar-scroll min-h-0 p-2 space-y-1 custom-scrollbar">
              {visible.length === 0 ? (
                <p className="px-4 py-12 text-center text-xs text-quiet">{tr('vault:empty')}</p>
              ) : (
                records
              )}
            </div>
          </section>

          {entry ? (
            <div className="vault-record-detail min-w-0 overflow-y-auto p-4 sm:p-6 lg:p-8 bg-canvas custom-scrollbar">
              <div className="vault-record-back mb-4">
                <Button onClick={() => setEntry(null)}>
                  <ArrowLeft className="h-3.5 w-3.5" />
                  {tr('vault:all')}
                </Button>
              </div>

              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-edge pb-5">
                <div className="min-w-0 flex-[1_1_10rem]">
                  <div className="flex items-center gap-2">
                    <div className="p-2 rounded-xl bg-accent/15 text-accent border border-accent/20 shrink-0">
                      {entry.kind === 'ssh' ? <KeyRound className="h-5 w-5" /> : <LockKeyhole className="h-5 w-5" />}
                    </div>
                    <div className="min-w-0">
                      <h2 className="break-words text-lg font-bold text-main">{entry.name}</h2>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="inline-flex items-center gap-1 rounded-md bg-surface border border-edge px-2 py-0.5 text-meta font-medium text-sub">
                          <Folder className="h-3 w-3 text-quiet" />
                          {entry.folderId ? folderIndex.path(entry.folderId) : tr('vault:unfiled')}
                        </span>
                        {entry.favorite && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-warning/10 border border-warning/25 px-2 py-0.5 text-meta font-semibold text-warning">
                            <Star className="h-3 w-3 fill-current" />
                            {tr('vault:favorite')}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="vault-detail-actions flex min-w-0 max-w-full flex-wrap items-center gap-2">
                  {entry.deletedAt ? (
                    <>
                      <Button
                        primary
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await client.call('restore', { ...entry });
                            setEntry(null);
                          })
                        }
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>{tr('vault:restore')}</span>
                      </Button>
                      <Button disabled={busy} danger onClick={() => setConfirm('purge')}>
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{tr('vault:purge')}</span>
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button onClick={() => setEdit(entry)}>
                        <Edit3 className="h-3.5 w-3.5 text-sub" />
                        <span>{tr('vault:edit')}</span>
                      </Button>
                      <Button
                        disabled={!enabled.chat}
                        title={!enabled.chat ? tr('vault:chatDisabled') : undefined}
                        onClick={() => setPanel('share')}
                      >
                        <Share2 className="h-3.5 w-3.5 text-sub" />
                        <span>{tr('vault:share')}</span>
                      </Button>
                      <RecordMoreMenu
                        onClone={() =>
                          void run(async () => {
                            setEdit(await client.call('clone', { id: entry.id, suffix: tr('vault:cloneSuffix') }));
                          })
                        }
                        onMove={() => {
                          setSelected([entry.id]);
                          setMove(true);
                        }}
                        onDelete={() => setConfirm('delete')}
                      />
                    </>
                  )}
                </div>
              </div>

              <div className="space-y-5 pt-4 sm:pt-6 w-full max-w-4xl xl:max-w-5xl 2xl:max-w-6xl">
                <div className="vault-detail-card space-y-4 rounded-2xl border border-edge bg-surface/50 p-5 shadow-soft">
                  <h3 className="text-xs font-bold text-sub uppercase tracking-wider">{tr('vault:credentials')}</h3>
                  {entry.kind === 'login' ? (
                    <>
                      <DetailField client={client} entry={entry} field="username" value={entry.username} />
                      <DetailField client={client} entry={entry} field="password" value={entry.password} secret />
                      <DetailUrls client={client} urls={entry.urls} onEdit={() => setEdit(entry)} />
                    </>
                  ) : (
                    <>
                      <DetailField client={client} entry={entry} field="fingerprint" value={entry.fingerprint} />
                      <DetailField client={client} entry={entry} field="publicKey" value={entry.publicKey} />
                      <DetailField client={client} entry={entry} field="privateKey" value={entry.privateKey} secret />
                      <DetailField client={client} entry={entry} field="keyPassphrase" value={entry.keyPassphrase} secret />
                    </>
                  )}
                </div>

                <div className="vault-detail-card space-y-2 rounded-2xl border border-edge bg-surface/50 p-5 shadow-soft">
                  <h3 className="text-xs font-bold text-sub uppercase tracking-wider">{tr('vault:notes')}</h3>
                  <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-main font-mono">
                    {entry.notes || '—'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-4 pt-2 text-meta text-quiet">
                  <div className="flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5" />
                    <span>{tr('vault:created')}: {formatDate(entry.createdAt)}</span>
                  </div>
                  <span>•</span>
                  <div className="flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5" />
                    <span>{tr('vault:updated')}: {formatDate(entry.updatedAt)}</span>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="vault-record-empty min-w-0 flex-1 flex-col items-center justify-center p-8 text-center bg-canvas">
              <div className="h-16 w-16 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center text-accent mb-4 shadow-soft">
                <ShieldCheck className="h-8 w-8" />
              </div>
              <h3 className="text-sm font-bold text-main">{tr('vault:noRecordSelected')}</h3>
              <p className="mt-1.5 text-xs text-sub max-w-xs leading-relaxed">{tr('vault:selectRecordHint')}</p>
            </div>
          )}
        </div>
      </div>

      {(error || notice) && (
        <div className="vault-banner-footer border-t border-edge px-4 py-2.5 bg-canvas/80">
          <ErrorLine error={error} />
          {notice && <p role="status" className="text-xs text-accent font-semibold">{notice}</p>}
        </div>
      )}

      <VaultDialogs
        client={client}
        data={data}
        users={users}
        currentUserId={currentUserId}
        entry={entry}
        edit={edit}
        panel={panel}
        folder={folder}
        deleteFolder={deleteFolder}
        deleteRecords={deleteRecords}
        confirm={confirm}
        move={move}
        moveTo={moveTo}
        selected={selected}
        visible={visible}
        folderIds={folderIds}
        busy={busy}
        incomingMessageId={incomingMessageId}
        onShareHandled={onShareHandled}
        onSetEdit={setEdit}
        onCloseEdit={closeEdit}
        onClosePanel={closePanel}
        onSetFolder={setFolder}
        onSetDeleteFolder={setDeleteFolder}
        onSetDeleteRecords={setDeleteRecords}
        onSetConfirm={setConfirm}
        onSetMove={setMove}
        onSetMoveTo={setMoveTo}
        onSetSelected={setSelected}
        onSetEntry={setEntry}
        onSetView={setView}
        onOpenEntry={openEntry}
        onRun={run}
      />
    </div>
  );
}

interface VaultRecordRowProps {
  item: VaultEntrySummary;
  active: boolean;
  selected: boolean;
  locale: string;
  onOpen: (id: string) => void;
  onSelect: (id: string, checked: boolean) => void;
  onFavorite: (id: string) => Promise<void>;
}

const VaultRecordRow = React.memo(function VaultRecordRow({
  item, active, selected, onOpen, onSelect, onFavorite,
}: VaultRecordRowProps) {
  return (
    <div
      className={`vault-record-row group relative flex items-center gap-2 rounded-xl border px-3 py-2.5 transition-all ${
        active
          ? 'bg-hover border-edge shadow-soft'
          : 'border-transparent hover:bg-hover/60 hover:border-edge/40'
      }`}
    >
      <input
        type="checkbox"
        aria-label={tr('vault:selectItem', { name: item.name })}
        checked={selected}
        onChange={(e) => onSelect(item.id, e.target.checked)}
        className="accent-accent h-3.5 w-3.5 rounded shrink-0 cursor-pointer"
      />
      <button
        type="button"
        onClick={() => onOpen(item.id)}
        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-edge bg-surface text-sub group-hover:text-accent group-hover:border-accent/30 transition-colors">
          {item.kind === 'ssh' ? <KeyRound className="h-4 w-4" /> : <LockKeyhole className="h-4 w-4" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-semibold text-main">{item.name}</span>
          <span className="mt-0.5 block truncate text-meta text-quiet">
            {item.kind === 'ssh' ? item.algorithm || 'SSH' : item.username || item.urls[0] || '—'}
          </span>
        </span>
      </button>

      <button
        type="button"
        aria-label={tr('vault:toggleFavorite')}
        title={item.favorite ? tr('vault:favorites') : tr('vault:favorite')}
        onClick={(e) => {
          e.stopPropagation();
          void onFavorite(item.id);
        }}
        className={`p-1.5 rounded-lg transition-all shrink-0 ${
          item.favorite
            ? 'text-warning hover:text-warning hover:scale-110'
            : 'text-quiet/40 hover:text-warning hover:scale-110 opacity-0 group-hover:opacity-100'
        }`}
      >
        <Star className={`h-4 w-4 ${item.favorite ? 'fill-current' : ''}`} />
      </button>
    </div>
  );
});
