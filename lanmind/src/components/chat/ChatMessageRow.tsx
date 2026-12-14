import { UiGlassButton } from '../ui/UiGlassButton';
/**
 * ChatMessageRow — Memoized individual message bubble/card for LAN Chat streams.
 *
 * CALLING SPEC:
 *   <ChatMessageRow
 *     message={LanChatMessage}
 *     showHeader={boolean}
 *     currentUser={User}
 *     senderUser={User | undefined}
 *     activeTargetType="broadcast" | "user" | "group"
 *     activePeerId={string | undefined}
 *     activeGroupMemberIds={string[] | undefined}
 *     isHighlighted={boolean}
 *     onRegisterElement={(id, el) => ...}
 *     onContextMenu={(e, msg) => ...}
 *     onPreviewImage={(img) => ...}
 *     onDownloadFile={(msg) => ...}
 *     onOpenReadReceipts={(msg) => ...}
 *   />
 */

import React, { useCallback } from 'react';
import { Download, FileText, Reply, ZoomIn } from 'lucide-react';
import { VaultShareCard } from '../../../plugins/password-vault/components/ShareCard';
import { tr } from '../../i18n';
import type { LanChatMessage, User } from '../../types';
import { isUserMentioned } from '../../utils/chatMentions';
import { formatMessageDisplayTime } from '../../utils/chatTime';
import { ChatMessageText } from '../ChatMessageText';

interface ChatMessageRowProps {
  message: LanChatMessage;
  showHeader: boolean;
  currentUser: User;
  senderUser: User | undefined;
  activeTargetType: 'broadcast' | 'user' | 'group';
  activePeerId?: string;
  activeGroupMemberIds?: string[];
  isHighlighted: boolean;
  onRegisterElement: (id: string, element: HTMLDivElement | null) => void;
  onContextMenu: (e: React.MouseEvent, msg: LanChatMessage) => void;
  onPreviewImage: (image: { url: string; name: string }) => void;
  onDownloadFile: (msg: LanChatMessage) => void;
  onOpenReadReceipts: (msg: LanChatMessage) => void;
}

const QuotedPreview: React.FC<{ msg: LanChatMessage; isSelf: boolean }> = ({ msg, isSelf }) => {
  if (!msg.replyTo) return null;
  return (
    <div
      className={`mb-2 rounded-lg border-l-2 p-1.5 px-2.5 text-left text-xs ${
        isSelf ? 'chat-quote-self' : 'chat-quote-other'
      }`}
    >
      <div
        className={`text-caption font-semibold mb-0.5 flex items-center gap-1 ${
          isSelf ? 'chat-quote-author-self' : 'chat-quote-author-other'
        }`}
      >
        <Reply className="w-3 h-3 flex-shrink-0" />
        <span>@{msg.replyTo.senderName}</span>
      </div>
      <div className="truncate text-meta opacity-90">
        {msg.replyTo.type === 'file' ? tr('chat:lanChatModal.file', { value0: msg.replyTo.content }) : msg.replyTo.content}
      </div>
    </div>
  );
};

export const ChatMessageRow: React.FC<ChatMessageRowProps> = React.memo(({
  message: msg,
  showHeader,
  currentUser,
  senderUser,
  activeTargetType,
  activePeerId,
  activeGroupMemberIds,
  isHighlighted,
  onRegisterElement,
  onContextMenu,
  onPreviewImage,
  onDownloadFile,
  onOpenReadReceipts,
}) => {
  const isSelf = msg.senderId === currentUser.id;
  const register = useCallback((element: HTMLDivElement | null) => onRegisterElement(msg.id, element), [msg.id, onRegisterElement]);
  const latestSender = isSelf ? currentUser : senderUser;
  const resolvedAvatar = latestSender?.avatar || msg.senderAvatar;
  const isImgAvatar =
    resolvedAvatar &&
    (resolvedAvatar.startsWith('data:image') || resolvedAvatar.startsWith('http'));
  const senderDisplayName =
    latestSender?.nickname || latestSender?.username || msg.senderName;
  const isMentionedToMe =
    !isSelf &&
    isUserMentioned(msg, currentUser.id, currentUser.nickname, currentUser.username);

  return (
    <div
      ref={register}
      data-chat-message-id={msg.id}
      className={`flex items-start gap-2.5 group relative transition-shadow ${
        isHighlighted ? 'rounded-xl ring-2 ring-info/80 ring-offset-2 ring-offset-canvas' : ''
      } ${isSelf ? 'flex-row-reverse' : 'flex-row'}`}
    >
      <span data-chat-read-marker aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 size-px" />
      <div
        aria-hidden={!showHeader}
        className={`w-7 h-7 rounded-xl flex items-center justify-center text-xs overflow-hidden flex-shrink-0 mt-0.5 border shadow-soft font-bold ${
          showHeader ? '' : 'invisible'
        }`}
        style={{
          backgroundColor: isSelf ? 'var(--accent-subtle)' : 'var(--bg-hover)',
          borderColor: isSelf ? 'color-mix(in srgb, var(--accent) 40%, transparent)' : 'var(--border-subtle)',
          color: isSelf ? 'var(--accent)' : 'var(--text-main)',
        }}
      >
        {isImgAvatar ? (
          <img
            src={resolvedAvatar}
            alt={senderDisplayName}
            className="w-full h-full object-cover"
          />
        ) : (
          resolvedAvatar || senderDisplayName.charAt(0)
        )}
      </div>

      <div
        className={`max-w-[75%] space-y-1 flex flex-col ${
          isSelf ? 'items-end' : 'items-start'
        }`}
      >
        {showHeader && (
          <div
            className={`flex items-center space-x-2 text-caption text-sub ${
              isSelf ? 'flex-row-reverse space-x-reverse' : ''
            }`}
          >
            <span className="font-semibold" style={{ color: isSelf ? 'var(--accent)' : 'var(--text-main)' }}>
              {senderDisplayName}
            </span>
            {isMentionedToMe && (
              <span className="inline-flex items-center rounded-full bg-warning/20 border border-warning/35 px-1.5 py-0.5 text-[11px] font-bold text-warning motion-safe:animate-pulse">
                {tr('chat:lanChatModal.mentionedMeTag')}
              </span>
            )}
            <span className="font-mono tabular-nums text-quiet">
              {formatMessageDisplayTime(msg.timestamp, msg.id)}
            </span>
          </div>
        )}

        {msg.type === 'vault_share' && <VaultShareCard message={msg} currentUserId={currentUser.id} />}

        {msg.type === 'text' && (
          <div
            onContextMenu={(e) => onContextMenu(e, msg)}
            data-selectable="true"
            className={`chat-bubble chat-message-text px-4 py-2.5 rounded-2xl inline-block break-words max-w-full text-left transition-colors select-text cursor-text ${
              isSelf ? 'chat-bubble-self rounded-br-xs' : 'chat-bubble-other rounded-bl-xs'
            } ${isMentionedToMe ? 'ring-2 ring-warning/60 shadow-md bg-warning/5' : ''}`}
          >
            <QuotedPreview msg={msg} isSelf={isSelf} />
            <div className="select-text cursor-text" data-selectable="true">
              <ChatMessageText
                content={msg.content}
                messageId={msg.id}
                timestamp={msg.timestamp}
                canAcceptInvite={!isSelf && msg.receiverId === currentUser.id && !msg.groupId}
                currentUserId={currentUser.id}
                currentUserNickname={currentUser.nickname}
                currentUserUsername={currentUser.username}
              />
            </div>
          </div>
        )}

        {msg.type === 'image' && (
          <div
            onContextMenu={(e) => onContextMenu(e, msg)}
            data-selectable="true"
            className="chat-media-card p-2 rounded-xl inline-block max-w-sm text-left select-auto"
          >
            <QuotedPreview msg={msg} isSelf={isSelf} />
            {msg.fileUrl ? (
              <button
                type="button"
                className="group relative block overflow-hidden rounded-lg transition-transform hover:scale-[1.01] focus:outline-none focus:ring-2 focus:ring-info"
                onClick={() =>
                  onPreviewImage({
                    url: msg.fileUrl!,
                    name: msg.fileName || msg.content || tr('chat:lanChatModal.chatImage'),
                  })
                }
                title={tr('chat:lanChatModal.previewImage')}
              >
                <img
                  src={msg.fileUrl}
                  alt={msg.fileName || tr('chat:lanChatModal.chatImage')}
                  className="max-h-52 w-auto object-contain transition-opacity group-hover:opacity-90"
                />
                <span className="absolute inset-0 flex items-center justify-center bg-canvas/0 text-main opacity-0 transition-all group-hover:bg-hover/30 group-hover:opacity-100">
                  <ZoomIn className="h-5 w-5" />
                </span>
              </button>
            ) : (
              <div className="text-xs text-sub p-2">{tr('chat:lanChatModal.imageFile', { value0: msg.content })}</div>
            )}
            <div className="chat-media-meta mt-1 flex items-center justify-between text-caption text-sub">
              <span className="truncate max-w-[150px]">{msg.fileName}</span>
              <span className="font-mono">{msg.fileSize}</span>
            </div>
          </div>
        )}

        {msg.type === 'file' && (
          <div
            onContextMenu={(e) => onContextMenu(e, msg)}
            className="chat-media-card p-3 rounded-xl inline-flex flex-col space-y-2 max-w-sm text-left"
          >
            <QuotedPreview msg={msg} isSelf={isSelf} />
            <div className="flex items-center space-x-3">
              <div className="p-2.5 bg-accent/15 text-accent rounded-lg flex-shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="chat-file-title text-xs font-bold truncate">
                  {msg.fileName || msg.content}
                </div>
                <div className="chat-file-size text-caption text-sub font-mono mt-0.5">
                  {msg.fileSize || tr('chat:lanChatModal.sendFile')}
                </div>
              </div>
              {msg.fileUrl && msg.fileUrl !== '#' && (
                <UiGlassButton
                  type="button"
                  onClick={() => onDownloadFile(msg)}
                  className="theme-btn-primary p-1.5 rounded-lg transition-colors flex-shrink-0"
                  title={tr('chat:lanChatModal.downloadLanFile')}
                >
                  <Download className="w-4 h-4" />
                </UiGlassButton>
              )}
            </div>
          </div>
        )}

        {isSelf && (
          <div className="flex items-center justify-end space-x-1 text-caption select-none mt-0.5">
            {activeTargetType === 'user' && activePeerId ? (
              Array.isArray(msg.readBy) && msg.readBy.includes(activePeerId) ? (
                <span className="text-success font-medium" title={tr('chat:lanChatModal.readByRecipient')}>
                  {tr('chat:lanChatModal.read')}
                </span>
              ) : (
                <span className="text-quiet" title={tr('chat:lanChatModal.notReadByRecipient')}>
                  {tr('chat:lanChatModal.unread')}
                </span>
              )
            ) : activeTargetType === 'group' ? (
              (() => {
                const memberIds = Array.isArray(activeGroupMemberIds)
                  ? activeGroupMemberIds.filter((id) => id !== currentUser.id)
                  : [];
                const readCount = (msg.readBy || []).filter(
                  (id) => id !== currentUser.id && memberIds.includes(id),
                ).length;
                const unreadCount = Math.max(0, memberIds.length - readCount);
                const allRead = unreadCount === 0 && memberIds.length > 0;

                return (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenReadReceipts(msg);
                    }}
                    className={`hover:underline cursor-pointer font-medium transition-colors ${
                      allRead ? 'text-success' : 'text-warning'
                    }`}
                    title={tr('chat:lanChatModal.viewGroupReadReceipts')}
                  >
                    {allRead
                      ? tr('chat:lanChatModal.everyoneHasRead')
                      : tr('chat:lanChatModal.unread2', { value0: unreadCount })}
                  </button>
                );
              })()
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
});
