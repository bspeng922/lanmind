/**
 * ChatSidebars — Workspace full-page sidebar and Modal compact sidebar for LAN Chat.
 *
 * CALLING SPEC:
 *   <ChatWorkspaceSidebar ... />  // 280px conversation list + org tree
 *   <ChatModalSidebar ... />      // compact modal sidebar
 */

import React from 'react';
import {
  Building2,
  ChevronDown,
  ChevronRight,
  FolderKanban,
  FolderTree,
  FolderUp,
  HardDrive,
  MessageSquare,
  Plus,
  Search,
  Users,
  X,
} from 'lucide-react';
import { tr } from '../../i18n';
import type { LanChatGroup, LocalDirectory, Project, User } from '../../types';
import {
  formatConversationStamp,
  type ActiveTargetType,
  type MessageSummaryIndex,
  type OrgTreeNode,
  type WorkspaceDirectory,
} from './lanChatHelpers';

interface ConversationRowOptions {
  key: string;
  title: string;
  subtitle: string;
  avatar: React.ReactNode;
  selected: boolean;
  unread: number;
  hasMention?: boolean;
  online?: boolean;
  lastStamp?: string;
  onSelect: () => void;
}

const renderConversationRow = (options: ConversationRowOptions) => (
  <button
    key={options.key}
    type="button"
    onClick={options.onSelect}
    data-active={options.selected}
    className={`relative flex w-full min-w-0 items-center gap-2 rounded-xl border px-2 py-1.5 text-left transition-all ${
      options.selected
        ? 'border-accent/40 bg-accent/15 shadow-2xs ring-1 ring-accent/15'
        : 'border-transparent hover:bg-hover/70'
    }`}
  >
    <span
      aria-hidden="true"
      className={`h-5 w-[3px] flex-shrink-0 rounded-full transition-colors ${
        options.selected ? 'bg-accent' : 'bg-transparent'
      }`}
    />
    <span className="relative flex h-7 w-7 flex-shrink-0 items-center justify-center overflow-hidden rounded-lg border border-subtle bg-card text-xs">
      {options.avatar}
      {options.online !== undefined && (
        <span
          className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-card ${
            options.online ? 'bg-success' : 'bg-muted'
          }`}
        />
      )}
    </span>
    <span className="min-w-0 flex-1">
      <span className="flex items-center gap-1">
        <span className="truncate text-xs font-medium text-main">{options.title}</span>
        {options.hasMention && (
          <span className="flex-shrink-0 rounded border border-warning/30 bg-warning/10 px-1 text-[9px] font-semibold text-warning">
            {tr('chat:lanChatModal.mentionedMeTag')}
          </span>
        )}
      </span>
      <span className="mt-0.5 block truncate text-meta text-quiet">{options.subtitle}</span>
    </span>
    <span className="flex flex-shrink-0 flex-col items-end gap-0.5">
      {options.lastStamp ? (
        <span className="whitespace-nowrap font-mono text-caption text-quiet">{options.lastStamp}</span>
      ) : null}
      {options.unread > 0 ? (
        <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[9px] font-bold text-on-solid">
          {options.unread > 99 ? '99+' : options.unread}
        </span>
      ) : null}
    </span>
  </button>
);

interface ChatWorkspaceSidebarProps {
  currentUser: User;
  activeTarget: ActiveTargetType;
  conversationSearch: string;
  onConversationSearchChange: (val: string) => void;
  workspaceOnlinePeerCount: number;
  workspaceDirectory: WorkspaceDirectory;
  orgTreeData: OrgTreeNode[];
  localDirectory: LocalDirectory;
  directMessageViewMode: 'org' | 'flat';
  onToggleDirectMessageViewMode: () => void;
  collapsedDeptIds: Set<string>;
  onToggleDeptCollapsed: (unitId: string) => void;
  isGroupsCollapsed: boolean;
  onToggleGroupsCollapsed: () => void;
  isDirectCollapsed: boolean;
  onToggleDirectCollapsed: () => void;
  groupsUnreadTotal: number;
  directUnreadTotal: number;
  canUserCreateGroup: boolean;
  unreadByKey: Map<string, number>;
  onOpenShareMine: () => void;
  onOpenCreateGroup: () => void;
  onSelectTarget: (target: ActiveTargetType) => void;
}

export const ChatWorkspaceSidebar: React.FC<ChatWorkspaceSidebarProps> = ({
  currentUser,
  activeTarget,
  conversationSearch,
  onConversationSearchChange,
  workspaceOnlinePeerCount,
  workspaceDirectory,
  orgTreeData,
  localDirectory,
  directMessageViewMode,
  onToggleDirectMessageViewMode,
  collapsedDeptIds,
  onToggleDeptCollapsed,
  isGroupsCollapsed,
  onToggleGroupsCollapsed,
  isDirectCollapsed,
  onToggleDirectCollapsed,
  groupsUnreadTotal,
  directUnreadTotal,
  canUserCreateGroup,
  unreadByKey,
  onOpenShareMine,
  onOpenCreateGroup,
  onSelectTarget,
}) => {
  const renderOrgTreeNode = (node: OrgTreeNode, depth = 0): React.ReactNode => {
    const isCollapsed = collapsedDeptIds.has(node.unitId);
    const hasSubtree = node.peers.length > 0 || node.children.length > 0;
    if (conversationSearch && node.totalCount === 0) return null;

    return (
      <div key={node.unitId} className="space-y-0.5 pt-0.5">
        <button
          type="button"
          onClick={() => onToggleDeptCollapsed(node.unitId)}
          style={{ paddingLeft: `${4 + depth * 10}px` }}
          className="flex w-full items-center justify-between pr-1.5 py-1 text-left text-meta font-medium text-sub hover:text-main rounded-lg hover:bg-hover/60 transition-colors"
        >
          <span className="flex items-center gap-1.5 truncate min-w-0">
            {hasSubtree ? (
              isCollapsed ? (
                <ChevronRight className="h-3 w-3 text-quiet shrink-0" />
              ) : (
                <ChevronDown className="h-3 w-3 text-quiet shrink-0" />
              )
            ) : (
              <span className="w-3 shrink-0" />
            )}
            {depth === 0 ? (
              <Building2 className="h-3 w-3 text-feature shrink-0" />
            ) : (
              <FolderTree className="h-3 w-3 text-accent/80 shrink-0" />
            )}
            <span className="truncate font-medium">{node.unitName}</span>
          </span>
          <div className="flex items-center gap-1.5 shrink-0 font-mono text-caption text-quiet ml-1">
            <span>{node.onlineCount}/{node.totalCount}</span>
            {isCollapsed && node.unreadTotal > 0 && (
              <span className="flex h-2 w-2 rounded-full bg-danger motion-safe:animate-pulse" />
            )}
          </div>
        </button>

        {!isCollapsed && (
          <>
            {node.peers.map(({ user, last, unread }) => {
              const isImageAvatar =
                user.avatar && (user.avatar.startsWith('data:image') || user.avatar.startsWith('http'));
              return (
                <div key={user.id} style={{ paddingLeft: `${14 + depth * 10}px` }}>
                  {renderConversationRow({
                    key: user.id,
                    title: user.nickname,
                    subtitle: last
                      ? `${last.senderId === currentUser.id ? tr('chat:workspace.you') : last.senderName}: ${
                          last.type === 'vault_share' ? tr('vault:shareCard') : last.type === 'file' ? last.fileName || last.content : last.content
                        }`
                      : user.ip,
                    avatar: isImageAvatar ? (
                      <img src={user.avatar} alt={user.nickname} className="h-full w-full object-cover" />
                    ) : (
                      <span>{user.avatar || user.nickname.charAt(0)}</span>
                    ),
                    selected: activeTarget.type === 'user' && activeTarget.user.id === user.id,
                    unread,
                    online: user.isOnline,
                    lastStamp: formatConversationStamp(last),
                    onSelect: () => onSelectTarget({ type: 'user', user }),
                  })}
                </div>
              );
            })}
            {node.children.map((child) => renderOrgTreeNode(child, depth + 1))}
          </>
        )}
      </div>
    );
  };

  return (
    <aside className="lan-chat-conversations sidebar-scroll-region flex shrink-0 flex-col overflow-hidden border-r border-edge bg-surface">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-edge px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <MessageSquare className="h-4 w-4 shrink-0 text-info" />
          <h2 className="truncate text-xs font-semibold text-main">{tr('chat:workspace.title')}</h2>
          <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-caption text-quiet">
            <span className="h-1.5 w-1.5 rounded-full bg-success" />
            {tr('chat:workspace.onlineCount', { value0: workspaceOnlinePeerCount })}
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenShareMine}
          title={tr('chat:shares.mine')}
          aria-label={tr('chat:shares.mine')}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sub transition-colors hover:bg-hover hover:text-main"
        >
          <FolderUp className="h-4 w-4" />
        </button>
      </div>

      <div className="shrink-0 px-2 py-2">
        <label className="flex items-center gap-2 rounded-xl border border-subtle bg-input px-2.5">
          <Search className="h-3.5 w-3.5 shrink-0 text-quiet" />
          <input
            value={conversationSearch}
            onChange={(event) => onConversationSearchChange(event.target.value)}
            placeholder={tr('chat:workspace.searchConversations')}
            aria-label={tr('chat:workspace.searchConversations')}
            className="h-7 min-w-0 flex-1 bg-transparent text-xs text-main outline-none placeholder:text-placeholder"
          />
          {conversationSearch && (
            <button
              type="button"
              onClick={() => onConversationSearchChange('')}
              aria-label={tr('chat:workspace.clearSearch')}
              className="shrink-0 rounded p-0.5 text-quiet transition-colors hover:text-main"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </label>
      </div>

      <div className="sidebar-scroll min-h-0 flex-1 space-y-3 overflow-y-auto px-2 pb-2">
        <div className="space-y-0.5">
          <div className="px-1 py-0.5 text-caption font-semibold tracking-wider text-quiet uppercase">
            {tr('chat:workspace.sectionBroadcast')}
          </div>
          {renderConversationRow({
            key: 'broadcast',
            title: tr('chat:lanChatModal.broadcastChannel'),
            subtitle: tr('chat:workspace.everyoneOnThisNetwork'),
            avatar: <Users className="h-3.5 w-3.5 text-info" />,
            selected: activeTarget.type === 'broadcast',
            unread: unreadByKey.get('broadcast') ?? 0,
            lastStamp: formatConversationStamp(workspaceDirectory.broadcastLast),
            onSelect: () => onSelectTarget({ type: 'broadcast' }),
          })}
        </div>

        <div className="space-y-0.5">
          <div className="flex items-center justify-between px-1 py-0.5">
            <button
              type="button"
              onClick={onToggleGroupsCollapsed}
              className="flex items-center gap-1 text-caption font-semibold tracking-wider text-quiet uppercase hover:text-main transition-colors select-none"
            >
              {isGroupsCollapsed ? (
                <ChevronRight className="h-3 w-3 shrink-0" />
              ) : (
                <ChevronDown className="h-3 w-3 shrink-0" />
              )}
              <span>{tr('chat:workspace.sectionGroups', { value0: workspaceDirectory.groups.length })}</span>
              {isGroupsCollapsed && groupsUnreadTotal > 0 && (
                <span className="flex h-2 w-2 rounded-full bg-danger motion-safe:animate-pulse ml-0.5" />
              )}
            </button>
            {canUserCreateGroup && (
              <button
                type="button"
                onClick={onOpenCreateGroup}
                title={tr('chat:lanChatModal.createGroup')}
                aria-label={tr('chat:lanChatModal.createGroup')}
                className="flex h-5 w-5 items-center justify-center rounded border border-accent/30 bg-accent/10 text-accent transition-colors hover:bg-accent hover:text-on-accent"
              >
                <Plus className="h-3 w-3" />
              </button>
            )}
          </div>
          {!isGroupsCollapsed && (
            <>
              {workspaceDirectory.groups.map(({ group, last, unread, hasMention }) =>
                renderConversationRow({
                  key: group.id,
                  title: group.name,
                  subtitle: last
                    ? `${last.senderName}: ${
                        last.type === 'vault_share' ? tr('vault:shareCard') : last.type === 'file' ? last.fileName || last.content : last.content
                      }`
                    : group.description || tr('chat:lanChatModal.members', { value0: group.memberIds.length }),
                  avatar: <span>{group.avatar || '👥'}</span>,
                  selected: activeTarget.type === 'group' && activeTarget.group.id === group.id,
                  unread,
                  hasMention,
                  lastStamp: formatConversationStamp(last),
                  onSelect: () => onSelectTarget({ type: 'group', group }),
                }),
              )}
              {workspaceDirectory.groups.length === 0 && (
                <p className="px-2 py-3 text-center text-meta text-quiet">
                  {conversationSearch
                    ? tr('chat:workspace.noSearchResult')
                    : tr('chat:workspace.noGroups')}
                </p>
              )}
            </>
          )}
        </div>

        <div className="space-y-0.5">
          <div className="flex items-center justify-between px-1 py-0.5 text-caption font-semibold tracking-wider text-quiet uppercase">
            <button
              type="button"
              onClick={onToggleDirectCollapsed}
              className="flex items-center gap-1 text-caption font-semibold tracking-wider text-quiet uppercase hover:text-main transition-colors select-none"
            >
              {isDirectCollapsed ? (
                <ChevronRight className="h-3 w-3 shrink-0" />
              ) : (
                <ChevronDown className="h-3 w-3 shrink-0" />
              )}
              <span>{tr('chat:workspace.sectionDirect', { value0: workspaceDirectory.peers.length })}</span>
              {isDirectCollapsed && directUnreadTotal > 0 && (
                <span className="flex h-2 w-2 rounded-full bg-danger motion-safe:animate-pulse ml-0.5" />
              )}
            </button>
            {(localDirectory.units || []).length > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleDirectMessageViewMode();
                }}
                className="glass-choice flex items-center gap-1 rounded px-1.5 py-0.5 text-caption text-sub hover:bg-hover hover:text-main lowercase tracking-normal transition-colors"
                title={
                  directMessageViewMode === 'org'
                    ? tr('chat:lanChatModal.switchToFlat')
                    : tr('chat:lanChatModal.switchToOrg')
                }
              >
                {directMessageViewMode === 'org' ? (
                  <>
                    <FolderTree className="h-3 w-3 text-accent" />
                    <span>{tr('chat:lanChatModal.viewByOrg')}</span>
                  </>
                ) : (
                  <>
                    <Users className="h-3 w-3 text-sub" />
                    <span>{tr('chat:lanChatModal.viewFlat')}</span>
                  </>
                )}
              </button>
            )}
          </div>

          {!isDirectCollapsed && (
            <>
              {directMessageViewMode === 'org' && (localDirectory.units || []).length > 0
                ? orgTreeData.map((node) => renderOrgTreeNode(node, 0))
                : workspaceDirectory.peers.map(({ user, last, unread }) => {
                    const isImageAvatar =
                      user.avatar && (user.avatar.startsWith('data:image') || user.avatar.startsWith('http'));
                    return renderConversationRow({
                      key: user.id,
                      title: user.nickname,
                      subtitle: last
                        ? `${last.senderId === currentUser.id ? tr('chat:workspace.you') : last.senderName}: ${
                            last.type === 'vault_share' ? tr('vault:shareCard') : last.type === 'file' ? last.fileName || last.content : last.content
                          }`
                        : user.ip,
                      avatar: isImageAvatar ? (
                        <img src={user.avatar} alt={user.nickname} className="h-full w-full object-cover" />
                      ) : (
                        <span>{user.avatar || user.nickname.charAt(0)}</span>
                      ),
                      selected: activeTarget.type === 'user' && activeTarget.user.id === user.id,
                      unread,
                      online: user.isOnline,
                      lastStamp: formatConversationStamp(last),
                      onSelect: () => onSelectTarget({ type: 'user', user }),
                    });
                  })}

              {workspaceDirectory.peers.length === 0 && (
                <p className="px-2 py-3 text-center text-meta text-quiet">
                  {conversationSearch
                    ? tr('chat:workspace.noSearchResult')
                    : tr('chat:workspace.noPeers')}
                </p>
              )}
            </>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 border-t border-edge px-3 py-1.5 text-caption text-quiet">
        <HardDrive className="h-3 w-3 shrink-0" />
        {tr('chat:lanChatModal.storedLocally')}
      </div>
    </aside>
  );
};

interface ChatModalSidebarProps {
  currentUser: User;
  users: User[];
  visibleGroups: LanChatGroup[];
  projectsById: Map<string, Project>;
  activeTarget: ActiveTargetType;
  unreadByKey: Map<string, number>;
  summaryIndex: MessageSummaryIndex;
  canUserCreateGroup: boolean;
  isBroadcastCollapsed: boolean;
  isGroupsCollapsed: boolean;
  isNodesCollapsed: boolean;
  onToggleBroadcastCollapsed: () => void;
  onToggleGroupsCollapsed: () => void;
  onToggleNodesCollapsed: () => void;
  onOpenCreateGroup: () => void;
  onSelectTarget: (target: ActiveTargetType) => void;
}

export const ChatModalSidebar: React.FC<ChatModalSidebarProps> = ({
  currentUser,
  users,
  visibleGroups,
  projectsById,
  activeTarget,
  unreadByKey,
  summaryIndex,
  canUserCreateGroup,
  isBroadcastCollapsed,
  isGroupsCollapsed,
  isNodesCollapsed,
  onToggleBroadcastCollapsed,
  onToggleGroupsCollapsed,
  onToggleNodesCollapsed,
  onOpenCreateGroup,
  onSelectTarget,
}) => {
  const peerUsers = users.filter((u) => u.id !== currentUser.id);
  const broadcastUnread = unreadByKey.get('broadcast') ?? 0;

  return (
    <div className="lan-chat-sidebar sidebar-scroll sidebar-scroll-region flex-shrink-0 bg-canvas/70 border-r border-edge p-3 space-y-3 flex flex-col overflow-y-auto">
      <div>
        <div
          onClick={onToggleBroadcastCollapsed}
          className="chat-section-title text-caption font-bold text-quiet hover:text-sub uppercase tracking-wider px-1 py-1 rounded hover:bg-hover/40 cursor-pointer select-none flex items-center gap-1 transition-colors mb-1"
        >
          {isBroadcastCollapsed ? <ChevronRight className="w-3 h-3 text-sub" /> : <ChevronDown className="w-3 h-3 text-sub" />}
          <span>{tr('chat:lanChatModal.lanLobby')}</span>
        </div>
        {!isBroadcastCollapsed && (
          <button
            type="button"
            onClick={() => onSelectTarget({ type: 'broadcast' })}
            data-active={activeTarget.type === 'broadcast'}
            className={`chat-channel-btn w-full p-2.5 rounded-xl border text-left flex items-center space-x-2.5 text-xs transition-all ${
              activeTarget.type === 'broadcast'
                ? 'bg-info/20 border-info/50 text-info font-bold shadow-soft'
                : 'bg-surface border-edge text-sub hover:bg-hover/80'
            }`}
          >
            <div className="channel-icon p-1.5 bg-info/20 text-info rounded-lg flex-shrink-0">
              <Users className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="channel-title truncate font-medium">{tr('chat:lanChatModal.broadcastChannel')}</div>
              <div className="channel-subtitle text-caption text-quiet font-mono">LAN Broadcast</div>
            </div>
            {broadcastUnread > 0 && (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[9px] font-bold text-on-solid">
                {broadcastUnread > 99 ? '99+' : broadcastUnread}
              </span>
            )}
          </button>
        )}
      </div>

      <div className="space-y-1.5">
        <div
          onClick={onToggleGroupsCollapsed}
          className="flex items-center justify-between px-1 py-1 rounded hover:bg-hover/40 cursor-pointer select-none group/title"
        >
          <span className="chat-section-title text-caption font-bold text-quiet group-hover/title:text-sub uppercase tracking-wider flex items-center gap-1 transition-colors">
            {isGroupsCollapsed ? <ChevronRight className="w-3 h-3 text-sub" /> : <ChevronDown className="w-3 h-3 text-sub" />}
            <FolderKanban className="w-3 h-3 text-accent" />
            <span>{tr('chat:lanChatModal.collaborationGroups', { value0: visibleGroups.length })}</span>
          </span>
          {canUserCreateGroup && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenCreateGroup();
              }}
              className="chat-btn-create-group flex h-6 w-6 shrink-0 items-center justify-center bg-accent/15 hover:bg-accent text-accent hover:text-on-accent rounded-lg transition-colors border border-accent/30"
              title={tr('chat:lanChatModal.createGroup')}
              aria-label={tr('chat:lanChatModal.createGroup')}
            >
              <Plus className="w-3 h-3" aria-hidden="true" />
            </button>
          )}
        </div>

        {!isGroupsCollapsed && (
          <div className="sidebar-scroll space-y-1 max-h-52 overflow-y-auto pr-1">
            {visibleGroups.map((group) => {
              const isSelected = activeTarget.type === 'group' && activeTarget.group.id === group.id;
              const linkedProj = group.projectId ? projectsById.get(group.projectId) : undefined;
              const count = unreadByKey.get(`group:${group.id}`) ?? 0;
              const hasMention = summaryIndex.mentionGroupIds.has(group.id);

              return (
                <button
                  key={group.id}
                  type="button"
                  onClick={() => onSelectTarget({ type: 'group', group })}
                  data-active={isSelected}
                  className={`chat-group-item w-full p-2 rounded-xl border text-left flex items-center space-x-2.5 text-xs transition-all ${
                    isSelected
                      ? 'bg-accent/15 border-accent/45 text-main font-semibold shadow-2xs ring-1 ring-accent/15'
                      : 'bg-surface/80 border-edge/80 text-sub hover:bg-hover/60'
                  }`}
                >
                  <div className="chat-group-avatar-placeholder w-7 h-7 rounded-lg bg-accent/10 border border-accent/30 text-accent flex items-center justify-center text-sm flex-shrink-0">
                    {group.avatar || '👥'}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium flex items-center gap-1">
                      <span>{group.name}</span>
                    </div>
                    <div className="text-caption text-quiet flex items-center gap-1.5 min-w-0 mt-0.5">
                      {linkedProj && (
                        <span
                          className="chat-group-badge inline-flex items-center gap-1 text-accent bg-accent/10 px-1.5 py-0.5 rounded border border-accent/30 font-medium truncate max-w-[120px]"
                          title={tr('chat:lanChatModal.associatedProject', { value0: linkedProj.name })}
                        >
                          <FolderKanban className="w-2.5 h-2.5 shrink-0 text-accent" />
                          <span className="truncate">{linkedProj.name}</span>
                        </span>
                      )}
                      <span className="shrink-0 text-quiet font-mono">
                        {tr('chat:lanChatModal.members', { value0: group.memberIds.length })}
                      </span>
                    </div>
                  </div>
                  {(count > 0 || hasMention) && (
                    <div className="flex items-center gap-1 shrink-0">
                      {hasMention && (
                        <span className="rounded bg-warning/20 border border-warning/30 px-1 py-0.5 text-[9px] font-bold text-warning motion-safe:animate-pulse">
                          {tr('chat:lanChatModal.mentionedMeTag')}
                        </span>
                      )}
                      {count > 0 && (
                        <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[9px] font-bold text-on-solid">
                          {count > 99 ? '99+' : count}
                        </span>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="space-y-1.5 flex-1 flex flex-col min-h-0">
        <div
          onClick={onToggleNodesCollapsed}
          className="chat-section-title text-caption font-bold text-quiet hover:text-sub uppercase tracking-wider px-1 py-1 rounded hover:bg-hover/40 cursor-pointer select-none flex items-center gap-1 transition-colors"
        >
          {isNodesCollapsed ? <ChevronRight className="w-3 h-3 text-sub" /> : <ChevronDown className="w-3 h-3 text-sub" />}
          <span>{tr('chat:lanChatModal.directContacts', { value0: peerUsers.length })}</span>
        </div>

        {!isNodesCollapsed && (
          <div className="sidebar-scroll flex-1 overflow-y-auto space-y-1 pr-1">
            {peerUsers.map((user) => {
              const isSelected = activeTarget.type === 'user' && activeTarget.user.id === user.id;
              const isImg =
                user.avatar && (user.avatar.startsWith('data:image') || user.avatar.startsWith('http'));
              const count = unreadByKey.get(`user:${user.id}`) ?? 0;

              return (
                <button
                  key={user.id}
                  type="button"
                  onClick={() => onSelectTarget({ type: 'user', user })}
                  data-active={isSelected}
                  className={`chat-node-item w-full min-w-0 p-2 rounded-xl border text-left flex items-center space-x-2 text-xs transition-all ${
                    isSelected
                      ? 'bg-accent/15 border-accent/45 text-main font-semibold shadow-2xs ring-1 ring-accent/15'
                      : 'bg-surface/60 border-edge/60 text-sub hover:bg-hover/60'
                  }`}
                >
                  <div className="relative flex-shrink-0">
                    <div className="w-7 h-7 rounded-lg bg-card border border-subtle flex items-center justify-center text-sm overflow-hidden">
                      {isImg ? (
                        <img src={user.avatar} alt={user.nickname} className="w-full h-full object-cover" />
                      ) : (
                        user.avatar || user.nickname.charAt(0)
                      )}
                    </div>
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full border border-edge ${
                        user.isOnline ? 'bg-success' : 'bg-muted'
                      }`}
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold">{user.nickname}</div>
                    <div className="text-caption text-quiet font-mono truncate">{user.ip}</div>
                  </div>
                  {count > 0 && (
                    <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[9px] font-bold text-on-solid">
                      {count > 99 ? '99+' : count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
