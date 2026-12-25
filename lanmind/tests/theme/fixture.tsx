import { WorkspaceIsolationFixture, WorkspaceDissolutionFixture, WorkspaceManagementFixture } from './workspaceFixture';
import { SharedFilesFixture } from './sharedFilesFixture';
import { ChatCreationFixture } from './chatCreationFixture';
import { scopedStorageKey } from '../../src/utils/workspaceContext';
import { AIFixture, AIWorkspaceIsolationFixture, initializeAIFixture } from './aiFixture';
import {
  PreviewAppFixture,
  PreviewChatFixture,
  PreviewDesktopCalendarFixture,
  PreviewVaultFixture,
  WikiPreviewFixture,
  WorkspaceSettingsPreviewFixture,
} from './previewFixtures';
import { setLocalePreference, tr, type LocalePreference } from '../../src/i18n';
// Development-only fixtures: no real database, peer network, or file operations.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as XLSX from 'xlsx';
import App from '../../src/App';
import { ThemeProvider, useTheme } from '../../src/context/ThemeContext';
import { ApiService } from '../../src/services/api';
import { ProjectFilesPanel } from '../../src/components/ProjectFilesPanel';
import { FilePreviewModal } from '../../src/components/FilePreviewModal';
import { GroupAnnouncementModal } from '../../src/components/GroupAnnouncementModal';
import { GroupAnnouncementBanner } from '../../src/components/GroupAnnouncementBanner';
import { EditGroupModal } from '../../src/components/EditGroupModal';
import { ForwardMessageModal } from '../../src/components/ForwardMessageModal';
import { ReadReceiptsModal } from '../../src/components/ReadReceiptsModal';
import { ChatFilesModal } from '../../src/components/ChatFilesModal';
import { UserProfileModal } from '../../src/components/UserProfileModal';
import { SyncMonitorModal } from '../../src/components/SyncMonitorModal';
import { TaskActivityModal } from '../../src/components/TaskActivityModal';
import { RiskAlertsModal } from '../../src/components/RiskAlertsModal';
import { LLMConfigModal } from '../../src/components/LLMConfigModal';
import { ThemeModal } from '../../src/components/ThemeModal';
import { ThemeSelect } from '../../src/components/ThemeSelect';
import { ThemeDatePicker } from '../../src/components/ThemeDatePicker';
import { TaskEventPopover } from '../../src/components/calendar/TaskEventPopover';
import { ThemeCheckbox } from '../../src/components/ThemeCheckbox';
import { LanChatModal } from '../../src/components/LanChatModal';
import { ScreenshotSelection } from '../../src/components/ScreenshotSelection';
import { TaskModal } from '../../src/components/TaskModal';
import { ProjectModal } from '../../src/components/ProjectModal';
import { SettingsModal, SettingsTab } from '../../src/components/SettingsModal';
import { LLMReportStudio } from '../../src/components/LLMReportStudio';
import { DEFAULT_SHORTCUTS } from '../../src/components/ShortcutModal';
import DesktopCalendarWindow from '../../src/DesktopCalendarWindow';
import { NotificationWindow } from '../../src/NotificationWindow';
import QuickAddWindow from '../../src/QuickAddWindow';
import type { GeneratedReport, Project, ProjectFile, ProjectFolder, Task, TaskComment, User, LanChatGroup, LanGroupAnnouncement, PageRequest, WorkItemState } from '../../src/types';
import '../../src/index.css';
import { docxUrl } from './document';
import { UpdateFixture } from './updateFixture';
import { AppLockFixture, StartupFixture, configureAppLockFixture } from './appLockFixture';
import { configureWindowCloseFixture } from './windowCloseFixture';
import { TaskCardsFixture } from './taskCardsFixture';

const params = new URLSearchParams(location.search);
const locale = params.get('locale') || localStorage.getItem('lanmind-locale-preference') || 'zh-CN';
localStorage.setItem('lanmind-locale-preference', locale);
void setLocalePreference(locale as LocalePreference);
const view = params.get('view') || 'files';
if (view === 'settings' || (view === 'command-palette' && !params.has('native-search'))) initializeAIFixture();
if (view === 'app-lock' || view === 'app-startup') configureAppLockFixture(params);
if (view === 'window-close-settings') configureWindowCloseFixture(params);
if(view === 'calendar-window') document.body.classList.add('desktop-calendar-host');
if(view === 'notification') document.body.classList.add('notification-host');
if(view === 'quick-add') document.body.classList.add('quick-add-host');
if (params.has('theme')) localStorage.setItem('lanmind-theme', params.get('theme')!);
if (params.has('glass')) localStorage.setItem('lanmind-glass-effect', params.get('glass')!);
const now = '2026-09-14T10:00:00Z';
const noop = () => {};
const asyncNoop = async () => {};
const screenshotCanvas = document.createElement('canvas');
screenshotCanvas.width = 2880;
screenshotCanvas.height = 2000;
const screenshotContext = screenshotCanvas.getContext('2d')!;
screenshotContext.fillStyle = '#38bdf8';
screenshotContext.fillRect(0, 0, 1440, 2000);
screenshotContext.fillStyle = '#fb7185';
screenshotContext.fillRect(1440, 0, 1440, 2000);
const screenshotSrc = screenshotCanvas.toDataURL('image/png');
const screenshotFixture = {
  calls: [] as boolean[],
  cancelled: 0,
  regions: [] as { x: number; y: number; width: number; height: number }[],
  actions: [] as string[],
  saves: 0,
  failCopy: false,
  failSave: false,
  cancelSave: false,
  sends: 0,
  failSend: false,
  src: screenshotSrc,
  resolve: null as (() => void) | null,
};
if (params.has('screenshot') || view.startsWith('screenshot-')) {
  (window as any).__screenshotFixture = screenshotFixture;
  ApiService.captureChatScreenshot = async (hideWindow = false) => {
    screenshotFixture.calls.push(hideWindow);
    if (params.get('screenshot') === 'error') throw new Error('Capture failed');
    if (params.get('screenshot') === 'cancel') return;
    if (params.get('screenshot') === 'delayed') await new Promise<void>((resolve) => { screenshotFixture.resolve = resolve; });
  };
  ApiService.cancelChatScreenshot = async () => { screenshotFixture.cancelled += 1; screenshotFixture.resolve?.(); };
  ApiService.sendChatMessage = async (message) => {
    if (screenshotFixture.failSend) throw new Error('测试发送失败');
    screenshotFixture.sends += 1;
    return { ...message, id: `sent-${crypto.randomUUID()}`, timestamp: new Date().toISOString() };
  };
  ApiService.markChatMessagesRead = async () => [];
}
export const user: User = { id: 'local-user@desktop', username: 'tester', nickname: '测试管理员', deviceId: 'test', role: 'admin', ip: '127.0.0.1', isOnline: true, lastActive: now };
const peer: User = { ...user, id: 'peer@test', nickname: '协作成员', role: 'user' };
const project: Project = { id: 'theme-project', name: '协作工作台', description: '明亮模式样式检查', color: '#2563eb', createdBy: user.id, admins: [user.id], members: [user.id, peer.id], createdAt: now, updatedAt: now };
if (params.has('long-labels')) {
  user.nickname = 'Alexandra Chen — International Product and Collaboration Team';
  peer.nickname = 'Christopher Zhang — Regional Operations and Delivery Coordinator';
  project.name = '跨区域项目协作与交付工作台 / International Project Collaboration and Delivery';
}
const group: LanChatGroup = { id: 'theme-group', name: '项目协作群', createdBy: user.id, createdAt: now, memberIds: [user.id, peer.id], adminIds: [user.id] };
if (view === 'chat' && params.get('group-role') === 'admin') group.createdBy = peer.id;
if (view === 'chat' && params.get('group-role') === 'member') { group.createdBy = peer.id; group.adminIds = [peer.id]; }
if (view === 'chat' && params.has('readonly-group')) group.projectId = 'inaccessible-project';
const announcement: LanGroupAnnouncement = { id: 'ann-theme', groupId: group.id, title: '本周项目进展与安排', content: '请在周五前提交项目资料，文档和附件统一存放到项目文件中。', authorId: user.id, authorName: user.nickname, createdAt: now, pinned: true, readBy: [user.id] };
const message = { id: 'file-message', senderId: peer.id, senderName: peer.nickname, type: 'file' as const, content: '项目资料已上传', fileName: '项目说明.md', fileUrl: 'data:text/plain;base64,b2s=', timestamp: now, readBy: [user.id] };
const markdown = '# 项目说明\n\n统一的浅色阅读界面，支持 **加粗**、[链接](https://example.com) 和 `inline code`。\n\n## 实施步骤\n\n- 检查项目文档\n- 提交验收报告\n\n```typescript\n// Theme-aware code\nconst status = "ready";\nfunction greet(name: string) { return name; }\n```\n\n> 引用说明：正文、链接和代码应清晰可读。\n';
const base64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));
const markdownUrl = 'data:text/plain;base64,' + base64(markdown);
const book = XLSX.utils.book_new();
if (view === 'excel-large') {
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    Array.from({ length: 1024 }, (_, index) => `Wide-${index + 1}`),
  ]), 'Wide');
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(
    Array.from({ length: 1005 }, (_, index) => [`Tall-${index + 1}`, index]),
  ), 'Tall');
} else {
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['任务', '负责人', '状态'], ['检查明亮主题', '测试管理员', '进行中'], ['文件资料归档', '协作成员', '已完成']]), '项目安排');
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['备注'], ['切换工作表后样式一致']]), '备注');
}
const excelUrl = 'data:application/octet-stream;base64,' + XLSX.write(book, { type: 'base64', bookType: 'xlsx' });
const files: ProjectFile[] = [
  { id: 'md', projectId: project.id, name: '项目说明.md', size: 2048, type: 'text/markdown', uploadedBy: user.id, uploadedAt: now, dataUrl: markdownUrl },
  { id: 'xlsx', projectId: project.id, name: '项目安排.xlsx', size: 16384, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', uploadedBy: peer.id, uploadedAt: now, dataUrl: excelUrl },
  { id: 'long', projectId: project.id, name: '用于检查长文件名截断和操作按钮布局的项目验收资料与补充说明.txt', size: 512, type: 'text/plain', uploadedBy: user.id, uploadedAt: now },
];
const folders: ProjectFolder[] = [{ id: 'docs', projectId: project.id, path: '参考资料', createdBy: user.id, createdAt: now }];
const tasks: Task[] = ['todo', 'in_progress', 'completed', 'blocked'].map((status, i) => ({ id: 'task-'+i, title: ['整理项目资料', '检查明亮主题', '完成联调验证', '确认交付时间'][i], description: '检查文字、边界和状态颜色。', priority: ['P1','P2','P3','P4'][i] as Task['priority'], status: status as Task['status'], dueDate: '2026-09-14', creatorId: user.id, assigneeId: user.id, projectId: project.id, isShared: false, sharedWith: [], subtasks: [], tags: ['验收'], createdAt: now, updatedAt: now, version: 1 }));
if (params.has('task-sources')) tasks[1].creatorId = peer.id;
if (view === 'command-palette' && params.has('many-tasks')) {
  tasks.push(...Array.from({ length: 45 }, (_, index) => ({
    ...tasks[0], id: `older-${index + 1}`, identifier: `DEMO-${index + 1}`,
    title: `Older work item ${index + 1}`, description: `Procurement plan ${index + 1}`,
  })));
}
if (params.has('long-labels')) tasks[0].startDate = '2026-09-01';
if (view === 'timeline') {
  const base = tasks[0];
  tasks.splice(0, tasks.length,
    { ...base, id: 'today-point', title: '今日交付节点', dueDate: '2026-09-30T18:00' },
    { ...base, id: 'continues-before', title: '跨月资料整理', startDate: '2026-09-25', dueDate: '2026-10-01' },
    { ...base, id: 'continues-after', title: '持续联调验证', startDate: '2026-10-02', dueDate: '2026-10-12' },
    { ...base, id: 'outside-before', title: '更早的排期', dueDate: '2026-09-20' },
    { ...base, id: 'outside-after', title: '后续交付', dueDate: '2026-10-20' },
    { ...base, id: 'unscheduled', title: '待排期评估', dueDate: undefined },
  );
}
if (view === 'task-detail') {
  tasks[0].description = '保留任务正文\n\n- [ ] 核对资料\n- [x] 提交报告';
  tasks[0].subtasks = [{ id: 'check-one', title: '核对资料', completed: false }, { id: 'check-two', title: '提交报告', completed: true }];
  tasks[1].tags = ['开发', '设计'];
  tasks[1].subtasks = [{ id: 'legacy-check', title: '旧版检查事项', completed: false }];
  tasks.push({ ...tasks[0], id: 'child-one', title: '独立子任务', parentTaskId: tasks[0].id, description: '子任务说明', subtasks: [], tags: ['子任务标签'], status: 'completed', progress: 100 });
  const testState = { tasks, failSave: false, saves: 0, failComment: false };
  (window as any).__taskFixture = testState;
  ApiService.updateTask = async (id, updates) => { const index = tasks.findIndex((task) => task.id === id); tasks[index] = { ...tasks[index], ...updates, version: tasks[index].version + 1 }; return tasks[index]; };
  ApiService.createTask = async (payload) => { const task = { ...payload, id: crypto.randomUUID(), createdAt: now, updatedAt: now, version: 1 }; tasks.push(task); return task; };
  ApiService.saveTaskWithChildren = async (id, payload, children, detached) => {
    if (testState.failSave) throw new Error('测试保存失败');
    const parent = id ? await ApiService.updateTask(id, payload, user.id) : await ApiService.createTask(payload as Task, user.id);
    for (const child of children) {
      if (child.id) await ApiService.updateTask(child.id, child, user.id);
      else await ApiService.createTask({ ...parent, ...child, parentTaskId: parent.id }, user.id);
    }
    for (const id of detached) await ApiService.updateTask(id, { parentTaskId: null }, user.id);
    testState.saves += 1;
    return parent;
  };
  const comments: TaskComment[] = [{ id: 'comment-one', taskId: tasks[0].id, authorId: peer.id, content: '请核对资料后提交', createdAt: now, updatedAt: now }];
  ApiService.getTaskComments = async (taskId) => comments.filter((comment) => comment.taskId === taskId);
  ApiService.createTaskComment = async (taskId, content, authorId, replyToCommentId) => {
    if (testState.failComment) throw new Error('评论发送失败，请重试');
    const original = comments.find((comment) => comment.taskId === taskId && comment.id === replyToCommentId);
    if (replyToCommentId && !original) throw new Error('引用的评论不存在、已删除或不属于当前任务');
    const comment: TaskComment = { id: crypto.randomUUID(), taskId, content, authorId, createdAt: now, updatedAt: now, replyTo: original ? { commentId: original.id, authorId: original.authorId, content: original.content } : undefined };
    comments.push(comment); return comment;
  };
  ApiService.deleteTaskComment = async (id, authorId) => {
    const index = comments.findIndex((comment) => comment.id === id && comment.authorId === authorId);
    if (index < 0) throw new Error('不能删除其他成员的评论');
    comments.splice(index, 1);
    return true;
  };
  ApiService.getTaskActivityPage = async (taskId, _user, request = {}) => ({ items: [{ id: 'event-one', taskId, action: 'update', actorId: peer.id, timestamp: now, payload: { title: '整理项目资料' } }], total: 1, page: 1, pageSize: request.pageSize || 20, snapshot: 1 });
}
if (view === 'network-settings') {
  const settingsState = { password: localStorage.getItem('fixture-web-password'), reveals: 0, saves: [] as any[], status: { enabled: false, bindAddress: '0.0.0.0' as '0.0.0.0' | '127.0.0.1', port: 45993, passwordConfigured: Boolean(localStorage.getItem('fixture-web-password')) || params.has('legacy'), running: false, endpoint: 'http://127.0.0.1:45993', readOnly: true }, failSave: false };
  (window as any).__networkFixture = settingsState;
  (window as any).__TAURI_INTERNALS__ = { invoke: async (command: string) => command === 'plugin:app|version' ? '0.2.0' : command === 'plugin:autostart|is_enabled' ? false : null };
  (window as any).isTauri = true;
  ApiService.getWebStatus = async () => settingsState.status;
  ApiService.getWebPassword = async () => { settingsState.reveals += 1; return settingsState.password; };
  ApiService.updateWebConfig = async (config) => { if (settingsState.failSave) throw new Error('配置保存失败'); settingsState.saves.push(config); const { password, ...settings } = config; if (password) { settingsState.password = password; localStorage.setItem('fixture-web-password', password); } settingsState.status = { ...settingsState.status, ...settings, passwordConfigured: Boolean(password) || settingsState.status.passwordConfigured, running: config.enabled }; return settingsState.status; };
}
if (view === 'task-filters') {
  tasks.push(
    { ...tasks[0], id: 'upcoming-task', title: '准备下次交付', dueDate: '2026-09-15', tags: ['交付'] },
    { ...tasks[2], id: 'upcoming-completed', title: '交付检查已完成', dueDate: '2026-09-15', tags: ['交付'] },
    { ...tasks[1], id: 'unscheduled-task', title: '待排期评估', status: 'todo', dueDate: undefined, tags: ['评估'] },
  );
}
ApiService.getUsers = async () => [user, peer];
const fixtureProjects = [project];
const settingsProjectCount = params.has('many-projects') ? 8 : params.has('few-projects') ? 3 : 0;
if (view === 'task-layout-multi') {
  fixtureProjects.push({ ...project, id: 'other-project', name: '第二协作项目' });
  const base = tasks[0];
  tasks.splice(0, tasks.length,
    { ...base, id: 'multi-a', title: '今日产品待办', tags: ['产品'] },
    { ...base, id: 'multi-b', title: '今日交付进行中', dueDate: params.has('timed') ? '2026-09-14T18:00' : base.dueDate, priority: 'P2', status: 'in_progress', tags: ['交付'], assigneeId: peer.id },
    { ...base, id: 'multi-c', title: '明日另一项目', priority: 'P2', dueDate: '2026-09-15', projectId: 'other-project', tags: ['产品'] },
    { ...base, id: 'multi-d', title: '明日无项目任务', dueDate: '2026-09-15', projectId: null, tags: ['交付'], assigneeId: peer.id },
    { ...base, id: 'multi-repeat', title: '每日循环产品检查', dueDate: '2026-09-01T09:00', recurrence: 'daily', tags: ['产品'] },
    { ...base, id: 'multi-start', title: '只有开始日期', dueDate: null, startDate: '2026-09-14', projectId: null },
    { ...base, id: 'multi-unscheduled', title: '完全未排期', priority: 'P4', dueDate: null },
    { ...base, id: 'multi-done', title: '完成产品任务', status: 'completed', tags: ['产品'] },
    { ...base, id: 'multi-abandoned', title: '已放弃产品任务', status: 'abandoned', dueDate: null, tags: ['产品'] },
    { ...base, id: 'multi-child', title: '不独立展示的子任务', parentTaskId: 'multi-a', tags: ['产品'] },
  );
  ApiService.updateTask = async (id, updates) => {
    const index = tasks.findIndex((task) => task.id === id);
    tasks[index] = { ...tasks[index], ...updates, version: tasks[index].version + 1 };
    return tasks[index];
  };
}
if (view === 'project-layout' || view === 'ui-refinements') {
  tasks[0].progress = 35;
  fixtureProjects.push(
    { ...project, id: 'admin-project', name: '成员共建项目', createdBy: peer.id },
    { ...project, id: 'member-project', name: '成员项目', createdBy: peer.id, admins: [peer.id] },
  );
  tasks.push({ ...tasks[1], id: 'abandoned-task', title: '归档暂缓事项', status: 'abandoned', dueDate: undefined, tags: ['归档', ...Array.from({ length: 12 }, (_, i) => `参考标签${i + 1}`)] });
  if (view === 'ui-refinements') {
    tasks.push({ ...tasks[0], id: 'child-refinement', title: '父任务下的子任务', parentTaskId: tasks[0].id, status: 'completed' });
    tasks.push(...Array.from({ length: 12 }, (_, i) => ({ ...tasks[1], id: `dense-${i}`, title: `当天排期 ${i + 1}` })));
  }
  ApiService.updateProject = async (id, updates) => {
    const index = fixtureProjects.findIndex((item) => item.id === id);
    fixtureProjects[index] = { ...fixtureProjects[index], ...updates };
    return fixtureProjects[index];
  };
  ApiService.transferProject = async (id, targetUserId) => {
    const index = fixtureProjects.findIndex((item) => item.id === id);
    fixtureProjects[index] = { ...fixtureProjects[index], createdBy: targetUserId, admins: [targetUserId] };
    return fixtureProjects[index];
  };
  ApiService.deleteProject = async (id) => {
    fixtureProjects.splice(fixtureProjects.findIndex((item) => item.id === id), 1);
    return true;
  };
}
ApiService.getProjects = async () => [...fixtureProjects];
if (view !== 'settings' || !settingsProjectCount) ApiService.getTasks = async () => [...tasks];
if (view === 'calendar-window') {
  if (params.has('dense')) {
    tasks.push(
      { ...tasks[2], id: 'task-dense-3', title: '整理测试清单', priority: 'P3', status: 'todo', startDate: '2026-09-14T08:00', dueDate: '2026-09-14T16:30', projectId: null },
      { ...tasks[1], id: 'task-dense-2', title: '同步接口文档', priority: 'P2', status: 'in_progress', dueDate: '2026-09-14T14:00' },
      { ...tasks[0], id: 'task-dense-1', title: '评审需求方案', priority: 'P1', status: 'todo', dueDate: '2026-09-14T09:30' },
    );
  }
  ApiService.getBootstrap = async () => ({
    currentUser: user,
    users: [user, peer],
    projects: [...fixtureProjects],
    tasks: [...tasks],
  } as any);
  ApiService.updateTask = async (id, updates) => {
    const index = tasks.findIndex((task) => task.id === id);
    if (index >= 0) {
      tasks[index] = { ...tasks[index], ...updates };
      return tasks[index];
    }
    return tasks[0];
  };
}
if (view === 'task-deletion') {
  tasks.push({ ...tasks[0], id: 'delete-child', title: '待保留的子任务', parentTaskId: tasks[0].id });
  const deletion = { tasks, deletedIds: [] as string[], failDelete: false, blockDelete: false, attempts: 0, releaseDelete: null as (() => void) | null };
  (window as any).__taskDeletionFixture = deletion;
  const recycled = new Map<string, { task: Task; meta: any }>();
  (window as any).__taskRecycleFixture = recycled;
  ApiService.taskRecycle = async <T,>(action: string, request: Record<string, unknown>): Promise<T> => {
    const id = String(request.id || '');
    if (action === 'trash') {
      deletion.attempts++;
      if (deletion.blockDelete) await new Promise<void>((resolve) => { deletion.releaseDelete = resolve; });
      if (deletion.failDelete) throw new Error('删除失败，请重试。');
      const task = tasks.find((t) => t.id === id)!;
      const children = tasks.filter((t) => t.parentTaskId === id);
      const selected = request.withChildren ? [...children, task] : [task];
      const batchId = `batch-${Date.now()}`;
      for (const member of selected) {
        recycled.set(member.id, { task: structuredClone(member), meta: { deletionId: `delete-${member.id}-${Date.now()}`, batchId, deletedAt: new Date().toISOString(), deletedBy: user.id, expiresAt: new Date(Date.now() + 30 * 86400_000).toISOString(), version: member.version } });
        deletion.deletedIds.push(member.id);
        tasks.splice(tasks.findIndex((t) => t.id === member.id), 1);
      }
      if (!request.withChildren) for (const child of children) child.parentTaskId = null;
      return { ids: selected.map((t) => t.id), batchId } as T;
    }
    if (action === 'list') {
      const items = [...recycled.values()].filter(({ task }) => (!request.projectId || request.projectId === 'personal' ? !request.projectId || !task.projectId : task.projectId === request.projectId) && (!request.query || task.title.includes(String(request.query)) || task.identifier?.includes(String(request.query)))).map(({ task, meta }) => ({ id: task.id, title: task.title, identifier: task.identifier, projectId: task.projectId, parentTaskId: task.parentTaskId, creatorId: task.creatorId, assigneeId: task.assigneeId, meta, canRestore: true, canPurge: true }));
      return { items, total: items.length, page: 1, pageSize: 50 } as T;
    }
    if (action === 'detail') return { ...recycled.get(id), comments: [] } as T;
    const selected = request.selection as { id: string; deletionId: string }[];
    for (const item of selected) {
      const entry = recycled.get(item.id);
      if (!entry || entry.meta.deletionId !== item.deletionId) throw new Error('任务已变化，请刷新后重试');
    }
    for (const item of selected) { if (action === 'restore') tasks.push(recycled.get(item.id)!.task); recycled.delete(item.id); }
    return { ids: selected.map((s) => s.id) } as T;
  };
  ApiService.deleteTask = async (id) => {
    deletion.attempts += 1;
    if (deletion.blockDelete) await new Promise<void>((resolve) => { deletion.releaseDelete = resolve; });
    if (deletion.failDelete) throw new Error('删除失败，请重试。');
    deletion.deletedIds.push(id);
    const index = tasks.findIndex((task) => task.id === id);
    if (index >= 0) tasks.splice(index, 1);
    return true;
  };
  ApiService.updateTask = async (id, updates) => {
    const index = tasks.findIndex((task) => task.id === id);
    tasks[index] = { ...tasks[index], ...updates };
    return tasks[index];
  };
  ApiService.getTaskComments = async () => [];
}
ApiService.getRiskWarnings = async () => view === 'risk' && params.has('task-sources') ? [{
  id: 'risk-overdue', title: '存在 2 个逾期未完成任务', description: '逾期任务', level: 'high', type: 'overdue',
  relatedTaskIds: [tasks[0].id, tasks[1].id], aiRecommendation: '优先更新任务进度。',
}] : [];
ApiService.getSyncLogs = async () => ({ logs: [], latestVersion: 1 });
ApiService.getSyncLogsPage = async (request = {}) => ({ items: [], total: 0, page: 1, pageSize: request.pageSize || 20, snapshot: 0, latestVersion: 1 });
if (view === 'activity-pages' || view === 'sync-pages') {
  const entries = Array.from({ length: 45 }, (_, index) => ({ id: `event-${index + 1}`, version: index + 1,
    taskId: tasks[0].id, entityType: 'task' as const, entityId: `任务记录-${index + 1}`, action: 'update' as const, actorId: peer.id,
    nodeId: peer.id, timestamp: now, payload: { taskId: tasks[0].id, content: `动态记录-${index + 1}` } }));
  const state = { entries, requests: [] as any[], failPage: 0, delayMs: 0 };
  (window as any).__paginationFixture = state;
  const loadPage = async (request: PageRequest = {}, taskId?: string) => {
    state.requests.push({ ...request, taskId });
    const page = request.page || 1;
    const pageSize = request.pageSize || 20;
    const snapshot = request.snapshot ?? Math.max(0, ...state.entries.map((entry) => entry.version));
    const selected = state.entries.filter((entry) => entry.version <= snapshot).sort((a, b) => b.version - a.version);
    const failed = state.failPage === page;
    if (state.delayMs) await new Promise((resolve) => setTimeout(resolve, state.delayMs));
    if (failed) throw new Error('测试读取失败');
    return { items: selected.slice((page - 1) * pageSize, page * pageSize).map((entry) => ({ ...entry, taskId: taskId || entry.taskId })), total: selected.length, page, pageSize, snapshot, latestVersion: Math.max(0, ...state.entries.map((entry) => entry.version)) };
  };
  ApiService.getTaskActivityPage = (taskId, _userId, request) => loadPage(request, taskId);
  ApiService.getSyncLogsPage = (request) => loadPage(request);
}
ApiService.getProjectFiles = async () => files;
ApiService.getProjectFolders = async () => folders;
ApiService.createProjectFolder = async (_id, path) => { const folder = { ...folders[0], id: 'created', path }; folders.push(folder); return folder; };
ApiService.readProjectFileContent = async () => markdown;
ApiService.getPPTTemplates = async () => [];
ApiService.generateReport = async () => ({
  title: '本周工作汇报',
  type: 'weekly',
  period: '2026-09-14 至 2026-09-20',
  asOf: '2026-09-20',
  generatedAt: now,
  audience: '项目负责人及协作成员',
  keyTakeaway: '本周完成联调验证，下一步集中处理交付时间风险。',
  executiveSummary: '核心功能已经完成验证，仍需确认最终交付时间。',
  metrics: {
    relevantTasksCount: 4,
    completedTasksCount: 1,
    progressedTasksCount: 1,
    pendingTasksCount: 2,
    blockedTasksCount: 1,
    overdueTasksCount: 0,
    upcomingTasksCount: 1,
  },
  sections: [],
  dataNotes: [],
  rawMarkdown: '# 本周工作汇报\n\n> 周期：2026-09-14 至 2026-09-20\n\n## 周期成果\n\n- **联调验证完成**：核心流程已经通过验收。\n\n## 下周计划\n\n- 确认交付时间并整理项目资料。',
  sourceTasks: tasks,
  generationMode: 'ai',
} satisfies GeneratedReport);
localStorage.setItem(scopedStorageKey('lan_chat_groups_v2'), JSON.stringify([group]));
localStorage.setItem(scopedStorageKey('lan_chat_messages_v2'), JSON.stringify([
  { id: 'm1', senderId: peer.id, senderName: peer.nickname, type: 'text', content: '请大家查看本周的项目安排。', timestamp: now, readBy: [] },
  { id: 'm2', senderId: user.id, senderName: user.nickname, type: 'text', content: '已收到，稍后补充相关资料。', timestamp: now, readBy: [user.id] },
  { id: 'm-group', groupId: group.id, senderId: peer.id, senderName: peer.nickname, type: 'text', content: '群内项目进展记录', timestamp: now, readBy: [user.id] },
]));

const taskFormState = { payloads: [] as any[], failSave: false };
if (view === 'task') {
  (window as any).__taskFormFixture = taskFormState;
  ApiService.getTaskComments = async () => [];
  ApiService.getTaskActivityPage = async () => ({ items: [], total: 0, page: 1, pageSize: 20, snapshot: 1 });
}

function taskFormStates(projectId: string | null): WorkItemState[] {
  const groups: WorkItemState['group'][] = ['backlog', 'unstarted', 'started', 'completed', 'cancelled'];
  const names = [
    tr('tasks:stateGroup.backlog'),
    tr('tasks:childTasksEditor.notStarted'),
    tr('tasks:childTasksEditor.inProgress'),
    tr('tasks:childTasksEditor.completed'),
    tr('tasks:childTasksEditor.abandoned'),
  ];
  const colors = ['#d9d9d9', '#737373', '#2563eb', '#15803d', '#b91c1c'];
  return groups.map((group, index) => ({
    id: `${projectId || 'personal'}-form-state-${group}`, group, projectId,
    name: names[index],
    color: colors[index], sequence: index, isDefault: true, createdAt: now, updatedAt: now,
  }));
}
ApiService.getStates = async (projectId) => projectId ? taskFormStates(projectId) : [...taskFormStates(null), ...fixtureProjects.flatMap((item) => taskFormStates(item.id))];
ApiService.getWorkspaceMembers = async () => [user, peer].map((member, index) => ({ workspaceId: 'fixture', userId: member.id, role: index === 0 ? 'owner' : 'member', status: 'member', requestedAt: now }));

ApiService.getWorkspaceOverview = async () => ({
  revision: 'fixture',
  users: await ApiService.getUsers(),
  projects: await ApiService.getProjects(user.id),
  tasks: await ApiService.getTasks(user.id),
  latestVersion: 1,
  riskCount: 0,
  assignmentNotifications: [],
  localDirectory: { units: [], members: [] },
  states: await ApiService.getStates(null, user.id),
  workspace: { id: 'fixture', slug: 'fixture', name: 'Workspace', ownerId: user.id, timezone: 'UTC', createdAt: now, updatedAt: now },
  workspaceMembers: await ApiService.getWorkspaceMembers(user.id),
});

function TaskFormFixture() {
  const [open, setOpen] = useState(!params.has('closed'));
  const [activeTask, setActiveTask] = useState<Task | null>(params.has('create') ? null : tasks[0]);
  const states = taskFormStates(params.has('create') ? null : project.id);
  return <><button type="button" onClick={() => setOpen(true)}>Reopen task form</button><TaskModal
    isOpen={open} onClose={() => setOpen(false)} taskToEdit={activeTask} states={states}
    tasks={tasks} projects={[project]} users={[user, peer]} currentUser={user} initialDate="2026-09-14"
    visibleTasks={tasks} onNavigateTask={setActiveTask}
    onSaveTask={async (payload) => {
      if (taskFormState.failSave) throw new Error('Fixture save failed');
      taskFormState.payloads.push(payload);
      if (activeTask) setActiveTask({ ...activeTask, ...payload });
    }}
  /></>;
}

function Controls() {
  const { setThemeId, themePreference } = useTheme();
  const [checked, setChecked] = useState(false);
  const [calendarChecked, setCalendarChecked] = useState(false);
  const [date, setDate] = useState('2026-09-14');
  return <div className="mx-auto max-w-3xl space-y-6 p-8">
    <h1 className="text-main text-xl font-semibold">共用控件</h1>
    <div className="flex gap-3"><button className="theme-btn-primary px-4 py-2">主要操作</button><button className="theme-btn-secondary px-4 py-2">次要操作</button><button disabled className="theme-btn-primary px-4 py-2">不可用</button></div>
    <button data-testid="hover-only" className="px-4 py-2 hover:bg-hover">仅悬停时显示背景</button>
    <input aria-label="测试输入框" className="w-full rounded-lg border px-3 py-2" placeholder="请输入内容" />
    <ThemeSelect ariaLabel={themePreference === 'system' ? '跟随系统' : themePreference === 'dark' ? '深蓝星空' : '钛白明亮'} value={themePreference} onChange={(id) => setThemeId(id as typeof themePreference)} options={[{ value:'system', label:'跟随系统' }, { value:'light', label:'钛白明亮' }, { value:'dark', label:'深蓝星空' }]} />
    <ThemeCheckbox checked={checked} onChange={setChecked} label="显示已完成" />
    <div className="desktop-cal-day-popover" data-theme="light">
      <ThemeCheckbox checked={calendarChecked} onChange={setCalendarChecked} className="desktop-cal-checkbox" label="日历任务完成状态" />
    </div>
    <ThemeDatePicker value={date} onChange={setDate} />
    <div className="flex gap-4"><span className="text-info">信息</span><span className="text-success">成功</span><span className="text-warning">警告</span><span className="text-danger">错误</span><span className="text-quiet">辅助文字</span></div>
    <div data-testid="nested-theme" data-theme="dark" className="rounded-lg bg-surface p-4 text-main"><p>独立深色容器</p><div className="chat-bubble-self rounded p-3">自身主题的消息气泡</div><div className="desktop-cal-cell p-3">独立桌面日历</div></div>
  </div>;
}

function Fixture() {
  const [anns, setAnns] = useState([announcement]);
  const [lockTaskOpen, setLockTaskOpen] = useState(false);
  switch(view) {
    case 'calendar-popover': return <TaskEventPopover task={{ ...tasks[0], dueDate: params.get('due') || '2026-09-14T16:30' }} triggerRect={new DOMRect(120, 180, 160, 40)} onClose={noop} onOpenEditTask={noop} onUpdateTask={(id, updates) => { (window as any).__calendarPostpone = { id, updates }; }} />;
    case 'app-startup': return <React.StrictMode><StartupFixture params={params} /></React.StrictMode>;
    case 'app-lock': return <AppLockFixture primary={params.get('aux') !== 'true'}><button type="button" onClick={() => setLockTaskOpen(true)}>打开任务编辑器</button><TaskModal isOpen={lockTaskOpen} onClose={() => setLockTaskOpen(false)} taskToEdit={tasks[0]} tasks={tasks} projects={[project]} users={[user,peer]} currentUser={user} onSaveTask={asyncNoop} /></AppLockFixture>;
    case 'activity-pages':
    case 'sync-pages': return <PaginationFixture />;
    case 'files': return <ProjectFilesPanel project={project} users={[user,peer]} currentUser={user} onClose={noop} />;
    case 'markdown': return <FilePreviewModal name="项目说明.md" dataUrl={markdownUrl} onClose={noop} />;
    case 'excel':
    case 'excel-large': return <FilePreviewModal name="项目安排.xlsx" dataUrl={excelUrl} onClose={noop} />;
    case 'update': return <UpdateFixture />;
    case 'word-invalid': return <FilePreviewModal name="未完成.docx" dataUrl={docxUrl.slice(0, 96)} onClose={noop} />;
    case 'word': return <FilePreviewModal name="验收说明.docx" dataUrl={docxUrl} onClose={noop} />;
    case 'preview-error': return <FilePreviewModal name="未同步的资料.md" httpUrl="/tests/theme/missing-file" onClose={noop} />;
    case 'announcement': return <><GroupAnnouncementBanner pinnedAnnouncement={announcement} totalAnnouncementsCount={1} onOpenAnnouncementsModal={noop} onDismiss={noop}/><GroupAnnouncementModal isOpen onClose={noop} group={group} currentUserId={user.id} currentUserDisplayName={user.nickname} groupMembers={[user,peer]} announcements={anns} canManage onSaveAnnouncement={async (data) => setAnns([...anns,{...announcement,...data,id:'new'}])} onDeleteAnnouncement={asyncNoop} onPinAnnouncement={asyncNoop} onViewReadReceipts={noop}/></>;
    case 'chat-creation': return <ChatCreationFixture />;
    case 'chat': return <LanChatModal isOpen onClose={noop} currentUser={user} users={[user,peer]} projects={[project]} />;
    case 'shares': return <SharedFilesFixture user={user} peer={peer} />;
    case 'screenshot-selection': return <ScreenshotSelection src={screenshotSrc} onCopy={async (region) => {
      screenshotFixture.actions.push('copy');
      if (screenshotFixture.failCopy) throw new Error('Copy failed');
      screenshotFixture.regions.push(region);
    }} onSave={async (region) => {
      screenshotFixture.actions.push('save');
      if (screenshotFixture.failSave) throw new Error('Save failed');
      if (screenshotFixture.cancelSave) return false;
      screenshotFixture.regions.push(region);
      screenshotFixture.saves += 1;
      return true;
    }} onCancel={() => { screenshotFixture.cancelled += 1; }} />;
    case 'group': return <EditGroupModal isOpen onClose={noop} group={group} projects={[project]} currentUser={user} onGroupUpdated={noop} />;
    case 'forward': return <ForwardMessageModal isOpen onClose={noop} message={message} users={[user,peer]} groups={[group]} currentUserId={user.id} onForward={asyncNoop} />;
    case 'receipts': return <ReadReceiptsModal isOpen onClose={noop} message={message} groupMembers={[user,peer]} currentUserId={user.id} />;
    case 'chat-files': return <ChatFilesModal isOpen onClose={noop} messages={[message]} onDownloadFile={noop} />;
    case 'profile': return <UserProfileModal isOpen onClose={noop} currentUser={user} onUserUpdated={noop} />;
    case 'sync': return <SyncMonitorModal isOpen onClose={noop} syncVersion={1} />;
    case 'risk': return <RiskAlertsModal isOpen onClose={noop} tasks={tasks} currentUserId={user.id} />;
    case 'llm': return <LLMConfigModal isOpen onClose={noop} />;
    case 'theme': return <ThemeModal isOpen onClose={noop} />;
    case 'task': return <TaskFormFixture />;
    case 'task-cards': return <TaskCardsFixture user={user} peer={peer} project={project} />;
    case 'project': return <ProjectModal isOpen onClose={noop} projectToEdit={project} users={[user,peer]} currentUser={user} onProjectSaved={asyncNoop} onProjectDeleted={asyncNoop} />;
    case 'network-settings': return <SettingsModal isOpen onClose={noop} shortcuts={DEFAULT_SHORTCUTS} onSaveShortcuts={asyncNoop} currentUserId={user.id} onTasksImported={asyncNoop} defaultTab="web" />;
    case 'window-close-settings':
    case 'settings': {
      const projects = settingsProjectCount ? Array.from({ length: settingsProjectCount }, (_, index) => ({
        ...project,
        id: `${project.id}-${index + 1}`,
        name: `Project ${index + 1}`,
        identifier: `DEMO${index + 1}`,
      })) : undefined;
      return <SettingsModal isOpen onClose={noop} shortcuts={DEFAULT_SHORTCUTS} onSaveShortcuts={asyncNoop}
        currentUserId={user.id} onTasksImported={asyncNoop} projects={projects}
        defaultTab={(params.get('tab') || 'basic') as SettingsTab} />;
    }
    case 'report': {
      const todayIso = new Date().toISOString();
      const reportTasks = tasks.map((t) => ({ ...t, createdAt: todayIso, updatedAt: todayIso }));
      return <LLMReportStudio projects={[project]} currentUser={user} allTasks={reportTasks} />;
    }
    case 'calendar-window': return <DesktopCalendarWindow />;
    case 'notification': return <NotificationWindow />;
    case 'quick-add': return <QuickAddWindow />;
    case 'workspace-isolation': return <WorkspaceIsolationFixture />;
    case 'ai-workspace-isolation': return <AIWorkspaceIsolationFixture user={user} />;
    case 'workspace-dissolution': return <WorkspaceDissolutionFixture />;
    case 'workspace-management': return <WorkspaceManagementFixture />;
    case 'preview-app': return <PreviewAppFixture />;
    case 'preview-chat': return <PreviewChatFixture />;
    case 'preview-desktop-calendar': return <PreviewDesktopCalendarFixture />;
    case 'preview-vault': return <PreviewVaultFixture />;
    case 'wiki-preview': return <WikiPreviewFixture />;
    case 'workspace-settings-preview': return <WorkspaceSettingsPreviewFixture user={user} peer={peer} />;
    case 'ai-agent': return <AIFixture user={user} />;
    case 'controls': return <Controls />;
    default: return <App />;
  }
}

function PaginationFixture() {
  const [open, setOpen] = useState(true);
  const [taskIndex, setTaskIndex] = useState(0);
  return <><button type="button" onClick={() => setOpen(true)}>重新打开日志</button><button type="button" onClick={() => { setTaskIndex(1); setOpen(true); }}>查看另一任务动态</button>
    {view === 'sync-pages' ? <SyncMonitorModal isOpen={open} syncVersion={45} onClose={() => setOpen(false)} />
      : open && <TaskActivityModal task={tasks[taskIndex]} currentUser={user} users={[user, peer]} onClose={() => setOpen(false)} />}</>;
}

createRoot(document.getElementById('root')!).render(<ThemeProvider><Fixture /></ThemeProvider>);
