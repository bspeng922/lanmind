/**
 * lanChatHelpers — Pure utilities and selectors for LAN Chat conversations and directory tree.
 *
 * CALLING SPEC:
 *   conversationKeyForTarget(target) -> 'broadcast' | 'user:<id>' | 'group:<id>'
 *   appendUniqueMessage(messages, message) -> LanChatMessage[]
 *   deduplicateMessages(messages) -> LanChatMessage[]
 *   formatFileSize(bytes) -> string
 *   formatConversationStamp(message) -> string
 *   buildWorkspaceDirectory({ messages, visibleGroups, users, currentUser, unreadCountForKey, query })
 *   buildOrgTreeData({ peers, localDirectory }) -> OrgTreeNode[]
 *   buildThreadRows(conversationMessages) -> Array<{ message, showHeader, dayLabel }>
 */

import { currentLocale } from '../../i18n/core';
import { tr } from '../../i18n';
import type { LanChatGroup, LanChatMessage, LocalDirectory, LocalOrgUnit, User } from '../../types';
import { isUserMentioned } from '../../utils/chatMentions';
import { formatMessageDisplayTime, parseMessageEpoch } from '../../utils/chatTime';

export type ActiveTargetType =
  | { type: 'broadcast' }
  | { type: 'user'; user: User }
  | { type: 'group'; group: LanChatGroup };

export interface PastedImage {
  id: string;
  dataUrl: string;
  fileName: string;
  sizeBytes: number;
}

export interface PeerDirectoryItem {
  user: User;
  last: LanChatMessage | null;
  unread: number;
}

export interface GroupDirectoryItem {
  group: LanChatGroup;
  last: LanChatMessage | null;
  unread: number;
  hasMention: boolean;
}

export interface WorkspaceDirectory {
  broadcastLast: LanChatMessage | null;
  groups: GroupDirectoryItem[];
  peers: PeerDirectoryItem[];
}

export interface OrgTreeNode {
  unitId: string;
  unitName: string;
  peers: PeerDirectoryItem[];
  children: OrgTreeNode[];
  totalCount: number;
  onlineCount: number;
  unreadTotal: number;
}

export const STORAGE_KEY_MESSAGES = 'lan_chat_messages_v2';
export const STORAGE_KEY_GROUPS = 'lan_chat_groups_v2';
export const CHAT_PAGE_SIZE = 30;
export const INITIAL_CHAT_LIMIT = CHAT_PAGE_SIZE * 3;

export const conversationKeyForTarget = (target: ActiveTargetType): string =>
  target.type === 'broadcast'
    ? 'broadcast'
    : target.type === 'user'
      ? `user:${target.user.id}`
      : `group:${target.group.id}`;

export const appendUniqueMessage = (messages: LanChatMessage[], message: LanChatMessage): LanChatMessage[] =>
  messages.some((item) => item.id === message.id) ? messages : [...messages, message];

export const deduplicateMessages = (messages: LanChatMessage[]): LanChatMessage[] =>
  Array.from(new Map(messages.map((message) => [message.id, message])).values());

export const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

export const formatConversationStamp = (message: LanChatMessage | null): string => {
  if (!message) return '';
  const epoch = parseMessageEpoch(message);
  if (!epoch) return '';
  const now = new Date();
  const day = new Date(epoch);
  if (day.toDateString() === now.toDateString()) {
    return formatMessageDisplayTime(message.timestamp, message.id);
  }
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (day.toDateString() === yesterday.toDateString()) return tr('ai:time.yesterday');
  const diffDays = Math.round((now.getTime() - epoch) / 86400000);
  if (diffDays > 0 && diffDays < 7) {
    return new Intl.DateTimeFormat(currentLocale(), { weekday: 'short' }).format(day);
  }
  return new Intl.DateTimeFormat(currentLocale(), { month: '2-digit', day: '2-digit' }).format(day);
};

export interface MessageSummaryIndex {
  lastByConversationKey: Map<string, LanChatMessage>;
  mentionGroupIds: Set<string>;
}

/** Single-pass O(M) aggregation replacing per-group/per-peer nested scans and sorts. */
export const buildMessageSummaryIndex = (
  messages: LanChatMessage[],
  currentUser: User,
): MessageSummaryIndex => {
  const lastByConversationKey = new Map<string, LanChatMessage>();
  const lastEpochByKey = new Map<string, number>();
  const mentionGroupIds = new Set<string>();

  for (const message of messages) {
    let key: string | null = null;
    if (message.groupId) {
      key = `group:${message.groupId}`;
      if (
        message.senderId !== currentUser.id &&
        !message.readBy?.includes(currentUser.id) &&
        isUserMentioned(message, currentUser.id, currentUser.nickname, currentUser.username)
      ) {
        mentionGroupIds.add(message.groupId);
      }
    } else if (message.receiverId) {
      const peerId = message.senderId === currentUser.id ? message.receiverId : message.senderId;
      if (peerId && (message.senderId === currentUser.id || message.receiverId === currentUser.id)) {
        key = `user:${peerId}`;
      }
    } else {
      key = 'broadcast';
    }

    if (!key) continue;
    const epoch = parseMessageEpoch(message);
    const prevEpoch = lastEpochByKey.get(key) ?? -Infinity;
    if (epoch >= prevEpoch) {
      lastEpochByKey.set(key, epoch);
      lastByConversationKey.set(key, message);
    }
  }

  return { lastByConversationKey, mentionGroupIds };
};

export const buildWorkspaceDirectory = (params: {
  summaryIndex: MessageSummaryIndex;
  visibleGroups: LanChatGroup[];
  users: User[];
  currentUserId: string;
  unreadByKey: Map<string, number>;
  conversationSearch: string;
}): WorkspaceDirectory => {
  const { summaryIndex, visibleGroups, users, currentUserId, unreadByKey, conversationSearch } = params;
  const query = conversationSearch.trim().toLocaleLowerCase();

  return {
    broadcastLast: summaryIndex.lastByConversationKey.get('broadcast') ?? null,
    groups: visibleGroups
      .filter(
        (group) =>
          !query ||
          group.name.toLocaleLowerCase().includes(query) ||
          (group.description || '').toLocaleLowerCase().includes(query),
      )
      .map((group) => ({
        group,
        last: summaryIndex.lastByConversationKey.get(`group:${group.id}`) ?? null,
        unread: unreadByKey.get(`group:${group.id}`) ?? 0,
        hasMention: summaryIndex.mentionGroupIds.has(group.id),
      })),
    peers: users
      .filter((user) => user.id !== currentUserId)
      .filter(
        (user) =>
          !query ||
          user.nickname.toLocaleLowerCase().includes(query) ||
          user.username.toLocaleLowerCase().includes(query) ||
          user.ip.includes(query),
      )
      .map((user) => ({
        user,
        last: summaryIndex.lastByConversationKey.get(`user:${user.id}`) ?? null,
        unread: unreadByKey.get(`user:${user.id}`) ?? 0,
      })),
  };
};

export const buildOrgTreeData = (
  peers: PeerDirectoryItem[],
  localDirectory: LocalDirectory,
): OrgTreeNode[] => {
  const units = localDirectory.units || [];
  const dirMembers = localDirectory.members || [];
  const userToUnitId = new Map<string, string>();
  dirMembers.forEach((m) => {
    userToUnitId.set(m.userId, m.orgUnitId);
  });

  const validUnitIds = new Set(units.map((u) => u.id));
  const childrenMap = new Map<string, LocalOrgUnit[]>();
  const rootUnits: LocalOrgUnit[] = [];

  units.forEach((unit) => {
    const pId = unit.parentId && validUnitIds.has(unit.parentId) ? unit.parentId : null;
    if (pId) {
      const list = childrenMap.get(pId) || [];
      list.push(unit);
      childrenMap.set(pId, list);
    } else {
      rootUnits.push(unit);
    }
  });

  const sortUnits = (list: LocalOrgUnit[]) =>
    list.sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || a.name.localeCompare(b.name));
  sortUnits(rootUnits);
  childrenMap.forEach((list) => sortUnits(list));

  const peersByUnit = new Map<string, PeerDirectoryItem[]>();
  const unassignedPeers: PeerDirectoryItem[] = [];
  for (const peer of peers) {
    const uId = userToUnitId.get(peer.user.id);
    if (uId && validUnitIds.has(uId)) {
      const list = peersByUnit.get(uId) || [];
      list.push(peer);
      peersByUnit.set(uId, list);
    } else {
      unassignedPeers.push(peer);
    }
  }

  const buildNode = (unit: LocalOrgUnit): OrgTreeNode => {
    const directPeers = peersByUnit.get(unit.id) || [];
    const childUnits = childrenMap.get(unit.id) || [];
    const childNodes = childUnits.map(buildNode);

    const directOnline = directPeers.filter((p) => p.user.isOnline).length;
    const directUnread = directPeers.reduce((sum, p) => sum + (p.unread || 0), 0);

    return {
      unitId: unit.id,
      unitName: unit.name,
      peers: directPeers,
      children: childNodes,
      totalCount: directPeers.length + childNodes.reduce((sum, c) => sum + c.totalCount, 0),
      onlineCount: directOnline + childNodes.reduce((sum, c) => sum + c.onlineCount, 0),
      unreadTotal: directUnread + childNodes.reduce((sum, c) => sum + c.unreadTotal, 0),
    };
  };

  const tree: OrgTreeNode[] = rootUnits.map(buildNode);
  if (unassignedPeers.length > 0 || units.length === 0) {
    tree.push({
      unitId: '__unassigned__',
      unitName:
        units.length > 0
          ? tr('settings:workspaceSettings.unassignedOrg')
          : tr('chat:workspace.sectionDirect', { value0: unassignedPeers.length }),
      peers: unassignedPeers,
      children: [],
      totalCount: unassignedPeers.length,
      onlineCount: unassignedPeers.filter((p) => p.user.isOnline).length,
      unreadTotal: unassignedPeers.reduce((sum, p) => sum + (p.unread || 0), 0),
    });
  }

  return tree;
};

export const buildThreadRows = (
  conversationMessages: LanChatMessage[],
): Array<{ message: LanChatMessage; showHeader: boolean; dayLabel: string | null }> => {
  const rows: Array<{ message: LanChatMessage; showHeader: boolean; dayLabel: string | null }> = [];
  let previousEpoch = 0;
  let previousSender: string | null = null;
  const now = new Date();
  const todayStr = now.toDateString();
  const yesterdayStr = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toDateString();

  for (const message of conversationMessages) {
    const epoch = parseMessageEpoch(message);
    const day = epoch ? new Date(epoch) : null;
    const isNewDay = day !== null && (!previousEpoch || new Date(previousEpoch).toDateString() !== day.toDateString());
    let dayLabel: string | null = null;
    if (isNewDay && day) {
      const dayStr = day.toDateString();
      if (dayStr === todayStr) dayLabel = tr('chat:lanChatModal.today');
      else if (dayStr === yesterdayStr) dayLabel = tr('ai:time.yesterday');
      else {
        dayLabel = new Intl.DateTimeFormat(currentLocale(), {
          month: '2-digit',
          day: '2-digit',
          weekday: 'short',
        }).format(day);
      }
    }
    rows.push({
      message,
      showHeader: isNewDay || previousSender !== message.senderId,
      dayLabel,
    });
    if (epoch) previousEpoch = epoch;
    previousSender = message.senderId;
  }
  return rows;
};
