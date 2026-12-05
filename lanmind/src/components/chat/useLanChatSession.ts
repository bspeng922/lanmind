/**
 * useLanChatSession — Manages conversation targets, groups/messages state, paged history, Tauri listeners, IntersectionObserver read tracking, and auto-scroll.
 *
 * CALLING SPEC:
 *   const session = useLanChatSession({ isOpen, embedded, currentUser, users, projects, targetUser, initialConversation, unreadSummaries, onConversationRead, onActiveConversationChange, searchQuery });
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { tr } from '../../i18n';
import { ApiService } from '../../services/api';
import type {
  ChatConversationRef,
  ChatUnreadSummary,
  LanChatGroup,
  LanChatMessage,
  LanGroupAnnouncement,
  Project,
  User,
} from '../../types';
import { parseMessageEpoch } from '../../utils/chatTime';
import {
  canManageGroupAnnouncements,
  canManageGroupMembers,
  canTransferOrDeleteGroup,
} from '../../utils/groupPermissions';
import { coalesceRefresh } from '../../utils/refresh';
import { getWorkspaceContext, scopedStorageKey } from '../../utils/workspaceContext';
import {
  appendUniqueMessage,
  CHAT_PAGE_SIZE,
  conversationKeyForTarget,
  deduplicateMessages,
  STORAGE_KEY_GROUPS,
  STORAGE_KEY_MESSAGES,
  type ActiveTargetType,
} from './lanChatHelpers';

interface UseLanChatSessionOptions {
  isOpen: boolean;
  embedded: boolean;
  currentUser: User;
  users: User[];
  projects: Project[];
  initialTargetUser?: User | null;
  initialConversation?: ChatConversationRef;
  unreadSummaries: ChatUnreadSummary[];
  onConversationRead?: (conversationKey?: string, messageIds?: string[]) => void;
  onActiveConversationChange?: (target: ActiveTargetType, conversation: ChatConversationRef) => void;
  searchQuery: string;
}

const refForTarget = (target: ActiveTargetType): ChatConversationRef =>
  target.type === 'broadcast'
    ? { kind: 'broadcast' }
    : target.type === 'user'
      ? { kind: 'user', targetId: target.user.id }
      : { kind: 'group', targetId: target.group.id };

export function useLanChatSession({
  isOpen,
  embedded,
  currentUser,
  users,
  projects,
  initialTargetUser,
  initialConversation,
  unreadSummaries,
  onConversationRead,
  onActiveConversationChange,
  searchQuery,
}: UseLanChatSessionOptions) {
  const accessibleProjects = useMemo(
    () =>
      (projects || []).filter(
        (project) =>
          project &&
          (project.createdBy === currentUser.id ||
            (Array.isArray(project.admins) && project.admins.includes(currentUser.id)) ||
            (Array.isArray(project.members) && project.members.includes(currentUser.id))),
      ),
    [projects, currentUser.id],
  );

  const projectsById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const usersById = useMemo(() => new Map((users || []).map((u) => [u.id, u])), [users]);
  const unreadByKey = useMemo(() => new Map(unreadSummaries.map((s) => [s.key, s.count])), [unreadSummaries]);

  const buildDefaultGroups = useCallback((): LanChatGroup[] => {
    const baseGroups: LanChatGroup[] = [
      {
        id: 'group-1',
        name: tr('chat:lanChatModal.aiAndArchitectureTeam'),
        description: tr('chat:lanChatModal.collaborateOnModelTuningAndEmbeddedInference'),
        avatar: '🚀',
        memberIds: users.map((u) => u.id),
        adminIds: ['user-01'],
        createdBy: 'user-01',
        createdAt: '10:00',
      },
      {
        id: 'group-2',
        name: tr('chat:lanChatModal.projectDeliveryTeam'),
        description: tr('chat:lanChatModal.coordinateMilestonesAndRequirements'),
        avatar: '📊',
        memberIds: [currentUser.id, users[1]?.id || 'user-02', users[2]?.id || 'user-03'],
        adminIds: [users[2]?.id || 'user-03'],
        createdBy: users[2]?.id || 'user-03',
        createdAt: '09:30',
      },
    ];
    const projectGroups: LanChatGroup[] = accessibleProjects.map((p) => ({
      id: `group-proj-${p.id}`,
      name: tr('chat:lanChatModal.project', { value0: p.name }),
      description: p.description || tr('chat:lanChatModal.discussionAndFileSharingFor', { value0: p.name }),
      avatar: '📁',
      memberIds: Array.from(
        new Set([p.createdBy, ...(Array.isArray(p.admins) ? p.admins : []), ...(Array.isArray(p.members) ? p.members : [])]),
      ),
      adminIds: Array.isArray(p.admins) && p.admins.length > 0 ? p.admins : [p.createdBy || currentUser.id],
      createdBy: p.createdBy || currentUser.id,
      createdAt: '09:00',
      projectId: p.id,
    }));
    return [...projectGroups, ...baseGroups];
  }, [accessibleProjects, currentUser.id, users]);

  const [groups, setGroups] = useState<LanChatGroup[]>(() => {
    try {
      const saved = localStorage.getItem(scopedStorageKey(STORAGE_KEY_GROUPS));
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const normalized = parsed.map((g: LanChatGroup) => ({
            ...g,
            memberIds: Array.isArray(g.memberIds) ? g.memberIds : g.createdBy ? [g.createdBy] : [],
            adminIds: Array.isArray(g.adminIds) ? g.adminIds : [],
          }));
          const existingIds = new Set(normalized.map((g) => g.id));
          const newProjectGroups = accessibleProjects
            .filter((p) => !existingIds.has(`group-proj-${p.id}`))
            .map((p) => ({
              id: `group-proj-${p.id}`,
              name: tr('chat:lanChatModal.project', { value0: p.name }),
              description: p.description || tr('chat:lanChatModal.discussionAndFileSharingFor', { value0: p.name }),
              avatar: '📁',
              memberIds: Array.from(
                new Set([p.createdBy, ...(Array.isArray(p.admins) ? p.admins : []), ...(Array.isArray(p.members) ? p.members : [])]),
              ),
              adminIds: Array.isArray(p.admins) && p.admins.length > 0 ? p.admins : [p.createdBy || currentUser.id],
              createdBy: p.createdBy || currentUser.id,
              createdAt: '09:00',
              projectId: p.id,
            }));
          return [...newProjectGroups, ...normalized];
        }
      }
    } catch (e) {
      console.warn('Failed to parse lan_chat_groups from localStorage', e);
    }
    return buildDefaultGroups();
  });

  const [activeTarget, setActiveTarget] = useState<ActiveTargetType>(() => {
    if (initialConversation?.kind === 'user') {
      const u = users.find((item) => item.id === initialConversation.targetId) || initialTargetUser;
      if (u) return { type: 'user', user: u };
    } else if (initialConversation?.kind === 'group') {
      const g = groups.find((item) => item.id === initialConversation.targetId);
      if (g) return { type: 'group', group: g };
    }
    return initialTargetUser ? { type: 'user', user: initialTargetUser } : { type: 'broadcast' };
  });

  const activeTargetRef = useRef(activeTarget);
  const initialTargetKey =
    initialConversation?.kind === 'broadcast'
      ? 'broadcast'
      : initialConversation
        ? `${initialConversation.kind}:${initialConversation.targetId}`
        : null;
  const appliedInitialConversationRef = useRef<string | null>(
    (activeTarget.type === 'broadcast' && initialConversation?.kind === 'broadcast') ||
    (activeTarget.type === 'user' && initialConversation?.kind === 'user' && activeTarget.user.id === initialConversation.targetId) ||
    (activeTarget.type === 'group' && initialConversation?.kind === 'group' && activeTarget.group.id === initialConversation.targetId)
      ? initialTargetKey
      : null,
  );
  const onActiveConversationChangeRef = useRef(onActiveConversationChange);
  useEffect(() => { onActiveConversationChangeRef.current = onActiveConversationChange; });
  const lastReportedConversationKeyRef = useRef<string | null>(initialTargetKey);

  useLayoutEffect(() => { activeTargetRef.current = activeTarget; }, [activeTarget]);

  const selectTarget = useCallback((target: ActiveTargetType) => {
    const key = conversationKeyForTarget(target);
    activeTargetRef.current = target;
    appliedInitialConversationRef.current = key;
    lastReportedConversationKeyRef.current = key;
    setActiveTarget((prev) => (conversationKeyForTarget(prev) === key ? prev : target));
    onActiveConversationChangeRef.current?.(target, refForTarget(target));
  }, []);

  useEffect(() => {
    if (!isOpen && !embedded) return;
    const currentKey = conversationKeyForTarget(activeTarget);
    if (lastReportedConversationKeyRef.current === currentKey) return;
    lastReportedConversationKeyRef.current = currentKey;
    onActiveConversationChangeRef.current?.(activeTarget, refForTarget(activeTarget));
  }, [activeTarget, isOpen, embedded]);

  const activeConversationKey = conversationKeyForTarget(activeTarget);

  const [messages, setMessages] = useState<LanChatMessage[]>(() => {
    if (isTauri()) return [];
    try {
      const saved = localStorage.getItem(scopedStorageKey(STORAGE_KEY_MESSAGES));
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return deduplicateMessages(parsed);
      }
    } catch (e) {
      console.warn('Failed to parse lan_chat_messages from localStorage', e);
    }
    return [
      { id: 'msg-1', senderId: 'user-02', senderName: tr('chat:lanChatModal.liBackendEngineer'), senderAvatar: '👨‍💻', type: 'text', content: tr('chat:lanChatModal.theLanPeersAreConnectedYouCan'), timestamp: '10:15' },
      { id: 'msg-2', senderId: 'user-03', senderName: tr('chat:lanChatModal.wangProjectManager'), senderAvatar: '👩‍💼', type: 'text', content: tr('chat:lanChatModal.pleaseShareTheLatestAiArchitectureReport'), timestamp: '10:18' },
      { id: 'msg-3', senderId: 'user-02', senderName: tr('chat:lanChatModal.liBackendEngineer'), senderAvatar: '👨‍💻', type: 'file', content: tr('chat:lanChatModal.backendArchitectureV2Pdf'), fileName: tr('chat:lanChatModal.backendArchitectureV2Pdf'), fileSize: '2.4 MB', fileUrl: '#', timestamp: '10:20' },
    ];
  });

  const messagesById = useMemo(() => new Map(messages.map(m => [m.id, m])), [messages]);
  const messagesByIdRef = useRef(messagesById);
  messagesByIdRef.current = messagesById;

  const [announcements, setAnnouncements] = useState<LanGroupAnnouncement[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [serverSearchResults, setServerSearchResults] = useState<LanChatMessage[]>([]);
  const [serverSearchTotal, setServerSearchTotal] = useState(0);

  const hasMoreHistoryRef = useRef(false);
  const historyCursorRef = useRef<string | undefined>(undefined);
  const historyConversationKeyRef = useRef('');
  const loadingHistoryRef = useRef(false);
  const historyRequestRef = useRef(0);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const messageRowsRef = useRef<HTMLDivElement>(null);
  const historyAnchorRef = useRef<{ id: string; top: number } | null>(null);
  const lastScrollTopRef = useRef(0);
  const nearBottomRef = useRef(true);
  const messageElementRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const readObserverRef = useRef<IntersectionObserver | null>(null);
  const tallMessageObserverRef = useRef<IntersectionObserver | null>(null);
  const onConversationReadRef = useRef(onConversationRead);
  onConversationReadRef.current = onConversationRead;
  const registerMessageElement = useCallback((id: string, element: HTMLDivElement | null) => {
    const previous = messageElementRefs.current[id];
    if (previous === element) return;
    if (previous) {
      readObserverRef.current?.unobserve(previous);
      const marker = previous.querySelector('[data-chat-read-marker]');
      if (marker) tallMessageObserverRef.current?.unobserve(marker);
    }
    if (element) {
      messageElementRefs.current[id] = element;
      readObserverRef.current?.observe(element);
      const marker = element.querySelector('[data-chat-read-marker]');
      if (marker) tallMessageObserverRef.current?.observe(marker);
    } else {
      delete messageElementRefs.current[id];
    }
  }, []);

  const loadConversationHistory = useCallback(
    async (target: ActiveTargetType, mode: 'initial' | 'older' | 'refresh') => {
      if (!isTauri() || (mode === 'older' && loadingHistoryRef.current)) return;
      const key = conversationKeyForTarget(target);
      const requestId = historyRequestRef.current;
      if (mode === 'initial') {
        historyConversationKeyRef.current = key;
        historyCursorRef.current = undefined;
        hasMoreHistoryRef.current = false;
        setMessages([]);
      } else if (historyConversationKeyRef.current !== key || (mode === 'older' && !hasMoreHistoryRef.current)) {
        return;
      }
      if (mode !== 'refresh') {
        loadingHistoryRef.current = true;
        setLoadingHistory(true);
      }
      try {
        const page = await ApiService.getChatMessagePage({
          currentUserId: currentUser.id,
          conversationType: target.type,
          targetId: target.type === 'broadcast' ? undefined : target.type === 'user' ? target.user.id : target.group.id,
          cursor: mode === 'older' ? historyCursorRef.current : undefined,
          limit: CHAT_PAGE_SIZE,
        });
        if (historyRequestRef.current !== requestId || historyConversationKeyRef.current !== key) return;
        if (mode !== 'refresh') {
          historyCursorRef.current = page.nextCursor;
          hasMoreHistoryRef.current = page.hasMore;
        }
        if (mode === 'older' && page.messages.length) {
          const firstRow = messagesContainerRef.current?.querySelector<HTMLElement>('[data-chat-message-id]');
          const id = firstRow?.dataset.chatMessageId;
          if (firstRow && id) historyAnchorRef.current = { id, top: firstRow.getBoundingClientRect().top };
        }
        setMessages((previous) => {
          if (mode !== 'refresh') return deduplicateMessages([...page.messages, ...previous]);
          const refreshed = new Map(page.messages.map(message => [message.id, message]));
          const merged = previous.map(message => {
            const updated = refreshed.get(message.id);
            if (!updated) return message;
            refreshed.delete(message.id);
            return { ...updated, readBy: Array.from(new Set([...(message.readBy || []), ...(updated.readBy || [])])) };
          });
          return [...merged, ...refreshed.values()];
        });
      } catch (error) {
        console.error('Failed to load paged chat history', error);
      } finally {
        if (mode !== 'refresh' && historyRequestRef.current === requestId) {
          loadingHistoryRef.current = false;
          setLoadingHistory(false);
        }
      }
    },
    [currentUser.id],
  );

  const loadOlderHistory = useCallback(() => loadConversationHistory(activeTargetRef.current, 'older'), [loadConversationHistory]);

  const onMessagesScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
    if (scrollTop === lastScrollTopRef.current) return;
    const movedUp = scrollTop < lastScrollTopRef.current;
    lastScrollTopRef.current = scrollTop;
    nearBottomRef.current = scrollHeight - scrollTop - clientHeight < 120;
    if (movedUp && scrollTop <= 80) void loadOlderHistory();
  }, [loadOlderHistory]);

  const centerMessage = useCallback((id: string) => {
    const container = messagesContainerRef.current;
    const row = messageElementRefs.current[id];
    if (!container || !row) return false;
    const bounds = row.getBoundingClientRect();
    container.scrollTop += bounds.top - container.getBoundingClientRect().top + (bounds.height - container.clientHeight) / 2;
    lastScrollTopRef.current = container.scrollTop;
    nearBottomRef.current = container.scrollHeight - container.scrollTop - container.clientHeight < 120;
    return true;
  }, []);

  useEffect(() => {
    try { localStorage.setItem(scopedStorageKey(STORAGE_KEY_GROUPS), JSON.stringify(groups)); }
    catch (e) { console.error('Failed to save groups to localStorage', e); }
  }, [groups]);

  useEffect(() => {
    if (isTauri()) return;
    const timer = window.setTimeout(() => {
      try { localStorage.setItem(scopedStorageKey(STORAGE_KEY_MESSAGES), JSON.stringify(messages)); }
      catch (e) { console.error('Failed to save messages to localStorage', e); }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [messages]);

  useEffect(() => {
    if ((!isOpen && !embedded) || !initialConversation) return;
    const conversationKey =
      initialConversation.kind === 'broadcast' ? 'broadcast' : `${initialConversation.kind}:${initialConversation.targetId}`;
    if (appliedInitialConversationRef.current === conversationKey) return;
    if (initialConversation.kind === 'broadcast') {
      appliedInitialConversationRef.current = conversationKey;
      lastReportedConversationKeyRef.current = conversationKey;
      setActiveTarget((prev) => (prev.type === 'broadcast' ? prev : { type: 'broadcast' }));
    } else if (initialConversation.kind === 'user') {
      const user = usersById.get(initialConversation.targetId) || initialTargetUser;
      if (user) {
        appliedInitialConversationRef.current = conversationKey;
        lastReportedConversationKeyRef.current = conversationKey;
        setActiveTarget((prev) => (prev.type === 'user' && prev.user.id === user.id ? prev : { type: 'user', user }));
      }
    } else {
      const group = groups.find((item) => item.id === initialConversation.targetId);
      if (group) {
        appliedInitialConversationRef.current = conversationKey;
        lastReportedConversationKeyRef.current = conversationKey;
        setActiveTarget((prev) => (prev.type === 'group' && prev.group.id === group.id ? prev : { type: 'group', group }));
      }
    }
  }, [groups, initialConversation, isOpen, embedded, usersById, initialTargetUser]);

  useEffect(() => {
    if (!isOpen && !embedded) appliedInitialConversationRef.current = null;
  }, [isOpen, embedded]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!isOpen || !q || !isTauri()) {
      setServerSearchResults([]);
      setServerSearchTotal(0);
      return;
    }
    let disposed = false;
    const timer = window.setTimeout(() => {
      ApiService.searchChatMessages({
        currentUserId: currentUser.id,
        conversationType: activeTarget.type,
        targetId: activeTarget.type === 'broadcast' ? undefined : activeTarget.type === 'user' ? activeTarget.user.id : activeTarget.group.id,
        query: q,
        limit: 100,
      })
        .then((page) => {
          if (disposed) return;
          setServerSearchResults(page.results.map((result) => result.message));
          setServerSearchTotal(page.total);
        })
        .catch((error) => console.error('Failed to search chat messages', error));
    }, 180);
    return () => { disposed = true; window.clearTimeout(timer); };
  }, [activeTarget, currentUser.id, isOpen, searchQuery]);

  const initialConvTargetId =
    initialConversation?.kind === 'group' || initialConversation?.kind === 'user'
      ? initialConversation.targetId
      : undefined;

  useEffect(() => {
    if (!isOpen || !isTauri()) return;
    let disposed = false;
    const disposers: Array<() => void> = [];
    const loadDesktopHistory = async () => {
      try {
        const savedGroups = await ApiService.getChatGroups();
        if (!disposed) {
          setGroups(savedGroups);
          setActiveTarget((previous) => {
            if (previous.type === 'group') {
              const refreshed = savedGroups.find((group) => group.id === previous.group.id);
              if (refreshed && Array.isArray(refreshed.memberIds) && refreshed.memberIds.includes(currentUser.id)) {
                if (
                  previous.group.name === refreshed.name &&
                  previous.group.description === refreshed.description &&
                  previous.group.avatar === refreshed.avatar &&
                  previous.group.memberIds.length === refreshed.memberIds.length &&
                  previous.group.memberIds.every((id, idx) => id === refreshed.memberIds[idx])
                ) return previous;
                return { type: 'group', group: refreshed };
              }
              return { type: 'broadcast' };
            }
            if (previous.type === 'broadcast' && initialConversation?.kind === 'group' && initialConvTargetId) {
              const targetGroup = savedGroups.find((group) => group.id === initialConvTargetId);
              if (targetGroup && Array.isArray(targetGroup.memberIds) && targetGroup.memberIds.includes(currentUser.id)) {
                appliedInitialConversationRef.current = `group:${targetGroup.id}`;
                lastReportedConversationKeyRef.current = `group:${targetGroup.id}`;
                return { type: 'group', group: targetGroup };
              }
            }
            return previous;
          });
        }
      } catch (error) { console.error('Failed to load desktop chat history', error); }
    };
    void loadDesktopHistory();

    listen<LanChatMessage>('chat://message', (event) => {
      const msg = event.payload;
      if (msg.workspaceId && msg.workspaceId !== getWorkspaceContext()?.workspaceId) return;
      setMessages((prev) => {
        const idx = prev.findIndex((m) => m.id === msg.id);
        return idx !== -1 ? prev.map((m, i) => (i === idx ? msg : m)) : appendUniqueMessage(prev, msg);
      });
    }).then((d) => (disposed ? d() : disposers.push(d)));

    listen<{ id: string }>('chat://message_deleted', (event) => {
      if (event.payload?.id) setMessages((prev) => prev.filter((m) => m.id !== event.payload.id));
    }).then((d) => (disposed ? d() : disposers.push(d)));

    listen<LanGroupAnnouncement>('chat://announcement_updated', (event) => {
      const ann = event.payload;
      if ((ann.workspaceId && ann.workspaceId !== getWorkspaceContext()?.workspaceId) || !ann?.groupId) return;
      setAnnouncements((prev) => {
        const list = prev.some((a) => a.id === ann.id) ? prev.map((a) => (a.id === ann.id ? ann : a)) : [ann, ...prev];
        return list.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.createdAt.localeCompare(a.createdAt));
      });
    }).then((d) => (disposed ? d() : disposers.push(d)));

    listen<string>('chat://announcement_deleted', (event) => {
      if (event.payload) setAnnouncements((prev) => prev.filter((a) => a.id !== event.payload));
    }).then((d) => (disposed ? d() : disposers.push(d)));

    listen<LanChatGroup>('chat://group_updated', (event) => {
      const updated = event.payload;
      if ((updated.workspaceId && updated.workspaceId !== getWorkspaceContext()?.workspaceId) || !updated?.id) return;
      setGroups((prev) => (prev.some((g) => g.id === updated.id) ? prev.map((g) => (g.id === updated.id ? updated : g)) : [...prev, updated]));
      setActiveTarget((prev) => (prev.type === 'group' && prev.group.id === updated.id ? { type: 'group', group: updated } : prev));
    }).then((d) => (disposed ? d() : disposers.push(d)));

    listen<string>('chat://group_deleted', (event) => {
      if (!event.payload) return;
      setGroups((prev) => prev.filter((g) => g.id !== event.payload));
      setActiveTarget((prev) => (prev.type === 'group' && prev.group.id === event.payload ? { type: 'broadcast' } : prev));
    }).then((d) => (disposed ? d() : disposers.push(d)));

    const refreshAfterSync = coalesceRefresh(async () => {
      if (disposed) return;
      const t = activeTargetRef.current;
      await Promise.all([
        loadDesktopHistory(),
        loadConversationHistory(t, 'refresh'),
        t.type === 'group' ? ApiService.getGroupAnnouncements(t.group.id).then(items => {
          if (!disposed && conversationKeyForTarget(activeTargetRef.current) === conversationKeyForTarget(t)) setAnnouncements(items);
        }).catch(console.error) : undefined,
      ]);
    });
    listen<{ workspaceId?: string; source?: string; entityTypes?: string[] }>('sync://operation', ({ payload }) => {
      if (payload?.workspaceId && payload.workspaceId !== getWorkspaceContext()?.workspaceId) return;
      if (payload?.source === 'wiki' || payload?.entityTypes?.every(type =>
        !['chat_message', 'chat_group', 'group_announcement', 'project', 'workspace_member'].includes(type))) return;
      void refreshAfterSync();
    }).then((d) => (disposed ? d() : disposers.push(d)));

    return () => { disposed = true; disposers.forEach((d) => d()); };
  }, [isOpen, currentUser.id, initialConversation?.kind, initialConvTargetId, loadConversationHistory]);

  useLayoutEffect(() => {
    if (!isOpen || !isTauri()) return;
    void loadConversationHistory(activeTargetRef.current, 'initial');
    return () => {
      ++historyRequestRef.current;
      historyAnchorRef.current = null;
      historyConversationKeyRef.current = '';
    };
  }, [activeConversationKey, isOpen, loadConversationHistory]);

  useEffect(() => {
    setAnnouncements([]);
    if (!isOpen || activeTarget.type !== 'group' || !isTauri()) return;
    let disposed = false;
    const key = conversationKeyForTarget(activeTarget);
    void ApiService.getGroupAnnouncements(activeTarget.group.id).then(items => {
      if (!disposed && conversationKeyForTarget(activeTargetRef.current) === key) setAnnouncements(items);
    }).catch(console.error);
    return () => { disposed = true; };
  }, [isOpen, activeTarget]);

  useEffect(() => {
    const root = messagesContainerRef.current;
    if (!isOpen || !root || typeof IntersectionObserver === 'undefined') return;
    let disposed = false;
    const markRead = (entries: IntersectionObserverEntry[], tall: boolean) => {
        if (disposed) return;
        const unreadIds = entries
          .filter((entry) => {
            if (!entry.isIntersecting) return false;
            if (!tall) return entry.intersectionRatio >= 0.5;
            const row = entry.target.closest('[data-chat-message-id]');
            return !!row && row.getBoundingClientRect().height >= root.clientHeight * 2;
          })
          .map((entry) => entry.target.closest<HTMLElement>('[data-chat-message-id]')?.dataset.chatMessageId)
          .filter((id): id is string => Boolean(id))
          .filter((id) => {
            const message = messagesByIdRef.current.get(id);
            return Boolean(message && message.senderId !== currentUser.id && !message.readBy?.includes(currentUser.id));
          });
        if (!unreadIds.length) return;
        const unreadSet = new Set(unreadIds);
        setMessages((prev) =>
          prev.map((m) => (unreadSet.has(m.id) ? { ...m, readBy: Array.from(new Set([...(m.readBy || []), currentUser.id])) } : m)),
        );
        onConversationReadRef.current?.(activeConversationKey, unreadIds);
        if (isTauri()) ApiService.markChatMessagesRead(unreadIds, currentUser.id).catch(console.error);
    };
    const observer = new IntersectionObserver(entries => markRead(entries, false), { root, threshold: 0.5 });
    const tallObserver = new IntersectionObserver(entries => markRead(entries, true), { root });
    readObserverRef.current = observer;
    tallMessageObserverRef.current = tallObserver;
    for (const element of Object.values(messageElementRefs.current)) {
      if (!element) continue;
      observer.observe(element);
      const marker = element.querySelector('[data-chat-read-marker]');
      if (marker) tallObserver.observe(marker);
    }
    return () => {
      disposed = true;
      readObserverRef.current = null;
      tallMessageObserverRef.current = null;
      observer.disconnect();
      tallObserver.disconnect();
    };
  }, [activeConversationKey, currentUser.id, isOpen]);

  const accessibleProjectIds = useMemo(() => new Set(accessibleProjects.map((p) => p.id)), [accessibleProjects]);
  const visibleGroups = useMemo(
    () => (groups || []).filter((g) => g && Array.isArray(g.memberIds) && g.memberIds.includes(currentUser.id)),
    [groups, currentUser.id],
  );
  const isActiveProjectGroupReadOnly =
    activeTarget.type === 'group' && Boolean(activeTarget.group.projectId && !accessibleProjectIds.has(activeTarget.group.projectId));

  const conversationMessages = useMemo(
    () =>
      messages
        .filter((m) => {
          if (activeTarget.type === 'group') return m.groupId === activeTarget.group.id;
          if (activeTarget.type === 'user') {
            return !m.groupId && ((m.senderId === currentUser.id && m.receiverId === activeTarget.user.id) || (m.senderId === activeTarget.user.id && m.receiverId === currentUser.id));
          }
          return !m.groupId && !m.receiverId;
        })
        .sort((a, b) => parseMessageEpoch(a) - parseMessageEpoch(b)),
    [activeTarget, currentUser.id, messages],
  );

  const shownHistoryRef = useRef<{ conversation: string; lastMessageId?: string } | null>(null);
  useLayoutEffect(() => {
    if (!isOpen) {
      shownHistoryRef.current = null;
      return;
    }
    const container = messagesContainerRef.current;
    if (!container || loadingHistoryRef.current) return;
    const previous = shownHistoryRef.current;
    const lastMessageId = conversationMessages.at(-1)?.id;
    const anchor = historyAnchorRef.current;
    historyAnchorRef.current = null;
    if (anchor) {
      const row = messageElementRefs.current[anchor.id];
      if (row) container.scrollTop += row.getBoundingClientRect().top - anchor.top;
      lastScrollTopRef.current = container.scrollTop;
      nearBottomRef.current = container.scrollHeight - container.scrollTop - container.clientHeight < 120;
    } else if (previous?.conversation !== activeConversationKey
      || (nearBottomRef.current && previous.lastMessageId !== lastMessageId)) {
      // The first page arrives asynchronously. Position it before the browser paints it.
      container.scrollTop = container.scrollHeight;
      lastScrollTopRef.current = container.scrollTop;
      nearBottomRef.current = true;
    }
    shownHistoryRef.current = { conversation: activeConversationKey, lastMessageId };
  }, [activeConversationKey, conversationMessages, isOpen, loadingHistory]);

  const hasConversationMessages = conversationMessages.length > 0;
  useEffect(() => {
    const container = messagesContainerRef.current;
    const rows = messageRowsRef.current;
    if (!isOpen || !hasConversationMessages || !container || !rows || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      // Images and other message content can finish sizing after the first paint.
      if (!nearBottomRef.current || loadingHistoryRef.current) return;
      container.scrollTop = container.scrollHeight;
      lastScrollTopRef.current = container.scrollTop;
    });
    observer.observe(rows);
    observer.observe(container);
    return () => observer.disconnect();
  }, [hasConversationMessages, isOpen]);

  return {
    projectsById,
    usersById,
    unreadByKey,
    groups,
    setGroups,
    messages,
    setMessages,
    announcements,
    setAnnouncements,
    activeTarget,
    activeTargetRef,
    setActiveTarget,
    activeConversationKey,
    selectTarget,
    loadingHistory,
    hasMoreHistoryRef,
    loadOlderHistory,
    serverSearchResults,
    serverSearchTotal,
    messagesContainerRef,
    messageRowsRef,
    onMessagesScroll,
    centerMessage,
    registerMessageElement,
    visibleGroups,
    isActiveProjectGroupReadOnly,
    canManageActiveGroupMembers:
      activeTarget.type === 'group' &&
      canManageGroupMembers({ group: activeTarget.group, userId: currentUser.id, isProjectReadOnly: isActiveProjectGroupReadOnly }),
    canManageActiveGroupAnnouncements:
      activeTarget.type === 'group' &&
      canManageGroupAnnouncements({ group: activeTarget.group, userId: currentUser.id, isProjectReadOnly: isActiveProjectGroupReadOnly }),
    canTransferOrDeleteActiveGroup:
      activeTarget.type === 'group' &&
      canTransferOrDeleteGroup({ group: activeTarget.group, userId: currentUser.id, isProjectReadOnly: isActiveProjectGroupReadOnly }),
    conversationMessages,
  };
}
