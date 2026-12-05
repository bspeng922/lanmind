import { tr } from "../i18n";
/**
 * reportDateRange — Pure deterministic calculation and filtering tools for LLM Report Studio.
 *
 * CALLING SPEC:
 *   const { startDate, endDate } = getReportDateRange(type, referenceDate, periodPreset);
 *   const periodTasks = filterTasksForPeriod(tasks, {
 *     currentUserId: string,
 *     startDate: string,
 *     endDate: string,
 *     selectedProjectId?: string,
 *   });
 *   const stats = calculateTaskStats(tasks);
 *   const html = renderReportMarkdown(markdown);
 *   const prompt = reportPromptFor(type);
 */

import DOMPurify from 'dompurify';
import { marked } from 'marked';
import {
  PPTTemplate,
  Priority,
  ReportSourceTask,
  ReportType,
  StateGroup,
  Task,
  WorkItemState,
} from '../types';
import {
  isBlocked,
  isCancelled,
  isCompleted,
  resolveTaskGroup,
} from './workItemState';
import { formatLocalTaskDateTime, parseTaskDateTime, splitTaskDueDate } from './taskDateTime';

/**
 * 统计与排序只需要状态的归属信息，因此只要求这几个字段。
 * 状态字段保持可选：历史汇报记录（ReportSourceTask）可能只带旧 status。
 */
type StatefulTask = { blockedAsOf?: boolean } & Pick<Task, 'status'> & Partial<Pick<Task, 'stateGroup' | 'stateId' | 'stateName'>>;

/**
 * 判断一条工作项记录是否阻塞。
 *
 * 阻塞是 started 组下的独立状态，只能按名称识别，因此以 `isBlocked` 为准。
 * 迁移前的历史记录没有状态名，只剩旧的 status 字面量，此处按最后兜底读取它，
 * 否则这些记录会从「已阻塞」计数里消失。写入路径不会产生这种记录。
 */
export const isBlockedTask = (task: StatefulTask, states: WorkItemState[] = []): boolean => {
  if (task.blockedAsOf !== undefined) return task.blockedAsOf;
  if (isBlocked(task, states)) return true;
  const hasStateInfo = Boolean(task.stateName || task.stateId || task.stateGroup);
  return !hasStateInfo && task.status === 'blocked';
};

export type ReportPeriodPreset = 'current' | 'previous';

export interface FilterPeriodTasksOptions {
  currentUserId: string;
  startDate: string;
  endDate: string;
  selectedProjectId?: string;
  /** 工作项状态定义。缺省时按旧 status 字段回退，不传不会崩。 */
  states?: WorkItemState[];
}

export interface TaskPeriodStats {
  total: number;
  completed: number;
  inProgress: number;
  blocked: number;
  todo: number;
}

export const REPORT_TYPES: Array<{ id: ReportType; label: string }> = [
  { id: 'daily', get label() { return tr("common:reportDateRange.dailyReport"); } },
  { id: 'weekly', get label() { return tr("common:reportDateRange.weeklyReport"); } },
  { id: 'monthly', get label() { return tr("common:reportDateRange.monthlyReport"); } },
  { id: 'quarterly', get label() { return tr("common:reportDateRange.quarterlyReport"); } },
  { id: 'semi_annual', get label() { return tr("common:reportDateRange.halfYearReport"); } },
  { id: 'annual', get label() { return tr("common:reportDateRange.annualReport"); } },
];

export const BUILTIN_PPT_TEMPLATES: PPTTemplate[] = [
  {
    id: 'tpl-executive',
    get name() { return tr("common:reportDateRange.executive"); },
    get description() { return tr("common:reportDateRange.leadWithConclusionsEvidenceRisksAndActions"); },
    theme: 'business',
    primaryColor: '#111827',
    secondaryColor: '#64748b',
    backgroundColor: '#ffffff',
    textColor: '#111827',
    cardBgColor: '#f8fafc',
    accentColor: '#ea580c',
    fontFamily: 'Microsoft YaHei',
    slidesLayout: [{ slideType: 'cover' }, { slideType: 'summary' }, { slideType: 'content' }, { slideType: 'roadmap' }],
  },
  {
    id: 'tpl-business',
    get name() { return tr("common:reportDateRange.businessBlue"); },
    get description() { return tr("common:reportDateRange.forWeeklyMonthlyAndManagementReports"); },
    theme: 'business',
    primaryColor: '#1d4ed8',
    secondaryColor: '#334155',
    backgroundColor: '#f8fafc',
    textColor: '#0f172a',
    cardBgColor: '#ffffff',
    accentColor: '#0ea5e9',
    fontFamily: 'Aptos',
    slidesLayout: [{ slideType: 'cover' }, { slideType: 'summary' }, { slideType: 'content' }, { slideType: 'roadmap' }],
  },
  {
    id: 'tpl-tech',
    get name() { return tr("common:reportDateRange.techTeal"); },
    get description() { return tr("common:reportDateRange.forEngineeringProductAndTechnicalResults"); },
    theme: 'tech',
    primaryColor: '#164e63',
    secondaryColor: '#0f766e',
    backgroundColor: '#f0fdfa',
    textColor: '#164e63',
    cardBgColor: '#ffffff',
    accentColor: '#14b8a6',
    fontFamily: 'Aptos',
    slidesLayout: [{ slideType: 'cover' }, { slideType: 'summary' }, { slideType: 'content' }, { slideType: 'roadmap' }],
  },
  {
    id: 'tpl-minimalist',
    get name() { return tr("common:reportDateRange.minimalWhite"); },
    get description() { return tr("common:reportDateRange.highContrastAndGenerousSpacingForEasy"); },
    theme: 'minimalist',
    primaryColor: '#0f172a',
    secondaryColor: '#475569',
    backgroundColor: '#f8fafc',
    textColor: '#1e293b',
    cardBgColor: '#ffffff',
    accentColor: '#2563eb',
    fontFamily: 'Arial',
    slidesLayout: [{ slideType: 'cover' }, { slideType: 'summary' }, { slideType: 'content' }, { slideType: 'roadmap' }],
  },
];

export const REPORT_PROMPT_GUIDANCE: Record<ReportType, string> = {
  get daily() { return tr("common:reportDateRange.createADailyReportCoveringThe3"); },
  get weekly() { return tr("common:reportDateRange.createAWeeklyReportOrganizedByResults"); },
  get monthly() { return tr("common:reportDateRange.createAMonthlyReportCoveringDeliveredOutcomes"); },
  get quarterly() { return tr("common:reportDateRange.createAQuarterlyReportCoveringOutcomesKey"); },
  get semi_annual() { return tr("common:reportDateRange.createAHalfYearReportCoveringOutcomes"); },
  get annual() { return tr("common:reportDateRange.createAnAnnualReportCoveringContributionsMajor"); },
};

export const defaultPptPrompt = () => tr('reports:prompts.presentation');

export const reportPromptFor = (type: ReportType) =>
  tr("common:reportDateRange.youAreARigorousWorkReportAssistant", { value0: REPORT_PROMPT_GUIDANCE[type] });

/**
 * 状态组在汇报里的展示元数据。
 * label 保持惰性求值：本模块会在 React 之外被导入，取值时才能拿到当前语言。
 * backlog 与 unstarted 都归入「待处理」文案，两者在汇报语境里含义一致。
 */
export const STATE_GROUP_META: Record<StateGroup, { label: string; className: string }> = {
  backlog: { get label() { return tr("common:reportDateRange.toDo"); }, className: 'border-subtle bg-card text-main' },
  unstarted: { get label() { return tr("common:reportDateRange.toDo"); }, className: 'border-subtle bg-card text-main' },
  started: { get label() { return tr("common:reportDateRange.inProgress"); }, className: 'border-info/40 bg-info/10 text-info' },
  completed: { get label() { return tr("common:reportDateRange.completed"); }, className: 'border-success/40 bg-success/15 text-success' },
  cancelled: { get label() { return tr("common:reportDateRange.abandoned"); }, className: 'border-subtle bg-card text-sub' },
};

export const renderReportMarkdown = (markdown: string): string =>
  DOMPurify.sanitize(marked.parse(markdown, { gfm: true, breaks: true }) as string);

export const formatDateValue = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const getReportDateRange = (
  type: ReportType,
  referenceDate = new Date(),
  periodPreset: ReportPeriodPreset = 'current',
): { startDate: string; endDate: string } => {
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth();
  const day = referenceDate.getDate();
  const periodOffset = periodPreset === 'previous' ? -1 : 0;
  let start = new Date(year, month, day + periodOffset);
  let end = new Date(year, month, day + periodOffset);

  if (type === 'weekly') {
    const daysSinceMonday = (referenceDate.getDay() + 6) % 7;
    start = new Date(year, month, day - daysSinceMonday + periodOffset * 7);
    end = new Date(year, month, day + 6 - daysSinceMonday + periodOffset * 7);
  } else if (type === 'monthly') {
    start = new Date(year, month + periodOffset, 1);
    end = new Date(year, month + periodOffset + 1, 0);
  } else if (type === 'quarterly') {
    const qStart = Math.floor(month / 3) * 3;
    start = new Date(year, qStart + periodOffset * 3, 1);
    end = new Date(year, qStart + periodOffset * 3 + 3, 0);
  } else if (type === 'semi_annual') {
    const hStart = month < 6 ? 0 : 6;
    start = new Date(year, hStart + periodOffset * 6, 1);
    end = new Date(year, hStart + periodOffset * 6 + 6, 0);
  } else if (type === 'annual') {
    start = new Date(year + periodOffset, 0, 1);
    end = new Date(year + periodOffset, 11, 31);
  }

  return { startDate: formatDateValue(start), endDate: formatDateValue(end) };
};

const extractDateOnly = (dateStr?: string | null): string | null => {
  const date = parseTaskDateTime(dateStr);
  return date ? formatLocalTaskDateTime(date, false) : null;
};

export type PeriodTaskReason = 'created' | 'updated' | 'due' | 'overdue' | 'ongoing' | 'upcomingDue';
export type PeriodTaskRelevance = { reasons: PeriodTaskReason[]; planned: boolean };

export function periodTaskRelevance(
  task: Task, startDate: string, endDate: string, states: WorkItemState[] = [],
  asOf = endDate,
): PeriodTaskRelevance {
  const createdDay = extractDateOnly(task.createdAt);
  const updatedDay = extractDateOnly(task.updatedAt);
  const dueDay = splitTaskDueDate(task.dueDate).date;
  const group = resolveTaskGroup(task, states);
  const inPeriod = (day: string | null) => Boolean(day && day >= startDate && day <= endDate);
  const created = inPeriod(createdDay);
  const updated = inPeriod(updatedDay);
  const due = inPeriod(dueDay);
  const overdue = group !== 'completed' && Boolean(dueDay && dueDay < startDate);
  const ongoing = group === 'started' && Boolean(createdDay && createdDay <= endDate);
  const upcomingDue = group !== 'completed' && Boolean(dueDay && dueDay > endDate);
  const planned = Boolean(dueDay && dueDay > asOf)
    && (group === 'backlog' || group === 'unstarted') && !(task.progress && task.progress > 0);
  const reasons: PeriodTaskReason[] = [];
  if (created) reasons.push('created');
  if (updated && (!created || updatedDay !== createdDay)) reasons.push('updated');
  if (due) reasons.push('due');
  if (overdue) reasons.push('overdue');
  if (ongoing) reasons.push('ongoing');
  if (upcomingDue && (created || updated || ongoing)) reasons.push('upcomingDue');
  return { reasons, planned };
}

/**
 * 汇报清单里的状态组排序权重：进行中的工作排最前，其次是待处理、已完成、已取消。
 * backlog 排在最后——这是尚未排期的原始想法，放在报告正文里只会分散注意力。
 * 阻塞与进行中同属 started 组，原先两者相差一级的排序不再保留。
 */
const STATUS_PRIORITY_ORDER: Record<StateGroup, number> = {
  started: 1,
  unstarted: 3,
  completed: 4,
  cancelled: 5,
  backlog: 6,
};

const PRIORITY_ORDER: Record<Priority, number> = {
  P1: 1,
  P2: 2,
  P3: 3,
  P4: 4,
};

/**
 * Filter and sort local tasks matching the selected report period and scope.
 * 未完成判断按状态组进行；已取消组（含旧模型的 abandoned）既不进入清单也不进入统计。
 */
export const filterTasksForPeriod = (
  tasks: Task[],
  options: FilterPeriodTasksOptions,
): Task[] => {
  const { currentUserId, startDate, endDate, selectedProjectId, states = [] } = options;
  if (!startDate || !endDate || startDate > endDate) return [];

  return tasks
    .filter((task) => {
      // Subtasks describe their parent's work and must not be counted twice.
      if (task.parentTaskId) return false;

      // Cancelled tasks are discarded and must not be counted in work reports.
      if (isCancelled(task, states)) return false;

      // 1. User scope check: creator, assignee, or shared member
      const isPersonalScope =
        task.creatorId === currentUserId ||
        task.assigneeId === currentUserId ||
        (Array.isArray(task.sharedWith) && task.sharedWith.includes(currentUserId));

      if (!isPersonalScope) return false;

      // 2. Project scope filter
      if (selectedProjectId && task.projectId !== selectedProjectId) {
        return false;
      }

      return Boolean(periodTaskRelevance(task, startDate, endDate, states).reasons.length);
    })
    .sort((a, b) => {
      const statusDiff =
        (STATUS_PRIORITY_ORDER[resolveTaskGroup(a, states)] || 99) -
        (STATUS_PRIORITY_ORDER[resolveTaskGroup(b, states)] || 99);
      if (statusDiff !== 0) return statusDiff;

      const priorityDiff =
        (PRIORITY_ORDER[a.priority] || 99) - (PRIORITY_ORDER[b.priority] || 99);
      if (priorityDiff !== 0) return priorityDiff;

      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });
};

/**
 * Calculate summary counts by task state group for a list of tasks.
 * Cancelled items are excluded from every figure, including `total`.
 */
export const calculateTaskStats = (
  tasks: StatefulTask[],
  states: WorkItemState[] = [],
): TaskPeriodStats => {
  const stats: TaskPeriodStats = {
    total: 0,
    completed: 0,
    inProgress: 0,
    blocked: 0,
    todo: 0,
  };
  for (const t of tasks) {
    if (isCancelled(t, states)) continue;
    stats.total++;
    // 阻塞是 started 组下的一个独立状态，按名称识别，并单独占一个计数桶，
    // 不再计入 inProgress，否则同一条记录会在两个桶里各出现一次。
    if (isBlockedTask(t, states)) {
      stats.blocked++;
      continue;
    }
    switch (resolveTaskGroup(t, states)) {
      case 'completed':
        stats.completed++;
        break;
      case 'started':
        stats.inProgress++;
        break;
      case 'backlog':
      case 'unstarted':
        stats.todo++;
        break;
      default:
        break;
    }
  }
  return stats;
};
