/**
 * ChatModalsAndOverlays — Auxiliary dialogs, context menu portal, and image lightbox for LAN Chat.
 *
 * CALLING SPEC:
 *   <ChatModalsAndOverlays ... />
 */

import React from 'react';
import { createPortal } from 'react-dom';
import { CalendarPlus, Copy, Forward, Reply, Trash2, X, ZoomIn } from 'lucide-react';
import { tr } from '../../i18n';
import type {
  LanChatGroup,
  LanChatMessage,
  LanGroupAnnouncement,
  LocalDirectory,
  Project,
  User,
} from '../../types';
import { ChatFilesModal } from '../ChatFilesModal';
import { CreateGroupModal } from '../CreateGroupModal';
import { EditGroupModal } from '../EditGroupModal';
import { ForwardMessageModal } from '../ForwardMessageModal';
import { GroupActionModal, type GroupAction } from '../GroupActionModal';
import { GroupAnnouncementModal } from '../GroupAnnouncementModal';
import { ReadReceiptsModal } from '../ReadReceiptsModal';
import { SharedFilesModal } from '../SharedFilesModal';
import type { ActiveTargetType } from './lanChatHelpers';

export interface ChatContextMenuState {
  x: number;
  y: number;
  message: LanChatMessage;
  selectedText?: string;
  theme?: string | null;
}

interface ChatModalsAndOverlaysProps {
  currentUser: User;
  users: User[];
  projects: Project[];
  localDirectory: LocalDirectory;
  activeTarget: ActiveTargetType;
  visibleGroups: LanChatGroup[];
  conversationMessages: LanChatMessage[];
  announcements: LanGroupAnnouncement[];
  canUserCreateGroup: boolean;
  canManageActiveGroupAnnouncements: boolean;
  isActiveProjectGroupReadOnly: boolean;
  shareTarget: User | null;
  onCloseShareTarget: () => void;
  isCreateGroupOpen: boolean;
  onCloseCreateGroup: () => void;
  onGroupCreated: (savedGroup: LanChatGroup, systemMessage: LanChatMessage) => void;
  showChatFilesModal: boolean;
  onCloseChatFilesModal: () => void;
  showEditGroupModal: boolean;
  onCloseEditGroupModal: () => void;
  onGroupUpdated: (updatedGroup: LanChatGroup) => void;
  groupAction: GroupAction | null;
  onCloseGroupAction: () => void;
  onGroupTransferred: (updatedGroup: LanChatGroup) => void;
  onGroupDeleted: (groupId: string) => void;
  showAnnouncementModal: boolean;
  onCloseAnnouncementModal: () => void;
  onSaveAnnouncement: (data: Partial<LanGroupAnnouncement>) => Promise<void>;
  onDeleteAnnouncement: (id: string) => Promise<void>;
  onPinAnnouncement: (id: string, pinned: boolean) => Promise<void>;
  showForwardModal: boolean;
  forwardingMessage: LanChatMessage | null;
  onCloseForwardModal: () => void;
  onForwardMessage: (targetType: 'user' | 'group' | 'broadcast', targetId: string) => Promise<void>;
  showReadReceiptsModal: boolean;
  selectedReceiptMessage: LanChatMessage | null;
  selectedReceiptAnnouncement: LanGroupAnnouncement | null;
  onOpenAnnouncementReceipts: (ann: LanGroupAnnouncement) => void;
  onCloseReadReceiptsModal: () => void;
  contextMenu: ChatContextMenuState | null;
  onCloseContextMenu: () => void;
  onCopyText: (text: string) => void;
  onCopyImage: (url: string) => void;
  onCopyMessage: (msg: LanChatMessage) => void;
  onQuoteMessage: (msg: LanChatMessage) => void;
  onOpenForwardModal: (msg: LanChatMessage) => void;
  onCreateTaskFromMessage: (msg: LanChatMessage) => void;
  onDeleteMessage: (msg: LanChatMessage) => void;
  onDownloadFile: (msg: LanChatMessage) => void;
  previewImage: { url: string; name: string } | null;
  onSetPreviewImage: (img: { url: string; name: string } | null) => void;
}

export const ChatModalsAndOverlays: React.FC<ChatModalsAndOverlaysProps> = ({
  currentUser,
  users,
  projects,
  localDirectory,
  activeTarget,
  visibleGroups,
  conversationMessages,
  announcements,
  canUserCreateGroup,
  canManageActiveGroupAnnouncements,
  isActiveProjectGroupReadOnly,
  shareTarget,
  onCloseShareTarget,
  isCreateGroupOpen,
  onCloseCreateGroup,
  onGroupCreated,
  showChatFilesModal,
  onCloseChatFilesModal,
  showEditGroupModal,
  onCloseEditGroupModal,
  onGroupUpdated,
  groupAction,
  onCloseGroupAction,
  onGroupTransferred,
  onGroupDeleted,
  showAnnouncementModal,
  onCloseAnnouncementModal,
  onSaveAnnouncement,
  onDeleteAnnouncement,
  onPinAnnouncement,
  showForwardModal,
  forwardingMessage,
  onCloseForwardModal,
  onForwardMessage,
  showReadReceiptsModal,
  selectedReceiptMessage,
  selectedReceiptAnnouncement,
  onOpenAnnouncementReceipts,
  onCloseReadReceiptsModal,
  contextMenu,
  onCloseContextMenu,
  onCopyText,
  onCopyImage,
  onCopyMessage,
  onQuoteMessage,
  onOpenForwardModal,
  onCreateTaskFromMessage,
  onDeleteMessage,
  onDownloadFile,
  previewImage,
  onSetPreviewImage,
}) => {
  const activeGroupMemberIds = activeTarget.type === 'group' ? new Set(activeTarget.group.memberIds) : null;
  const activeGroupMembers = activeGroupMemberIds
    ? users.filter((u) => activeGroupMemberIds.has(u.id))
    : users;

  return (
    <>
      {shareTarget && <SharedFilesModal key={shareTarget.id} user={shareTarget} currentUser={currentUser} onClose={onCloseShareTarget} />}

      <CreateGroupModal
        isOpen={isCreateGroupOpen}
        onClose={onCloseCreateGroup}
        currentUser={currentUser}
        users={users}
        projects={projects}
        localDirectory={localDirectory}
        canUserCreateGroup={canUserCreateGroup}
        onGroupCreated={onGroupCreated}
      />

      <ChatFilesModal
        isOpen={showChatFilesModal}
        onClose={onCloseChatFilesModal}
        messages={conversationMessages}
        onDownloadFile={onDownloadFile}
        onPreviewImage={(url) => onSetPreviewImage({ url, name: tr('chat:lanChatModal.imagePreview') })}
      />

      {activeTarget.type === 'group' && (
        <EditGroupModal
          isOpen={showEditGroupModal}
          onClose={onCloseEditGroupModal}
          group={activeTarget.group}
          projects={projects}
          currentUser={currentUser}
          onGroupUpdated={onGroupUpdated}
        />
      )}

      {activeTarget.type === 'group' && groupAction && (
        <GroupActionModal
          key={`${activeTarget.group.id}:${groupAction}`}
          action={groupAction}
          onClose={onCloseGroupAction}
          group={activeTarget.group}
          projects={projects}
          users={users}
          currentUser={currentUser}
          isProjectReadOnly={isActiveProjectGroupReadOnly}
          onGroupTransferred={onGroupTransferred}
          onGroupDeleted={onGroupDeleted}
        />
      )}

      {activeTarget.type === 'group' && (
        <GroupAnnouncementModal
          isOpen={showAnnouncementModal}
          onClose={onCloseAnnouncementModal}
          group={activeTarget.group}
          currentUserId={currentUser.id}
          currentUserDisplayName={currentUser.nickname || currentUser.username}
          groupMembers={activeGroupMembers}
          announcements={announcements}
          canManage={canManageActiveGroupAnnouncements}
          onSaveAnnouncement={onSaveAnnouncement}
          onDeleteAnnouncement={onDeleteAnnouncement}
          onPinAnnouncement={onPinAnnouncement}
          onViewReadReceipts={onOpenAnnouncementReceipts}
        />
      )}

      <ForwardMessageModal
        isOpen={showForwardModal}
        onClose={onCloseForwardModal}
        message={forwardingMessage}
        users={users}
        groups={visibleGroups}
        currentUserId={currentUser.id}
        onForward={onForwardMessage}
      />

      <ReadReceiptsModal
        isOpen={showReadReceiptsModal}
        onClose={onCloseReadReceiptsModal}
        message={selectedReceiptMessage}
        targetTitle={
          selectedReceiptAnnouncement
            ? tr('chat:lanChatModal.announcementReadReceipts', { value0: selectedReceiptAnnouncement.title })
            : undefined
        }
        targetContent={selectedReceiptAnnouncement?.content}
        readBy={selectedReceiptAnnouncement ? selectedReceiptAnnouncement.readBy : undefined}
        authorId={selectedReceiptAnnouncement ? selectedReceiptAnnouncement.authorId : undefined}
        groupMembers={activeGroupMembers}
        currentUserId={currentUser.id}
      />

      {contextMenu && typeof document !== 'undefined' && createPortal(
        <div data-glass-surface="popover"
          role="menu"
          data-theme={contextMenu.theme ?? undefined}
          aria-label={tr('chat:lanChatModal.groupActions')}
          className="chat-context-menu fixed z-[99999] min-w-[130px] origin-top-left rounded-xl border border-edge bg-surface p-1.5 shadow-popover select-none"
          style={{
            top: contextMenu.y,
            left: contextMenu.x,
            transition: 'none',
            boxShadow: 'var(--popover-shadow)',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.selectedText && (
            <button
              type="button"
              role="menuitem"
              onClick={() => onCopyText(contextMenu.selectedText!)}
              className="flex w-full items-center space-x-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-accent bg-accent/10 hover:bg-accent/20 transition-colors"
            >
              <Copy className="h-3.5 w-3.5 text-accent" />
              <span className="truncate">复制选中文本</span>
            </button>
          )}
          {contextMenu.message.type === 'image' && contextMenu.message.fileUrl && (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => onCopyImage(contextMenu.message.fileUrl!)}
                className="flex w-full items-center space-x-2 rounded-lg px-2.5 py-2 text-xs text-main bg-transparent hover:bg-hover focus:bg-hover transition-colors"
              >
                <Copy className="h-3.5 w-3.5 text-feature" />
                <span>复制图片</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onSetPreviewImage({
                    url: contextMenu.message.fileUrl!,
                    name: contextMenu.message.fileName || contextMenu.message.content || '图片',
                  });
                  onCloseContextMenu();
                }}
                className="flex w-full items-center space-x-2 rounded-lg px-2.5 py-2 text-xs text-main bg-transparent hover:bg-hover focus:bg-hover transition-colors"
              >
                <ZoomIn className="h-3.5 w-3.5 text-info" />
                <span>预览图片</span>
              </button>
            </>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => onCopyMessage(contextMenu.message)}
            className="flex w-full items-center space-x-2 rounded-lg px-2.5 py-2 text-xs text-main bg-transparent hover:bg-hover focus:bg-hover focus:outline-none transition-colors"
          >
            <Copy className="h-3.5 w-3.5 text-sub" />
            <span>{contextMenu.selectedText ? '复制整条消息' : tr('chat:lanChatModal.copy')}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => onQuoteMessage(contextMenu.message)}
            className="flex w-full items-center space-x-2 rounded-lg px-2.5 py-2 text-xs text-main bg-transparent hover:bg-hover focus:bg-hover focus:outline-none transition-colors"
          >
            <Reply className="h-3.5 w-3.5 text-info" />
            <span>{tr('chat:lanChatModal.reply2')}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => onOpenForwardModal(contextMenu.message)}
            className="flex w-full items-center space-x-2 rounded-lg px-2.5 py-2 text-xs text-main bg-transparent hover:bg-hover focus:bg-hover focus:outline-none transition-colors"
          >
            <Forward className="h-3.5 w-3.5 text-feature" />
            <span>{tr('chat:lanChatModal.forward')}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => onCreateTaskFromMessage(contextMenu.message)}
            className="flex w-full items-center space-x-2 rounded-lg px-2.5 py-2 text-xs text-main bg-transparent hover:bg-hover focus:bg-hover focus:outline-none transition-colors"
          >
            <CalendarPlus className="h-3.5 w-3.5 text-success" />
            <span>{tr('chat:lanChatModal.schedule')}</span>
          </button>
          <div className="my-1 border-t border-edge" />
          <button
            type="button"
            role="menuitem"
            onClick={() => onDeleteMessage(contextMenu.message)}
            className="flex w-full items-center space-x-2 rounded-lg px-2.5 py-2 text-xs text-danger bg-transparent hover:bg-danger/10 focus:bg-danger/10 focus:outline-none transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5 text-danger" />
            <span className="font-semibold text-danger">{tr('chat:lanChatModal.delete')}</span>
          </button>
        </div>,
        document.body,
      )}

      {previewImage && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-overlay p-6 backdrop-blur-sm"
          onClick={(e) => {
            e.stopPropagation();
            onSetPreviewImage(null);
          }}
          role="dialog"
          aria-modal="true"
          aria-label={tr('chat:lanChatModal.chatImagePreview')}
        >
          <div
            className="relative flex max-h-full max-w-full flex-col items-center"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => onSetPreviewImage(null)}
              className="absolute -right-3 -top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-subtle bg-surface text-main shadow-popover transition-colors hover:bg-hover hover:text-main"
              title={tr('chat:lanChatModal.closePreview')}
            >
              <X className="h-5 w-5" />
            </button>
            <img
              src={previewImage.url}
              alt={previewImage.name}
              className="max-h-[calc(100vh-7rem)] max-w-[calc(100vw-5rem)] rounded-lg object-contain shadow-popover"
            />
            <div className="mt-3 max-w-[min(80vw,720px)] truncate rounded-md bg-surface/90 px-3 py-1.5 text-xs text-main">
              {previewImage.name}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
