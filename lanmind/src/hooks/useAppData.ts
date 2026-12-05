/**
 * useAppData.ts — Manages workspace/task/project/user polling, Tauri sync listeners, and derived user sets.
 *
 * CALLING SPEC:
 *   const data = useAppData(initialUser, selectedProjectId);
 *   Provides tasks, projects, users, workspaceLanUsers, states, workspace, syncVersion,
 *   riskCount, assignmentNotifications, and refreshAllData().
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { isTauri } from '@tauri-apps/api/core';
import type {
  LocalDirectory,
  Project,
  Task,
  TaskAssignmentNotification,
  User,
  WorkItemState,
  Workspace,
  WorkspaceMember,
} from '../types';
import { ApiService, type NetworkStatus, TASKS_CHANGED_EVENT } from '../services/api';
import { coalesceRefresh, visiblePolling } from '../utils/refresh';
import { getWorkspaceContext } from '../utils/workspaceContext';

function sameSerialized<T>(previous: T, next: T): boolean {
  if (Object.is(previous, next)) return true;
  if (Array.isArray(previous) && Array.isArray(next) && previous.length !== next.length) return false;
  try {
    return JSON.stringify(previous) === JSON.stringify(next);
  } catch {
    return false;
  }
}

export function useAppData(initialUser: User, selectedProjectId: string | null) {
  const [users, setUsers] = useState<User[]>([]);
  const [localDirectory, setLocalDirectory] = useState<LocalDirectory>({ units: [], members: [] });
  const [networkStatus, setNetworkStatus] = useState<NetworkStatus | null>(null);
  const [currentUser, setCurrentUser] = useState<User>(initialUser);
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const tasksRef = useRef<Task[]>([]);
  tasksRef.current = tasks;

  const [allStates, setAllStates] = useState<WorkItemState[]>([]);
  const [personalStates, setPersonalStates] = useState<WorkItemState[]>([]);
  const [projectStates, setProjectStates] = useState<WorkItemState[]>([]);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [workspaceMembers, setWorkspaceMembers] = useState<WorkspaceMember[]>([]);
  const [syncVersion, setSyncVersion] = useState<number>(1);
  const [riskCount, setRiskCount] = useState<number>(0);
  const [assignmentNotifications, setAssignmentNotifications] = useState<TaskAssignmentNotification[]>([]);
  const refreshRequestId = useRef(0);

  const scope = getWorkspaceContext();
  const activeNetwork = networkStatus?.workspaceId === workspace?.id && networkStatus?.workspaceRevision === scope?.revision
    ? networkStatus : null;
  const workspaceLanUsers = useMemo(() => {
    const memberIds = new Set(workspaceMembers
      .filter(member => member.status === 'member' && member.workspaceId === workspace?.id)
      .map(member => member.userId));
    const merged = new Map<string, User>(
      users.filter(user => memberIds.has(user.id))
        .map(user => [user.id, { ...user, isOnline: user.id === currentUser.id }] as const),
    );
    for (const peer of activeNetwork?.peers ?? []) {
      if (peer.workspaceId !== workspace?.id || !memberIds.has(peer.userId) || peer.userId === currentUser.id) continue;
      const existing = merged.get(peer.userId);
      merged.set(peer.userId, {
        id: peer.userId,
        username: existing?.username || peer.displayName,
        deviceId: existing?.deviceId || peer.deviceId,
        nickname: existing?.nickname || peer.displayName,
        role: existing?.role || 'user',
        ip: peer.address,
        isOnline: true,
        lastActive: peer.lastSeen,
        avatar: existing?.avatar,
      });
    }
    return Array.from(merged.values());
  }, [activeNetwork, currentUser.id, users, workspace?.id, workspaceMembers]);

  const archivedProjectIds = useMemo(
    () => new Set(projects.filter((p) => p.isArchived).map((p) => p.id)),
    [projects],
  );

  const { refreshAllData, refreshIfChanged } = useMemo(() => {
    let revision: string | undefined;
    let forceRefresh = false;
    const refresh = coalesceRefresh(async () => {
      const requestId = ++refreshRequestId.current;
      if (forceRefresh) revision = undefined;
      forceRefresh = false;
      try {
        const overview = await ApiService.getWorkspaceOverview(revision);
        if (requestId !== refreshRequestId.current || !overview) return;

        revision = overview.revision;
        setUsers((prev) => (sameSerialized(prev, overview.users) ? prev : overview.users));
        setLocalDirectory((prev) => (sameSerialized(prev, overview.localDirectory) ? prev : overview.localDirectory));
        setProjects((prev) => (sameSerialized(prev, overview.projects) ? prev : overview.projects));
        setTasks((prev) => (sameSerialized(prev, overview.tasks) ? prev : overview.tasks));
        setSyncVersion(overview.latestVersion);
        setRiskCount(overview.riskCount);
        setAssignmentNotifications((prev) => (sameSerialized(prev, overview.assignmentNotifications) ? prev : overview.assignmentNotifications));
        setAllStates((prev) => (sameSerialized(prev, overview.states) ? prev : overview.states));
        const nextPersonal = overview.states.filter((s) => !s.projectId);
        setPersonalStates((prev) => (sameSerialized(prev, nextPersonal) ? prev : nextPersonal));
        setWorkspace((prev) => (sameSerialized(prev, overview.workspace) ? prev : overview.workspace));
        setWorkspaceMembers((prev) => (sameSerialized(prev, overview.workspaceMembers) ? prev : overview.workspaceMembers));

        const me = overview.users.find((u) => u.id === currentUser.id);
        if (me) setCurrentUser((prev) => (sameSerialized(prev, me) ? prev : me));
      } catch (error) {
        if (requestId === refreshRequestId.current) {
          console.error('Error fetching data', error);
        }
      }
    });

    return {
      refreshAllData: () => {
        forceRefresh = true;
        return refresh();
      },
      refreshIfChanged: refresh,
    };
  }, [currentUser.id]);

  // Sync events
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    const subscriptions: Array<() => void> = [];
    const keepSubscription = (dispose: () => void) => {
      if (disposed) dispose();
      else subscriptions.push(dispose);
    };

    void listen('sync://operation', () => void refreshAllData()).then(keepSubscription);
    void listen(TASKS_CHANGED_EVENT, () => void refreshAllData()).then(keepSubscription);
    void listen<{ action: string }>('workspace://changed', (event) => {
      if (event.payload.action !== 'added') void refreshAllData();
    }).then(keepSubscription);

    return () => {
      disposed = true;
      subscriptions.forEach((dispose) => dispose());
    };
  }, [refreshAllData]);

  // LAN peer presence polling + event
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;

    const updateNetworkStatus = (status: NetworkStatus) => {
      const scope = getWorkspaceContext();
      if (disposed || !scope || status.workspaceId !== scope.workspaceId || status.workspaceRevision !== scope.revision) return;
      setNetworkStatus(previous => {
        const next = previous?.workspaceRevision === status.workspaceRevision && previous.initialSync === 'complete'
          ? { ...status, initialSync: 'complete' as const }
          : status;
        return sameSerialized(previous, next) ? previous : next;
      });
    };
    const refreshNetworkPeers = async () => {
      try {
        const status = await ApiService.getNetworkStatus();
        if (status) updateNetworkStatus(status);
      } catch (error) {
        console.error('Failed to load LAN presence', error);
      }
    };

    void refreshNetworkPeers();
    const stopPolling = visiblePolling(refreshNetworkPeers, 3000);
    listen<NetworkStatus>('presence://changed', (event) => updateNetworkStatus(event.payload)).then((dispose) => {
      if (disposed) dispose();
      else unlisten = dispose;
    });

    return () => {
      disposed = true;
      stopPolling();
      unlisten?.();
    };
  }, []);

  // Periodic data refresh
  useEffect(() => {
    void refreshAllData();
    return visiblePolling(refreshIfChanged, 5000);
  }, [refreshAllData, refreshIfChanged]);

  // Project-scoped custom work-item states
  useEffect(() => {
    if (!selectedProjectId) {
      setProjectStates([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const list = await ApiService.getStates(selectedProjectId, currentUser.id);
        if (!cancelled) setProjectStates(list);
      } catch (error) {
        if (!cancelled) {
          console.error('Error fetching work item states', error);
          setProjectStates([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedProjectId, currentUser.id, syncVersion]);

  const setTasksStable = useCallback((updater: React.SetStateAction<Task[]>) => {
    setTasks(updater);
  }, []);

  return {
    users,
    localDirectory,
    setLocalDirectory,
    currentUser,
    setCurrentUser,
    projects,
    setProjects,
    tasks,
    setTasks: setTasksStable,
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
    initialSync: activeNetwork?.initialSync,
    archivedProjectIds,
    refreshAllData,
  };
}
