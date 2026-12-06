/**
 * AppModals.tsx — Lazy-loaded, conditionally-mounted modal and overlay boundary for MainApp.
 *
 * Modals stay out of the initial entry bundle and do not execute render/effect logic while closed.
 */
import React, { Suspense } from 'react';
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
import type { ShortcutItem } from '../app/shortcuts';
import type { CommandItem } from '../components/command/commandTypes';
import type { AppContextMenuItem } from '../components/AppContextMenu';
import type { TaskTagUsage } from '../utils/taskTags';
import { GROUP_TO_LEGACY_STATUS } from '../utils/workItemState';
import { LanChatModal, LLMConfigModal } from '../modules/views';

const CommandPalette = React.lazy(() =>
  import('../components/command/CommandPalette').then(({ CommandPalette }) => ({ default: CommandPalette })),
);
const QuickAddModal = React.lazy(() =>
  import('../components/QuickAddModal').then(({ QuickAddModal }) => ({ default: QuickAddModal })),
);
const TaskModal = React.lazy(() =>
  import('../components/TaskModal').then(({ TaskModal }) => ({ default: TaskModal })),
);
const WorkspaceModal = React.lazy(() =>
  import('../components/workspace/WorkspaceModal').then(({ WorkspaceModal }) => ({ default: WorkspaceModal })),
);
const TaskActivityModal = React.lazy(() =>
  import('../components/TaskActivityModal').then(({ TaskActivityModal }) => ({ default: TaskActivityModal })),
);
const TaskInfoModal = React.lazy(() =>
  import('../components/TaskInfoModal').then(({ TaskInfoModal }) => ({ default: TaskInfoModal })),
);
const ProjectCreateModal = React.lazy(() =>
  import('../components/ProjectCreateModal').then(({ ProjectCreateModal }) => ({ default: ProjectCreateModal })),
);
const ProjectSettingsModal = React.lazy(() =>
  import('../components/ProjectSettingsModal').then(({ ProjectSettingsModal }) => ({ default: ProjectSettingsModal })),
);
const ProjectModal = React.lazy(() =>
  import('../components/ProjectModal').then(({ ProjectModal }) => ({ default: ProjectModal })),
);
const ProjectArchiveModal = React.lazy(() =>
  import('../components/ProjectArchiveModal').then(({ ProjectArchiveModal }) => ({ default: ProjectArchiveModal })),
);
const ArchivedProjectsModal = React.lazy(() =>
  import('../components/ArchivedProjectsModal').then(({ ArchivedProjectsModal }) => ({ default: ArchivedProjectsModal })),
);
const ProjectFilesPanel = React.lazy(() =>
  import('../components/ProjectFilesPanel').then(({ ProjectFilesPanel }) => ({ default: ProjectFilesPanel })),
);
const RiskAlertsModal = React.lazy(() =>
  import('../components/RiskAlertsModal').then(({ RiskAlertsModal }) => ({ default: RiskAlertsModal })),
);
const SyncMonitorModal = React.lazy(() =>
  import('../components/SyncMonitorModal').then(({ SyncMonitorModal }) => ({ default: SyncMonitorModal })),
);
const UserProfileModal = React.lazy(() =>
  import('../components/UserProfileModal').then(({ UserProfileModal }) => ({ default: UserProfileModal })),
);
const ThemeModal = React.lazy(() =>
  import('../components/ThemeModal').then(({ ThemeModal }) => ({ default: ThemeModal })),
);
const ShortcutModal = React.lazy(() =>
  import('../components/ShortcutModal').then(({ ShortcutModal }) => ({ default: ShortcutModal })),
);
const AppContextMenu = React.lazy(() =>
  import('../components/AppContextMenu').then(({ AppContextMenu }) => ({ default: AppContextMenu })),
);

export interface AppModalsProps {
  currentUser: User;
  setCurrentUser: React.Dispatch<React.SetStateAction<User>>;
  users: User[];
  workspaceLanUsers: User[];
  projects: Project[];
  tasks: Task[];
  visibleTasks: Task[];
  allStates: WorkItemState[];
  editingTaskStates: WorkItemState[];
  selectedProjectId: string | null;
  setSelectedProjectId: (id: string | null) => void;
  setProjectStates: (states: WorkItemState[]) => void;
  setCurrentView: (view: any) => void;
  workspace: Workspace | null;
  setWorkspace: (ws: Workspace) => void;
  workspaceMembers: any[];
  localDirectory: LocalDirectory;
  setLocalDirectory: (dir: LocalDirectory) => void;
  syncVersion: number;
  tagSuggestions: TaskTagUsage[];
  enabledFeatures: { chat: boolean; ai: boolean };
  canWriteTask: (task: Task, userId: string, projects: Project[]) => boolean;
  refreshAllData: () => Promise<void>;
  taskDeleteConfirmation: React.ReactNode;

  isCommandPaletteOpen: boolean;
  onCloseCommandPalette: () => void;
  commandItems: CommandItem[];

  isLanChatOpen: boolean;
  onCloseLanChat: () => void;
  lanChatTarget: User | null;
  lanChatConversation?: ChatConversationRef;
  unreadSummaries: ChatUnreadSummary[];
  onConversationRead: (key?: string, ids?: string[]) => void;
  onActiveLanChatChange: (target: any, conversation: ChatConversationRef) => void;

  isQuickAddOpen: boolean;
  onCloseQuickAdd: () => void;

  isTaskModalOpen: boolean;
  setIsTaskModalOpen: (open: boolean) => void;
  onCloseTaskModal: () => void;
  taskToEdit: Task | null;
  setTaskToEdit: (task: Task | null) => void;
  setTaskModalInitialTitle: (title: string) => void;
  onSaveTask: (data: any) => Promise<void>;
  onDeleteTask: (id: string) => void | boolean | Promise<void | boolean>;
  onDuplicateTask: (task: Task) => Promise<void>;
  initialTaskStartDate?: string;
  initialTaskDate?: string;
  initialTaskStateId?: string;
  initialTaskProjectId?: string;
  taskModalInitialTitle: string;
  taskModalInitialDescription: string;
  taskModalInitialAttachments?: TaskAttachment[];

  isWorkspaceModalOpen: boolean;
  onCloseWorkspaceModal: () => void;

  activityTask: Task | null;
  setActivityTask: (task: Task | null) => void;

  linkedTaskId: string | null;
  setLinkedTaskId: (id: string | null) => void;

  isProjectCreateModalOpen: boolean;
  onCloseProjectCreateModal: () => void;

  projectToManage: Project | null;
  isProjectSettingsModalOpen: boolean;
  projectSettingsTab: 'general' | 'members';
  onCloseProjectSettingsModal: () => void;

  isProjectModalOpen: boolean;
  onCloseProjectModal: () => void;
  projectToEdit: Project | null;
  projectAction: 'manage' | 'transfer' | 'delete';

  isArchiveModalOpen: boolean;
  onCloseArchiveModal: () => void;
  projectToArchive: Project | null;
  onConfirmArchiveProject: (proj: Project) => Promise<void>;

  isArchivedProjectsModalOpen: boolean;
  onCloseArchivedProjectsModal: () => void;
  onRestoreProject: (proj: Project) => Promise<void>;
  onDeleteArchivedProject: (proj: Project) => Promise<void>;

  filesProject: Project | null;
  setFilesProject: (proj: Project | null) => void;

  isLLMConfigOpen: boolean;
  onCloseLLMConfig: () => void;

  isRiskScannerOpen: boolean;
  onCloseRiskScanner: () => void;

  isSyncMonitorOpen: boolean;
  onCloseSyncMonitor: () => void;

  isProfileModalOpen: boolean;
  onCloseProfileModal: () => void;

  isThemeModalOpen: boolean;
  onCloseThemeModal: () => void;

  isShortcutModalOpen: boolean;
  onCloseShortcutModal: () => void;
  shortcuts: ShortcutItem[];
  onSaveShortcuts: (items: ShortcutItem[]) => Promise<void>;

  contextMenuPosition: { x: number; y: number } | null;
  contextMenuItems: AppContextMenuItem[];
  closeContextMenu: () => void;
}

export const AppModals: React.FC<AppModalsProps> = (props) => {
  const {
    currentUser, setCurrentUser, workspaceLanUsers, projects, tasks, visibleTasks,
    allStates, editingTaskStates, selectedProjectId, setSelectedProjectId, setProjectStates, setCurrentView,
    workspace, setWorkspace, workspaceMembers, localDirectory, setLocalDirectory, syncVersion, tagSuggestions,
    enabledFeatures, canWriteTask, refreshAllData, taskDeleteConfirmation,
  } = props;

  const modalStates = allStates.length ? allStates : editingTaskStates;

  return (
    <>
      {taskDeleteConfirmation}

      {props.isCommandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            isOpen={true}
            onClose={props.onCloseCommandPalette}
            commands={props.commandItems}
          />
        </Suspense>
      )}

      {enabledFeatures.chat && props.isLanChatOpen && (
        <LanChatModal
          isOpen={true}
          onClose={props.onCloseLanChat}
          currentUser={currentUser}
          users={workspaceLanUsers}
          projects={projects}
          localDirectory={localDirectory}
          workspace={workspace}
          workspaceMembers={workspaceMembers}
          targetUser={props.lanChatTarget}
          initialConversation={props.lanChatConversation}
          unreadSummaries={props.unreadSummaries}
          onConversationRead={props.onConversationRead}
          onActiveConversationChange={props.onActiveLanChatChange}
          onCreateTaskFromMessage={(content) => {
            props.setTaskToEdit(null);
            props.setTaskModalInitialTitle(content);
            props.setIsTaskModalOpen(true);
          }}
        />
      )}

      {props.isQuickAddOpen && (
        <Suspense fallback={null}>
          <QuickAddModal
            isOpen={true}
            onClose={props.onCloseQuickAdd}
            projects={projects}
            users={workspaceLanUsers}
            currentUser={currentUser}
            onTaskCreated={refreshAllData}
          />
        </Suspense>
      )}

      {props.isTaskModalOpen && (
        <Suspense fallback={null}>
          <TaskModal
            isOpen={true}
            onClose={props.onCloseTaskModal}
            taskToEdit={props.taskToEdit}
            projects={projects}
            users={workspaceLanUsers}
            tasks={tasks}
            states={modalStates}
            visibleTasks={visibleTasks}
            currentUser={currentUser}
            onSaveTask={props.onSaveTask}
            onDeleteTask={props.onDeleteTask}
            onDuplicateTask={props.onDuplicateTask}
            onOpenTaskActivity={(task) => props.setActivityTask(task)}
            onNavigateTask={(task) => props.setTaskToEdit(task)}
            initialStartDate={props.initialTaskStartDate}
            initialDate={props.initialTaskDate}
            initialStatus={
              props.initialTaskStateId
                ? GROUP_TO_LEGACY_STATUS[
                    modalStates.find((item) => item.id === props.initialTaskStateId)?.group ?? 'unstarted'
                  ]
                : undefined
            }
            initialProjectId={props.initialTaskProjectId}
            initialTitle={props.taskModalInitialTitle}
            initialDescription={props.taskModalInitialDescription}
            initialAttachments={props.taskModalInitialAttachments}
            tagSuggestions={tagSuggestions}
            canEditTask={(task) => canWriteTask(task, currentUser.id, projects)}
          />
        </Suspense>
      )}

      {props.isWorkspaceModalOpen && (
        <Suspense fallback={null}>
          <WorkspaceModal
            isOpen={true}
            onClose={props.onCloseWorkspaceModal}
            workspace={workspace}
            users={workspaceLanUsers}
            currentUser={currentUser}
            onWorkspaceUpdated={setWorkspace}
            localDirectory={localDirectory}
            onLocalDirectoryChange={setLocalDirectory}
          />
        </Suspense>
      )}

      {props.activityTask && (
        <Suspense fallback={null}>
          <TaskActivityModal
            task={props.activityTask}
            currentUser={currentUser}
            users={workspaceLanUsers}
            onClose={() => props.setActivityTask(null)}
          />
        </Suspense>
      )}

      {props.linkedTaskId && (
        <Suspense fallback={null}>
          <TaskInfoModal
            currentUserId={currentUser.id}
            task={tasks.find((task) => task.id === props.linkedTaskId) || null}
            tasks={tasks}
            projects={projects}
            users={workspaceLanUsers}
            canEdit={Boolean(
              tasks.find((task) => task.id === props.linkedTaskId && canWriteTask(task, currentUser.id, projects)),
            )}
            onClose={() => {
              props.setLinkedTaskId(null);
              if (window.location.hash.startsWith('#task/')) {
                window.history.replaceState(null, '', window.location.pathname + window.location.search);
              }
            }}
            onOpen={(task) => props.setLinkedTaskId(task.id)}
            onEdit={(task) => {
              props.setLinkedTaskId(null);
              props.setTaskToEdit(task);
              props.setIsTaskModalOpen(true);
            }}
          />
        </Suspense>
      )}

      {props.isProjectCreateModalOpen && (
        <Suspense fallback={null}>
          <ProjectCreateModal
            isOpen={true}
            onClose={props.onCloseProjectCreateModal}
            users={workspaceLanUsers}
            currentUser={currentUser}
            onProjectCreated={async (newProj) => {
              await refreshAllData();
              setSelectedProjectId(newProj.id);
              setCurrentView('project');
            }}
          />
        </Suspense>
      )}

      {props.projectToManage && props.isProjectSettingsModalOpen && (
        <Suspense fallback={null}>
          <ProjectSettingsModal
            isOpen={true}
            initialTab={props.projectSettingsTab}
            onClose={props.onCloseProjectSettingsModal}
            project={props.projectToManage}
            users={workspaceLanUsers}
            currentUser={currentUser}
            localDirectory={localDirectory}
            onProjectSaved={refreshAllData}
            onStatesChanged={(next) => {
              if (selectedProjectId && props.projectToManage?.id === selectedProjectId) setProjectStates(next);
            }}
            onProjectDeleted={async (projectId) => {
              if (selectedProjectId === projectId) {
                setSelectedProjectId(null);
                setCurrentView('inbox');
              }
              await refreshAllData();
            }}
          />
        </Suspense>
      )}

      {props.isProjectModalOpen && (
        <Suspense fallback={null}>
          <ProjectModal
            isOpen={true}
            onClose={props.onCloseProjectModal}
            projectToEdit={props.projectToEdit}
            initialAction={props.projectAction}
            users={workspaceLanUsers}
            currentUser={currentUser}
            localDirectory={localDirectory}
            onProjectSaved={refreshAllData}
            onStatesChanged={(next) => {
              if (selectedProjectId && props.projectToEdit?.id === selectedProjectId) setProjectStates(next);
            }}
            onProjectDeleted={async (projectId) => {
              if (selectedProjectId === projectId) {
                setSelectedProjectId(null);
                setCurrentView('inbox');
              }
              await refreshAllData();
            }}
          />
        </Suspense>
      )}

      {props.isArchiveModalOpen && (
        <Suspense fallback={null}>
          <ProjectArchiveModal
            isOpen={true}
            onClose={props.onCloseArchiveModal}
            project={props.projectToArchive}
            onConfirm={props.onConfirmArchiveProject}
          />
        </Suspense>
      )}

      {props.isArchivedProjectsModalOpen && (
        <Suspense fallback={null}>
          <ArchivedProjectsModal
            isOpen={true}
            onClose={props.onCloseArchivedProjectsModal}
            archivedProjects={projects.filter((p) => Boolean(p.isArchived))}
            currentUser={currentUser}
            onRestoreProject={props.onRestoreProject}
            onDeleteProject={props.onDeleteArchivedProject}
            onSelectProject={(proj) => {
              setSelectedProjectId(proj.id);
              setCurrentView('project');
            }}
          />
        </Suspense>
      )}

      {props.filesProject && (
        <Suspense fallback={null}>
          <ProjectFilesPanel
            project={props.filesProject}
            users={workspaceLanUsers}
            currentUser={currentUser}
            onClose={() => props.setFilesProject(null)}
          />
        </Suspense>
      )}

      {enabledFeatures.ai && props.isLLMConfigOpen && (
        <LLMConfigModal isOpen={true} onClose={props.onCloseLLMConfig} />
      )}

      {props.isRiskScannerOpen && (
        <Suspense fallback={null}>
          <RiskAlertsModal isOpen={true} onClose={props.onCloseRiskScanner} tasks={props.tasks} currentUserId={props.currentUser.id} />
        </Suspense>
      )}

      {props.isSyncMonitorOpen && (
        <Suspense fallback={null}>
          <SyncMonitorModal isOpen={true} onClose={props.onCloseSyncMonitor} syncVersion={syncVersion} />
        </Suspense>
      )}

      {props.isProfileModalOpen && (
        <Suspense fallback={null}>
          <UserProfileModal
            isOpen={true}
            onClose={props.onCloseProfileModal}
            currentUser={currentUser}
            onUserUpdated={(updatedUser) => {
              setCurrentUser(updatedUser);
              void refreshAllData();
            }}
          />
        </Suspense>
      )}

      {props.isThemeModalOpen && (
        <Suspense fallback={null}>
          <ThemeModal isOpen={true} onClose={props.onCloseThemeModal} />
        </Suspense>
      )}

      {props.isShortcutModalOpen && (
        <Suspense fallback={null}>
          <ShortcutModal
            isOpen={true}
            onClose={props.onCloseShortcutModal}
            shortcuts={props.shortcuts}
            onSaveShortcuts={props.onSaveShortcuts}
          />
        </Suspense>
      )}

      {props.contextMenuPosition && (
        <Suspense fallback={null}>
          <AppContextMenu
            x={props.contextMenuPosition.x}
            y={props.contextMenuPosition.y}
            items={props.contextMenuItems}
            onClose={props.closeContextMenu}
          />
        </Suspense>
      )}
    </>
  );
};
