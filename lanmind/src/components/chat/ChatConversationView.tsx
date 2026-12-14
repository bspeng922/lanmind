/**
 * ChatConversationView — Message stream, search results dropdown, pinned announcement banner, and group members overlay.
 *
 * CALLING SPEC:
 *   <ChatConversationView
 *     currentUser={currentUser}
 *     users={users}
 *     projects={projects}
 *     localDirectory={localDirectory}
 *     activeTarget={session.activeTarget}
 *     ...
 *   />
 */

import React from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { ArrowDown, MessageSquare, Search } from 'lucide-react';
import { tr } from '../../i18n';
import type {
  LanChatGroup,
  LanChatMessage,
  LanGroupAnnouncement,
  LocalDirectory,
  Project,
  User,
} from '../../types';
import { formatMessageDisplayTime } from '../../utils/chatTime';
import { GroupAnnouncementBanner } from '../GroupAnnouncementBanner';
import { GroupMemberManagementModal } from '../GroupMemberManagementModal';
import { ChatMessageRow } from './ChatMessageRow';
import type { ActiveTargetType } from './lanChatHelpers';

export interface ChatThreadRow {
  message: LanChatMessage;
  showHeader: boolean;
  dayLabel: string | null;
}

export interface ChatConversationViewProps {
  currentUser: User;
  users: User[];
  projects: Project[];
  localDirectory?: LocalDirectory;
  activeTarget: ActiveTargetType;
  usersById: Map<string, User>;
  searchOpen: boolean;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  serverSearchResults: LanChatMessage[];
  serverSearchTotal: number;
  filteredMessages: LanChatMessage[];
  onSearchResultClick: (message: LanChatMessage) => void;
  pinnedAnnouncement: LanGroupAnnouncement | null;
  totalAnnouncementsCount: number;
  showAnnouncementBanner: boolean;
  onDismissAnnouncementBanner: (groupId: string) => void;
  onOpenAnnouncementsModal: () => void;
  showGroupMembersModal: boolean;
  onCloseGroupMembersModal: () => void;
  canManageActiveGroupMembers: boolean;
  onGroupUpdated: (updatedGroup: LanChatGroup) => void;
  messagesContainerRef: React.RefObject<HTMLDivElement | null>;
  messageRowsRef: React.RefObject<HTMLDivElement | null>;
  onMessagesScroll: React.UIEventHandler<HTMLDivElement>;
  hasMoreHistory: boolean;
  loadingHistory: boolean;
  onLoadOlderHistory: () => void;
  activeUnreadIds: Set<string>;
  conversationMessages: LanChatMessage[];
  onScrollToMessage: (messageId: string) => void;
  threadRows: ChatThreadRow[];
  highlightedMessageId: string | null;
  onRegisterElement: (id: string, el: HTMLDivElement | null) => void;
  onContextMenu: (e: React.MouseEvent, msg: LanChatMessage) => void;
  onPreviewImage: (image: { url: string; name: string }) => void;
  onDownloadFile: (msg: LanChatMessage) => void;
  onOpenReadReceipts: (msg: LanChatMessage) => void;
}

export const ChatConversationView: React.FC<ChatConversationViewProps> = ({
  currentUser,
  users,
  projects,
  localDirectory,
  activeTarget,
  usersById,
  searchOpen,
  searchQuery,
  onSearchQueryChange,
  serverSearchResults,
  serverSearchTotal,
  filteredMessages,
  onSearchResultClick,
  pinnedAnnouncement,
  totalAnnouncementsCount,
  showAnnouncementBanner,
  onDismissAnnouncementBanner,
  onOpenAnnouncementsModal,
  showGroupMembersModal,
  onCloseGroupMembersModal,
  canManageActiveGroupMembers,
  onGroupUpdated,
  messagesContainerRef,
  messageRowsRef,
  onMessagesScroll,
  hasMoreHistory,
  loadingHistory,
  onLoadOlderHistory,
  activeUnreadIds,
  conversationMessages,
  onScrollToMessage,
  threadRows,
  highlightedMessageId,
  onRegisterElement,
  onContextMenu,
  onPreviewImage,
  onDownloadFile,
  onOpenReadReceipts,
}) => {
  const normalizedSearchQuery = searchQuery.trim().toLowerCase();

  return (
    <>
      {searchOpen && (
        <div className="flex-shrink-0 border-b border-edge bg-canvas/80 p-2.5 space-y-2">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-sub" />
            <input
              autoFocus
              value={searchQuery}
              onChange={(event) => onSearchQueryChange(event.target.value)}
              placeholder={tr('chat:lanChatModal.searchMessagesOrFilenames')}
              className="w-full rounded-lg border border-subtle bg-surface py-1.5 pl-9 pr-3 text-xs text-main outline-none focus:border-accent"
            />
          </div>
          {normalizedSearchQuery && (
            <div className="max-h-36 overflow-y-auto space-y-1">
              {(isTauri() ? serverSearchResults.length === 0 : filteredMessages.length === 0) ? (
                <div className="px-2 py-2 text-meta text-quiet">{tr('chat:lanChatModal.noMatchingMessages')}</div>
              ) : (
                (isTauri() ? serverSearchResults : filteredMessages.slice().reverse().slice(0, 20)).map((message) => (
                  <button
                    type="button"
                    key={message.id}
                    onClick={() => onSearchResultClick(message)}
                    className="w-full rounded-md border border-edge bg-surface/60 px-2 py-1.5 text-left hover:bg-hover"
                  >
                    <div className="flex items-center justify-between gap-2 text-caption text-quiet">
                      <span className="truncate">{message.senderName}</span>
                      <span className="flex-shrink-0 font-mono">{formatMessageDisplayTime(message.timestamp, message.id)}</span>
                    </div>
                    <div className="truncate text-xs text-main">{message.fileName || message.content}</div>
                  </button>
                ))
              )}
              {isTauri() && serverSearchTotal > serverSearchResults.length && (
                <div className="px-2 py-1 text-caption text-quiet">
                  {tr('chat:lanChatModal.showingOf', { value0: serverSearchResults.length, value1: serverSearchTotal })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {activeTarget.type === 'group' && pinnedAnnouncement && showAnnouncementBanner && (
        <div className="flex-shrink-0">
          <GroupAnnouncementBanner
            pinnedAnnouncement={pinnedAnnouncement}
            totalAnnouncementsCount={totalAnnouncementsCount}
            onOpenAnnouncementsModal={onOpenAnnouncementsModal}
            onDismiss={() => onDismissAnnouncementBanner(activeTarget.group.id)}
          />
        </div>
      )}

      {showGroupMembersModal && activeTarget.type === 'group' && (
        <GroupMemberManagementModal
          isOpen={showGroupMembersModal}
          onClose={onCloseGroupMembersModal}
          group={activeTarget.group}
          currentUser={currentUser}
          users={users}
          projects={projects}
          localDirectory={localDirectory}
          canManage={canManageActiveGroupMembers}
          onGroupUpdated={onGroupUpdated}
        />
      )}

      <div ref={messagesContainerRef} onScroll={onMessagesScroll}
        className="relative flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-4 py-3 scroll-auto [overflow-anchor:none]">
        {hasMoreHistory && !loadingHistory && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={onLoadOlderHistory}
              className="glass-action rounded-full border border-subtle bg-surface px-3 py-1 text-caption text-sub transition-colors hover:bg-hover hover:text-main"
            >
              {tr('chat:workspace.loadOlder')}
            </button>
          </div>
        )}
        {loadingHistory && (
          <div className="sticky top-0 z-10 mx-auto w-fit rounded-full border border-edge bg-surface/95 px-3 py-1 text-caption text-sub shadow-soft">
            {tr('chat:lanChatModal.loadingEarlierMessages')}
          </div>
        )}
        {activeUnreadIds.size > 0 && (
          <button
            type="button"
            onClick={() => {
              const firstUnread = conversationMessages.find((m) => activeUnreadIds.has(m.id));
              if (firstUnread) onScrollToMessage(firstUnread.id);
            }}
            className="sticky bottom-2 z-10 mr-1 ml-auto flex items-center gap-1.5 rounded-full bg-info px-3 py-1.5 text-meta font-semibold text-on-solid shadow-soft transition hover:opacity-90"
          >
            <ArrowDown className="h-3.5 w-3.5" />
            {activeUnreadIds.size > 99 ? '99+' : activeUnreadIds.size} {tr('chat:lanChatModal.newMessages')}
          </button>
        )}
        {threadRows.length === 0 && !loadingHistory ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-lg border border-subtle bg-surface text-quiet">
              <MessageSquare className="h-5 w-5" />
            </div>
            <p className="text-xs font-medium text-sub">{tr('chat:workspace.emptyConversationTitle')}</p>
            <p className="mt-1 max-w-sm text-meta leading-5 text-quiet">{tr('chat:workspace.emptyConversationHint')}</p>
          </div>
        ) : (
          <div ref={messageRowsRef} className="flex shrink-0 flex-col gap-1">
            {threadRows.map((row) => (
            <React.Fragment key={row.message.id}>
              {row.dayLabel && (
                <div className="my-2 flex select-none items-center gap-2">
                  <span className="h-px flex-1 bg-subtle" />
                  <span className="rounded-full border border-subtle bg-surface px-2 py-0.5 text-caption text-quiet">
                    {row.dayLabel}
                  </span>
                  <span className="h-px flex-1 bg-subtle" />
                </div>
              )}
              <ChatMessageRow
                message={row.message}
                showHeader={row.showHeader}
                currentUser={currentUser}
                senderUser={usersById.get(row.message.senderId)}
                activeTargetType={activeTarget.type}
                activePeerId={activeTarget.type === 'user' ? activeTarget.user.id : undefined}
                activeGroupMemberIds={activeTarget.type === 'group' ? activeTarget.group.memberIds : undefined}
                isHighlighted={highlightedMessageId === row.message.id}
                onRegisterElement={onRegisterElement}
                onContextMenu={onContextMenu}
                onPreviewImage={onPreviewImage}
                onDownloadFile={onDownloadFile}
                onOpenReadReceipts={onOpenReadReceipts}
              />
            </React.Fragment>
            ))}
          </div>
        )}
      </div>
    </>
  );
};
