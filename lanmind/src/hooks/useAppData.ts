/**
 * useAppData.ts — Manages workspace/task/project/user polling, Tauri sync listeners, and derived user sets.
 *
 * CALLING SPEC:
 *   const data = useAppData(initialUser, selectedProjectId);
 *   Provides tasks, projects, users, lanUsers, workspaceLanUsers, states, workspace, syncVersion,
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
import { ApiService, type NetworkPeer, type NetworkStatus, TASKS_CHANGED_EVENT } from '../services/api';
import { coalesceRefresh, visiblePolling } from '../utils/refresh';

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
  const [networkPeers, setNetworkPeers] = useState<NetworkPeer[]>([]);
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

  const lanUsers = useMemo(() => {
    const merged = new Map<string, User>(
      users.map((user) => [user.id, { ...user, isOnline: user.id === currentUser.id }] as const),
    );
    for (const peer of networkPeers) {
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
  }, [currentUser.id, networkPeers, users]);

  const workspaceUserIds = useMemo(
    () => new Set(workspaceMembers.map((m) => m.userId)),
    [workspaceMembers],
  );

  const workspaceLanUsers = useMemo(() => {
    if (workspaceMembers.length === 0) return [];
    return lanUsers.filter((u) => u.id === currentUser.id || workspaceUserIds.has(u.id));
  }, [lanUsers, workspaceMembers, workspaceUserIds, currentUser.id]);

  const archivedProjectIds = useMemo(
    () => new Set(projects.filter((p) => p.isArchived).map((p) => p.id)),
    [projects],
  );

  const refreshAllData = useMemo(
    () =>
      coalesceRefresh(async () => {
        const requestId = ++refreshRequestId.current;
        try {
          const [
            uList,
            pList,
            tList,
            syncData,
            risks,
            assignmentNotices,
            directory,
            states,
            currentWorkspace,
            wsMembers,
          ] = await Promise.all([
            ApiService.getUsers(),
            ApiService.getProjects(currentUser.id),
            ApiService.getTasks(currentUser.id),
            ApiService.getSyncLogsPage({ pageSize: 1 }),
            ApiService.getRiskWarnings(currentUser.id),
            ApiService.getTaskAssignmentNotifications(currentUser.id),
            ApiService.getLocalDirectory(),
            ApiService.getStates(null, currentUser.id),
            ApiService.getWorkspace(),
            ApiService.getWorkspaceMembers(currentUser.id).catch(() => []),
          ]);

          if (requestId !== refreshRequestId.current) return;
          setUsers((prev) => (sameSerialized(prev, uList) ? prev : uList));
          setLocalDirectory((prev) => (sameSerialized(prev, directory) ? prev : directory));
          setProjects((prev) => (sameSerialized(prev, pList) ? prev : pList));
          setTasks((prev) => (sameSerialized(prev, tList) ? prev : tList));
          setSyncVersion((prev) => (prev === syncData.latestVersion ? prev : syncData.latestVersion));
          setRiskCount((prev) => (prev === risks.length ? prev : risks.length));
          setAssignmentNotifications((prev) => (sameSerialized(prev, assignmentNotices) ? prev : assignmentNotices));
          setAllStates((prev) => (sameSerialized(prev, states) ? prev : states));
          const nextPersonal = states.filter((s) => !s.projectId);
          setPersonalStates((prev) => (sameSerialized(prev, nextPersonal) ? prev : nextPersonal));
          setWorkspace((prev) => (sameSerialized(prev, currentWorkspace) ? prev : currentWorkspace));
          setWorkspaceMembers((prev) => (sameSerialized(prev, wsMembers) ? prev : wsMembers));

          const me = uList.find((u) => u.id === currentUser.id);
          if (me) setCurrentUser((prev) => (sameSerialized(prev, me) ? prev : me));
        } catch (e) {
          if (requestId === refreshRequestId.current) {
            console.error('Error fetching data', e);
          }
        }
      }),
    [currentUser.id],
  );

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

    const refreshNetworkPeers = async () => {
      try {
        const status = await ApiService.getNetworkStatus();
        if (!disposed && status) {
          setNetworkPeers((prev) => (sameSerialized(prev, status.peers) ? prev : status.peers));
        }
      } catch (error) {
        console.error('Failed to load LAN presence', error);
      }
    };

    void refreshNetworkPeers();
    const stopPolling = visiblePolling(refreshNetworkPeers, 3000);
    listen<NetworkStatus>('presence://changed', (event) => {
      if (!disposed) {
        setNetworkPeers((prev) => (sameSerialized(prev, event.payload.peers) ? prev : event.payload.peers));
      }
    }).then((dispose) => {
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
    return visiblePolling(refreshAllData, 5000);
  }, [refreshAllData]);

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
    lanUsers,
    workspaceLanUsers,
    archivedProjectIds,
    refreshAllData,
  };
}
