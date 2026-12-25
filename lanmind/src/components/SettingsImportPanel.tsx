import { UiGlassButton } from './ui/UiGlassButton';
import React, { useId, useRef, useState } from 'react';
import { Download, FileText, FolderOpen, RotateCcw, Upload } from 'lucide-react';
import { isTauri } from '@tauri-apps/api/core';
import { selectNativePath } from '../utils/nativeSelection';
import type { Project } from '../types';
import { ApiService } from '../services/api';
import { localizedError, tr, useLocale } from '../i18n';
import { getWorkspaceContext, sameWorkspace, scopedStorageKey } from '../utils/workspaceContext';
import { createId } from '../utils/createId';
import { GROUP_TO_LEGACY_STATUS } from '../utils/workItemState';
import { beginExportNotice } from '../utils/toast';
import { saveExportFile } from '../utils/saveExportFile';
import { FileOperationProgress } from './common/FileOperationProgress';
import { ThemeSelect } from './ThemeSelect';
import {
  type MigrationLog, IMPORT_HISTORY_STORAGE_KEY, SAMPLE_CSV_CONTENT, SAMPLE_JSON_CONTENT,
  parseCSVRows, resolveImportedStateGroup,
} from './settings/importUtils';

export type { MigrationLog };

type SelectedImport = { path: string; name: string } & (
  { format: 'ARCHIVE'; taskCount: number; digest: string } | { format: 'CSV' | 'JSON'; rows: unknown[] }
);

function readMigrationHistory(): MigrationLog[] {
  try {
    const logs = JSON.parse(localStorage.getItem(scopedStorageKey(IMPORT_HISTORY_STORAGE_KEY)) || '[]');
    return Array.isArray(logs) ? logs : [];
  } catch {
    return [];
  }
}

function ordinaryImportRows(text: string, format: 'CSV' | 'JSON'): unknown[] {
  if (format === 'CSV') return parseCSVRows(text);
  const value = JSON.parse(text.replace(/^\uFEFF/, ''));
  const rows = Array.isArray(value) ? value : value?.tasks ?? value?.data;
  if (!Array.isArray(rows)) return [];
  return rows.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const stateGroup = resolveImportedStateGroup(item.stateGroup, item.status);
    return {
      title: item.title || 'Untitled imported task',
      description: item.description || '',
      priority: item.priority || 'P2',
      status: GROUP_TO_LEGACY_STATUS[stateGroup],
      stateGroup,
      dueDate: item.dueDate || undefined,
      subtasks: item.subtasks || [],
    };
  });
}

interface SettingsImportPanelProps {
  projects: Project[];
  currentUserId: string;
  onTasksImported: () => Promise<void>;
}

export function SettingsImportPanel({ projects, currentUserId, onTasksImported }: SettingsImportPanelProps) {
  const { locale } = useLocale();
  const headingId = useId();
  const fileDetailsId = useId();
  const busy = useRef(false);
  const pendingImport = useRef<{ key: string; id: string } | null>(null);
  const [phase, setPhase] = useState<'choose' | 'read' | 'import' | null>(null);
  const [selected, setSelected] = useState<SelectedImport | null>(null);
  const [project, setProject] = useState('personal');
  const [importError, setImportError] = useState('');
  const [summary, setSummary] = useState('');
  const [migrations, setMigrations] = useState(readMigrationHistory);
  const desktop = isTauri();
  const projectOptions = [
    { value: 'personal', label: tr('settings:importSettings.personalTasks') },
    ...projects.filter(item => !item.isArchived && (item.members.includes(currentUserId) || item.admins.includes(currentUserId)))
      .map(item => ({ value: item.id, label: item.name })),
  ];

  const selectFile = async () => {
    const scope = getWorkspaceContext();
    if (busy.current || !scope || scope.userId !== currentUserId) return;
    busy.current = true;
    setPhase('choose');
    setImportError('');
    try {
      const path = await selectNativePath('inspect_task_import', {
        title: tr('settings:importSettings.selectFile'),
        filters: [{ name: 'CSV / JSON', extensions: ['csv', 'json'] }],
      });
      if (typeof path !== 'string' || !sameWorkspace(scope)) return;
      setSummary('');
      setSelected(null);
      setPhase('read');
      const result = await ApiService.inspectTaskImport(path);
      if (!sameWorkspace(scope)) return;
      const name = path.split(/[/\\]/).pop() || path;
      if (result.format === 'ARCHIVE') {
        setSelected({ path, name, ...result });
      } else {
        const rows = ordinaryImportRows(result.text, result.format);
        if (!rows.length) throw new Error(tr('settings:importSettings.noValidTasksInFile'));
        setSelected({ path, name, format: result.format, rows });
      }
    } catch (error) {
      if (sameWorkspace(scope)) setImportError(localizedError(error).message);
    } finally {
      busy.current = false;
      setPhase(null);
    }
  };

  const executeImport = async () => {
    const scope = getWorkspaceContext();
    if (busy.current || !scope || scope.userId !== currentUserId) return;
    if (!selected) return;
    const startTime = new Date().toLocaleString();
    const projectId = project === 'personal' ? null : project;
    const projectName = selected.format === 'ARCHIVE'
      ? tr('settings:cleanup.currentWorkspace')
      : projectOptions.find(option => option.value === project)?.label || project;
    busy.current = true;
    setPhase('import');
    setImportError('');
    setSummary('');
    let count = 0;
    let message: string;
    let success = false;
    try {
      if (selected.format === 'ARCHIVE') {
        const result = await ApiService.importTasks(selected.path, currentUserId, selected.digest);
        count = result.importedCount + result.restoredCount;
        message = tr('settings:settingsModal.importedTasksRestoredSkippedDuplicatesAndConverted', {
          value0: result.importedCount, value1: result.restoredCount, value2: result.skippedCount, value3: result.convertedCount,
        });
      } else {
        const { sha256 } = await import('@noble/hashes/sha2.js');
        if (!sameWorkspace(scope)) return;
        const digest = sha256(new TextEncoder().encode(JSON.stringify([projectId, selected.format, selected.rows])));
        const key = scopedStorageKey('taskImportRequest:' + Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join(''), scope);
        let requestId = pendingImport.current?.key === key ? pendingImport.current.id : createId();
        try {
          requestId = sessionStorage.getItem(key) || requestId;
          sessionStorage.setItem(key, requestId);
        } catch { /* Retain the request ID for retries in this panel. */ }
        pendingImport.current = { key, id: requestId };
        const clearRequest = () => {
          pendingImport.current = null;
          try { sessionStorage.removeItem(key); } catch { /* Storage is optional. */ }
        };
        try {
          ({ createdCount: count } = await ApiService.importTaskBatch(scope, requestId, projectId, selected.format, selected.rows));
          clearRequest();
        } catch (error) {
          if (error && typeof error === 'object' && 'message' in error && 'row' in error) {
            clearRequest();
            const reason = error.message === 'TASK_IMPORT_INVALID_ROW' ? tr('settings:importSettings.invalidJsonRows')
              : error.message === 'TASK_IMPORT_REQUEST_CONFLICT' ? tr('settings:importSettings.requestConflict')
              : localizedError(error.message).message;
            throw new Error(typeof error.row === 'number' ? tr('settings:importSettings.rowFailed', { row: error.row, reason }) : reason);
          }
          throw error;
        }
        message = tr('settings:importSettings.successMsg', { count });
      }
      success = true;
    } catch (error) {
      const reason = error instanceof Error ? error.message : error;
      message = reason === 'TASK_ARCHIVE_CHANGED' ? tr('settings:importSettings.archiveChanged')
        : localizedError(error).message || tr('settings:importSettings.failed');
    } finally {
      busy.current = false;
      setPhase(null);
    }
    if (!sameWorkspace(scope)) return;
    const log: MigrationLog = {
      id: createId(), projectName, fileName: selected.name, format: selected.format,
      status: success ? 'Finished' : 'Failed', summary: message, importedCount: count, startTime,
    };
    const next = [log, ...readMigrationHistory()].slice(0, 50);
    try { localStorage.setItem(scopedStorageKey(IMPORT_HISTORY_STORAGE_KEY, scope), JSON.stringify(next)); }
    catch { /* The latest receipt remains visible in the panel. */ }
    setMigrations(next);
    if (success) {
      setSummary(message);
      setSelected(null);
      void Promise.resolve().then(onTasksImported).catch(console.error);
    } else setImportError(message);
  };

  const downloadTemplate = async (format: 'CSV' | 'JSON') => {
    const notice = beginExportNotice();
    try {
      const content = format === 'CSV' ? SAMPLE_CSV_CONTENT : SAMPLE_JSON_CONTENT;
      const type = format === 'CSV' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8';
      const extension = format.toLowerCase();
      const filename = `lanmind_sample_tasks.${extension}`;
      if (isTauri()) {
        const path = await selectNativePath('save_text_file', { defaultPath: filename, filters: [{ name: format, extensions: [extension] }] });
        if (!path) return;
        await ApiService.saveTextFile(path, content);
        notice(path);
      } else {
        await saveExportFile(new Blob([content], { type }), filename, type);
      }
    } catch (error) {
      setImportError(localizedError(error).message);
    }
  };

  return (
    <div className="space-y-6 w-full">
      <div>
        <h2 id={headingId} className="text-lg font-bold text-main">{tr('settings:importSettings.title')}</h2>
        <p className="mt-1 text-xs text-sub">{tr('settings:importSettings.formDescription')}</p>
        {!desktop && <p className="mt-1 text-xs text-sub">{tr('common:api.taskImportIsOnlyAvailableInThe')}</p>}
      </div>
      <form aria-labelledby={headingId} className="settings-card space-y-5 rounded-2xl border border-edge bg-surface p-5 sm:p-6"
        onSubmit={event => { event.preventDefault(); void executeImport(); }}>
        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-main">{tr('settings:importSettings.inputFile')}</h3>
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-edge bg-canvas/50 px-4 py-3">
            <FileText aria-hidden="true" className="h-5 w-5 shrink-0 text-sub" />
            <div id={fileDetailsId} className="min-w-0 flex-1" aria-live="polite">
              {selected && <p className="break-all text-sm font-medium text-main">{selected.name}</p>}
              <p className="text-xs leading-relaxed text-sub">
                {selected?.format === 'ARCHIVE' ? tr('settings:exportSettings.formatArchive')
                  : selected ? tr('settings:importSettings.importRows', { count: selected.rows.length, format: selected.format })
                    : tr('settings:importSettings.fileFormats')}
              </p>
            </div>
            <UiGlassButton type="button" disabled={Boolean(phase) || !desktop} onClick={() => void selectFile()}
              aria-describedby={fileDetailsId}
              className={`${selected ? 'theme-btn-secondary' : 'theme-btn-primary'} inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs`}>
              <FolderOpen aria-hidden="true" className="h-4 w-4" />
              {tr(selected ? 'settings:importSettings.changeFile' : 'settings:importSettings.selectFile')}
            </UiGlassButton>
          </div>
        </div>
        {selected && <div className="space-y-2">
          <h3 className="text-xs font-semibold text-main">{tr('settings:importSettings.destination')}</h3>
          {selected.format === 'ARCHIVE' ? (
            <div className="rounded-lg border border-edge px-3 py-2.5 text-xs">
              <p className="font-medium text-main">{tr('settings:cleanup.currentWorkspace')}</p>
              <p className="mt-1 text-sub">{tr('settings:importSettings.archiveTarget', { count: selected.taskCount })}</p>
            </div>
          ) : (
            <div className="max-w-sm">
              <ThemeSelect portal searchable={projectOptions.length > 8} value={project} options={projectOptions} onChange={setProject} disabled={Boolean(phase)}
                ariaLabel={tr('settings:importSettings.destination')} />
            </div>
          )}
        </div>}
        <FileOperationProgress progress={phase === 'read' || phase === 'import' ? { name: selected?.name } : null}
          label={tr(phase === 'read' ? 'common:fileTransfer.preparing' : 'settings:importSettings.importing')} />
        {importError && <p role="alert" className="text-xs text-danger">{importError}</p>}
        {summary && <p role="status" className="text-xs text-success">{summary}</p>}
        {selected && <div className="flex justify-end border-t border-edge pt-4">
          <UiGlassButton type="submit" disabled={Boolean(phase)} className="theme-btn-primary inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs">
            <Upload aria-hidden="true" className="h-4 w-4" />{tr(selected.format === 'ARCHIVE' ? 'settings:importSettings.restoreArchive' : 'settings:importSettings.importBtn')}
          </UiGlassButton>
        </div>}
      </form>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <span className="text-sub">{tr('settings:importSettings.templates')}</span>
        {(['CSV', 'JSON'] as const).map(format => <button key={format} type="button" disabled={Boolean(phase)}
          aria-label={tr('settings:importSettings.templateFormat', { format })} onClick={() => void downloadTemplate(format)}
          className="inline-flex items-center gap-1 rounded px-1 py-1 text-accent hover:underline disabled:opacity-50">
          <Download aria-hidden="true" className="h-3.5 w-3.5" />{format}
        </button>)}
      </div>

      {/* Migrations Table */}
      <div className="space-y-3 pt-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-main">
              {tr('settings:importSettings.migrationsTitle')}
            </h3>
            <button
              type="button"
              onClick={() => setMigrations(readMigrationHistory())}
              className="text-quiet hover:text-main p-1 transition-colors"
              title={tr('settings:importSettings.refreshHistory')}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="settings-card rounded-2xl border border-edge overflow-x-auto bg-surface shadow-xs">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="border-b border-edge bg-canvas/60 text-quiet font-semibold">
              <tr>
                <th className="py-2.5 px-4 whitespace-nowrap">{tr('settings:importSettings.file')}</th>
                <th className="py-2.5 px-4 whitespace-nowrap">{tr('settings:importSettings.destination')}</th>
                <th className="py-2.5 px-4 whitespace-nowrap">{tr('settings:importSettings.format')}</th>
                <th className="py-2.5 px-4 whitespace-nowrap">{tr('settings:importSettings.status')}</th>
                <th className="py-2.5 px-4">{tr('settings:importSettings.summary')}</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">{tr('settings:importSettings.time')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-edge">
              {migrations.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-quiet italic">
                    {tr('settings:importSettings.noHistory')}
                  </td>
                </tr>
              ) : (
                migrations.map(m => (
                  <tr key={m.id} className="hover:bg-hover/40 transition-colors">
                    <td className="max-w-[220px] truncate px-4 py-3 font-medium text-main" title={m.fileName}>{m.fileName}</td>
                    <td className="py-3 px-4 text-sub whitespace-nowrap">{m.projectName}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="font-mono text-[11px] text-sub">{m.format === 'ARCHIVE' ? tr('settings:exportSettings.formatArchive') : m.format}</span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          m.status === 'Finished'
                            ? 'bg-success/15 text-success'
                            : 'bg-danger/15 text-danger'
                        }`}
                      >
                        {m.status === 'Finished'
                          ? tr('settings:importSettings.finished')
                          : tr('settings:importSettings.failed')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-sub min-w-[160px]">{m.summary}</td>
                    <td className="py-3 px-4 text-quiet text-[11px] font-mono text-right whitespace-nowrap">{m.startTime}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  );
}
