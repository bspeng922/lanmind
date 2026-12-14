/**
 * ChatHeaderBar — Conversation header bar with group actions menu portaled to document.body.
 *
 * CALLING SPEC:
 *   <ChatHeaderBar
 *     isOpen={boolean}
 *     activeTarget={ActiveTargetType}
 *     activeProject={Project | undefined}
 *     isActiveProjectGroupReadOnly={boolean}
 *     hasUnreadAnnouncements={boolean}
 *     canManageActiveGroupMembers={boolean}
 *     canTransferOrDeleteActiveGroup={boolean}
 *     searchOpen={boolean}
 *     showGroupMembersModal={boolean}
 *     isClearingChat={boolean}
 *     groupMoreButtonRef={React.RefObject<HTMLButtonElement | null>}
 *     onToggleSearch={() => void}
 *     onOpenShareTarget={(user) => void}
 *     onOpenAnnouncements={() => void}
 *     onToggleGroupMembers={() => void}
 *     onOpenFiles={() => void}
 *     onOpenEditGroup={() => void}
 *     onClearChat={() => void}
 *     onSelectGroupAction={(action) => void}
 *   />
 */

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRightLeft,
  Eraser,
  FolderKanban,
  FolderUp,
  LockKeyhole,
  Megaphone,
  MessageSquare,
  MoreHorizontal,
  Paperclip,
  Search,
  Settings,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { tr } from '../../i18n';
import type { Project, User } from '../../types';
import type { GroupAction } from '../GroupActionModal';
import { conversationKeyForTarget, type ActiveTargetType } from './lanChatHelpers';

interface ChatHeaderBarProps {
  isOpen: boolean;
  activeTarget: ActiveTargetType;
  activeProject?: Project;
  isActiveProjectGroupReadOnly: boolean;
  hasUnreadAnnouncements: boolean;
  canManageActiveGroupMembers: boolean;
  canTransferOrDeleteActiveGroup: boolean;
  searchOpen: boolean;
  isClearingChat: boolean;
  groupMoreButtonRef: React.RefObject<HTMLButtonElement | null>;
  onToggleSearch: () => void;
  onOpenShareTarget: (user: User) => void;
  onOpenAnnouncements: () => void;
  onToggleGroupMembers: () => void;
  onOpenFiles: () => void;
  onOpenEditGroup: () => void;
  onClearChat: () => void;
  onSelectGroupAction: (action: GroupAction) => void;
}

export const ChatHeaderBar: React.FC<ChatHeaderBarProps> = ({
  isOpen,
  activeTarget,
  activeProject,
  isActiveProjectGroupReadOnly,
  hasUnreadAnnouncements,
  canManageActiveGroupMembers,
  canTransferOrDeleteActiveGroup,
  searchOpen,
  isClearingChat,
  groupMoreButtonRef,
  onToggleSearch,
  onOpenShareTarget,
  onOpenAnnouncements,
  onToggleGroupMembers,
  onOpenFiles,
  onOpenEditGroup,
  onClearChat,
  onSelectGroupAction,
}) => {
  const activeConversationKey = conversationKeyForTarget(activeTarget);
  const groupMoreRef = useRef<HTMLDivElement>(null);
  const groupMoreMenuRef = useRef<HTMLDivElement>(null);
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    placement: 'top' | 'bottom';
    theme: string | null;
  } | null>(null);

  useEffect(() => {
    setMenuPos(null);
  }, [isOpen, activeConversationKey]);

  useEffect(() => {
    if (!menuPos) return;
    groupMoreMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
    const handleOutsideClick = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!groupMoreRef.current?.contains(target) && !groupMoreMenuRef.current?.contains(target)) {
        setMenuPos(null);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuPos(null);
        groupMoreButtonRef.current?.focus();
      }
    };
    const closeOnViewport = () => setMenuPos(null);
    document.addEventListener('pointerdown', handleOutsideClick, true);
    document.addEventListener('keydown', handleEscape);
    window.addEventListener('resize', closeOnViewport);
    window.addEventListener('scroll', closeOnViewport, true);
    return () => {
      document.removeEventListener('pointerdown', handleOutsideClick, true);
      document.removeEventListener('keydown', handleEscape);
      window.removeEventListener('resize', closeOnViewport);
      window.removeEventListener('scroll', closeOnViewport, true);
    };
  }, [menuPos, groupMoreButtonRef]);

  const openGroupMoreMenu = () => {
    const trigger = groupMoreButtonRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const menuWidth = 184;
    const estimatedHeight = canTransferOrDeleteActiveGroup ? 140 : 48;
    const spaceBelow = window.innerHeight - rect.bottom;
    const placement = spaceBelow < estimatedHeight + 12 && rect.top > spaceBelow ? 'top' : 'bottom';
    const top = placement === 'top' ? Math.max(8, rect.top - 6) : Math.min(window.innerHeight - 12, rect.bottom + 6);
    const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.right - menuWidth));
    const theme = (trigger.closest('[data-theme]') as HTMLElement | null)?.getAttribute('data-theme')
      ?? document.documentElement.getAttribute('data-theme');
    setMenuPos({ top, left, placement, theme });
  };

  const toggleGroupMoreMenu = () => {
    if (menuPos) {
      setMenuPos(null);
    } else {
      openGroupMoreMenu();
    }
  };

  const showGroupMoreMenu = Boolean(menuPos);

  return (
    <div className="lan-chat-subheader flex flex-shrink-0 items-center justify-between gap-3 border-b border-edge bg-surface px-4 py-2 text-xs">
      <div className="flex items-center space-x-2 text-sub font-medium min-w-0 flex-1">
        {activeTarget.type === 'group' ? (
          <span className="text-base flex-shrink-0">{activeTarget.group.avatar || '👥'}</span>
        ) : (
          <MessageSquare className="w-4 h-4 text-info flex-shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center space-x-2">
            <strong className="subheader-title text-xs font-bold truncate">
              {activeTarget.type === 'broadcast' && tr('chat:lanChatModal.broadcastChannel2')}
              {activeTarget.type === 'user' && `${activeTarget.user.nickname} (${activeTarget.user.ip})`}
              {activeTarget.type === 'group' && activeTarget.group.name}
            </strong>
            {activeTarget.type === 'group' && (
              <span className="chat-badge-member-count text-caption bg-accent/15 text-accent px-1.5 py-0.5 rounded border border-accent/30 flex-shrink-0 font-medium">
                {tr('chat:lanChatModal.groupOf', { value0: activeTarget.group.memberIds.length })}
              </span>
            )}
            {activeTarget.type === 'group' && activeProject && (
              <span
                className="chat-badge-project text-caption bg-info/15 text-info px-1.5 py-0.5 rounded border border-info/30 flex items-center gap-1 max-w-[150px] truncate font-medium flex-shrink-0"
                title={tr('chat:lanChatModal.project2', { value0: activeProject.name })}
              >
                <FolderKanban className="w-3 h-3 shrink-0" />
                <span className="truncate">{activeProject.name}</span>
              </span>
            )}
            {isActiveProjectGroupReadOnly && (
              <span className="flex flex-shrink-0 items-center gap-1 rounded border border-warning/30 bg-warning/10 px-1.5 py-0.5 text-caption text-warning">
                <LockKeyhole className="h-3 w-3" aria-hidden="true" />
                {tr('chat:lanChatModal.leftProjectReadOnlyHistory')}
              </span>
            )}
          </div>
          {activeTarget.type === 'group' && activeTarget.group.description && (
            <div className="text-caption text-sub truncate max-w-md mt-0.5">
              {activeTarget.group.description}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center space-x-1.5 flex-shrink-0">
        {activeTarget.type === 'user' && (
          <button
            type="button"
            onClick={() => onOpenShareTarget(activeTarget.user)}
            title={tr('chat:shares.open')}
            aria-label={tr('chat:shares.open')}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-transparent bg-transparent text-sub transition-colors hover:border-subtle/50 hover:bg-hover hover:text-main"
          >
            <FolderUp className="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          onClick={onToggleSearch}
          className={`h-8 w-8 rounded-lg border flex items-center justify-center transition-colors ${
            searchOpen
              ? 'bg-info text-on-solid border-info'
              : 'bg-transparent hover:bg-hover text-info border-transparent hover:border-subtle/50'
          }`}
          title={tr('chat:lanChatModal.searchMessagesAndFilenamesInThisConversation')}
          aria-label={tr('chat:lanChatModal.searchMessagesAndFilenamesInThisConversation')}
        >
          <Search className="w-4 h-4" />
        </button>

        {activeTarget.type === 'group' && (
          <button
            type="button"
            onClick={onOpenAnnouncements}
            className="relative h-8 w-8 rounded-lg bg-transparent hover:bg-hover text-warning hover:text-warning flex items-center justify-center border border-transparent hover:border-subtle/50 transition-colors"
            title={tr('chat:lanChatModal.groupAnnouncements')}
            aria-label={tr('chat:lanChatModal.viewAndManageAnnouncements')}
          >
            <Megaphone className="w-4 h-4" />
            {hasUnreadAnnouncements && (
              <span className="absolute -top-0.5 -right-0.5 flex h-2.5 w-2.5">
                <span className="motion-safe:animate-ping absolute inline-flex h-full w-full rounded-full bg-warning opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-warning" />
              </span>
            )}
          </button>
        )}

        {activeTarget.type === 'group' && (
          <button
            type="button"
            onClick={onToggleGroupMembers}
            className="h-8 w-8 rounded-lg bg-transparent hover:bg-hover text-feature hover:text-feature flex items-center justify-center border border-transparent hover:border-subtle/50 transition-colors"
            title={canManageActiveGroupMembers ? tr('chat:lanChatModal.manageGroupMembers') : tr('chat:lanChatModal.viewGroupMembers')}
            aria-label={canManageActiveGroupMembers ? tr('chat:lanChatModal.manageGroupMembers') : tr('chat:lanChatModal.viewGroupMembers')}
          >
            <UserCheck className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          onClick={onOpenFiles}
          className="h-8 w-8 rounded-lg bg-transparent hover:bg-hover text-info hover:text-info flex items-center justify-center border border-transparent hover:border-subtle/50 transition-colors"
          title={tr('chat:lanChatModal.chatFiles')}
          aria-label={tr('chat:lanChatModal.viewConversationFiles')}
        >
          <Paperclip className="w-4 h-4" />
        </button>

        {activeTarget.type === 'group' && canManageActiveGroupMembers && (
          <button
            type="button"
            onClick={onOpenEditGroup}
            className="h-8 w-8 rounded-lg bg-transparent hover:bg-hover text-sub hover:text-main flex items-center justify-center border border-transparent hover:border-subtle/50 transition-colors"
            title={tr('chat:lanChatModal.editGroupProperties')}
            aria-label={tr('chat:lanChatModal.groupSettings')}
          >
            <Settings className="w-4 h-4" />
          </button>
        )}

        {activeTarget.type === 'group' ? (
          <div ref={groupMoreRef} className="relative">
            <button
              ref={groupMoreButtonRef}
              type="button"
              onClick={toggleGroupMoreMenu}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  openGroupMoreMenu();
                }
              }}
              className={`h-8 w-8 rounded-lg border flex items-center justify-center transition-colors ${
                showGroupMoreMenu
                  ? 'bg-hover text-main border-subtle'
                  : 'bg-transparent hover:bg-hover text-sub hover:text-main border-transparent hover:border-subtle/50'
              }`}
              title={tr('chat:lanChatModal.more')}
              aria-label={tr('chat:lanChatModal.moreGroupActions')}
              aria-haspopup="menu"
              aria-expanded={showGroupMoreMenu}
              aria-controls={showGroupMoreMenu ? 'group-more-menu' : undefined}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {showGroupMoreMenu && menuPos && typeof document !== 'undefined' && createPortal(
              <div data-glass-surface="popover"
                ref={groupMoreMenuRef}
                id="group-more-menu"
                role="menu"
                data-theme={menuPos.theme ?? undefined}
                aria-label={tr('chat:lanChatModal.groupActions')}
                style={{
                  position: 'fixed',
                  top: `${menuPos.top}px`,
                  left: `${menuPos.left}px`,
                  transform: menuPos.placement === 'top' ? 'translateY(-100%)' : undefined,
                  zIndex: 99999,
                  transition: 'none',
                  boxShadow: 'var(--popover-shadow)',
                }}
                className={`min-w-44 rounded-xl border border-edge bg-surface p-1.5 shadow-popover select-none ${
                  menuPos.placement === 'top' ? 'origin-bottom-right' : 'origin-top-right'
                }`}
                onKeyDown={(event: React.KeyboardEvent<HTMLDivElement>) => {
                  const items = Array.from<HTMLButtonElement>(
                    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'),
                  );
                  if (!items.length) return;
                  const index = items.indexOf(document.activeElement as HTMLButtonElement);
                  let nextIndex: number;
                  if (event.key === 'ArrowDown') nextIndex = (index + 1) % items.length;
                  else if (event.key === 'ArrowUp') nextIndex = (index - 1 + items.length) % items.length;
                  else if (event.key === 'Home') nextIndex = 0;
                  else if (event.key === 'End') nextIndex = items.length - 1;
                  else if (event.key === 'Tab') {
                    setMenuPos(null);
                    return;
                  } else return;
                  event.preventDefault();
                  items[nextIndex]?.focus();
                }}
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={isClearingChat}
                  onClick={() => {
                    setMenuPos(null);
                    groupMoreButtonRef.current?.focus();
                    onClearChat();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-main bg-transparent hover:bg-hover focus:bg-hover focus:outline-none disabled:cursor-wait disabled:opacity-60 transition-colors"
                >
                  <Eraser className="h-4 w-4 text-sub" />
                  <span>{isClearingChat ? tr('chat:lanChatModal.clearing') : tr('chat:lanChatModal.clearChatHistory')}</span>
                </button>
                {canTransferOrDeleteActiveGroup && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuPos(null);
                        onSelectGroupAction('transfer');
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-main bg-transparent hover:bg-hover focus:bg-hover focus:outline-none transition-colors"
                    >
                      <ArrowRightLeft className="h-4 w-4 text-warning" />
                      <span>{tr('chat:lanChatModal.transferGroup')}</span>
                    </button>
                    <div className="my-1 border-t border-edge" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuPos(null);
                        onSelectGroupAction('delete');
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-danger bg-transparent hover:bg-danger/10 focus:bg-danger/10 focus:outline-none transition-colors"
                    >
                      <Trash2 className="h-4 w-4 text-danger" />
                      <span className="font-semibold text-danger">{tr('chat:lanChatModal.deleteGroup')}</span>
                    </button>
                  </>
                )}
              </div>,
              document.body,
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={onClearChat}
            disabled={isClearingChat}
            className="chat-btn-clear h-8 w-8 rounded-lg bg-danger/10 hover:bg-danger/20 text-danger hover:text-danger flex items-center justify-center border border-danger/20 transition-colors disabled:cursor-wait disabled:opacity-60"
            title={isClearingChat ? tr('chat:lanChatModal.clearing') : tr('chat:lanChatModal.clearConversation')}
            aria-label={tr('chat:lanChatModal.clearConversation')}
          >
            <Eraser className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};
