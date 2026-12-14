import { tr, useLocale } from "../i18n";
import React, { useEffect, useId, useRef, useState } from 'react';
import { ArrowRightLeft, Folder, FolderOpen, ListFilter, ListTodo, MoreHorizontal, Search, UserCog, Settings, Users, Trash2, X, Archive, Calendar, RotateCcw } from 'lucide-react';
import { Project, Task, User, WorkItemState } from '../types';
import { isCompleted } from '../utils/workItemState';
import { countTaskFilters, countTaskLayoutSettings, isDefaultTaskSort, ProjectLayout } from '../utils/taskLayout';
import { PROJECT_VIEWS, TaskLayoutPanel } from './TaskLayoutPanel';
import { TaskCreateButton } from './TaskCreateButton';

interface ProjectToolbarProps {
  project: Project;
  users: User[];
  currentUser: User;
  tasks: Task[];
  states?: WorkItemState[];
  taskCount: number;
  onOpenCreateTask: () => void;
  layout: ProjectLayout;
  onLayoutChange: (patch: Partial<ProjectLayout>) => void;
  onOpenFiles: () => void;
  onProjectAction: (action: 'manage' | 'manage_general' | 'manage_members' | 'delete' | 'transfer' | 'archive') => void;
  onOpenTaskRecycle?: () => void;
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
}

export const ProjectToolbar: React.FC<ProjectToolbarProps> = ({
  project,
  users,
  currentUser,
  tasks,
  states = [],
  taskCount,
  onOpenCreateTask,
  layout,
  onLayoutChange,
  onOpenFiles,
  onProjectAction,
  onOpenTaskRecycle,
  searchQuery,
  onSearchChange,
}: ProjectToolbarProps) => {
  useLocale();
  const [panel, setPanel] = useState<'layout' | 'filters' | 'more' | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const isCreator = project.createdBy === currentUser.id;
  const isAdmin = isCreator || project.admins.includes(currentUser.id);
  const CurrentIcon = PROJECT_VIEWS.find((view) => view.value === layout.view)?.icon || ListTodo;
  const activeCount = countTaskLayoutSettings(layout);
  const totalTaskCount = tasks.filter((task) => !task.parentTaskId).length;

  useEffect(() => {
    if (!panel) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as HTMLElement;
      if (!rootRef.current?.contains(target) && target.closest('[data-popover-owner]')?.getAttribute('data-popover-owner') !== panelId) setPanel(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      setPanel(null);
      rootRef.current?.querySelector<HTMLButtonElement>(`[aria-label="${panel === 'layout' ? tr("projects:projectToolbar.projectLayout") : panel === 'filters' ? tr("projects:projectToolbar.projectSortingAndFilters") : tr("projects:projectToolbar.moreProjectActions")}"]`)?.focus();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape);
    };
  }, [panel, panelId]);

  const action = (value: 'manage' | 'manage_general' | 'manage_members' | 'delete' | 'transfer' | 'archive') => { setPanel(null); onProjectAction(value); };

  return (
    <header className="project-toolbar flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-edge bg-surface px-4 py-2">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <Folder className="h-4 w-4 shrink-0" style={{ color: project.color || 'var(--accent)' }} />
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <h2 className="min-w-10 truncate text-[15px] font-semibold text-main" title={project.name}>{project.name}</h2>
            <div className="project-task-count flex shrink-0 flex-wrap items-center gap-1.5 text-xs tabular-nums text-sub" role="status">
              <span>{taskCount !== totalTaskCount ? tr('tasks:listCard.visibleCount', { count: taskCount, total: totalTaskCount }) : tr("projects:projectToolbar.total", { value0: taskCount })}</span>
              <span className="text-quiet">·</span>
              <span className="project-completed-count text-success">{tr("projects:projectToolbar.completed", { value0: tasks.filter((task) => !task.parentTaskId && isCompleted(task, states)).length })}</span>
              {(project.startDate || project.targetDate) && (
                <>
                  <span className="text-quiet">·</span>
                  <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] text-sub" title={tr('projects:projectToolbar.projectPeriod')}>
                    <Calendar className="h-3 w-3 text-accent-text" />
                    <span>{project.startDate || '—'} ~ {project.targetDate || '—'}</span>
                  </span>
                </>
              )}
            </div>
          </div>
          {project.description && <p className="mt-0.5 truncate text-xs text-quiet" title={project.description}>{project.description}</p>}
        </div>
      </div>
      <button
        type="button"
        disabled={!isAdmin}
        onClick={() => onProjectAction('manage_members')}
        className={`hidden items-center -space-x-1.5 lg:flex rounded-full p-0.5 transition-shadow ${
          isAdmin ? 'hover:ring-2 hover:ring-accent/40 cursor-pointer' : 'cursor-default'
        }`}
        aria-label={tr("projects:projectToolbar.projectMembers")}
        title={isAdmin ? tr("projects:projectSettings.membersAndPermissions") : tr("projects:projectToolbar.projectMembers")}
      >
        {project.members.slice(0, 4).map((id) => {
          const user = users.find((item) => item.id === id);
          return <span key={id} title={user?.nickname || id} className="project-member-avatar flex h-6 w-6 items-center justify-center overflow-hidden rounded-full border border-edge bg-card text-[11px] font-semibold">
            {user?.avatar?.startsWith('data:image') || user?.avatar?.startsWith('http')
              ? <img src={user.avatar} alt="" className="h-full w-full object-cover" /> : user?.avatar || user?.nickname?.charAt(0) || 'U'}
          </span>;
        })}
        {project.members.length > 4 && <span className="project-member-avatar flex h-6 w-6 items-center justify-center rounded-full border border-edge bg-muted text-[11px] tabular-nums">+{project.members.length - 4}</span>}
      </button>
      <div ref={rootRef} className="relative flex shrink-0 flex-wrap items-center gap-1" onKeyDown={(event) => {
        if (panel !== 'more' || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
        const items = Array.from(rootRef.current?.querySelectorAll('[role="menuitem"]:not(:disabled)') || []) as HTMLButtonElement[];
        if (!items.length) return;
        event.preventDefault();
        const current = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
          : event.key === 'ArrowDown' ? (current + 1) % items.length : (current <= 0 ? items.length : current) - 1;
        items[next].focus();
      }}>
        {onSearchChange && (
          <div className="relative flex items-center mr-1">
            <Search className="absolute left-2.5 h-3.5 w-3.5 text-quiet pointer-events-none" />
            <input
              type="text"
              value={searchQuery || ''}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={tr('tasks:tasks.searchWorkItemsPlaceholder')}
              className="h-8 w-28 sm:w-36 md:w-44 rounded-lg border border-edge bg-card pl-8 pr-7 text-xs text-main placeholder:text-quiet focus:border-accent transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="absolute right-2 p-0.5 text-sub hover:text-main rounded"
                title={tr('common:header.clearSearch')}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        )}
        <TaskCreateButton onClick={() => { setPanel(null); onOpenCreateTask(); }} className="mr-1" />
        <button type="button" className="project-toolbar-icon" data-active={panel === 'layout'}
          aria-label={tr("projects:projectToolbar.projectLayout")} aria-haspopup="dialog" aria-expanded={panel === 'layout'} aria-controls={panel === 'layout' ? panelId : undefined}
          title={tr("projects:projectToolbar.projectLayout")} onClick={() => setPanel(panel === 'layout' ? null : 'layout')}>
          <CurrentIcon className="h-4 w-4" />
        </button>
        <button type="button" className="project-toolbar-icon task-filter-trigger" data-active={panel === 'filters' || activeCount > 0}
          aria-label={tr("projects:projectToolbar.projectSortingAndFilters")} title={tr('tasks:taskLayoutPanel.filterCount', { count: countTaskFilters(layout), sort: tr(isDefaultTaskSort(layout) ? 'tasks:taskLayoutPanel.defaultOrder' : 'tasks:taskLayoutPanel.sortActive') })} aria-haspopup="dialog"
          aria-expanded={panel === 'filters'} aria-controls={panel === 'filters' ? panelId : undefined} onClick={() => setPanel(panel === 'filters' ? null : 'filters')}>
          <ListFilter className="h-4 w-4" />{activeCount > 0 && <span className="task-filter-indicator" aria-hidden="true" />}
        </button>
        <button type="button" className="project-toolbar-icon" title={tr("projects:projectToolbar.projectFiles")} aria-label={tr("projects:projectToolbar.projectFiles")} onClick={() => { setPanel(null); onOpenFiles(); }}><FolderOpen className="h-4 w-4" /></button>
        <button type="button" className="project-toolbar-icon" data-active={panel === 'more'} title={tr("projects:projectToolbar.moreProjectActions")} aria-label={tr("projects:projectToolbar.moreProjectActions")}
          aria-haspopup="menu" aria-expanded={panel === 'more'} onClick={() => setPanel(panel === 'more' ? null : 'more')}><MoreHorizontal className="h-5 w-5" /></button>

        {(panel === 'layout' || panel === 'filters') && <TaskLayoutPanel id={panelId} tasks={tasks} layout={layout} onLayoutChange={onLayoutChange} mode={panel === 'layout' ? 'layout' : 'filters'} scope="project" projects={[project]} users={users} currentUserId={currentUser.id} projectId={project.id} />}

        {panel === 'more' && <div data-glass-surface="popover" role="menu" aria-label={tr("projects:projectToolbar.projectActions")} className="project-more-menu motion-safe:animate-in fade-in zoom-in-95 duration-100 select-none">
          <button type="button" role="menuitem" disabled={!isAdmin} title={isAdmin ? undefined : tr("projects:projectToolbar.onlyProjectAdministratorsCanManageThisProject")} onClick={() => action('manage_general')}><Settings className="h-4 w-4 text-sub" />{tr("projects:projectSettings.basicSettings")}</button>
          <button type="button" role="menuitem" disabled={!isAdmin} title={isAdmin ? undefined : tr("projects:projectToolbar.onlyProjectAdministratorsCanManageThisProject")} onClick={() => action('manage_members')}><Users className="h-4 w-4 text-sub" />{tr("projects:projectSettings.membersAndPermissions")}</button>
          <button type="button" role="menuitem" disabled={!isCreator} title={isCreator ? undefined : tr("projects:projectToolbar.onlyTheProjectCreatorCanTransferIt")} onClick={() => action('archive')}><Archive className="h-4 w-4 text-sub" />{tr("projects:projectToolbar.archiveProject") || '归档项目'}</button>
          <button type="button" role="menuitem" disabled={!isCreator} title={isCreator ? undefined : tr("projects:projectToolbar.onlyTheProjectCreatorCanTransferIt")} onClick={() => action('transfer')}><ArrowRightLeft className="h-4 w-4 text-warning" />{tr("projects:projectToolbar.transferProject")}</button>
          {onOpenTaskRecycle && (
            <button type="button" role="menuitem" onClick={() => { setPanel(null); onOpenTaskRecycle(); }}>
              <RotateCcw className="h-4 w-4 text-sub" />
              {tr('tasks:recycle.title')}
            </button>
          )}
          <div className="my-1 border-t border-edge" />
          <button type="button" role="menuitem" disabled={!isCreator} title={isCreator ? undefined : tr("projects:projectToolbar.onlyTheProjectCreatorCanDeleteIt")} className="text-danger font-semibold" onClick={() => action('delete')}><Trash2 className="h-4 w-4 text-danger" />{tr("projects:projectToolbar.deleteProject")}</button>
        </div>}
      </div>
    </header>
  );
};
