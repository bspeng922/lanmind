/**
 * LAN Task & PPT Studio Type Definitions
 */

export type ThemeId = 'dark' | 'light';
export type ThemePreference = ThemeId | 'system';

/** 主题收敛前的旧标识，仅用于把已保存的偏好一次性映射到新的两套主题。 */
export type LegacyThemeId = 'navy-slate' | 'aurora-purple' | 'cyber-emerald' | 'warm-amber' | 'titanium-light';

export interface ThemeConfig {
  id: ThemeId;
  name: string;
  description: string;
  previewColor: string; // Hex or gradient string for swatch
  bgCanvas: string;
  bgHeader: string;
  bgSidebar: string;
  bgCard: string;
  textPrimary: string;
  textSecondary: string;
  borderAccent: string;
  primaryButton: string;
  primaryBadge: string;
  accentColor?: string;
  gradient?: string;
}

export type Role = 'admin' | 'user';

export type Priority = 'P1' | 'P2' | 'P3' | 'P4'; // P1: Urgent, P4: Low

export type TaskStatus = 'todo' | 'in_progress' | 'completed' | 'blocked' | 'abandoned';

export type TaskContentMode = 'markdown' | 'checklist';

export type RecurrenceType = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';

/** ISO weekday number: Monday = 1, Sunday = 7. */
export type RecurrenceWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface RecurrenceRule {
  /** Repeat every N units of the selected recurrence type. */
  interval: number;
  daysOfWeek?: RecurrenceWeekday[];
  dayOfMonth?: number;
  monthOfYear?: number;
  /** Local wall-clock time (HH:mm), or null for an all-day task. */
  timeOfDay?: string | null;
}

export type ReportType = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'semi_annual' | 'annual';

export interface User {
  id: string; // e.g. "zhangsan@dev-pc-02"
  username: string; // e.g. "zhangsan"
  deviceId: string; // e.g. "dev-pc-02"
  nickname: string;
  role: Role;
  ip: string;
  isOnline: boolean;
  lastActive: string;
  avatar?: string; // Emoji preset or avatar string
}

/** Local-only contact organization. These records never participate in LAN sync. */
export interface LocalOrgUnit {
  id: string;
  name: string;
  parentId?: string | null;
  sortOrder: number;
}

export interface LocalOrgMember {
  orgUnitId: string;
  userId: string;
}

export interface LocalDirectory {
  units: LocalOrgUnit[];
  members: LocalOrgMember[];
}

/** 工作区成员角色。owner 不可被移除，且至少保留一个。 */
export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'guest';

/** 工作区成员由所有者或管理员添加，pending 仅兼容历史待处理记录。 */
export type WorkspaceMemberStatus = 'member' | 'pending';

export interface Workspace {
  id: string;
  name: string;
  ownerName?: string | null;
  slug: string;
  logo?: string;
  description?: string;
  /** IANA 时区名，例如「Asia/Shanghai」。影响周期与项目级日期展示。 */
  timezone: string;
  /** 工作区创建者的用户标识。 */
  ownerId: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceMember {
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
  status: WorkspaceMemberStatus;
  requestedAt: string;
  reviewedAt?: string | null;
  reviewedBy?: string | null;
}

export interface Project {
  id: string;
  name: string;
  /** 项目标识前缀，例如「LAN」「DEV」，用于生成 LAN-101 形式的工作项编号 */
  identifier?: string;
  description: string;
  color: string; // Hex color for UI tag
  createdBy: string; // User identity string
  admins: string[]; // List of user identity strings with Project Admin rights
  members: string[]; // List of user identity strings
  createdAt: string;
  updatedAt: string;
  workspaceId?: string;
  /** 项目负责人。与创建者、管理员相互独立。 */
  leadId?: string | null;
  /** IANA 时区名。为空时沿用所属工作区的时区。 */
  timezone?: string | null;
  /** 下一个工作项序号。用于生成 identifier，单调递增，不因任务删除而回收。 */
  nextWorkItemSequence?: number;
  /** The current user's project-access state, supplied by the desktop node. */
  membershipStatus?: 'member' | 'pending' | 'available';
  /** 项目可见性：公开或私有 */
  visibility?: 'public' | 'private';
  /** 封面图 (可选) */
  coverImage?: string;
  /** 项目计划开始日期 (YYYY-MM-DD，可选) */
  startDate?: string | null;
  /** 项目目标交付日期 / 里程碑 (YYYY-MM-DD，可选) */
  targetDate?: string | null;
  /** 是否已归档 (Archived) */
  isArchived?: boolean;
  /** 归档时间戳 (ISO 8601) */
  archivedAt?: string | null;
}

/**
 * 工作项状态组。状态组决定行为，状态名只是展示：
 * 只有 completed 组计入完成、周期、模块与统计；
 * 只有 completed 与 cancelled 组可被自动归档。
 */
export type StateGroup = 'backlog' | 'unstarted' | 'started' | 'completed' | 'cancelled';

/**
 * 项目级自定义状态。每个项目拥有一套独立的状态列表，可增删改与拖拽排序。
 * `projectId` 为空表示工作区级的个人任务状态列表。
 */
export interface WorkItemState {
  workspaceId?: string;
  id: string;
  name: string;
  color: string;
  group: StateGroup;
  /** 空值表示该状态属于个人任务状态列表，而非某个项目。 */
  projectId: string | null;
  sequence: number;
  /** 每个项目（及个人状态区）在每组内的默认状态，新建工作项时使用。 */
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Subtask {
  id: string;
  title: string;
  completed: boolean;
}

/** 工作项 */
export interface Task {
  id: string;
  /** 工作项编号，例如「LAN-12」或「PRJ-3」 */
  identifier?: string;
  /** Sequence number within the project/workspace */
  sequenceNumber?: number;
  title: string;
  description: string;
  priority: Priority;
  /** 所属状态的 id。规范字段，新代码一律读写它。 */
  stateId?: string | null;
  /** 状态组，由 stateId 推导后反规范化，供筛选与统计免去 join。 */
  stateGroup?: StateGroup;
  /** 状态名，反规范化后用于渲染，避免为每个工作项再查一次状态表。 */
  stateName?: string;
  /**
   * @deprecated 状态模型迁移前的硬编码取值。
   * 保留用于读取历史数据与历史同步操作载荷，新代码不要写入。
   */
  status: TaskStatus;
  /** Explicit completion estimate. Completed tasks are always persisted as 100. */
  progress?: number;
  /** Optional local date or date-time when work is expected to begin. */
  startDate?: string | null;
  dueDate: string | null; // Local YYYY-MM-DD or YYYY-MM-DDTHH:mm
  recurrence?: RecurrenceType;
  recurrenceRule?: RecurrenceRule | null;
  reminderTime?: string | null; // Absolute local reminder time, YYYY-MM-DDTHH:mm
  creatorId: string; // User identity
  assigneeId: string; // User identity
  projectId: string | null; // Null if personal task
  /** Independent child task relationship. LanMind currently supports one parent level. */
  parentTaskId?: string | null;
  contentMode?: TaskContentMode;
  abandonedAt?: string | null;
  isShared: boolean; // For personal tasks shared with others
  sharedWith: string[]; // List of user identities
  subtasks: Subtask[];
  tags: string[];
  createdAt: string;
  updatedAt: string;
  version: number;
  /** Attachment content is persisted and exported with the task. */
  attachments?: TaskAttachment[];
  workspaceId?: string;
}

export interface TaskAttachment {
  id: string;
  name: string;
  size: number;
  type: string;
  dataUrl?: string;
  addedAt: string;
}

export interface TaskRecycleMeta {
  deletionId: string;
  batchId: string;
  deletedAt: string;
  deletedBy: string | null;
  expiresAt: string;
  version: number;
}
export interface TaskRecycleEntry {
  id: string;
  title: string;
  creatorId?: string | null;
  assigneeId?: string | null;
  identifier?: string;
  projectId: string | null;
  parentTaskId?: string | null;
  meta: TaskRecycleMeta;
  canRestore: boolean;
  canPurge: boolean;
  archived: boolean;
  minimal?: boolean;
  batchSelection?: { id: string; deletionId: string }[];
}
export interface TaskRecyclePage { items: TaskRecycleEntry[]; total: number; page: number; pageSize: number }
export interface TaskRecycleDetail { task: Task; meta: TaskRecycleMeta; comments: TaskComment[] }
export interface TaskRecycleResult { needsConfirmation?: boolean; warnings?: { id: string; kind: string }[]; ids?: string[]; batchId?: string }

export interface ChildTaskDraft {
  draftId: string;
  id?: string;
  creatorId?: string;
  version?: number;
  title: string;
  description: string;
  priority: Priority;
  /** 子工作项所属状态的 id。 */
  stateId?: string | null;
  /** @deprecated 见 `Task.status`。 */
  status: TaskStatus;
  assigneeId: string;
  dueDate: string | null;
  subtasks?: Subtask[];
  progress?: number;
  startDate?: string | null;
  tags?: string[];
  attachments?: TaskAttachment[];
  contentMode?: TaskContentMode;
  recurrence?: RecurrenceType;
  recurrenceRule?: RecurrenceRule | null;
  reminderTime?: string | null;
}

export interface TaskCommentQuote {
  commentId: string;
  authorId: string;
  content: string;
}

export interface TaskComment {
  workspaceId?: string;
  id: string;
  taskId: string;
  authorId: string;
  content: string;
  replyTo?: TaskCommentQuote | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskActivity {
  id: string;
  taskId: string;
  action: string;
  actorId: string;
  timestamp: string;
  payload: Record<string, unknown>;
}

export interface PageRequest {
  page?: number;
  pageSize?: number;
  snapshot?: number;
}

export interface RecordPage<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  snapshot: number;
}

export interface SyncLogPage extends RecordPage<ChangeLog> {
  latestVersion: number;
}

export interface ProjectFile {
  workspaceId?: string;
  id: string;
  projectId: string;
  name: string;
  size: number;
  type: string;
  dataUrl?: string;
  uploadedBy: string;
  uploadedAt: string;
  relativePath?: string;
  sourceNodeId?: string;
  sourceAddress?: string;
  sourceHttpPort?: number;
  sha256?: string;
  isLocal?: boolean;
  httpUrl?: string;
}

export interface ProjectFolder {
  workspaceId?: string;
  id: string;
  projectId: string;
  path: string;
  createdBy: string;
  createdAt: string;
}

export interface ChangeLog {
  id: string;
  entityType: 'task' | 'task_assignment' | 'task_comment' | 'project' | 'user_profile' | 'chat_message' | 'chat_group';
  entityId: string;
  action: 'create' | 'update' | 'delete' | 'transfer' | 'trash' | 'restore' | 'purge' | 'redacted';
  payload: any;
  timestamp: string;
  nodeId: string;
  version: number;
}

export interface LLMConfig {
  protocol: 'openai';
  baseUrl: string;
  apiKey: string;
  modelName: string;
}

export interface TaskAssignmentNotification {
  workspaceId?: string;
  id: string;
  taskId: string;
  taskTitle: string;
  recipientId: string;
  assignerId: string;
  assignerName: string;
  projectId?: string | null;
  createdAt: string;
  readAt?: string | null;
}

export interface PPTTemplateSlide {
  slideType: 'cover' | 'content' | 'summary' | 'roadmap';
  titlePlaceholder?: string; // e.g. "{{TITLE}}"
  subtitlePlaceholder?: string; // e.g. "{{SUBTITLE}}"
  sectionTitlePlaceholder?: string; // e.g. "{{SECTION_TITLE}}"
  bulletListPlaceholder?: string; // e.g. "{{BULLET_LIST}}"
}

export interface PPTTemplate {
  id: string;
  name: string;
  description: string;
  theme: 'business' | 'tech' | 'minimalist' | 'custom';
  primaryColor: string;
  secondaryColor: string;
  backgroundColor: string;
  textColor: string;
  cardBgColor: string;
  accentColor: string;
  fontFamily: string;
  slidesLayout: PPTTemplateSlide[];
  isCustom?: boolean;
}

export interface ReportGenerationRequest {
  locale?: import('./i18n/registry').LocaleCode;
  type: ReportType;
  projectId?: string; // Optional: filter by project
  dateRange: {
    startDate: string;
    endDate: string;
  };
  /** Editable model instruction shown in the report studio. */
  promptOverride: string;
  currentUserId: string;
  pptTemplateId?: string;
  modelName?: string;
}

export type ReportSectionKind = 'achievement' | 'progress' | 'risk' | 'plan' | 'support' | 'custom';

export interface ReportMetrics {
  relevantTasksCount: number;
  completedTasksCount: number;
  progressedTasksCount: number;
  pendingTasksCount: number;
  blockedTasksCount: number;
  overdueTasksCount: number;
  upcomingTasksCount: number;
}

export interface ReportSectionItem {
  headline: string;
  detail: string;
  impact?: string;
  nextAction?: string;
  taskIds: string[];
  severity?: 'high' | 'medium' | 'low';
  dueDate?: string | null;
}

export interface ReportSection {
  id: string;
  kind: ReportSectionKind;
  title: string;
  purpose?: string;
  conclusion?: string;
  summary?: string | null;
  items: ReportSectionItem[];
}

export interface ReportSourceTask {
  stateName?: string;
  blockedAsOf?: boolean;
  id: string;
  title: string;
  description: string;
  priority: Priority;
  /** @deprecated 见 `Task.status`。历史汇报仍可能只携带该字段。 */
  status: TaskStatus;
  /** 汇报时点的状态组。优先于 `status` 使用。 */
  stateGroup?: StateGroup;
  dueDate: string | null;
  creatorId?: string | null;
  assigneeId: string;
  projectId: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface GeneratedReport {
  title: string;
  type: ReportType;
  period: string;
  asOf: string;
  generatedAt: string;
  audience: string;
  keyTakeaway: string;
  executiveSummary: string;
  metrics: ReportMetrics;
  sections: ReportSection[];
  dataNotes: string[];
  rawMarkdown: string;
  sourceTasks: ReportSourceTask[];
  generationMode: 'ai' | 'fallback';
}

export type PresentationRelationType = 'opening' | 'cause' | 'progression' | 'turn' | 'evidence' | 'decision' | 'closing';
export type PresentationLayout = 'cover' | 'conclusion' | 'metric-focus' | 'two-column' | 'comparison' | 'timeline' | 'process' | 'evidence-cards' | 'risk-action' | 'closing';
export type PresentationVisualKind = 'none' | 'metrics' | 'donut' | 'bar' | 'timeline' | 'process' | 'comparison';

export interface PresentationSupportingPoint {
  text: string;
  taskIds: string[];
}

export interface PresentationSlide {
  id: string;
  purpose: string;
  title: string;
  coreMessage: string;
  relationToPrevious: {
    type: PresentationRelationType;
    label: string;
  };
  layout: PresentationLayout;
  visual: {
    kind: PresentationVisualKind;
    title: string;
    metricKeys: Array<keyof ReportMetrics>;
  };
  supportingPoints: PresentationSupportingPoint[];
  speakerNotes: string;
}

export interface GeneratedPresentation {
  title: string;
  type: ReportType;
  period: string;
  asOf: string;
  generatedAt: string;
  audience: string;
  keyTakeaway: string;
  metrics: ReportMetrics;
  slides: PresentationSlide[];
  dataNotes: string[];
  generationMode: 'ai' | 'fallback';
}

export interface RiskWarning {
  id: string;
  level: 'high' | 'medium' | 'low';
  type: 'overdue' | 'imminent' | 'unassigned_p1' | 'overload';
  title: string;
  description: string;
  relatedTaskIds: string[];
  aiRecommendation: string;
}

export interface QuickParseResult {
  title: string;
  dueDate: string | null;
  reminderTime?: string | null; // Parsed due date-time when the input includes a clock time
  priority: Priority;
  projectName?: string | null;
  assigneeName?: string | null;
  recurrence?: RecurrenceType;
  recurrenceRule?: RecurrenceRule | null;
  tags: string[];
}

export interface QuickParseHourlyReminder {
  task: QuickParseResult;
  startsAt: string;
  endsAt: string;
  minute: number;
}

export interface QuickParseBatch {
  tasks: QuickParseResult[];
  hourlyReminders: QuickParseHourlyReminder[];
  needsClarification: boolean;
}

export type LanMessageType = 'text' | 'image' | 'file' | 'vault_share';

export interface LanChatGroup {
  workspaceId?: string;
  id: string;
  name: string;
  description?: string;
  avatar?: string;
  memberIds: string[];
  adminIds?: string[];
  createdBy: string;
  createdAt: string;
  projectId?: string; // Linked project ID
}

export interface LanGroupAnnouncement {
  workspaceId?: string;
  id: string;
  groupId: string;
  title: string;
  content: string;
  authorId: string;
  authorName: string;
  createdAt: string;
  pinned?: boolean;
  readBy?: string[];
}

export interface LanChatMessage {
  workspaceId?: string;
  id: string;
  senderId: string;
  senderName: string;
  senderAvatar?: string;
  receiverId?: string; // null or undefined means broadcast to LAN (if no groupId)
  groupId?: string; // if set, sent to this group
  type: LanMessageType;
  content: string;
  fileUrl?: string;
  fileName?: string;
  fileSize?: string;
  fileSizeBytes?: number;
  fileSha256?: string;
  timestamp: string;
  readBy?: string[];
  mentions?: string[];
  replyTo?: {
    id: string;
    senderName: string;
    content: string;
    type?: LanMessageType;
  };
}

export type ChatConversationRef = (
  | { kind: 'broadcast' }
  | { kind: 'user'; targetId: string }
  | { kind: 'group'; targetId: string }
) & { messageId?: string };

export interface ChatUnreadSummary {
  key: string;
  conversation: ChatConversationRef;
  name: string;
  avatar?: string;
  count: number;
  firstUnreadMessageId?: string;
}

export interface ChatSearchMatch {
  message: LanChatMessage;
  matchedIn: Array<'content' | 'fileName'>;
}

export interface ChatSearchPage {
  results: ChatSearchMatch[];
  total: number;
  nextCursor?: string;
}

export interface ChatMessagePage {
  messages: LanChatMessage[];
  hasMore: boolean;
  nextCursor?: string;
}

export type WeekStartDay = 'monday' | 'sunday';

export interface ClearDataOptions {
  tasks: boolean;
  wiki: boolean;
  chat: boolean;
  ai: boolean;
  scope?: 'current' | 'all';
}

export interface CleanupReview { local: number; pending: number; lastSequence: number; lastPending: number; }

export interface ClearDataResult {
  filesPending?: number | null;
  tasksDeleted: number;
  taskCommentsDeleted: number;
  wikiDocumentsDeleted: number;
  chatMessagesDeleted: number;
  aiConversationsDeleted: number;
  aiMessagesDeleted: number;
  success: boolean;
  message: string;
}
