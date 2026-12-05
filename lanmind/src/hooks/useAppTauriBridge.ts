/**
 * useAppTauriBridge — Registers desktop Tauri event listeners, notifications, tray status, global shortcuts, and deep links.
 *
 * CALLING SPEC:
 *   useAppTauriBridge(params) -> void
 *
 * SIDE EFFECTS:
 *   - Subscribes to Tauri events (notification://snooze, task-*://open, chat://open_conversation, shortcut://action, deep-link)
 *   - Updates system tray unread avatars when `unreadSummaries` changes
 *   - Registers global keyboard shortcuts & window keydown handlers (with IME composition guard)
 */

import { useCallback, useEffect, useRef } from 'react';
import type React from 'react';
import { listen } from '@tauri-apps/api/event';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrent as getDeepLinks, onOpenUrl } from '@tauri-apps/plugin-deep-link';
import { tr } from '../i18n';
import { featureEnabled } from '../modules/state';
import { useChatNotifications } from '../modules/chat/useChatNotifications';
import { useTaskReminders } from './useTaskReminders';
import { ApiService } from '../services/api';
import type { MainView } from '../components/Sidebar';
import type { SettingsTab } from '../components/SettingsModal';
import type {
  ChatConversationRef,
  ChatUnreadSummary,
  Task,
  TaskAssignmentNotification,
  ThemePreference,
  User,
} from '../types';
import {
  globalShortcutBindings,
  matchesShortcutEvent,
  type ShortcutItem,
} from '../app/shortcuts';
import { avatarToTrayRgba } from '../app/trayAvatar';
import { isComposingKeyboardEvent } from '../utils/keyboard';
import { parseTaskReference } from '../utils/taskLinks';
import { wikiIdFromLink } from '../components/wiki/wikiLinks';
import { aiConversationIdFromLink } from '../components/ai/aiLinks';
import type { DesktopNotification } from '../utils/notificationAppearance';
import { getWorkspaceContext } from '../utils/workspaceContext';

export interface UseAppTauriBridgeParams {
  currentUser: User;
  workspaceId?: string;
  currentThemeId: string;
  themePreference: ThemePreference;
  tasks: Task[];
  tasksRef: React.MutableRefObject<Task[]>;
  assignmentNotifications: TaskAssignmentNotification[];
  setAssignmentNotifications: React.Dispatch<React.SetStateAction<TaskAssignmentNotification[]>>;
  unreadSummaries: ChatUnreadSummary[];
  lanUsersRef: React.MutableRefObject<User[]>;
  unreadSummariesRef: React.MutableRefObject<ChatUnreadSummary[]>;
  shortcutsRef: React.MutableRefObject<ShortcutItem[]>;
  refreshUnreadSummaries: () => Promise<void>;
  handleOpenLanChat: (targetUser?: User, conversation?: ChatConversationRef) => void;
  handleOpenSettingsModal: (tab?: SettingsTab) => void;
  setCurrentView: React.Dispatch<React.SetStateAction<MainView>>;
  setSelectedProjectId: React.Dispatch<React.SetStateAction<string | null>>;
  setSearchQuery: React.Dispatch<React.SetStateAction<string>>;
  setTaskListDateFilter: React.Dispatch<React.SetStateAction<string | null>>;
  setTaskToEdit: React.Dispatch<React.SetStateAction<Task | null>>;
  setInitialTaskDate: React.Dispatch<React.SetStateAction<string | undefined>>;
  setTaskModalInitialTitle: React.Dispatch<React.SetStateAction<string>>;
  setInitialTaskStateId: React.Dispatch<React.SetStateAction<string | undefined>>;
  setInitialTaskProjectId: React.Dispatch<React.SetStateAction<string | undefined>>;
  setIsTaskModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setLinkedTaskId: React.Dispatch<React.SetStateAction<string | null>>;
  setLinkedWikiId: React.Dispatch<React.SetStateAction<{ id: string; nonce: number } | null>>;
  linkedWikiNonceRef: React.MutableRefObject<number>;
  setLinkedAiConversationId: React.Dispatch<React.SetStateAction<string | null>>;
  setIsQuickAddOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsRiskScannerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsCommandPaletteOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

export function useAppTauriBridge({
  currentUser,
  workspaceId,
  currentThemeId,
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
}: UseAppTauriBridgeParams): void {
  const announcedAssignmentIds = useRef(new Set<string>());

  const showDesktopNotification = useCallback(
    async (title: string, body: string, kind: 'assignment' | 'message' | 'reminder', chat?: Pick<DesktopNotification, 'conversation' | 'mentioned'>) => {
      if (!isTauri()) return false;
      await ApiService.showNotificationWindow({
        id: `${kind}:${crypto.randomUUID()}`,
        kind,
        feature: kind === 'message' ? 'chat' : undefined,
        ...chat,
        title,
        body,
        createdAt: new Date().toISOString(),
        themeId: currentThemeId,
        themePreference,
      });
      return true;
    },
    [currentThemeId, themePreference],
  );

  const notificationSender = useRef(showDesktopNotification);
  useEffect(() => {
    notificationSender.current = showDesktopNotification;
  }, [showDesktopNotification]);

  useEffect(() => {
    if (!isTauri() || assignmentNotifications.length === 0) return;
    const freshNotifications = assignmentNotifications.filter(
      (notification) => !announcedAssignmentIds.current.has(notification.id),
    );
    if (freshNotifications.length === 0) return;
    freshNotifications.forEach((notification) => announcedAssignmentIds.current.add(notification.id));

    freshNotifications.forEach((notification) => {
      void (async () => {
        let sent = false;
        try {
          sent = await showDesktopNotification(
            tr('common:app.assignedANewTask', { value0: notification.assignerName }),
            notification.taskTitle,
            'assignment',
          );
        } catch (error) {
          announcedAssignmentIds.current.delete(notification.id);
          console.error('Failed to send task assignment notification', error);
          return;
        }
        if (!sent) {
          announcedAssignmentIds.current.delete(notification.id);
          return;
        }
        try {
          await ApiService.markTaskAssignmentNotificationsRead([notification.id], currentUser.id);
          setAssignmentNotifications((previous) => previous.filter((item) => item.id !== notification.id));
        } catch (error) {
          console.error('Failed to mark task assignment notification as read', error);
        }
      })();
    });
  }, [assignmentNotifications, currentUser.id, showDesktopNotification, setAssignmentNotifications]);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const snoozeTimers: number[] = [];

    listen<Omit<DesktopNotification, 'kind'> & { kind: 'assignment' | 'message' | 'reminder'; snoozeMinutes: number }>('notification://snooze', (event) => {
      if (disposed) return;
      const { title, body, kind, snoozeMinutes, conversation, mentioned, workspaceId, workspaceRevision } = event.payload;
      const delayMs = Math.max(1, snoozeMinutes) * 60_000;
      const timerId = window.setTimeout(() => {
        const scope = getWorkspaceContext();
        if (workspaceId && (scope?.workspaceId !== workspaceId || scope.revision !== workspaceRevision)) return;
        if (kind === 'message' && !featureEnabled('chat')) return;
        void notificationSender.current(title, body, kind, { conversation, mentioned })
          .catch((error) => console.error('Failed to send snoozed notification', error));
      }, delayMs);
      snoozeTimers.push(timerId);
    }).then((dispose) => {
      if (disposed) dispose();
      else unlisten = dispose;
    });

    return () => {
      disposed = true;
      unlisten?.();
      snoozeTimers.forEach((timer) => window.clearTimeout(timer));
    };
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    let unlistenForm: (() => void) | undefined;
    let unlistenList: (() => void) | undefined;
    let unlistenDetail: (() => void) | undefined;
    let unlistenEdit: (() => void) | undefined;

    listen<{ date?: string; title?: string }>('task-form://open', (event) => {
      setTaskToEdit(null);
      setInitialTaskDate(event.payload?.date);
      if (event.payload?.title) setTaskModalInitialTitle(event.payload.title);
      setInitialTaskStateId(undefined);
      setInitialTaskProjectId(undefined);
      setIsTaskModalOpen(true);
    }).then((dispose) => { unlistenForm = dispose; });

    listen<{ date?: string }>('task-list://open', (event) => {
      setCurrentView('inbox');
      setSelectedProjectId(null);
      setSearchQuery('');
      setTaskListDateFilter(event.payload?.date || null);
    }).then((dispose) => { unlistenList = dispose; });

    listen<{ taskId: string }>('task-detail://open', (event) => {
      if (event.payload?.taskId) setLinkedTaskId(event.payload.taskId);
    }).then((dispose) => { unlistenDetail = dispose; });

    listen<{ taskId: string; task?: Task }>('task-edit://open', (event) => {
      const target = event.payload?.task || tasksRef.current.find((t) => t.id === event.payload?.taskId);
      if (target) {
        setLinkedTaskId(null);
        setTaskToEdit(target);
        setIsTaskModalOpen(true);
      }
    }).then((dispose) => { unlistenEdit = dispose; });

    return () => {
      unlistenForm?.();
      unlistenList?.();
      unlistenDetail?.();
      unlistenEdit?.();
    };
  }, [tasksRef]);

  useChatNotifications(currentUser, refreshUnreadSummaries, showDesktopNotification);

  useEffect(() => {
    if (!isTauri()) return;
    let dispose: (() => void) | undefined;
    let disposed = false;
    listen<ChatConversationRef & Pick<DesktopNotification, 'workspaceId' | 'workspaceRevision'>>('chat://open_conversation', (event) => {
      const conversation = event.payload;
      if (disposed || !conversation) return;
      const scope = getWorkspaceContext();
      if (conversation.workspaceId && (scope?.workspaceId !== conversation.workspaceId || scope.revision !== conversation.workspaceRevision)) return;
      const target =
        conversation?.kind === 'user'
          ? lanUsersRef.current.find((user) => user.id === conversation.targetId) ||
            (() => {
              const summary = unreadSummariesRef.current.find((item) => item.key === `user:${conversation.targetId}`);
              if (!summary) return null;
              return {
                id: conversation.targetId,
                username: conversation.targetId,
                deviceId: '',
                nickname: summary.name,
                role: 'user' as const,
                ip: '',
                isOnline: false,
                lastActive: '',
                avatar: summary.avatar,
              };
            })()
          : null;
      handleOpenLanChat(target || undefined, conversation);
    }).then((unlisten) => {
      if (disposed) unlisten();
      else dispose = unlisten;
    });
    return () => { disposed = true; dispose?.(); };
  }, [handleOpenLanChat, lanUsersRef, unreadSummariesRef]);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    void Promise.all(
      unreadSummaries.map(async (summary) => ({
        key: summary.key,
        name: summary.name,
        count: summary.count,
        conversation: summary.conversation,
        iconRgba: await avatarToTrayRgba(summary.avatar, summary.name.slice(0, 1)),
      })),
    )
      .then((unreadUsers) => {
        if (disposed) return;
        return import('../services/api').then(({ invoke: scopedInvoke }) =>
          scopedInvoke('update_tray_unread_status', { unreadUsers }),
        );
      })
      .catch((err) => console.warn('Failed to update tray unread status', err));
    return () => {
      disposed = true;
    };
  }, [unreadSummaries]);

  useEffect(() => {
    if (!isTauri()) return;
    ApiService.setGlobalShortcuts(globalShortcutBindings(shortcutsRef.current)).catch((error) =>
      console.error('Failed to register global shortcuts', error),
    );
  }, [shortcutsRef]);

  useTaskReminders(tasks, currentUser.id, showDesktopNotification);

  const triggerShortcutAction = useCallback(
    (actionId: string) => {
      const owner = ({
        toggleRightPanel: 'chat',
        openReportStudio: 'ai',
        openAiChat: 'ai',
        openLanChat: 'chat',
        openWiki: 'wiki',
        openOpticalTransfer: 'optical',
      } as Record<string, Parameters<typeof featureEnabled>[0] | undefined>)[actionId];
      if (owner && !featureEnabled(owner)) return;

      switch (actionId) {
        case 'quickAdd': setIsQuickAddOpen(true); break;
        case 'toggleRightPanel': setSelectedProjectId(null); setTaskListDateFilter(null); setCurrentView((v) => (v === 'chat' ? 'inbox' : 'chat')); break;
        case 'toggleRiskScanner': setIsRiskScannerOpen((prev) => !prev); break;
        case 'toggleTheme': handleOpenSettingsModal('theme'); break;
        case 'openReportStudio': setSelectedProjectId(null); setTaskListDateFilter(null); setCurrentView('llm_studio'); break;
        case 'openToday': setSelectedProjectId(null); setTaskListDateFilter(null); setCurrentView('today'); break;
        case 'openInbox': setSelectedProjectId(null); setTaskListDateFilter(null); setCurrentView('inbox'); break;
        case 'openCalendar': setSelectedProjectId(null); setTaskListDateFilter(null); setCurrentView('calendar'); break;
        case 'openSettings': handleOpenSettingsModal('basic'); break;
        case 'openAiChat': setSelectedProjectId(null); setTaskListDateFilter(null); setCurrentView('ai'); break;
        case 'openLanChat': setSelectedProjectId(null); setTaskListDateFilter(null); setCurrentView('chat'); break;
        case 'openWiki': setSelectedProjectId(null); setTaskListDateFilter(null); setCurrentView('wiki'); break;
        case 'openCommandPalette': setIsCommandPaletteOpen(true); break;
        case 'openOpticalTransfer': setSelectedProjectId(null); setTaskListDateFilter(null); setCurrentView('optical'); break;
        default: break;
      }
    },
    [handleOpenSettingsModal],
  );

  const triggerShortcutActionRef = useRef(triggerShortcutAction);
  triggerShortcutActionRef.current = triggerShortcutAction;

  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    listen<string>('shortcut://action', (event) => {
      triggerShortcutActionRef.current(event.payload);
    }).then((dispose) => { unlisten = dispose; });
    return () => unlisten?.();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isComposingKeyboardEvent(event)) return;
      if (document.querySelector('[data-shortcut-recording="true"]')) return;
      const target = event.target as HTMLElement | null;
      const isEditable = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable),
      );
      if (isEditable) return;
      for (const item of shortcutsRef.current) {
        if (!matchesShortcutEvent(event, item)) continue;
        event.preventDefault();
        triggerShortcutActionRef.current(item.id);
        return;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcutsRef]);

  useEffect(() => {
    const openLinkValue = (url: string) => {
      const wiki = wikiIdFromLink(url);
      if (wiki) { setLinkedWikiId({ id: wiki, nonce: ++linkedWikiNonceRef.current }); setSelectedProjectId(null); setCurrentView('wiki'); return true; }
      const ai = aiConversationIdFromLink(url);
      if (ai) { setLinkedAiConversationId(ai); setSelectedProjectId(null); setCurrentView('ai'); return true; }
      const task = parseTaskReference(url);
      if (task) {
        if (task.workspaceId && task.workspaceId !== getWorkspaceContext()?.workspaceId) {
          window.alert(tr('tasks:taskInfoModal.taskNotFoundOrAccessDenied'));
        } else {
          setLinkedTaskId(task.id);
        }
        return true;
      }
      return false;
    };
    const hashChange = () => { openLinkValue(window.location.href); };
    const openLink = (event: MouseEvent) => {
      const anchor = (event.target as Element)?.closest?.('a[href]');
      if (!anchor || !openLinkValue(anchor.getAttribute('href') || '')) return;
      event.preventDefault();
      event.stopPropagation();
    };
    hashChange();
    window.addEventListener('hashchange', hashChange);
    document.addEventListener('click', openLink, true);
    let disposed = false;
    let unlisten: (() => void) | undefined;
    if (isTauri()) {
      const openUrls = (urls: string[]) => { if (!disposed) urls.some(openLinkValue); };
      void onOpenUrl(openUrls).then((cleanup) => { if (disposed) cleanup(); else unlisten = cleanup; });
      void getDeepLinks().then((urls) => { if (urls) openUrls(urls); });
    }
    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener('hashchange', hashChange);
      document.removeEventListener('click', openLink, true);
    };
  }, [workspaceId, linkedWikiNonceRef]);
}
