import { scopedStorageKey, getWorkspaceContext } from './utils/workspaceContext';
import { currentLocale } from './i18n/core';
import { featureEnabled, useFeatures } from './modules/state';
import { featureForView } from './modules/registry';
import { tr, useLocale } from './i18n';
import React, { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { AppUpdates } from './components/AppUpdates';
import { RefreshCw } from 'lucide-react';
import type {
  User,
  Project,
  Task,
  TaskAttachment,
  ChatUnreadSummary,
  ChatConversationRef,
} from './types';
import { ApiService } from './services/api';
import { Header } from './components/Header';
import { Sidebar, MainView } from './components/Sidebar';
import { taskIdFromLink } from './utils/taskLinks';
import { getTaskTagUsage } from './utils/taskTags';
import { filterTasksByLayout, useTaskClock, useTaskLayout } from './utils/taskLayout';
import { isTaskUpcoming, splitTaskDueDate } from './utils/taskDateTime';
import { expandTaskOccurrences } from './utils/recurrence';
import type { SettingsTab } from './components/SettingsModal';
import type { AppContextMenuItem } from './components/AppContextMenu';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { AppLockGate } from './components/AppLockGate';
import { AppStartupReady, StartupLockView } from './components/AppStartupReady';
import { AppShell } from './app/AppShell';
import { AppRail, AppSection } from './app/AppRail';
import { PluginPermissionRequests } from './plugins/PluginPermissionRequests';
import { type CommandItem } from './components/command/commandTypes';
import { AppToastHost } from './components/AppToastHost';
import { clearExportNotice } from './utils/toast';
import { aiConversationIdFromLink } from './components/ai/aiLinks';
import {
  globalShortcutBindings,
  loadSavedShortcuts,
  validateShortcutConflicts,
  type ShortcutItem,
} from './app/shortcuts';
import { buildCommandItems } from './app/commandItems';
import { AppWorkspaceContent } from './app/AppWorkspaceContent';
import { SessionGate } from './app/SessionGate';
import { useAppData } from './hooks/useAppData';
import { useAppNavigation } from './hooks/useAppNavigation';
import { useAppTauriBridge } from './hooks/useAppTauriBridge';
import { canWriteTask, useTaskActions } from './hooks/useTaskActions';
import { AppModals } from './app/AppModals';

function MainApp({ initialUser }: { initialUser: User }) {
  useLocale();
  const enabledFeatures = useFeatures();
  const { currentTheme, themePreference } = useTheme();
  const [incomingVaultShare, setIncomingVaultShare] = useState<string | null>(null);
  const [taskRecycleProject, setTaskRecycleProject] = useState<string | null>(null);

  const {
    currentView,
    setCurrentView,
    taskListDateFilter,
    setTaskListDateFilter,
    selectedProjectId,
    setSelectedProjectId,
    canGoBack,
    canGoForward,
    handleGoBack,
    handleGoForward,
  } = useAppNavigation();
  const [searchQuery, setSearchQuery] = useState<string>('');

  const {
    users,
    localDirectory,
    setLocalDirectory,
    currentUser,
    setCurrentUser,
    projects,
    setProjects,
    tasks,
    setTasks,
    tasksRef,
    allStates,
    personalStates,
    projectStates,
    setProjectStates,
    workspace,
    setWorkspace,
    workspaceMembers,
    syncVersion,
    riskCount,
    assignmentNotifications,
    setAssignmentNotifications,
    workspaceLanUsers,
    initialSync,
    archivedProjectIds,
    refreshAllData,
  } = useAppData(initialUser, selectedProjectId);

  const tagSuggestions = useMemo(() => getTaskTagUsage(tasks), [tasks]);
  const { layout: projectLayout, updateLayout: updateProjectLayout } = useTaskLayout(currentUser.id, selectedProjectId);
  const { now: taskNow, today: taskToday } = useTaskClock(tasks);
  const selectedProject = useMemo(
    () => projects.find((project) => project.id === selectedProjectId),
    [projects, selectedProjectId],
  );
  const activeView = selectedProjectId ? projectLayout.view : currentView;
  const activeStates = selectedProjectId ? projectStates : [];

  useEffect(() => {
    const open = (event: Event) => {
      if (!featureEnabled('vault')) return;
      setSelectedProjectId(null);
      setCurrentView('vault');
      setIncomingVaultShare((event as CustomEvent<string>).detail);
    };
    window.addEventListener('vault:open-share', open);
    return () => window.removeEventListener('vault:open-share', open);
  }, []);

  // Modal & selection states
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [isWorkspaceModalOpen, setIsWorkspaceModalOpen] = useState(false);
  const linkedWikiNonceRef = useRef(0);
  const [linkedWikiId, setLinkedWikiId] = useState<{ id: string; nonce: number } | null>(null);
  const [linkedAiConversationId, setLinkedAiConversationId] = useState<string | null>(() => aiConversationIdFromLink(window.location.href));
  const [activeAiConversationId, setActiveAiConversationId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(scopedStorageKey('ai-last-active-conversation', getWorkspaceContext())) || null;
    } catch {
      return null;
    }
  });
  const [linkedTaskId, setLinkedTaskId] = useState<string | null>(() => taskIdFromLink(window.location.href));
  const [taskToEdit, setTaskToEdit] = useState<Task | null>(null);
  const [activityTask, setActivityTask] = useState<Task | null>(null);
  const [initialTaskStartDate, setInitialTaskStartDate] = useState<string | undefined>(undefined);
  const [initialTaskDate, setInitialTaskDate] = useState<string | undefined>(undefined);
  const [initialTaskStateId, setInitialTaskStateId] = useState<string | undefined>(undefined);
  const [initialTaskProjectId, setInitialTaskProjectId] = useState<string | undefined>(undefined);
  const [taskModalInitialTitle, setTaskModalInitialTitle] = useState('');
  const [taskModalInitialDescription, setTaskModalInitialDescription] = useState('');
  const [taskModalInitialAttachments, setTaskModalInitialAttachments] = useState<TaskAttachment[]>();

  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);
  const [isProjectCreateModalOpen, setIsProjectCreateModalOpen] = useState(false);
  const [isProjectSettingsModalOpen, setIsProjectSettingsModalOpen] = useState(false);
  const [projectSettingsTab, setProjectSettingsTab] = useState<'general' | 'members'>('general');
  const [projectToManage, setProjectToManage] = useState<Project | null>(null);
  const [projectToEdit, setProjectToEdit] = useState<Project | null>(null);
  const [projectAction, setProjectAction] = useState<'manage' | 'transfer' | 'delete'>('manage');
  const [filesProject, setFilesProject] = useState<Project | null>(null);
  const [isArchiveModalOpen, setIsArchiveModalOpen] = useState(false);
  const [projectToArchive, setProjectToArchive] = useState<Project | null>(null);
  const [isArchivedProjectsModalOpen, setIsArchivedProjectsModalOpen] = useState(false);

  const [isLLMConfigOpen, setIsLLMConfigOpen] = useState(false);
  const [isRiskScannerOpen, setIsRiskScannerOpen] = useState(false);
  const [isSyncMonitorOpen, setIsSyncMonitorOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isThemeModalOpen, setIsThemeModalOpen] = useState(false);
  const [isShortcutModalOpen, setIsShortcutModalOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [contextMenuPosition, setContextMenuPosition] = useState<{ x: number; y: number } | null>(null);

  // LAN Chat state
  const [isLanChatOpen, setIsLanChatOpen] = useState(false);
  const [lanChatTarget, setLanChatTarget] = useState<User | null>(null);
  const [lanChatConversation, setLanChatConversation] = useState<ChatConversationRef | undefined>(() => {
    try {
      const saved = localStorage.getItem(scopedStorageKey('lan-chat-active-conv', getWorkspaceContext()));
      if (saved) return JSON.parse(saved);
    } catch { }
    return undefined;
  });
  const [unreadSummaries, setUnreadSummaries] = useState<ChatUnreadSummary[]>([]);
  const lanUsersRef = useRef(workspaceLanUsers);
  lanUsersRef.current = workspaceLanUsers;
  const unreadSummariesRef = useRef(unreadSummaries);
  unreadSummariesRef.current = unreadSummaries;

  const editingTaskStates = useMemo(() => {
    if (taskToEdit) {
      if (taskToEdit.projectId) {
        const scoped = allStates.filter((s) => s.projectId === taskToEdit.projectId);
        if (scoped.length) return scoped;
      }
      return personalStates;
    }
    const targetPid = initialTaskProjectId || selectedProjectId;
    if (targetPid) {
      const scoped = allStates.filter((s) => s.projectId === targetPid);
      if (scoped.length) return scoped;
      if (projectStates.length && selectedProjectId === targetPid) return projectStates;
    }
    return personalStates;
  }, [selectedProjectId, projectStates, taskToEdit, initialTaskProjectId, allStates, personalStates]);

  const handleConfirmArchiveProject = async (proj: Project) => {
    const archivedAt = new Date().toISOString();
    await ApiService.updateProject(proj.id, { isArchived: true, archivedAt }, currentUser.id);
    setProjects((prev) =>
      prev.map((p) => (p.id === proj.id ? { ...p, isArchived: true, archivedAt } : p)),
    );
    if (selectedProjectId === proj.id) {
      setSelectedProjectId(null);
      setCurrentView('inbox');
    }
  };

  const handleRestoreProject = async (proj: Project) => {
    await ApiService.updateProject(proj.id, { isArchived: false, archivedAt: null }, currentUser.id);
    setProjects((prev) =>
      prev.map((p) => (p.id === proj.id ? { ...p, isArchived: false, archivedAt: null } : p)),
    );
  };

  const refreshUnreadSummaries = useCallback(async () => {
    if (!isTauri() || !featureEnabled('chat')) {
      setUnreadSummaries((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    try {
      const summaries = await ApiService.getChatUnreadSummaries(currentUser.id);
      if (featureEnabled('chat')) setUnreadSummaries(summaries);
    } catch (error) {
      console.warn('Failed to refresh chat unread summaries', error);
    }
  }, [currentUser.id]);

  useEffect(() => {
    const owner = featureForView(currentView);
    if (owner && !enabledFeatures[owner]) {
      setCurrentView('inbox');
      setSelectedProjectId(null);
    }
    if (!enabledFeatures.chat) {
      setIsLanChatOpen(false);
      setUnreadSummaries([]);
    } else {
      void refreshUnreadSummaries();
    }
    if (!enabledFeatures.ai) setIsLLMConfigOpen(false);
  }, [enabledFeatures, currentView, refreshUnreadSummaries]);

  const unreadMessageTotal = unreadSummaries.reduce((total, summary) => total + summary.count, 0);

  const markConversationMessagesRead = useCallback((conversationKey?: string, messageIds: string[] = []) => {
    if (!conversationKey || !messageIds.length) return;
    setUnreadSummaries((previous) =>
      previous
        .map((summary) =>
          summary.key === conversationKey
            ? { ...summary, count: Math.max(0, summary.count - messageIds.length), firstUnreadMessageId: undefined }
            : summary,
        )
        .filter((summary) => summary.count > 0),
    );
  }, []);

  const handleActiveLanChatChange = useCallback((target: any, conversation: ChatConversationRef) => {
    setLanChatConversation((prev) => {
      if (!prev) return conversation;
      if (prev.kind === 'broadcast' && conversation.kind === 'broadcast') return prev;
      if (prev.kind !== 'broadcast' && conversation.kind !== 'broadcast' && prev.kind === conversation.kind && prev.targetId === conversation.targetId) {
        return prev;
      }
      return conversation;
    });
    if (target.type === 'user') {
      setLanChatTarget((prev) => (prev?.id === target.user.id ? prev : target.user));
    } else {
      setLanChatTarget((prev) => (prev === null ? prev : null));
    }
    try {
      localStorage.setItem(
        scopedStorageKey('lan-chat-active-conv', getWorkspaceContext()),
        JSON.stringify(conversation),
      );
    } catch { }
  }, []);

  const handleActiveAiConversationChange = useCallback((id: string | null) => {
    setActiveAiConversationId((prev) => (prev === id ? prev : id));
    setLinkedAiConversationId((prev) => (prev && id !== prev ? null : prev));
  }, []);

  useEffect(() => {
    if (lanChatConversation?.kind === 'user' && !lanChatTarget && workspaceLanUsers.length > 0) {
      const matched = workspaceLanUsers.find((u) => u.id === lanChatConversation.targetId);
      if (matched) {
        setLanChatTarget((prev) => (prev?.id === matched.id ? prev : matched));
      }
    }
  }, [lanChatConversation, lanChatTarget, workspaceLanUsers]);

  const handleOpenLanChat = useCallback((targetUser?: User, conversation?: ChatConversationRef) => {
    if (!featureEnabled('chat')) return;
    setLanChatTarget(targetUser || null);
    setLanChatConversation(conversation || (targetUser ? { kind: 'user', targetId: targetUser.id } : { kind: 'broadcast' }));
    setSelectedProjectId(null);
    setCurrentView('chat');
  }, []);

  const [settingsDefaultTab, setSettingsDefaultTab] = useState<SettingsTab>(() =>
    window.location.hash.includes('llm') ? 'llm' : 'basic',
  );

  const handleOpenSettingsModal = useCallback((tab: SettingsTab = 'basic') => {
    setSettingsDefaultTab(tab);
    setSelectedProjectId(null);
    setCurrentView('settings');
  }, []);

  const closeContextMenu = useCallback(() => setContextMenuPosition(null), []);
  const locale = currentLocale();
  const contextMenuItems = useMemo<AppContextMenuItem[]>(
    () => [{ id: 'refresh', label: tr('common:app.refresh'), icon: RefreshCw, onSelect: () => window.location.reload() }],
    [locale],
  );

  const [shortcuts, setShortcuts] = useState<ShortcutItem[]>(loadSavedShortcuts);
  const shortcutsRef = useRef<ShortcutItem[]>(shortcuts);
  shortcutsRef.current = shortcuts;

  const handleSaveShortcuts = async (newShortcuts: ShortcutItem[]) => {
    validateShortcutConflicts(newShortcuts);
    if (isTauri()) {
      await ApiService.setGlobalShortcuts(globalShortcutBindings(newShortcuts));
    }
    setShortcuts(newShortcuts);
    localStorage.setItem('p2p_studio_shortcuts', JSON.stringify(newShortcuts));
  };

  useLayoutEffect(() => {
    clearExportNotice();
  }, [currentView, selectedProjectId, activeView, activeAiConversationId, workspace?.id, currentUser.id]);

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    const root = document.getElementById('root');
    if (root) root.scrollTop = 0;
    const appShell = document.querySelector('.app-shell') as HTMLElement | null;
    if (appShell) appShell.scrollTop = 0;
  }, [currentView, selectedProjectId, activeView]);

  useAppTauriBridge({
    currentUser,
    workspaceId: workspace?.id,
    currentThemeId: currentTheme.id,
    themePreference,
    tasks,
    tasksRef,
    assignmentNotifications,
    setAssignmentNotifications,
    unreadSummaries,
    lanUsersRef,
    unreadSummariesRef,
    shortcutsRef,
    refreshUnreadSummaries,
    handleOpenLanChat,
    handleOpenSettingsModal,
    setCurrentView,
    setSelectedProjectId,
    setSearchQuery,
    setTaskListDateFilter,
    setTaskToEdit,
    setInitialTaskDate,
    setTaskModalInitialTitle,
    setInitialTaskStateId,
    setInitialTaskProjectId,
    setIsTaskModalOpen,
    setLinkedTaskId,
    setLinkedWikiId,
    linkedWikiNonceRef,
    setLinkedAiConversationId,
    setIsQuickAddOpen,
    setIsRiskScannerOpen,
    setIsCommandPaletteOpen,
  });

  const {
    handleUpdateTask,
    handleDeleteTask,
    taskDeleteConfirmation,
    handleDuplicateTask,
    handleSaveTask,
  } = useTaskActions({
    tasks,
    projects,
    currentUserId: currentUser.id,
    taskToEdit,
    setTasks,
    refreshAllData,
    setTaskRecycleProject,
    setSelectedProjectId,
    setCurrentView,
  });

  const displayTasks = useMemo(() => {
    if (selectedProjectId) {
      return tasks.filter((task) => task.projectId === selectedProjectId);
    }
    return tasks.filter((t) => {
      if (t.parentTaskId) return false;
      if (t.projectId && archivedProjectIds.has(t.projectId)) return false;
      if (currentView === 'today') {
        return splitTaskDueDate(t.dueDate).date === taskToday || t.status === 'in_progress';
      }
      if (currentView === 'upcoming') {
        return isTaskUpcoming(t.dueDate, taskToday);
      }
      return true;
    });
  }, [tasks, selectedProjectId, archivedProjectIds, currentView, taskToday]);

  const visibleTasks = useMemo(() => {
    const layout = projectLayout;
    const filtered = filterTasksByLayout(
      displayTasks,
      layout,
      searchQuery,
      taskNow,
      activeView === 'kanban' ? 'kanban' : layout.view,
    );
    if (!selectedProjectId && taskListDateFilter) {
      return filtered.filter(
        (task) =>
          splitTaskDueDate(task.dueDate).date === taskListDateFilter ||
          expandTaskOccurrences(task, taskListDateFilter, taskListDateFilter).length > 0,
      );
    }
    return filtered;
  }, [displayTasks, selectedProjectId, searchQuery, taskNow, projectLayout, taskListDateFilter, activeView]);

  const navigateTo = useCallback((view: MainView) => {
    const owner = featureForView(view);
    if (owner && !featureEnabled(owner)) return;
    setSelectedProjectId(null);
    setTaskListDateFilter(null);
    setCurrentView(view);
  }, []);

  const commandItems = useMemo<CommandItem[]>(
    () =>
      isCommandPaletteOpen ? buildCommandItems({
        enabledFeatures,
        locale,
        projects,
        tasks,
        currentUserId: currentUser?.id,
        navigateTo,
        handleOpenSettingsModal,
        setIsQuickAddOpen,
        setSelectedProjectId,
        setTaskListDateFilter,
        setCurrentView,
        setTaskToEdit,
        setIsTaskModalOpen,
      }) : [],
    [isCommandPaletteOpen, enabledFeatures, locale, projects, tasks, currentUser?.id, navigateTo, handleOpenSettingsModal],
  );

  const activeSection: AppSection =
    currentView === 'settings' ? 'settings'
      : currentView === 'wiki' ? 'wiki'
        : currentView === 'chat' ? 'chat'
          : currentView === 'vault' ? 'vault'
            : currentView === 'optical' ? 'transfer'
              : currentView === 'ai' ? 'ai'
                : 'work';

  const goToSection = (section: AppSection) => {
    setSelectedProjectId(null);
    if (section === 'work') setCurrentView('inbox');
    else if (section === 'wiki') setCurrentView('wiki');
    else if (section === 'ai') setCurrentView('ai');
    else if (section === 'chat') setCurrentView('chat');
    else if (section === 'transfer') setCurrentView('optical');
    else if (section === 'vault') setCurrentView('vault');
  };

  const appRail = (
    <AppRail
      activeSection={activeSection}
      onWork={() => goToSection('work')}
      onWiki={() => goToSection('wiki')}
      onAI={() => goToSection('ai')}
      onChat={() => goToSection('chat')}
      onTransfer={() => goToSection('transfer')}
      onVault={() => goToSection('vault')}
      onSettings={() => handleOpenSettingsModal('basic')}
      currentUser={currentUser}
      onOpenProfileModal={() => setIsProfileModalOpen(true)}
      unreadCount={unreadMessageTotal}
      riskCount={riskCount}
    />
  );

  const appTopbar = (
    <Header
      onOpenQuickAdd={() => setIsQuickAddOpen(true)}
      onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
      onOpenLLMConfig={() => handleOpenSettingsModal('llm')}
      onOpenRiskScanner={() => setIsRiskScannerOpen(true)}
      onOpenSyncMonitor={() => setIsSyncMonitorOpen(true)}
      onOpenProfileModal={() => setIsProfileModalOpen(true)}
      onOpenThemeModal={() => handleOpenSettingsModal('theme')}
      onOpenShortcutModal={() => handleOpenSettingsModal('shortcuts')}
      onOpenSettingsModal={handleOpenSettingsModal}
      onOpenOpticalTransfer={() => { setSelectedProjectId(null); setCurrentView('optical'); }}
      riskCount={riskCount}
      syncVersion={syncVersion}
      canNavigateBack={canGoBack}
      canNavigateForward={canGoForward}
      onNavigateBack={handleGoBack}
      onNavigateForward={handleGoForward}
      workspace={workspace}
      workspaceMembers={workspaceMembers}
      currentUserId={currentUser.id}
      initialSync={initialSync}
      onOpenWorkspaceSettings={() => setIsWorkspaceModalOpen(true)}
    />
  );

  const appSidebar = activeSection === 'work' ? (
    <Sidebar
      currentView={currentView}
      setCurrentView={(view) => {
        if (view === 'sync_logs') setIsSyncMonitorOpen(true);
        else { setTaskListDateFilter(null); setCurrentView(view); }
      }}
      projects={projects}
      selectedProjectId={selectedProjectId}
      setSelectedProjectId={setSelectedProjectId}
      onOpenCreateProject={() => setIsProjectCreateModalOpen(true)}
      onOpenQuickAdd={() => setIsQuickAddOpen(true)}
      onOpenThemeModal={() => handleOpenSettingsModal('theme')}
      onOpenShortcutModal={() => handleOpenSettingsModal('shortcuts')}
      onOpenProfileModal={() => setIsProfileModalOpen(true)}
      currentUser={currentUser}
      allUsers={workspaceLanUsers}
      tasks={tasks}
      unreadMessageTotal={unreadMessageTotal}
      onOpenArchivedProjects={() => setIsArchivedProjectsModalOpen(true)}
      onOpenTaskRecycle={() => { setTaskRecycleProject(null); setSelectedProjectId(null); setCurrentView('task_recycle'); }}
    />
  ) : null;

  const isTaskCanvasView =
    activeView !== 'llm_studio' &&
    activeView !== 'wiki' &&
    activeView !== 'chat' &&
    activeView !== 'optical' &&
    activeView !== 'vault' &&
    activeView !== 'ai' &&
    activeView !== 'settings' &&
    activeView !== 'task_recycle';

  return (
    <div
      className="app-root flex h-full w-full min-h-0 min-w-0 select-none flex-col overflow-hidden bg-canvas font-sans text-main"
      data-context-menu-scope="app"
      data-task-recycle={activeView === 'task_recycle' || undefined}
      onContextMenu={(event) => {
        const selection = window.getSelection()?.toString().trim();
        const target = event.target as HTMLElement | null;
        const isEditable = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;
        const isSelectable = target?.closest('.select-text') || target?.closest('[data-selectable]') || target?.tagName === 'IMG';
        if (selection || isEditable || isSelectable) return;
        event.preventDefault();
        setContextMenuPosition({ x: event.clientX, y: event.clientY });
      }}
    >
      <AppShell rail={appRail} sidebar={appSidebar} topbar={appTopbar} drawer={null}>
        <AppWorkspaceContent
          currentUser={currentUser}
          currentView={currentView}
          activeView={activeView}
          isTaskCanvasView={isTaskCanvasView}
          enabledFeatures={enabledFeatures}
          workspace={workspace}
          setWorkspace={setWorkspace}
          workspaceMembers={workspaceMembers}
          workspaceLanUsers={workspaceLanUsers}
          localDirectory={localDirectory}
          setLocalDirectory={setLocalDirectory}
          projects={projects}
          selectedProject={selectedProject}
          selectedProjectId={selectedProjectId}
          setSelectedProjectId={setSelectedProjectId}
          tasks={tasks}
          displayTasks={displayTasks}
          visibleTasks={visibleTasks}
          allStates={allStates}
          personalStates={personalStates}
          projectStates={projectStates}
          activeStates={activeStates}
          projectLayout={projectLayout}
          updateProjectLayout={updateProjectLayout}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          taskListDateFilter={taskListDateFilter}
          setTaskListDateFilter={setTaskListDateFilter}
          taskRecycleProject={taskRecycleProject}
          setTaskRecycleProject={setTaskRecycleProject}
          setCurrentView={setCurrentView}
          linkedWikiId={linkedWikiId}
          setLinkedWikiId={setLinkedWikiId}
          linkedWikiNonceRef={linkedWikiNonceRef}
          lanChatTarget={lanChatTarget}
          lanChatConversation={lanChatConversation}
          unreadSummaries={unreadSummaries}
          markConversationMessagesRead={markConversationMessagesRead}
          handleActiveLanChatChange={handleActiveLanChatChange}
          incomingVaultShare={incomingVaultShare}
          setIncomingVaultShare={setIncomingVaultShare}
          linkedAiConversationId={linkedAiConversationId}
          activeAiConversationId={activeAiConversationId}
          handleActiveAiConversationChange={handleActiveAiConversationChange}
          shortcuts={shortcuts}
          handleSaveShortcuts={handleSaveShortcuts}
          settingsDefaultTab={settingsDefaultTab}
          refreshAllData={refreshAllData}
          canWriteTask={canWriteTask}
          handleUpdateTask={handleUpdateTask}
          handleDeleteTask={handleDeleteTask}
          handleDuplicateTask={handleDuplicateTask}
          handleRestoreProject={handleRestoreProject}
          setTaskToEdit={setTaskToEdit}
          setInitialTaskStartDate={setInitialTaskStartDate}
          setInitialTaskDate={setInitialTaskDate}
          setInitialTaskStateId={setInitialTaskStateId}
          setInitialTaskProjectId={setInitialTaskProjectId}
          setTaskModalInitialTitle={setTaskModalInitialTitle}
          setTaskModalInitialDescription={setTaskModalInitialDescription}
          setTaskModalInitialAttachments={setTaskModalInitialAttachments}
          setIsTaskModalOpen={setIsTaskModalOpen}
          setFilesProject={setFilesProject}
          setActivityTask={setActivityTask}
          setLinkedTaskId={setLinkedTaskId}
          setProjectToManage={setProjectToManage}
          setProjectSettingsTab={setProjectSettingsTab}
          setIsProjectSettingsModalOpen={setIsProjectSettingsModalOpen}
          setProjectToArchive={setProjectToArchive}
          setIsArchiveModalOpen={setIsArchiveModalOpen}
          setProjectToEdit={setProjectToEdit}
          setProjectAction={setProjectAction}
          setIsProjectModalOpen={setIsProjectModalOpen}
        />
      </AppShell>

      <AppToastHost />

      <AppModals
        currentUser={currentUser}
        setCurrentUser={setCurrentUser}
        users={users}
        workspaceLanUsers={workspaceLanUsers}
        projects={projects}
        tasks={tasks}
        visibleTasks={visibleTasks}
        allStates={allStates}
        editingTaskStates={editingTaskStates}
        selectedProjectId={selectedProjectId}
        setSelectedProjectId={setSelectedProjectId}
        setProjectStates={setProjectStates}
        setCurrentView={setCurrentView}
        workspace={workspace}
        setWorkspace={setWorkspace}
        workspaceMembers={workspaceMembers}
        localDirectory={localDirectory}
        setLocalDirectory={setLocalDirectory}
        syncVersion={syncVersion}
        tagSuggestions={tagSuggestions}
        enabledFeatures={enabledFeatures}
        canWriteTask={canWriteTask}
        refreshAllData={refreshAllData}
        taskDeleteConfirmation={taskDeleteConfirmation}
        isCommandPaletteOpen={isCommandPaletteOpen}
        onCloseCommandPalette={() => setIsCommandPaletteOpen(false)}
        commandItems={commandItems}
        isLanChatOpen={isLanChatOpen}
        onCloseLanChat={() => setIsLanChatOpen(false)}
        lanChatTarget={lanChatTarget}
        lanChatConversation={lanChatConversation}
        unreadSummaries={unreadSummaries}
        onConversationRead={markConversationMessagesRead}
        onActiveLanChatChange={handleActiveLanChatChange}
        isQuickAddOpen={isQuickAddOpen}
        onCloseQuickAdd={() => setIsQuickAddOpen(false)}
        isTaskModalOpen={isTaskModalOpen}
        setIsTaskModalOpen={setIsTaskModalOpen}
        onCloseTaskModal={() => {
          setIsTaskModalOpen(false);
          setTaskModalInitialTitle('');
          setTaskModalInitialDescription('');
          setTaskModalInitialAttachments(undefined);
          setInitialTaskStartDate(undefined);
          setInitialTaskDate(undefined);
        }}
        taskToEdit={taskToEdit}
        setTaskToEdit={setTaskToEdit}
        setTaskModalInitialTitle={setTaskModalInitialTitle}
        onSaveTask={handleSaveTask}
        onDeleteTask={handleDeleteTask}
        onDuplicateTask={handleDuplicateTask}
        initialTaskStartDate={initialTaskStartDate}
        initialTaskDate={initialTaskDate}
        initialTaskStateId={initialTaskStateId}
        initialTaskProjectId={initialTaskProjectId}
        taskModalInitialTitle={taskModalInitialTitle}
        taskModalInitialDescription={taskModalInitialDescription}
        taskModalInitialAttachments={taskModalInitialAttachments}
        isWorkspaceModalOpen={isWorkspaceModalOpen}
        onCloseWorkspaceModal={() => setIsWorkspaceModalOpen(false)}
        activityTask={activityTask}
        setActivityTask={setActivityTask}
        linkedTaskId={linkedTaskId}
        setLinkedTaskId={setLinkedTaskId}
        isProjectCreateModalOpen={isProjectCreateModalOpen}
        onCloseProjectCreateModal={() => setIsProjectCreateModalOpen(false)}
        projectToManage={projectToManage}
        isProjectSettingsModalOpen={isProjectSettingsModalOpen}
        projectSettingsTab={projectSettingsTab}
        onCloseProjectSettingsModal={() => setIsProjectSettingsModalOpen(false)}
        isProjectModalOpen={isProjectModalOpen}
        onCloseProjectModal={() => setIsProjectModalOpen(false)}
        projectToEdit={projectToEdit}
        projectAction={projectAction}
        isArchiveModalOpen={isArchiveModalOpen}
        onCloseArchiveModal={() => { setIsArchiveModalOpen(false); setProjectToArchive(null); }}
        projectToArchive={projectToArchive}
        onConfirmArchiveProject={handleConfirmArchiveProject}
        isArchivedProjectsModalOpen={isArchivedProjectsModalOpen}
        onCloseArchivedProjectsModal={() => setIsArchivedProjectsModalOpen(false)}
        onRestoreProject={handleRestoreProject}
        onDeleteArchivedProject={async (proj) => {
          await ApiService.deleteProject(proj.id, currentUser.id);
          setProjects((prev) => prev.filter((p) => p.id !== proj.id));
          if (selectedProjectId === proj.id) {
            setSelectedProjectId(null);
            setCurrentView('inbox');
          }
        }}
        filesProject={filesProject}
        setFilesProject={setFilesProject}
        isLLMConfigOpen={isLLMConfigOpen}
        onCloseLLMConfig={() => setIsLLMConfigOpen(false)}
        isRiskScannerOpen={isRiskScannerOpen}
        onCloseRiskScanner={() => setIsRiskScannerOpen(false)}
        isSyncMonitorOpen={isSyncMonitorOpen}
        onCloseSyncMonitor={() => setIsSyncMonitorOpen(false)}
        isProfileModalOpen={isProfileModalOpen}
        onCloseProfileModal={() => setIsProfileModalOpen(false)}
        isThemeModalOpen={isThemeModalOpen}
        onCloseThemeModal={() => setIsThemeModalOpen(false)}
        isShortcutModalOpen={isShortcutModalOpen}
        onCloseShortcutModal={() => setIsShortcutModalOpen(false)}
        shortcuts={shortcuts}
        onSaveShortcuts={handleSaveShortcuts}
        contextMenuPosition={contextMenuPosition}
        contextMenuItems={contextMenuItems}
        closeContextMenu={closeContextMenu}
      />
    </div>
  );
}

export default function App({ onStartupReady }: { onStartupReady?: () => void } = {}) {
  useLocale();
  const [lockView, setLockView] = useState<StartupLockView | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  return (
    <ThemeProvider>
      <AppStartupReady lockView={lockView} sessionReady={sessionReady} onReady={onStartupReady} />
      <AppLockGate deferUntilUnlock onReady={setLockView}>
        <PluginPermissionRequests />
        <SessionGate onReady={setSessionReady}>
          {(initialUser) => (
            <AppUpdates enabled={isTauri() && sessionReady && lockView === 'unlocked'}>
              <MainApp initialUser={initialUser} />
            </AppUpdates>
          )}
        </SessionGate>
      </AppLockGate>
    </ThemeProvider>
  );
}
