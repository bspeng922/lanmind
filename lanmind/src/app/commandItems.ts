/**
 * commandItems — Pure builder for the global Command Palette command list.
 *
 * CALLING SPEC:
 *   buildCommandItems({ enabledFeatures, locale, projects, tasks, ... }) -> CommandItem[]
 */

import { BookOpen, Folder, QrCode } from 'lucide-react';
import { tr } from '../i18n';
import { featureForView } from '../modules/registry';
import type { MainView } from '../components/Sidebar';
import type { SettingsTab } from '../components/SettingsModal';
import { defaultCommandIcons, type CommandItem } from '../components/command/commandTypes';
import type { Project, Task } from '../types';
import { taskSourceKey } from '../utils/taskSource';

const recentTaskCount = 40;

export interface BuildCommandItemsParams {
  enabledFeatures: Record<string, boolean>;
  locale: string;
  projects: Project[];
  tasks: Task[];
  currentUserId?: string;
  navigateTo: (view: MainView) => void;
  handleOpenSettingsModal: (tab?: SettingsTab) => void;
  setIsQuickAddOpen: (open: boolean) => void;
  setSelectedProjectId: (id: string | null) => void;
  setTaskListDateFilter: (date: string | null) => void;
  setCurrentView: (view: MainView) => void;
  setTaskToEdit: (task: Task | null) => void;
  setIsTaskModalOpen: (open: boolean) => void;
}

export function buildCommandItems({
  enabledFeatures,
  locale,
  projects,
  tasks,
  currentUserId,
  navigateTo,
  handleOpenSettingsModal,
  setIsQuickAddOpen,
  setSelectedProjectId,
  setTaskListDateFilter,
  setCurrentView,
  setTaskToEdit,
  setIsTaskModalOpen,
}: BuildCommandItemsParams): CommandItem[] {
  const isEn = locale === 'en-US';
  const baseCommands: CommandItem[] = [
    { id: 'new-task', label: isEn ? 'Create work item' : '快捷创建任务', hint: isEn ? 'Quick add' : '快速记录待办', icon: defaultCommandIcons.add, onSelect: () => setIsQuickAddOpen(true) },
    { id: 'work', label: isEn ? 'Open Work' : '打开工作台 / 所有任务', hint: isEn ? 'Tasks and views' : '任务与视图', icon: defaultCommandIcons.work, onSelect: () => navigateTo('inbox') },
    { id: 'wiki', label: isEn ? 'Open Wiki' : '打开知识库', hint: isEn ? 'Local knowledge base' : '本地文档库', icon: BookOpen, onSelect: () => navigateTo('wiki') },
    { id: 'ai', label: isEn ? 'Open AI' : '打开 AI 助手', hint: isEn ? 'Workspace briefing' : '智能对话与分析', icon: defaultCommandIcons.ai, onSelect: () => navigateTo('ai') },
    { id: 'chat', label: isEn ? 'Open Chat' : '打开局域网协作聊天', hint: isEn ? 'Local conversations' : '团队消息', icon: defaultCommandIcons.chat, onSelect: () => navigateTo('chat') },
    { id: 'transfer', label: isEn ? 'Open Optical Transfer' : '打开光学快传', hint: isEn ? 'Air-gap file transfer' : '离线二维码传文件', icon: QrCode, onSelect: () => navigateTo('optical') },
    { id: 'settings', label: isEn ? 'Open Settings' : '打开系统设置', hint: isEn ? 'Preferences' : '外观、模型与快捷键', icon: defaultCommandIcons.settings, onSelect: () => handleOpenSettingsModal('basic') },
    { id: 'vault', label: tr('vault:title'), hint: tr('vault:subtitle'), icon: defaultCommandIcons.settings, onSelect: () => navigateTo('vault') },
  ].filter((item) => {
    const owner = featureForView(item.id === 'transfer' ? 'optical' : item.id);
    return !owner || enabledFeatures[owner];
  });

  const projectCommands: CommandItem[] = projects
    .filter((project) => !project.isArchived)
    .map((project) => ({
      id: `project:${project.id}`,
      label: project.name,
      hint: isEn ? `Project · ${project.identifier || 'Workspace'}` : `项目 · ${project.identifier || '工作空间'}`,
      keywords: [project.description],
      icon: Folder,
      onSelect: () => {
        setSelectedProjectId(project.id);
        setTaskListDateFilter(null);
        setCurrentView('project');
      },
    }));

  const projectsById = new Map(projects.map((project) => [project.id, project]));
  const taskCommands: CommandItem[] = tasks.map((task, index) => {
    const project = task.projectId ? projectsById.get(task.projectId) : undefined;
    const hint = project ? `${isEn ? 'Task' : '任务'} · ${project.name}` : isEn ? 'Task' : '个人任务';
    const sourceKey = taskSourceKey(task, currentUserId);
    return {
      id: `task:${task.id}`,
      label: task.title,
      hint: task.identifier ? `${hint} · ${task.identifier}` : hint,
      detail: sourceKey ? tr(sourceKey) : undefined,
      keywords: [task.description, ...(task.tags ?? [])],
      searchOnly: index >= recentTaskCount,
      icon: defaultCommandIcons.work,
      onSelect: () => {
        setTaskToEdit(task);
        setIsTaskModalOpen(true);
      },
    };
  });

  return [...baseCommands, ...projectCommands, ...taskCommands];
}
