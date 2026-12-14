/**
 * LanChatModal — Orchestrator for LAN Chat (embedded 3-pane workspace & popup modal).
 *
 * CALLING SPEC:
 *   <LanChatModal
 *     isOpen={boolean}
 *     embedded={boolean}
 *     currentUser={User}
 *     users={User[]}
 *     projects={Project[]}
 *     unreadSummaries={ChatUnreadSummary[]}
 *     localDirectory={LocalDirectory}
 *     ...
 *   />
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isTauri } from '@tauri-apps/api/core';
import {
  FolderUp,
  HardDrive,
  Maximize2,
  Minimize2,
  Wifi,
  X,
} from 'lucide-react';
import { tr, useLocale } from '../i18n';
import { ApiService } from '../services/api';
import type {
  ChatConversationRef,
  ChatUnreadSummary,
  LanChatMessage,
  LanGroupAnnouncement,
  LocalDirectory,
  Project,
  User,
  Workspace,
  WorkspaceMember,
} from '../types';
import { formatMessageDisplayTime, parseMessageEpoch } from '../utils/chatTime';
import {
  canManageGroupMembers,
  canUserCreateChatGroup,
  groupAdminIds,
  isGroupCreatorOrAdmin,
} from '../utils/groupPermissions';
import type { GroupAction } from './GroupActionModal';
import { ChatComposer, type ChatComposerHandle } from './chat/ChatComposer';
import { ChatConversationView } from './chat/ChatConversationView';
import { ChatHeaderBar } from './chat/ChatHeaderBar';
import { ChatModalsAndOverlays, type ChatContextMenuState } from './chat/ChatModalsAndOverlays';
import { ChatModalSidebar, ChatWorkspaceSidebar } from './chat/ChatSidebars';
import {
  appendUniqueMessage,
  buildMessageSummaryIndex,
  buildOrgTreeData,
  buildThreadRows,
  buildWorkspaceDirectory,
  deduplicateMessages,
  type ActiveTargetType,
} from './chat/lanChatHelpers';
import { useLanChatActions } from './chat/useLanChatActions';
import { useLanChatSession } from './chat/useLanChatSession';

export type { ActiveTargetType };

export {
  formatMessageDisplayTime,
  parseMessageEpoch,
  isGroupCreatorOrAdmin,
  groupAdminIds,
  canUserCreateChatGroup,
  canManageGroupMembers,
};

interface LanChatModalProps {
  isOpen: boolean;
  /** 页面路径（聊天视图内嵌）：填满画布，不渲染遮罩与关闭按钮。 */
  embedded?: boolean;
  onClose?: () => void;
  currentUser: User;
  workspace?: Workspace | null;
  workspaceMembers?: WorkspaceMember[];
  users: User[];
  projects?: Project[];
  targetUser?: User | null;
  initialConversation?: ChatConversationRef;
  unreadSummaries?: ChatUnreadSummary[];
  onConversationRead?: (conversationKey?: string, messageIds?: string[]) => void;
  onCreateTaskFromMessage?: (content: string) => void;
  localDirectory?: LocalDirectory;
  onActiveConversationChange?: (target: ActiveTargetType, conversation: ChatConversationRef) => void;
}

export const LanChatModal: React.FC<LanChatModalProps> = ({
  isOpen,
  embedded = false,
  onClose = () => {},
  currentUser,
  workspace,
  workspaceMembers = [],
  users,
  projects = [],
  targetUser: initialTargetUser,
  initialConversation,
  unreadSummaries = [],
  onConversationRead,
  onCreateTaskFromMessage,
  localDirectory = { units: [], members: [] },
  onActiveConversationChange,
}) => {
  useLocale();

  const [showGroupMembersModal, setShowGroupMembersModal] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<{ url: string; name: string } | null>(null);
  const [showChatFilesModal, setShowChatFilesModal] = useState(false);
  const [shareTarget, setShareTarget] = useState<User | null>(null);
  const [showEditGroupModal, setShowEditGroupModal] = useState(false);
  const [groupAction, setGroupAction] = useState<GroupAction | null>(null);
  const groupMoreButtonRef = useRef<HTMLButtonElement>(null);
  const composerRef = useRef<ChatComposerHandle>(null);

  const [directMessageViewMode, setDirectMessageViewMode] = useState<'org' | 'flat'>('org');
  const [collapsedDeptIds, setCollapsedDeptIds] = useState<Set<string>>(new Set());
  const [showAnnouncementModal, setShowAnnouncementModal] = useState(false);
  const [dismissedBannerGroupIds, setDismissedBannerGroupIds] = useState<Set<string>>(new Set());
  const [isBroadcastCollapsed, setIsBroadcastCollapsed] = useState(false);
  const [isGroupsCollapsed, setIsGroupsCollapsed] = useState(false);
  const [isNodesCollapsed, setIsNodesCollapsed] = useState(false);
  const [isDirectCollapsed, setIsDirectCollapsed] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [isCreateGroupOpen, setIsCreateGroupOpen] = useState(false);
  const [conversationSearch, setConversationSearch] = useState('');

  const [selectedReceiptMessage, setSelectedReceiptMessage] = useState<LanChatMessage | null>(null);
  const [selectedReceiptAnnouncement, setSelectedReceiptAnnouncement] = useState<LanGroupAnnouncement | null>(null);
  const [showReadReceiptsModal, setShowReadReceiptsModal] = useState(false);
  const [forwardingMessage, setForwardingMessage] = useState<LanChatMessage | null>(null);
  const [showForwardModal, setShowForwardModal] = useState(false);
  const [quotedMessage, setQuotedMessage] = useState<LanChatMessage | null>(null);
  const [contextMenu, setContextMenu] = useState<ChatContextMenuState | null>(null);

  const session = useLanChatSession({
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
  });

  const actions = useLanChatActions({
    isOpen,
    currentUser,
    users,
    usersById: session.usersById,
    activeTarget: session.activeTarget,
    activeTargetRef: session.activeTargetRef,
    activeConversationKey: session.activeConversationKey,
    isActiveProjectGroupReadOnly: session.isActiveProjectGroupReadOnly,
    announcements: session.announcements,
    quotedMessage,
    forwardingMessage,
    composerRef,
    selectTarget: session.selectTarget,
    setActiveTarget: session.setActiveTarget,
    setGroups: session.setGroups,
    setMessages: session.setMessages,
    setAnnouncements: session.setAnnouncements,
    setQuotedMessage,
    setContextMenu,
    setForwardingMessage,
    setShowForwardModal,
    setShowAnnouncementModal,
    onCreateTaskFromMessage,
  });

  const [composerHeight, setComposerHeight] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('lanmind_chat_composer_height');
      if (saved) {
        const val = parseInt(saved, 10);
        if (!isNaN(val) && val >= 100 && val <= 500) return val;
      }
    } catch {}
    return 150;
  });
  const isResizingComposerRef = useRef(false);
  const composerStartYRef = useRef(0);
  const composerStartHeightRef = useRef(150);

  const handleComposerResizeStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      isResizingComposerRef.current = true;
      composerStartYRef.current = e.clientY;
      composerStartHeightRef.current = composerHeight;
      const onMouseMove = (moveEvent: MouseEvent) => {
        if (!isResizingComposerRef.current) return;
        const nextHeight = Math.max(100, Math.min(500, composerStartHeightRef.current + (composerStartYRef.current - moveEvent.clientY)));
        setComposerHeight(nextHeight);
        try { localStorage.setItem('lanmind_chat_composer_height', String(nextHeight)); } catch {}
      };
      const onMouseUp = () => {
        isResizingComposerRef.current = false;
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
      };
      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    },
    [composerHeight],
  );

  useEffect(() => { setGroupAction(null); }, [isOpen, session.activeConversationKey]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setContextMenu(null); };
    window.addEventListener('click', close);
    window.addEventListener('contextmenu', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('contextmenu', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu]);

  useEffect(() => {
    if (!previewImage) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setPreviewImage(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewImage]);

  const activeGroupMembers = useMemo(() => {
    if (session.activeTarget.type !== 'group') return [];
    const memberSet = new Set(session.activeTarget.group.memberIds);
    return users.filter((u) => memberSet.has(u.id) && u.id !== currentUser.id);
  }, [session.activeTarget, users, currentUser.id]);

  const canUserCreateGroup = useMemo(
    () =>
      canUserCreateChatGroup({
        currentUserRole: currentUser.role,
        currentUserId: currentUser.id,
        workspace,
        workspaceMembers,
        groups: session.groups,
        projects,
      }),
    [currentUser.id, currentUser.role, workspace, workspaceMembers, session.groups, projects],
  );

  const pinnedAnnouncement = useMemo(
    () => (session.activeTarget.type === 'group' ? session.announcements.find((a) => a.pinned) || null : null),
    [session.activeTarget.type, session.announcements],
  );
  const hasUnreadAnnouncements = useMemo(
    () => session.activeTarget.type === 'group' && session.announcements.some((a) => !a.readBy?.includes(currentUser.id)),
    [session.activeTarget.type, session.announcements, currentUser.id],
  );

  const normalizedSearchQuery = searchQuery.trim().toLocaleLowerCase();
  const filteredMessages = useMemo(
    () =>
      normalizedSearchQuery && !isTauri()
        ? session.conversationMessages.filter(
            (message) =>
              message.content.toLocaleLowerCase().includes(normalizedSearchQuery) ||
              (message.fileName || '').toLocaleLowerCase().includes(normalizedSearchQuery),
          )
        : session.conversationMessages,
    [session.conversationMessages, normalizedSearchQuery],
  );

  const activeUnreadIds = useMemo(
    () =>
      new Set(
        session.conversationMessages
          .filter((message) => message.senderId !== currentUser.id && !message.readBy?.includes(currentUser.id))
          .map((message) => message.id),
      ),
    [session.conversationMessages, currentUser.id],
  );

  const summaryIndex = useMemo(
    () => buildMessageSummaryIndex(session.messages, currentUser),
    [session.messages, currentUser],
  );

  const workspaceDirectory = useMemo(
    () =>
      buildWorkspaceDirectory({
        summaryIndex,
        visibleGroups: session.visibleGroups,
        users: users || [],
        currentUserId: currentUser.id,
        unreadByKey: session.unreadByKey,
        conversationSearch,
      }),
    [summaryIndex, session.visibleGroups, users, currentUser.id, session.unreadByKey, conversationSearch],
  );

  const orgTreeData = useMemo(
    () => buildOrgTreeData(workspaceDirectory.peers, localDirectory),
    [workspaceDirectory.peers, localDirectory],
  );

  const groupsUnreadTotal = useMemo(
    () => workspaceDirectory.groups.reduce((sum, g) => sum + (g.unread || 0), 0),
    [workspaceDirectory.groups],
  );
  const directUnreadTotal = useMemo(
    () => workspaceDirectory.peers.reduce((sum, p) => sum + (p.unread || 0), 0),
    [workspaceDirectory.peers],
  );
  const workspaceOnlinePeerCount = useMemo(
    () => (users || []).filter((user) => user.id !== currentUser.id && user.isOnline).length,
    [users, currentUser.id],
  );
  const workspaceConversationTitle =
    session.activeTarget.type === 'group'
      ? session.activeTarget.group.name
      : session.activeTarget.type === 'user'
        ? session.activeTarget.user.nickname
        : tr('chat:lanChatModal.broadcastChannel');
  const workspaceThreadRows = useMemo(
    () => buildThreadRows(session.conversationMessages),
    [session.conversationMessages],
  );

  const handleOpenCreateGroup = useCallback(() => {
    if (!canUserCreateGroup) {
      window.alert(tr('chat:lanChatModal.onlyGroupCreatorsAndAdministratorsCanCreate'));
      return;
    }
    setIsCreateGroupOpen(true);
  }, [canUserCreateGroup]);

  const handleMessageContextMenu = useCallback((e: React.MouseEvent, msg: LanChatMessage) => {
    e.preventDefault();
    e.stopPropagation();
    if (msg.type === 'vault_share') return;
    const selectedText = window.getSelection()?.toString().trim();
    const x = Math.max(10, Math.min(e.clientX, window.innerWidth - 170));
    const y = Math.max(10, Math.min(e.clientY, window.innerHeight - 270));
    const theme =
      (e.currentTarget.closest('[data-theme]') as HTMLElement | null)?.getAttribute('data-theme') ??
      document.documentElement.getAttribute('data-theme');
    setContextMenu({ x, y, message: msg, selectedText, theme });
  }, []);

  const { centerMessage } = session;
  const scrollToMessage = useCallback(
    (messageId: string) => {
      if (!centerMessage(messageId)) return;
      setHighlightedMessageId(messageId);
      window.setTimeout(() => setHighlightedMessageId((c) => (c === messageId ? null : c)), 1800);
    },
    [centerMessage],
  );

  const focusedConversation = useRef<ChatConversationRef | undefined>(undefined);
  const notificationMessageId = initialConversation?.messageId;
  const notificationMessageLoaded = session.conversationMessages.some(message => message.id === notificationMessageId);
  const notificationConversationKey = initialConversation?.kind === 'broadcast' ? 'broadcast'
    : initialConversation && `${initialConversation.kind}:${initialConversation.targetId}`;
  const { activeConversationKey, loadingHistory, setMessages } = session;
  useEffect(() => {
    if (!isOpen || !initialConversation || !notificationMessageId || focusedConversation.current === initialConversation
      || notificationConversationKey !== activeConversationKey || loadingHistory) return;
    if (notificationMessageLoaded) {
      const frame = window.requestAnimationFrame(() => {
        focusedConversation.current = initialConversation;
        scrollToMessage(notificationMessageId);
      });
      return () => window.cancelAnimationFrame(frame);
    }
    if (!isTauri()) return;
    let cancelled = false;
    void ApiService.getChatMessageContext({
      currentUserId: currentUser.id,
      conversationType: initialConversation.kind,
      targetId: initialConversation.kind === 'broadcast' ? undefined : initialConversation.targetId,
      messageId: notificationMessageId,
      before: 30,
      after: 30,
    }).then(context => {
      if (!cancelled && context.length) setMessages(previous => deduplicateMessages([...context, ...previous]));
    }).catch(error => console.error('Failed to load chat notification message', error));
    return () => { cancelled = true; };
  }, [activeConversationKey, currentUser.id, initialConversation, isOpen, loadingHistory,
    notificationConversationKey, notificationMessageId, notificationMessageLoaded, scrollToMessage, setMessages]);

  const handleSearchResultClick = async (message: LanChatMessage) => {
    if (!isTauri()) {
      scrollToMessage(message.id);
      return;
    }
    try {
      const context = await ApiService.getChatMessageContext({
        currentUserId: currentUser.id,
        conversationType: session.activeTarget.type,
        targetId:
          session.activeTarget.type === 'broadcast'
            ? undefined
            : session.activeTarget.type === 'user'
              ? session.activeTarget.user.id
              : session.activeTarget.group.id,
        messageId: message.id,
        before: 30,
        after: 30,
      });
      session.setMessages((previous) => deduplicateMessages([...previous, ...context, message]));
      window.requestAnimationFrame(() => scrollToMessage(message.id));
    } catch (error) {
      console.error('Failed to load chat message context', error);
      scrollToMessage(message.id);
    }
  };

  const handleOpenReadReceipts = useCallback((msg: LanChatMessage) => {
    setSelectedReceiptAnnouncement(null);
    setSelectedReceiptMessage(msg);
    setShowReadReceiptsModal(true);
  }, []);

  const activeProject =
    session.activeTarget.type === 'group' && session.activeTarget.group.projectId
      ? session.projectsById.get(session.activeTarget.group.projectId)
      : undefined;

  const headerBar = (
    <ChatHeaderBar
      isOpen={isOpen}
      activeTarget={session.activeTarget}
      activeProject={activeProject}
      isActiveProjectGroupReadOnly={session.isActiveProjectGroupReadOnly}
      hasUnreadAnnouncements={hasUnreadAnnouncements}
      canManageActiveGroupMembers={session.canManageActiveGroupMembers}
      canTransferOrDeleteActiveGroup={session.canTransferOrDeleteActiveGroup}
      searchOpen={searchOpen}
      isClearingChat={actions.isClearingChat}
      groupMoreButtonRef={groupMoreButtonRef}
      onToggleSearch={() => setSearchOpen((c) => !c)}
      onOpenShareTarget={setShareTarget}
      onOpenAnnouncements={() => void actions.handleOpenAnnouncementsModal()}
      onToggleGroupMembers={() => setShowGroupMembersModal((prev) => !prev)}
      onOpenFiles={() => setShowChatFilesModal(true)}
      onOpenEditGroup={() => setShowEditGroupModal(true)}
      onClearChat={() => void actions.handleClearCurrentChat()}
      onSelectGroupAction={setGroupAction}
    />
  );

  const conversationView = (
    <ChatConversationView
      currentUser={currentUser}
      users={users}
      projects={projects}
      localDirectory={localDirectory}
      activeTarget={session.activeTarget}
      usersById={session.usersById}
      searchOpen={searchOpen}
      searchQuery={searchQuery}
      onSearchQueryChange={setSearchQuery}
      serverSearchResults={session.serverSearchResults}
      serverSearchTotal={session.serverSearchTotal}
      filteredMessages={filteredMessages}
      onSearchResultClick={(message) => void handleSearchResultClick(message)}
      pinnedAnnouncement={pinnedAnnouncement}
      totalAnnouncementsCount={session.announcements.length}
      showAnnouncementBanner={
        session.activeTarget.type === 'group' &&
        !dismissedBannerGroupIds.has(session.activeTarget.group.id)
      }
      onDismissAnnouncementBanner={(groupId) =>
        setDismissedBannerGroupIds((prev) => new Set([...prev, groupId]))
      }
      onOpenAnnouncementsModal={() => void actions.handleOpenAnnouncementsModal()}
      showGroupMembersModal={showGroupMembersModal}
      onCloseGroupMembersModal={() => setShowGroupMembersModal(false)}
      canManageActiveGroupMembers={session.canManageActiveGroupMembers}
      onGroupUpdated={(updatedGroup) => {
        session.setGroups((prev) => prev.map((g) => (g.id === updatedGroup.id ? updatedGroup : g)));
        session.setActiveTarget({ type: 'group', group: updatedGroup });
      }}
      messagesContainerRef={session.messagesContainerRef}
      messageRowsRef={session.messageRowsRef}
      onMessagesScroll={session.onMessagesScroll}
      hasMoreHistory={session.hasMoreHistoryRef.current}
      loadingHistory={session.loadingHistory}
      onLoadOlderHistory={() => void session.loadOlderHistory()}
      activeUnreadIds={activeUnreadIds}
      conversationMessages={session.conversationMessages}
      onScrollToMessage={scrollToMessage}
      threadRows={workspaceThreadRows}
      highlightedMessageId={highlightedMessageId}
      onRegisterElement={session.registerMessageElement}
      onContextMenu={handleMessageContextMenu}
      onPreviewImage={setPreviewImage}
      onDownloadFile={actions.handleDownloadFile}
      onOpenReadReceipts={handleOpenReadReceipts}
    />
  );

  const composerElement = (
    <ChatComposer
      ref={composerRef}
      isOpen={isOpen}
      activeTarget={session.activeTarget}
      activeGroupMembers={activeGroupMembers}
      isReadOnly={session.isActiveProjectGroupReadOnly}
      composerHeight={composerHeight}
      quotedMessage={quotedMessage}
      sendError={actions.sendError}
      attachmentProgress={actions.attachmentProgress}
      isSendingMessage={actions.isSendingMessage}
      isCapturingScreenshot={actions.isCapturingScreenshot}
      onClearQuote={() => setQuotedMessage(null)}
      onClearSendError={() => actions.setSendError(null)}
      onSetSendError={actions.setSendError}
      onResizeStart={handleComposerResizeStart}
      onSendPayload={actions.handleSendPayload}
      onImageUpload={actions.handleImageUpload}
      onFileUpload={actions.handleFileUpload}
      onDesktopFileUpload={actions.handleDesktopFileUpload}
      onCaptureScreenshot={actions.handleCaptureScreenshot}
    />
  );

  const modalsAndOverlays = createPortal(
    <ChatModalsAndOverlays
      currentUser={currentUser}
      users={users || []}
      projects={projects}
      localDirectory={localDirectory}
      activeTarget={session.activeTarget}
      visibleGroups={session.visibleGroups}
      conversationMessages={session.conversationMessages}
      announcements={session.announcements}
      canUserCreateGroup={canUserCreateGroup}
      canManageActiveGroupAnnouncements={session.canManageActiveGroupAnnouncements}
      isActiveProjectGroupReadOnly={session.isActiveProjectGroupReadOnly}
      shareTarget={shareTarget}
      onCloseShareTarget={() => setShareTarget(null)}
      isCreateGroupOpen={isCreateGroupOpen}
      onCloseCreateGroup={() => setIsCreateGroupOpen(false)}
      onGroupCreated={(savedGroup, savedSystemMessage) => {
        session.setGroups((prev) => [savedGroup, ...prev]);
        session.setMessages((prev) => appendUniqueMessage(prev, savedSystemMessage));
        session.selectTarget({ type: 'group', group: savedGroup });
      }}
      showChatFilesModal={showChatFilesModal}
      onCloseChatFilesModal={() => setShowChatFilesModal(false)}
      showEditGroupModal={showEditGroupModal}
      onCloseEditGroupModal={() => setShowEditGroupModal(false)}
      onGroupUpdated={actions.handleGroupUpdated}
      groupAction={groupAction}
      onCloseGroupAction={() => {
        setGroupAction(null);
        groupMoreButtonRef.current?.focus();
      }}
      onGroupTransferred={actions.handleGroupTransferred}
      onGroupDeleted={actions.handleGroupDeleted}
      showAnnouncementModal={showAnnouncementModal}
      onCloseAnnouncementModal={() => {
        setShowAnnouncementModal(false);
        setSelectedReceiptAnnouncement(null);
      }}
      onSaveAnnouncement={actions.handleSaveAnnouncement}
      onDeleteAnnouncement={actions.handleDeleteAnnouncement}
      onPinAnnouncement={actions.handlePinAnnouncement}
      showForwardModal={showForwardModal}
      forwardingMessage={forwardingMessage}
      onCloseForwardModal={() => setShowForwardModal(false)}
      onForwardMessage={actions.handleForwardMessage}
      showReadReceiptsModal={showReadReceiptsModal}
      selectedReceiptMessage={selectedReceiptMessage}
      selectedReceiptAnnouncement={selectedReceiptAnnouncement}
      onOpenAnnouncementReceipts={(ann) => {
        setSelectedReceiptMessage(null);
        setSelectedReceiptAnnouncement(ann);
        setShowReadReceiptsModal(true);
      }}
      onCloseReadReceiptsModal={() => {
        setShowReadReceiptsModal(false);
        setSelectedReceiptMessage(null);
        setSelectedReceiptAnnouncement(null);
      }}
      contextMenu={contextMenu}
      onCloseContextMenu={() => setContextMenu(null)}
      onCopyText={(t) => void actions.handleCopyText(t)}
      onCopyImage={(u) => void actions.handleCopyImage(u)}
      onCopyMessage={(m) => void actions.handleCopyMessage(m)}
      onQuoteMessage={actions.handleQuoteMessage}
      onOpenForwardModal={actions.handleOpenForwardModal}
      onCreateTaskFromMessage={actions.handleCreateTaskFromMessage}
      onDeleteMessage={(m) => void actions.handleDeleteMessage(m)}
      onDownloadFile={(m) => void actions.handleDownloadFile(m)}
      previewImage={previewImage}
      onSetPreviewImage={setPreviewImage}
    />,
    document.body
  );

  if (embedded) {
    return (
      <>
        <div className="lan-chat-workspace flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-canvas text-main">
          <div className="lan-chat-layout flex min-h-0 flex-1 overflow-hidden bg-canvas">
            <ChatWorkspaceSidebar
              currentUser={currentUser}
              activeTarget={session.activeTarget}
              conversationSearch={conversationSearch}
              onConversationSearchChange={setConversationSearch}
              workspaceOnlinePeerCount={workspaceOnlinePeerCount}
              workspaceDirectory={workspaceDirectory}
              orgTreeData={orgTreeData}
              localDirectory={localDirectory}
              directMessageViewMode={directMessageViewMode}
              onToggleDirectMessageViewMode={() => setDirectMessageViewMode((m) => (m === 'org' ? 'flat' : 'org'))}
              collapsedDeptIds={collapsedDeptIds}
              onToggleDeptCollapsed={(unitId) =>
                setCollapsedDeptIds((prev) => {
                  const next = new Set(prev);
                  if (next.has(unitId)) next.delete(unitId);
                  else next.add(unitId);
                  return next;
                })
              }
              isGroupsCollapsed={isGroupsCollapsed}
              onToggleGroupsCollapsed={() => setIsGroupsCollapsed((prev) => !prev)}
              isDirectCollapsed={isDirectCollapsed}
              onToggleDirectCollapsed={() => setIsDirectCollapsed((prev) => !prev)}
              groupsUnreadTotal={groupsUnreadTotal}
              directUnreadTotal={directUnreadTotal}
              canUserCreateGroup={canUserCreateGroup}
              unreadByKey={session.unreadByKey}
              onOpenShareMine={() => setShareTarget(currentUser)}
              onOpenCreateGroup={handleOpenCreateGroup}
              onSelectTarget={session.selectTarget}
            />
            <section className="lan-chat-stage relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-canvas" aria-label={workspaceConversationTitle}>
              {headerBar}
              <div className="lan-chat-thread-shell flex min-h-0 flex-1 flex-col overflow-hidden bg-canvas">
                {conversationView}
                {composerElement}
              </div>
            </section>
          </div>
        </div>
        {modalsAndOverlays}
      </>
    );
  }

  if (!isOpen) return null;

  return (
    <div
      className={`fixed inset-0 bg-overlay backdrop-blur-sm z-50 flex items-center justify-center transition-all ${
        isMaximized ? 'p-0 sm:p-2' : 'p-4'
      }`}
      onClick={(e) => e.stopPropagation()}
    >
      <div data-glass-surface="dialog"
        data-maximized={isMaximized || undefined}
        className={`lan-chat-modal lan-chat-dialog bg-surface border border-edge flex flex-col shadow-popover overflow-hidden animate-in fade-in zoom-in-95 duration-150 relative transition-all ${
          isMaximized ? 'w-full h-full max-w-none max-h-none rounded-none sm:rounded-2xl' : 'w-full rounded-2xl'
        }`}
      >
        <div
          onDoubleClick={() => setIsMaximized((prev) => !prev)}
          className="lan-chat-header flex-shrink-0 px-5 py-3.5 bg-canvas border-b border-edge flex items-center justify-between select-none cursor-default"
        >
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-success/10 border border-success/30 rounded-xl text-success">
              <Wifi className="w-5 h-5 motion-safe:animate-pulse" />
            </div>
            <div>
              <div className="lan-chat-title-row flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-extrabold text-main">{tr('chat:lanChatModal.lanChat')}</h2>
                <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-caption text-quiet">
                  <span className="h-1.5 w-1.5 rounded-full bg-success" />
                  {tr('chat:workspace.onlineCount', { value0: workspaceOnlinePeerCount })}
                </span>
                <span className="chat-badge-storage text-caption bg-success/20 text-success font-mono px-2 py-0.5 rounded-full border border-success/30 flex items-center gap-1">
                  <HardDrive className="w-3 h-3 text-success" />
                  {tr('chat:lanChatModal.storedLocally')}
                </span>
              </div>
              <p className="text-xs text-sub mt-0.5">{tr('chat:lanChatModal.groupChatDirectMessagesFilesAndImages')}</p>
            </div>
          </div>

          <div className="flex items-center space-x-1">
            <button
              type="button"
              onClick={() => setShareTarget(currentUser)}
              title={tr('chat:shares.mine')}
              aria-label={tr('chat:shares.mine')}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-sub transition-colors hover:bg-hover hover:text-main"
            >
              <FolderUp className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsMaximized((prev) => !prev)}
              className="flex h-8 w-8 items-center justify-center hover:bg-hover text-sub hover:text-main rounded-lg transition-colors"
              title={isMaximized ? tr('chat:lanChatModal.restoreDown') : tr('chat:lanChatModal.maximizeChat')}
              aria-label={isMaximized ? tr('chat:lanChatModal.restoreDown') : tr('chat:lanChatModal.maximizeChat')}
            >
              {isMaximized ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center hover:bg-hover text-sub hover:text-main rounded-lg transition-colors"
              title={tr('chat:lanChatModal.close')}
              aria-label={tr('chat:lanChatModal.close')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="lan-chat-layout flex-1 flex min-h-0 overflow-hidden">
          <ChatModalSidebar
            currentUser={currentUser}
            users={users || []}
            visibleGroups={session.visibleGroups}
            projectsById={session.projectsById}
            activeTarget={session.activeTarget}
            unreadByKey={session.unreadByKey}
            summaryIndex={summaryIndex}
            canUserCreateGroup={canUserCreateGroup}
            isBroadcastCollapsed={isBroadcastCollapsed}
            isGroupsCollapsed={isGroupsCollapsed}
            isNodesCollapsed={isNodesCollapsed}
            onToggleBroadcastCollapsed={() => setIsBroadcastCollapsed((p) => !p)}
            onToggleGroupsCollapsed={() => setIsGroupsCollapsed((p) => !p)}
            onToggleNodesCollapsed={() => setIsNodesCollapsed((p) => !p)}
            onOpenCreateGroup={handleOpenCreateGroup}
            onSelectTarget={session.selectTarget}
          />
          <div className="lan-chat-main-window flex-1 flex flex-col min-h-0 overflow-hidden relative">
            {headerBar}
            <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
              {conversationView}
              {composerElement}
            </div>
          </div>
        </div>
        {modalsAndOverlays}
      </div>
    </div>
  );
};
