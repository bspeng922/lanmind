import type { Project, ReportType, Task } from '../types';
import type { PeriodTaskRelevance } from './reportDateRange';
import { resolveTaskGroup, resolveTaskStateName } from './workItemState';

export type PeriodTaskExportFormat = 'csv' | 'json';

export function serializePeriodTasks({ format, type, startDate, endDate, asOf, projectId, projects, tasks, relevance }: {
  format: PeriodTaskExportFormat;
  type: ReportType;
  startDate: string;
  endDate: string;
  asOf: string;
  projectId: string;
  projects: Project[];
  tasks: Task[];
  relevance: ReadonlyMap<string, PeriodTaskRelevance>;
}) {
  const names = new Map(projects.map(({ id, name }) => [id, name]));
  const project = projectId ? { id: projectId, name: names.get(projectId) ?? null } : null;
  const rows = tasks.map((task) => ({
    id: task.id,
    identifier: task.identifier ?? null,
    title: task.title,
    description: task.description,
    projectId: task.projectId,
    projectName: task.projectId ? names.get(task.projectId) ?? null : null,
    creatorId: task.creatorId,
    assigneeId: task.assigneeId,
    status: resolveTaskGroup(task),
    statusName: resolveTaskStateName(task),
    priority: task.priority,
    progress: task.progress ?? null,
    dueDate: task.dueDate,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    tags: task.tags ?? [],
    planned: relevance.get(task.id)?.planned ?? false,
    reasons: relevance.get(task.id)?.reasons ?? [],
  }));
  if (format === 'json') {
    return JSON.stringify({ type, startDate, endDate, asOf, project, tasks: rows }, null, 2) + '\n';
  }
  const csvRows = rows.map((row) => ({ startDate, endDate, asOf, ...row }));
  const columns = Object.keys(csvRows[0] ?? {});
  return '\uFEFF' + [columns, ...csvRows.map((row) => Object.values(row))]
    .map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

function csvCell(value: unknown): string {
  const raw = Array.isArray(value) ? JSON.stringify(value) : String(value ?? '');
  const text = typeof value === 'string' && /^(?:[\t\r\n]|\s*[=+\-@＝＋－＠])/u.test(raw) ? "'" + raw : raw;
  return '"' + text.replaceAll('"', '""') + '"';
}
