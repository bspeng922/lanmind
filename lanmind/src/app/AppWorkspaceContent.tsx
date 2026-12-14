import { UiGlassButton } from '../components/ui/UiGlassButton';
/**
 * AppWorkspaceContent — Active module viewport & lazy view router inside AppShell.
 *
 * CALLING SPEC:
 *   <AppWorkspaceContent ... />
 */

import React from 'react';
import { Archive, LoaderCircle, RotateCcw } from 'lucide-react';
import { tr } from '../i18n';
import type {
  ChatConversationRef,
  ChatUnreadSummary,
  LocalDirectory,
  Project,
  Task,
  TaskAttachment,
  User,
  WorkItemState,
  Workspace,
} from '../types';
import type { ShortcutItem } from './shortcuts';
import { getWorkspaceContext, sameWorkspace } from '../utils/workspaceContext';
import { parseGroupFilterValue, type ProjectLayout } from '../utils/taskLayout';
import { GROUP_TO_LEGACY_STATUS, defaultStateFor } from '../utils/workItemState';
import { ListView } from '../components/ListView';
import { ProjectToolbar } from '../components/ProjectToolbar';
import type { MainView } from '../components/Sidebar';
import type { SettingsTab } from '../components/SettingsModal';
import {
  WikiView,
  AIWorkspace,
  LanChatModal,
  LLMReportStudio,
  OpticalTransferPlugin as OpticalTransferApp,
  PasswordVaultPlugin,
} from '../modules/views';

const CalendarView = React.lazy(() => import('../components/CalendarView').then(({ CalendarView }) => ({ default: CalendarView })));
const TimelineView = React.lazy(() => import('../components/TimelineView').then(({ TimelineView }) => ({ default: TimelineView })));
const KanbanView = React.lazy(() => import('../components/KanbanView').then(({ KanbanView }) => ({ default: KanbanView })));
const TaskRecycleBin = React.lazy(() => import('../components/TaskRecycleBin').then(({ TaskRecycleBin }) => ({ default: TaskRecycleBin })));
const SettingsModal = React.lazy(() => import('../components/SettingsModal').then(({ SettingsModal }) => ({ default: SettingsModal })));

const viewLoadingFallback = <LoaderCircle aria-hidden="true" className="m-auto h-5 w-5 motion-safe:animate-spin" />;

export interface AppWorkspaceContentProps {
  currentUser: User;
  currentView: MainView;
  activeView: MainView;
  isTaskCanvasView: boolean;
  enabledFeatures: Record<string, boolean>;
  workspace: Workspace | null;
  setWorkspace: (workspace: Workspace | null) => void;
  workspaceMembers: any[];
  workspaceLanUsers: User[];
  localDirectory: LocalDirectory;
  setLocalDirectory: React.Dispatch<React.SetStateAction<LocalDirectory>>;
  projects: Project[];
  selectedProject?: Project;
  selectedProjectId: string | null;
  setSelectedProjectId: (id: string | null) => void;
  tasks: Task[];
  displayTasks: Task[];
  visibleTasks: Task[];
  allStates: WorkItemState[];
  personalStates: WorkItemState[];
  projectStates: WorkItemState[];
  activeStates: WorkItemState[];
  projectLayout: ProjectLayout;
  updateProjectLayout: (patch: Partial<ProjectLayout>) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  taskListDateFilter: string | null;
  setTaskListDateFilter: (date: string | null) => void;
  taskRecycleProject: string | null;
  setTaskRecycleProject: (projectId: string | null) => void;
  setCurrentView: (view: MainView) => void;
  linkedWikiId: { id: string; nonce: number } | null;
  setLinkedWikiId: React.Dispatch<React.SetStateAction<{ id: string; nonce: number } | null>>;
  linkedWikiNonceRef: React.MutableRefObject<number>;
  lanChatTarget: User | null;
  lanChatConversation?: ChatConversationRef;
  unreadSummaries: ChatUnreadSummary[];
  markConversationMessagesRead: (conversationKey?: string, messageIds?: string[]) => void;
  handleActiveLanChatChange: (target: any, conversation: ChatConversationRef) => void;
  incomingVaultShare: string | null;
  setIncomingVaultShare: (id: string | null) => void;
  linkedAiConversationId: string | null;
  activeAiConversationId: string | null;
  handleActiveAiConversationChange: (id: string | null) => void;
  shortcuts: ShortcutItem[];
  handleSaveShortcuts: (items: ShortcutItem[]) => Promise<void>;
  settingsDefaultTab: SettingsTab;
  refreshAllData: () => Promise<void>;
  canWriteTask: (task: Task, userId: string, projects: Project[]) => boolean;
  handleUpdateTask: (id: string, updates: Partial<Task>) => Promise<void>;
  handleDeleteTask: (id: string) => void;
  handleDuplicateTask: (source: Task) => Promise<void>;
  handleRestoreProject: (proj: Project) => Promise<void>;
  setTaskToEdit: (task: Task | null) => void;
  setInitialTaskStartDate: (val: string | undefined) => void;
  setInitialTaskDate: (val: string | undefined) => void;
  setInitialTaskStateId: (val: string | undefined) => void;
  setInitialTaskProjectId: (val: string | undefined) => void;
  setTaskModalInitialTitle: (val: string) => void;
  setTaskModalInitialDescription: (val: string) => void;
  setTaskModalInitialAttachments: (attachments: TaskAttachment[]) => void;
  setIsTaskModalOpen: (open: boolean) => void;
  setFilesProject: (project: Project | null) => void;
  setActivityTask: (task: Task | null) => void;
  setLinkedTaskId: (id: string | null) => void;
  setProjectToManage: (project: Project | null) => void;
  setProjectSettingsTab: (tab: 'general' | 'members') => void;
  setIsProjectSettingsModalOpen: (open: boolean) => void;
  setProjectToArchive: (project: Project | null) => void;
  setIsArchiveModalOpen: (open: boolean) => void;
  setProjectToEdit: (project: Project | null) => void;
  setProjectAction: (action: 'manage' | 'transfer' | 'delete') => void;
  setIsProjectModalOpen: (open: boolean) => void;
}

export const AppWorkspaceContent: React.FC<AppWorkspaceContentProps> = ({
  currentUser,
  currentView,
  activeView,
  isTaskCanvasView,
  enabledFeatures,
  workspace,
  setWorkspace,
  workspaceLanUsers,
  localDirectory,
  setLocalDirectory,
  projects,
  selectedProject,
  selectedProjectId,
  setSelectedProjectId,
  tasks,
  displayTasks,
  visibleTasks,
  allStates,
  personalStates,
  projectStates,
  activeStates,
  projectLayout,
  updateProjectLayout,
  searchQuery,
  setSearchQuery,
  taskListDateFilter,
  setTaskListDateFilter,
  taskRecycleProject,
  setTaskRecycleProject,
  setCurrentView,
  linkedWikiId,
  setLinkedWikiId,
  linkedWikiNonceRef,
  lanChatTarget,
  lanChatConversation,
  unreadSummaries,
  markConversationMessagesRead,
  handleActiveLanChatChange,
  incomingVaultShare,
  setIncomingVaultShare,
  linkedAiConversationId,
  activeAiConversationId,
  handleActiveAiConversationChange,
  shortcuts,
  handleSaveShortcuts,
  settingsDefaultTab,
  refreshAllData,
  canWriteTask,
  handleUpdateTask,
  handleDeleteTask,
  handleDuplicateTask,
  handleRestoreProject,
  setTaskToEdit,
  setInitialTaskStartDate,
  setInitialTaskDate,
  setInitialTaskStateId,
  setInitialTaskProjectId,
  setTaskModalInitialTitle,
  setTaskModalInitialDescription,
  setTaskModalInitialAttachments,
  setIsTaskModalOpen,
  setFilesProject,
  setActivityTask,
  setLinkedTaskId,
  setProjectToManage,
  setProjectSettingsTab,
  setIsProjectSettingsModalOpen,
  setProjectToArchive,
  setIsArchiveModalOpen,
  setProjectToEdit,
  setProjectAction,
  setIsProjectModalOpen,
}) => (
  <div className="app-view-slot flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-canvas">
    {selectedProject && isTaskCanvasView && (
      <ProjectToolbar
        key={selectedProject.id}
        project={selectedProject}
        users={workspaceLanUsers}
        currentUser={currentUser}
        tasks={displayTasks}
        states={projectStates}
        taskCount={visibleTasks.length}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onOpenCreateTask={() => {
          setTaskToEdit(null);
          setInitialTaskDate(undefined);
          setInitialTaskStateId(undefined);
          setInitialTaskProjectId(selectedProject.id);
          setIsTaskModalOpen(true);
        }}
        layout={projectLayout}
        onLayoutChange={updateProjectLayout}
        onOpenFiles={() => setFilesProject(selectedProject)}
        onOpenTaskRecycle={() => { setTaskRecycleProject(selectedProject.id); setSelectedProjectId(null); setCurrentView('task_recycle'); }}
        onProjectAction={(action) => {
          if (action === 'manage' || action === 'manage_general') {
            setProjectToManage(selectedProject);
            setProjectSettingsTab('general');
            setIsProjectSettingsModalOpen(true);
          } else if (action === 'manage_members') {
            setProjectToManage(selectedProject);
            setProjectSettingsTab('members');
            setIsProjectSettingsModalOpen(true);
          } else if (action === 'archive') {
            setProjectToArchive(selectedProject);
            setIsArchiveModalOpen(true);
          } else {
            setProjectToEdit(selectedProject);
            setProjectAction(action);
            setIsProjectModalOpen(true);
          }
        }}
      />
    )}

    {selectedProject?.isArchived && (
      <div className="flex items-center justify-between gap-3 border-b border-warning/30 bg-warning/15 px-6 py-2.5 text-xs text-warning">
        <div className="flex min-w-0 items-center gap-2">
          <Archive className="h-4 w-4 shrink-0" />
          <span className="truncate">{tr('projects:projectArchive.readonlyBanner')}</span>
        </div>
        {(selectedProject.admins.includes(currentUser.id) || selectedProject.createdBy === currentUser.id) && (
          <UiGlassButton
            type="button"
            onClick={() => handleRestoreProject(selectedProject)}
            className="flex shrink-0 items-center gap-1.5 rounded-lg bg-warning px-3 py-1 text-xs font-semibold text-on-warning hover:bg-warning/90 transition-colors shadow-2xs"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{tr('projects:archivedProjects.restoreProject')}</span>
          </UiGlassButton>
        )}
      </div>
    )}

    {enabledFeatures.wiki && activeView === 'wiki' && (
      <WikiView
        key={`${workspace?.id}:${currentUser.id}`}
        workspaceId={workspace?.id}
        linkedDocumentId={linkedWikiId?.id ?? null}
        linkedDocumentNonce={linkedWikiId?.nonce}
        currentUser={currentUser}
        users={workspaceLanUsers}
      />
    )}

    {enabledFeatures.chat && activeView === 'chat' && (
      <div className="app-view-slot flex h-full w-full flex-1 flex-col overflow-hidden bg-canvas">
        <LanChatModal
          isOpen={true}
          embedded={true}
          currentUser={currentUser}
          users={workspaceLanUsers}
          projects={projects}
          localDirectory={localDirectory}
          workspace={workspace}
          targetUser={lanChatTarget}
          initialConversation={lanChatConversation}
          unreadSummaries={unreadSummaries}
          onConversationRead={markConversationMessagesRead}
          onActiveConversationChange={handleActiveLanChatChange}
          onCreateTaskFromMessage={(content) => {
            setTaskToEdit(null);
            setTaskModalInitialTitle(content);
            setIsTaskModalOpen(true);
          }}
        />
      </div>
    )}

    {enabledFeatures.optical && activeView === 'optical' && (
      <div className="app-view-slot flex h-full w-full flex-1 flex-col overflow-hidden bg-canvas">
        <OpticalTransferApp />
      </div>
    )}

    {enabledFeatures.vault && activeView === 'vault' && (
      <PasswordVaultPlugin
        users={workspaceLanUsers}
        currentUserId={currentUser.id}
        incomingMessageId={incomingVaultShare}
        onShareHandled={() => setIncomingVaultShare(null)}
      />
    )}

    {enabledFeatures.ai && activeView === 'ai' && (
      <div className="app-view-slot flex h-full w-full flex-1 flex-col overflow-hidden bg-canvas">
        <AIWorkspace
          key={`${workspace?.id}:${currentUser.id}`}
          tasks={tasks}
          projects={projects}
          currentUser={currentUser}
          workspaceId={workspace?.id}
          initialConversationId={linkedAiConversationId || activeAiConversationId}
          onActiveConversationChange={handleActiveAiConversationChange}
          onOpenCreateTask={(initialTitle, initialDescription, attachments) => {
            setTaskToEdit(null);
            setTaskModalInitialTitle(initialTitle);
            setTaskModalInitialDescription(initialDescription);
            setTaskModalInitialAttachments(attachments);
            setIsTaskModalOpen(true);
          }}
          onOpenCreateWiki={
            enabledFeatures.wiki
              ? async (initialContent, initialTitle) => {
                  const scope = getWorkspaceContext();
                  const { loadWikiState, saveWikiState, createWikiDocument } = await import('../components/wiki/wikiStore');
                  if (!sameWorkspace(scope)) throw new Error('工作区已切换 / Workspace changed');
                  const wsId = workspace?.id ?? null;
                  const state = loadWikiState(wsId, scope);
                  const newDoc = createWikiDocument({
                    title: initialTitle || '',
                    content: initialContent,
                    parentId: null,
                    sortOrder: state.documents.length,
                  });
                  newDoc.workspaceId = wsId ?? undefined;
                  const nextState = { ...state, documents: [...state.documents, newDoc], selectedId: newDoc.id };
                  if (!saveWikiState(nextState, wsId, scope, true)) {
                    throw new Error(tr('wiki:wikiView.saveFailed'));
                  }
                  setLinkedWikiId({ id: newDoc.id, nonce: ++linkedWikiNonceRef.current });
                  setSelectedProjectId(null);
                  setCurrentView('wiki');
                }
              : undefined
          }
        />
      </div>
    )}

    {activeView === 'settings' && (
      <div className="app-view-slot flex h-full w-full flex-1 flex-col overflow-hidden bg-canvas">
        <React.Suspense fallback={viewLoadingFallback}>
          <SettingsModal
            isOpen={true}
            embedded={true}
            shortcuts={shortcuts}
            onSaveShortcuts={handleSaveShortcuts}
            currentUserId={currentUser.id}
            onTasksImported={refreshAllData}
            onOpenAttachmentSource={source => {
              if (source.kind === 'wiki') {
                setLinkedWikiId({ id: source.id, nonce: ++linkedWikiNonceRef.current });
                setSelectedProjectId(null);
                setCurrentView('wiki');
              } else {
                const project = projects.find(item => item.id === source.id);
                if (project) setFilesProject(project);
              }
            }}
            defaultTab={settingsDefaultTab}
            workspace={workspace}
            users={workspaceLanUsers}
            currentUser={currentUser}
            projects={projects}
            onWorkspaceUpdated={setWorkspace}
            localDirectory={localDirectory}
            onLocalDirectoryChange={setLocalDirectory}
          />
        </React.Suspense>
      </div>
    )}

    {activeView === 'task_recycle' && (
      <React.Suspense fallback={viewLoadingFallback}>
        <TaskRecycleBin
          key={`${workspace?.id}:${currentUser.id}:${taskRecycleProject}`}
          currentUser={currentUser}
          users={workspaceLanUsers}
          projects={projects}
          initialProjectId={taskRecycleProject}
          onBack={() => { setSelectedProjectId(null); setCurrentView('inbox'); }}
          onChanged={refreshAllData}
        />
      </React.Suspense>
    )}

    {enabledFeatures.ai && activeView === 'llm_studio' && (
      <div className="flex min-h-0 flex-1">
        <LLMReportStudio projects={projects} currentUser={currentUser} allTasks={tasks} />
      </div>
    )}

    {isTaskCanvasView &&
      (activeView === 'calendar' ? (
        <React.Suspense fallback={viewLoadingFallback}>
          <CalendarView
            states={activeStates}
            compact={Boolean(selectedProject)}
            tasks={displayTasks}
            layout={projectLayout}
            onLayoutChange={updateProjectLayout}
            scope={selectedProjectId ? 'project' : 'task'}
            users={workspaceLanUsers}
            currentUserId={currentUser.id}
            searchQuery={searchQuery}
            projects={projects}
            canEditTask={(task) => canWriteTask(task, currentUser.id, projects)}
            onUpdateTask={handleUpdateTask}
            onOpenCreateTaskWithDate={(dStr, timeRange) => {
              setTaskToEdit(null);
              if (timeRange) {
                setInitialTaskStartDate(`${dStr}T${timeRange.start}`);
                setInitialTaskDate(`${dStr}T${timeRange.end}`);
              } else {
                setInitialTaskStartDate(undefined);
                setInitialTaskDate(dStr);
              }
              setInitialTaskStateId(undefined);
              setInitialTaskProjectId(selectedProjectId || undefined);
              setIsTaskModalOpen(true);
            }}
            onOpenEditTask={(t) => {
              if (!canWriteTask(t, currentUser.id, projects)) return;
              setTaskToEdit(t);
              setIsTaskModalOpen(true);
            }}
          />
        </React.Suspense>
      ) : activeView === 'timeline' ? (
        <React.Suspense fallback={viewLoadingFallback}>
          <TimelineView
            states={activeStates}
            tasks={displayTasks}
            layout={projectLayout}
            onLayoutChange={updateProjectLayout}
            scope={selectedProjectId ? 'project' : 'task'}
            currentUserId={currentUser.id}
            searchQuery={searchQuery}
            projects={projects}
            users={workspaceLanUsers}
            canEditTask={(task) => canWriteTask(task, currentUser.id, projects)}
            onOpenEditTask={(task) => {
              if (!canWriteTask(task, currentUser.id, projects)) return;
              setTaskToEdit(task);
              setIsTaskModalOpen(true);
            }}
          />
        </React.Suspense>
      ) : activeView === 'kanban' ? (
        <React.Suspense fallback={viewLoadingFallback}>
          <KanbanView
            tasks={displayTasks}
            states={activeStates}
            layout={projectLayout}
            onLayoutChange={updateProjectLayout}
            scope={selectedProjectId ? 'project' : 'task'}
            searchQuery={searchQuery}
            users={workspaceLanUsers}
            currentUserId={currentUser.id}
            projects={projects}
            canEditTask={(task) => canWriteTask(task, currentUser.id, projects)}
            onUpdateTaskState={(taskId, targetStateId) => {
              const group = parseGroupFilterValue(targetStateId);
              const task = tasks.find((t) => t.id === taskId);
              const targetProjectId = selectedProjectId || task?.projectId || null;
              const availableStates = selectedProjectId ? projectStates : allStates;
              const targetState = group
                ? defaultStateFor(availableStates, targetProjectId, group) ||
                  defaultStateFor(personalStates, null, group)
                : availableStates.find((s) => s.id === targetStateId) ||
                  personalStates.find((s) => s.id === targetStateId);
              const effectiveGroup = group || targetState?.group;
              const legacyStatus = effectiveGroup ? GROUP_TO_LEGACY_STATUS[effectiveGroup] : undefined;
              void handleUpdateTask(taskId, {
                stateId: targetState?.id || (group ? undefined : targetStateId),
                ...(effectiveGroup ? { stateGroup: effectiveGroup } : {}),
                ...(legacyStatus ? { status: legacyStatus } : {}),
              });
            }}
            onOpenCreateTaskWithState={(targetStateId) => {
              const group = parseGroupFilterValue(targetStateId);
              const resolved = group
                ? defaultStateFor(selectedProjectId ? projectStates : personalStates, selectedProjectId ?? null, group)?.id
                : targetStateId;
              setTaskToEdit(null);
              setInitialTaskStateId(resolved);
              setInitialTaskDate(undefined);
              setInitialTaskProjectId(selectedProjectId || undefined);
              setIsTaskModalOpen(true);
            }}
            onOpenEditTask={(t) => {
              if (!canWriteTask(t, currentUser.id, projects)) return;
              setTaskToEdit(t);
              setIsTaskModalOpen(true);
            }}
          />
        </React.Suspense>
      ) : (
        <ListView
          tasks={displayTasks}
          allTasks={tasks}
          states={selectedProjectId ? projectStates : allStates}
          projects={projects}
          users={workspaceLanUsers}
          currentUser={currentUser}
          onUpdateTask={handleUpdateTask}
          onDeleteTask={handleDeleteTask}
          onDuplicateTask={handleDuplicateTask}
          onOpenTaskActivity={(task) => setActivityTask(task)}
          onOpenCreateTask={() => {
            setTaskToEdit(null);
            setInitialTaskDate(undefined);
            setInitialTaskStateId(undefined);
            setInitialTaskProjectId(selectedProjectId || undefined);
            setIsTaskModalOpen(true);
          }}
          onOpenEditTask={(t) => {
            if (!canWriteTask(t, currentUser.id, projects)) {
              setLinkedTaskId(t.id);
              return;
            }
            setTaskToEdit(t);
            setIsTaskModalOpen(true);
          }}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          selectedProjectId={selectedProjectId}
          projectLayout={selectedProjectId ? projectLayout : undefined}
          onLayoutChange={updateProjectLayout}
          viewTitle={
            currentView === 'today'
              ? tr('common:app.todaySSchedule')
              : currentView === 'upcoming'
                ? tr('common:app.upcomingMilestones')
                : tr('common:app.allTasks')
          }
          dateFilter={selectedProjectId ? null : taskListDateFilter}
          onClearDateFilter={() => setTaskListDateFilter(null)}
        />
      ))}
  </div>
);
