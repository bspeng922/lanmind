import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  RotateCcw,
  Filter,
  AlertCircle,
  X,
  Loader2,
} from 'lucide-react';
import type { Project, User, Task, TaskAttachment } from '../types';
import { ApiService, type TaskExportHistoryEntry, type TaskExportScope } from '../services/api';
import { localizedError, tr, useLocale } from '../i18n';
import { ThemeSelect, ThemeSelectOption } from './ThemeSelect';
import { isTauri } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';
import { beginExportNotice } from '../utils/toast';
import { ThemeCheckbox } from './ThemeCheckbox';
import { getWorkspaceContext, sameWorkspace, scopedStorageKey, type WorkspaceContext } from '../utils/workspaceContext';

const exportFormats = ['CSV', 'JSON', 'ARCHIVE'] as const;
type ExportFormat = typeof exportFormats[number];
const formatLabel = (format: ExportFormat) => tr(`settings:exportSettings.${{
  CSV: 'formatCsv', JSON: 'formatJson', ARCHIVE: 'formatArchive',
}[format]}`);
const formatDescription = {
  CSV: 'settings:exportSettings.csvDescription',
  JSON: 'settings:exportSettings.jsonDescription',
  ARCHIVE: 'settings:exportSettings.archiveDescription',
} as const;

function readLegacyAttachments(scope: WorkspaceContext): Record<string, TaskAttachment[]> {
  const prefix = scopedStorageKey('lanmind_task_attachments:', scope);
  const entries: [string, TaskAttachment[]][] = [];
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      try {
        const files: unknown = JSON.parse(localStorage.getItem(key) || '[]');
        if (!Array.isArray(files)) continue;
        const attachments = files.filter((file): file is TaskAttachment => file && typeof file.id === 'string'
          && typeof file.name === 'string' && typeof file.type === 'string' && typeof file.addedAt === 'string'
          && Number.isSafeInteger(file.size) && file.size >= 0 && (file.dataUrl == null || typeof file.dataUrl === 'string'));
        if (attachments.length) entries.push([key.slice(prefix.length), attachments]);
      } catch { /* Ignore malformed legacy caches. */ }
    }
  } catch { /* Persisted attachments are still available from the database. */ }
  return Object.fromEntries(entries);
}

interface SettingsExportPanelProps {
  projects: Project[];
  users: User[];
  currentUserId: string;
}

export const SettingsExportPanel: React.FC<SettingsExportPanelProps> = ({
  projects,
  users,
  currentUserId,
}) => {
  const { locale } = useLocale();
  const headingId = useId();
  const filterFieldsId = useId();

  const [selectedProjectId, setSelectedProjectId] = useState<string>('all');
  const [selectedFormat, setSelectedFormat] = useState<ExportFormat>('CSV');
  const [includeAttachments, setIncludeAttachments] = useState(true);

  // Filters
  const [filterAssignee, setFilterAssignee] = useState<string>('all');
  const [filterPriority, setFilterPriority] = useState<string>('all');
  const [filterState, setFilterState] = useState<string>('all');
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [isExporting, setIsExporting] = useState(false);
  const exporting = useRef(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [historyWarning, setHistoryWarning] = useState<string | null>(null);

  const [exportHistory, setExportHistory] = useState<TaskExportHistoryEntry[]>([]);
  const historyRequest = useRef(0);
  const loadHistory = useCallback(async () => {
    const scope = getWorkspaceContext();
    if (!isTauri() || !scope || scope.userId !== currentUserId) return;
    const request = ++historyRequest.current;
    try {
      const entries = await ApiService.listTaskExportHistory(scope);
      if (request !== historyRequest.current || !sameWorkspace(scope)) return;
      setExportHistory(entries);
      setHistoryWarning(null);
    } catch {
      if (request !== historyRequest.current || !sameWorkspace(scope)) return;
      setHistoryWarning(tr('settings:exportSettings.historyReadFailed'));
    }
  }, [currentUserId]);
  useEffect(() => {
    setExportHistory([]);
    setHistoryWarning(null);
    void loadHistory();
    return () => { historyRequest.current++; };
  }, [loadHistory]);

  const clearFilters = () => {
    setFilterAssignee('all');
    setFilterPriority('all');
    setFilterState('all');
  };

  const activeFilterCount = [filterAssignee, filterPriority, filterState].filter(value => value !== 'all').length;

  // Dropdown options
  const projectOptions: ThemeSelectOption[] = useMemo(
    () => [
      { value: 'all', label: tr('settings:exportSettings.allWorkItems') },
      { value: 'personal', label: tr('settings:exportSettings.personalTasks'), tone: 'amber' as const },
      ...projects.map((p) => ({
        value: p.id,
        label: p.identifier ? `${p.name} (${p.identifier})` : p.name,
        tone: 'blue' as const,
      })),
    ],
    [projects, locale]
  );

  const assigneeOptions: ThemeSelectOption[] = useMemo(
    () => [
      { value: 'all', label: tr('settings:exportSettings.all') },
      ...users.map((u) => ({
        value: u.id,
        label: u.nickname || u.username,
      })),
    ],
    [users, locale]
  );

  const priorityOptions: ThemeSelectOption[] = useMemo(
    () => [
      { value: 'all', label: tr('settings:exportSettings.all') },
      { value: 'P1', label: tr('settings:exportSettings.priorityUrgent') },
      { value: 'P2', label: tr('settings:exportSettings.priorityHigh') },
      { value: 'P3', label: tr('settings:exportSettings.priorityMedium') },
      { value: 'P4', label: tr('settings:exportSettings.priorityLow') },
    ],
    [locale]
  );

  const stateOptions: ThemeSelectOption[] = useMemo(
    () => [
      { value: 'all', label: tr('settings:exportSettings.all') },
      { value: 'uncompleted', label: tr('settings:exportSettings.stateUncompleted') },
      { value: 'completed', label: tr('settings:exportSettings.stateCompleted') },
    ],
    [locale]
  );

  const handleExport = async () => {
    if (exporting.current) return;
    const workspace = getWorkspaceContext();
    if (!workspace || !isTauri() || workspace.userId !== currentUserId) {
      setExportError(tr('common:api.taskExportIsOnlyAvailableInThe'));
      return;
    }
    exporting.current = true;
    setIsExporting(true);
    setExportError(null);
    const notifyExport = beginExportNotice();

    try {
      const scope: TaskExportScope = selectedProjectId === 'all' || selectedProjectId === 'personal'
        ? { kind: selectedProjectId }
        : { kind: 'project', id: selectedProjectId };
      const legacyAttachments = includeAttachments && selectedFormat !== 'CSV' ? readLegacyAttachments(workspace) : {};
      if (selectedFormat === 'ARCHIVE') {
        const path = await save({
          title: tr('settings:exportSettings.title'),
          defaultPath: `lanmind_tasks_${new Date().toISOString().slice(0, 10)}.json`,
          filters: [{ name: formatLabel('ARCHIVE'), extensions: ['json'] }],
        });
        if (!path || !sameWorkspace(workspace)) return;
        const result = await ApiService.exportTasks(path, currentUserId, includeAttachments, {
          scope,
          assigneeId: filterAssignee === 'all' ? undefined : filterAssignee,
          priority: filterPriority === 'all' ? undefined : filterPriority,
          completed: filterState === 'all' ? undefined : filterState === 'completed',
        }, legacyAttachments);
        if (!sameWorkspace(workspace)) return;
        if (result.historySaved) void loadHistory();
        else setHistoryWarning(tr('settings:exportSettings.historyWriteFailed'));
        notifyExport(result.path, tr('settings:exportSettings.exportSuccess', { count: result.exportedCount, format: formatLabel('ARCHIVE') }));
        return;
      }
      const allTasks: Task[] = await ApiService.getTasks(currentUserId);
      if (!sameWorkspace(workspace)) return;

      // Filter tasks
      const matchingTasks = allTasks.filter((t) => {
        if (selectedProjectId === 'personal') {
          if (t.projectId) return false;
        } else if (selectedProjectId !== 'all' && t.projectId !== selectedProjectId) {
          return false;
        }
        if (filterAssignee !== 'all' && t.assigneeId !== filterAssignee) return false;
        if (filterPriority !== 'all' && t.priority !== filterPriority) return false;
        const isDone = t.status === 'completed' || t.stateGroup === 'completed';
        if (filterState !== 'all') {
          if (filterState === 'completed' && !isDone) return false;
          if (filterState === 'uncompleted' && isDone) return false;
        }
        return true;
      });

      const projectName =
        selectedProjectId === 'all'
          ? tr('settings:exportSettings.allWorkItems')
          : selectedProjectId === 'personal'
            ? tr('settings:exportSettings.personalTasks')
            : projects.find((p) => p.id === selectedProjectId)?.name || 'Project';

      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      let fileContent = '';
      const extension = selectedFormat.toLowerCase();
      if (selectedFormat === 'CSV') {
        const headers = ['ID', 'Title', 'Description', 'Priority', 'DueDate', 'StateGroup', 'Status', 'AssigneeId', 'ProjectId'];
        const csvRows = matchingTasks.map((t) => [
          `"${t.id}"`,
          `"${(t.title || '').replace(/"/g, '""')}"`,
          `"${(t.description || '').replace(/"/g, '""')}"`,
          `"${t.priority}"`,
          `"${t.dueDate || ''}"`,
          `"${t.stateGroup || ''}"`,
          `"${t.status || ''}"`,
          `"${t.assigneeId}"`,
          `"${t.projectId || ''}"`,
        ]);
        fileContent = [headers.join(','), ...csvRows.map((r) => r.join(','))].join('\n');
      } else {
        fileContent = JSON.stringify(
          {
            version: '2.0',
            exportedAt: new Date().toISOString(),
            projectName,
            tasks: matchingTasks.map(task => ({
              ...task,
              attachments: includeAttachments ? (task.attachments?.length ? task.attachments : legacyAttachments[task.id] ?? []) : [],
            })),
          },
          null,
          2
        );
      }

      const path = await save({
        title: tr('settings:exportSettings.title'),
        defaultPath: `lanmind_export_${timestamp}.${extension}`,
        filters: [{ name: selectedFormat, extensions: [extension] }],
      });
      if (!path || !sameWorkspace(workspace)) return;
      const history = await ApiService.saveTaskExport(workspace, path, fileContent, scope, selectedFormat, matchingTasks.length);
      if (!sameWorkspace(workspace)) return;
      historyRequest.current++;
      if (history) setExportHistory(history);
      setHistoryWarning(history ? null : tr('settings:exportSettings.historyWriteFailed'));
      notifyExport(path, tr('settings:exportSettings.exportSuccess', {
        count: matchingTasks.length,
        format: selectedFormat,
      }));
    } catch (error) {
      if (sameWorkspace(workspace)) setExportError(localizedError(error).message || tr('settings:exportSettings.exportFailed'));
    } finally {
      exporting.current = false;
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-7 w-full animate-in fade-in duration-200">
      <h2 id={headingId} className="text-lg font-bold text-main">{tr('settings:exportSettings.title')}</h2>

      {exportError && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs text-danger">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{exportError}</span>
        </div>
      )}

      <form aria-labelledby={headingId} onSubmit={event => { event.preventDefault(); void handleExport(); }} className="space-y-5 rounded-2xl border border-edge bg-surface p-5 shadow-soft sm:p-6">
        <div className="max-w-sm">
          <h3 className="mb-2 text-xs font-semibold text-main">
            {tr('settings:exportSettings.exportingProject')}
          </h3>
          <ThemeSelect
            portal
            searchable={projectOptions.length > 8}
            ariaLabel={tr('settings:exportSettings.exportingProject')}
            value={selectedProjectId}
            options={projectOptions}
            onChange={setSelectedProjectId}
            disabled={isExporting}
          />
        </div>
        <fieldset disabled={isExporting}>
          <legend className="mb-2 text-xs font-semibold text-main">{tr('settings:exportSettings.format')}</legend>
          <div className="grid gap-2 md:grid-cols-3">
            {exportFormats.map(format => {
              const labelId = `${headingId}-${format}-label`;
              const descriptionId = `${headingId}-${format}-details`;
              const checked = selectedFormat === format;
              return <label key={format} className={`flex min-w-0 items-start gap-2.5 rounded-xl border p-3 ${
                checked ? 'border-accent bg-accent/10' : 'border-edge hover:bg-hover'
              } ${isExporting ? 'opacity-60' : 'cursor-pointer'}`}>
                <input type="radio" name={`${headingId}-format`} value={format} checked={checked}
                  aria-labelledby={labelId} aria-describedby={descriptionId}
                  onChange={() => setSelectedFormat(format)} className="mt-0.5 shrink-0 accent-current" />
                <span className="min-w-0">
                  <span id={labelId} className="block text-xs font-semibold text-main">{formatLabel(format)}</span>
                  <span id={descriptionId} className="mt-1 block text-[11px] leading-relaxed text-sub">{tr(formatDescription[format])}</span>
                </span>
              </label>;
            })}
          </div>
          {selectedFormat !== 'CSV' && <ThemeCheckbox checked={includeAttachments} disabled={isExporting} className="mt-3"
            onChange={setIncludeAttachments} label={tr('settings:exportSettings.includeAttachments')} />}
        </fieldset>

        <div className="rounded-xl border border-edge">
          <button type="button" aria-expanded={filtersOpen} aria-controls={filterFieldsId}
            onClick={() => setFiltersOpen(open => !open)} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs text-sub hover:bg-hover">
            <Filter aria-hidden="true" className="h-3.5 w-3.5" />
            <span className="flex-1 font-medium">{activeFilterCount
              ? tr('settings:exportSettings.activeFilters', { count: activeFilterCount })
              : tr('settings:exportSettings.filters')}</span>
            <ChevronDown aria-hidden="true" className={`h-4 w-4 ${filtersOpen ? 'rotate-180' : ''}`} />
          </button>
          <div id={filterFieldsId} hidden={!filtersOpen}>
            {filtersOpen && <div className="space-y-3 border-t border-edge p-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {([
                  ['filterAssignee', filterAssignee, assigneeOptions, setFilterAssignee],
                  ['filterPriority', filterPriority, priorityOptions, setFilterPriority],
                  ['filterState', filterState, stateOptions, setFilterState],
                ] as const).map(([label, value, options, onChange]) => (
                  <div key={label}>
                    <p className="mb-1 text-xs text-sub">{tr(`settings:exportSettings.${label}`)}</p>
                    <ThemeSelect portal ariaLabel={tr(`settings:exportSettings.${label}`)} value={value}
                      disabled={isExporting} options={options} onChange={onChange} />
                  </div>
                ))}
              </div>
              {activeFilterCount > 0 && (
                <button type="button" onClick={clearFilters} disabled={isExporting}
                  className="flex items-center gap-1 text-[11px] text-accent hover:underline">
                  <X aria-hidden="true" className="h-3 w-3" />
                  {tr('settings:exportSettings.clearAll')}
                </button>
              )}
            </div>}
          </div>
        </div>

        {/* Action Button Row */}
        <div className="pt-3 border-t border-edge flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3">
          <button
            type="submit"
            disabled={isExporting}
            className="w-full sm:w-auto flex items-center justify-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-xs font-semibold text-on-accent hover:bg-accent/90 disabled:opacity-50 transition-colors shadow-soft"
          >
            {isExporting ? (
              <Loader2 className="w-4 h-4 motion-safe:animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>
              {isExporting
                ? tr('settings:exportSettings.exporting')
                : tr('settings:exportSettings.exportBtn')}
            </span>
          </button>
        </div>
      </form>

      {/* Audit Logs Table */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-main">
              {tr('settings:exportSettings.historyTitle')}
            </h3>
            <button
              type="button"
              onClick={() => void loadHistory()}
              className="text-quiet hover:text-main p-1 transition-colors"
              title={tr('settings:exportSettings.refreshHistory')}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div role="status" className={historyWarning ? 'text-xs text-danger' : undefined}>{historyWarning}</div>
        <div className="rounded-2xl border border-edge overflow-x-auto bg-surface">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-b border-edge bg-canvas/60 text-quiet font-semibold">
              <tr>
                <th className="py-2.5 px-4 whitespace-nowrap">{tr('settings:exportSettings.exportedBy')}</th>
                <th className="py-2.5 px-4 whitespace-nowrap">{tr('settings:exportSettings.exportedOn')}</th>
                <th className="py-2.5 px-4 whitespace-nowrap">{tr('settings:exportSettings.project')}</th>
                <th className="py-2.5 px-4 whitespace-nowrap">{tr('settings:exportSettings.format')}</th>
                <th className="py-2.5 px-4 whitespace-nowrap">{tr('settings:exportSettings.taskCount')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-edge">
              {exportHistory.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-quiet italic">
                    {tr('settings:exportSettings.noHistory')}
                  </td>
                </tr>
              ) : (
                exportHistory.map((item) => (
                  <tr key={item.id} className="hover:bg-hover/40 transition-colors">
                    <td className="py-3 px-4 font-semibold text-main whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <div className="flex h-6 w-6 items-center justify-center rounded-full bg-accent/15 text-[10px] font-bold text-accent">
                          {item.exportedBy.slice(0, 1).toUpperCase()}
                        </div>
                        <span>{item.exportedBy}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-quiet text-[11px] font-mono whitespace-nowrap">{new Date(item.exportedOn).toLocaleString(locale)}</td>
                    <td className="py-3 px-4 text-sub whitespace-nowrap">
                      {item.scope.kind === 'project' ? item.projectName : item.scope.kind === 'personal'
                        ? tr('settings:exportSettings.personalTasks') : tr('settings:exportSettings.allWorkItems')}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="font-mono text-[11px] text-sub">{item.format === 'ARCHIVE' ? formatLabel('ARCHIVE') : item.format}</span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap tabular-nums">{item.taskCount.toLocaleString(locale)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
