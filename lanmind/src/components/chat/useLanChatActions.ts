/**
 * useLanChatActions — Message sending, file upload/download, screenshot capture, announcements, and group mutations for LanChatModal.
 *
 * CALLING SPEC:
 *   const actions = useLanChatActions({ ... });
 */

import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { tr } from '../../i18n';
import { currentLocale } from '../../i18n/core';
import { ApiService } from '../../services/api';
import type { LanChatGroup, LanChatMessage, LanGroupAnnouncement, User } from '../../types';
import { extractMentionIds } from '../../utils/chatMentions';
import type { ChatComposerHandle } from './ChatComposer';
import type { ChatContextMenuState } from './ChatModalsAndOverlays';
import {
  appendUniqueMessage,
  conversationKeyForTarget,
  formatFileSize,
  type ActiveTargetType,
  type PastedImage,
} from './lanChatHelpers';

interface UseLanChatActionsOptions {
  isOpen: boolean;
  currentUser: User;
  users: User[];
  usersById: Map<string, User>;
  activeTarget: ActiveTargetType;
  activeTargetRef: React.MutableRefObject<ActiveTargetType>;
  activeConversationKey: string;
  isActiveProjectGroupReadOnly: boolean;
  announcements: LanGroupAnnouncement[];
  quotedMessage: LanChatMessage | null;
  forwardingMessage: LanChatMessage | null;
  composerRef: React.RefObject<ChatComposerHandle | null>;
  selectTarget: (target: ActiveTargetType) => void;
  setActiveTarget: React.Dispatch<React.SetStateAction<ActiveTargetType>>;
  setGroups: React.Dispatch<React.SetStateAction<LanChatGroup[]>>;
  setMessages: React.Dispatch<React.SetStateAction<LanChatMessage[]>>;
  setAnnouncements: React.Dispatch<React.SetStateAction<LanGroupAnnouncement[]>>;
  setQuotedMessage: (m: LanChatMessage | null) => void;
  setContextMenu: (c: ChatContextMenuState | null) => void;
  setForwardingMessage: (m: LanChatMessage | null) => void;
  setShowForwardModal: (open: boolean) => void;
  setShowAnnouncementModal: (open: boolean) => void;
  onCreateTaskFromMessage?: (content: string) => void;
}

export function useLanChatActions({
  isOpen,
  currentUser,
  users,
  usersById,
  activeTarget,
  activeTargetRef,
  activeConversationKey,
  isActiveProjectGroupReadOnly,
  announcements,
  quotedMessage,
  forwardingMessage,
  composerRef,
  selectTarget,
  setActiveTarget,
  setGroups,
  setMessages,
  setAnnouncements,
  setQuotedMessage,
  setContextMenu,
  setForwardingMessage,
  setShowForwardModal,
  setShowAnnouncementModal,
  onCreateTaskFromMessage,
}: UseLanChatActionsOptions) {
  const [sendError, setSendError] = useState<string | null>(null);
  const [isSendingMessage, setIsSendingMessage] = useState(false);
  const [isCapturingScreenshot, setIsCapturingScreenshot] = useState(false);
  const [isClearingChat, setIsClearingChat] = useState(false);

  const sendingMessageRef = useRef(false);
  const screenshotRequestRef = useRef(0);
  const screenshotInFlightRef = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    setSendError(null);
  }, [activeTarget, isOpen]);

  useEffect(() => {
    screenshotRequestRef.current += 1;
    if (screenshotInFlightRef.current) void ApiService.cancelChatScreenshot().catch(console.error);
  }, [isOpen, activeConversationKey]);

  useEffect(
    () => () => {
      screenshotRequestRef.current += 1;
      if (screenshotInFlightRef.current) void ApiService.cancelChatScreenshot().catch(console.error);
    },
    [],
  );

  const handleCopyText = useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setContextMenu(null);
    },
    [setContextMenu],
  );

  const handleCopyImage = useCallback(
    async (url: string) => {
      try {
        const res = await fetch(url);
        const blob = await res.blob();
        await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
      } catch (err) {
        console.warn('Failed to copy image to clipboard', err);
      }
      setContextMenu(null);
    },
    [setContextMenu],
  );

  const handleCopyMessage = useCallback(
    async (msg: LanChatMessage) => {
      if (msg.type === 'vault_share') return;
      await handleCopyText(msg.type === 'file' ? msg.fileName || msg.content : msg.content);
    },
    [handleCopyText],
  );

  const handleQuoteMessage = useCallback(
    (msg: LanChatMessage) => {
      setQuotedMessage(msg.type === 'vault_share' ? { ...msg, content: tr('vault:shareCard') } : msg);
      setContextMenu(null);
      setTimeout(() => composerRef.current?.focus({ preventScroll: true }), 50);
    },
    [composerRef, setContextMenu, setQuotedMessage],
  );

  const handleOpenForwardModal = useCallback(
    (msg: LanChatMessage) => {
      if (msg.type === 'vault_share') return;
      setForwardingMessage(msg);
      setShowForwardModal(true);
      setContextMenu(null);
    },
    [setContextMenu, setForwardingMessage, setShowForwardModal],
  );

  const handleForwardMessage = useCallback(
    async (targetType: 'user' | 'group' | 'broadcast', targetId: string) => {
      if (!forwardingMessage || forwardingMessage.type === 'vault_share') return;
      const newMsg: Omit<LanChatMessage, 'id' | 'timestamp'> = {
        senderId: currentUser.id,
        senderName: currentUser.nickname,
        senderAvatar: currentUser.avatar,
        type: forwardingMessage.type,
        content: forwardingMessage.content,
        fileName: forwardingMessage.fileName,
        fileSize: forwardingMessage.fileSize,
        fileUrl: forwardingMessage.fileUrl,
        replyTo: forwardingMessage.replyTo,
        groupId: targetType === 'group' ? targetId : undefined,
        receiverId: targetType === 'user' ? targetId : undefined,
        readBy: [currentUser.id],
      };
      if (isTauri()) {
        const saved = await ApiService.sendChatMessage(newMsg);
        setMessages((prev) => appendUniqueMessage(prev, saved));
      } else {
        setMessages((prev) =>
          appendUniqueMessage(prev, {
            ...newMsg,
            id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            timestamp: new Date().toLocaleTimeString(currentLocale(), { hour: '2-digit', minute: '2-digit' }),
          }),
        );
      }
    },
    [forwardingMessage, currentUser, setMessages],
  );

  const handleCreateTaskFromMessage = useCallback(
    (msg: LanChatMessage) => {
      if (msg.type === 'vault_share') return;
      const taskTitle =
        msg.type === 'file' ? tr('chat:lanChatModal.processingFile', { value0: msg.fileName || msg.content }) : msg.content;
      onCreateTaskFromMessage?.(taskTitle);
      setContextMenu(null);
    },
    [onCreateTaskFromMessage, setContextMenu],
  );

  const handleDeleteMessage = useCallback(
    async (msg: LanChatMessage) => {
      setMessages((prev) => prev.filter((m) => m.id !== msg.id));
      if (isTauri()) {
        try {
          await ApiService.deleteChatMessage(msg.id, currentUser.id);
        } catch (e) {
          console.error('Failed to delete chat message:', e);
        }
      }
      setContextMenu(null);
    },
    [currentUser.id, setContextMenu, setMessages],
  );

  const handleSendPayload = useCallback(
    async (trimmedText: string, imagesToSend: PastedImage[], removeImage: (id: string) => void) => {
      if (sendingMessageRef.current || isActiveProjectGroupReadOnly) return { sentText: false };
      if (!trimmedText && imagesToSend.length === 0) return { sentText: false };
      const replyTo = quotedMessage
        ? {
            id: quotedMessage.id,
            senderName: quotedMessage.senderName,
            content: quotedMessage.type === 'file' ? quotedMessage.fileName || quotedMessage.content : quotedMessage.content,
            type: quotedMessage.type,
          }
        : undefined;
      sendingMessageRef.current = true;
      setIsSendingMessage(true);
      setSendError(null);
      let sentText = false;
      try {
        if (trimmedText) {
          const timestamp = new Date().toISOString();
          let newMessage: LanChatMessage;
          if (activeTarget.type === 'group') {
            const memberSet = new Set(activeTarget.group.memberIds);
            const groupMembers = users.filter((u) => memberSet.has(u.id));
            const extractedMentions = extractMentionIds(trimmedText, groupMembers);
            newMessage = {
              id: `msg-${Date.now()}`,
              senderId: currentUser.id,
              senderName: currentUser.nickname,
              senderAvatar: currentUser.avatar,
              groupId: activeTarget.group.id,
              type: 'text',
              content: trimmedText,
              timestamp,
              replyTo,
              readBy: [currentUser.id],
              mentions: extractedMentions.length > 0 ? extractedMentions : undefined,
            };
          } else if (activeTarget.type === 'user') {
            newMessage = {
              id: `msg-${Date.now()}`,
              senderId: currentUser.id,
              senderName: currentUser.nickname,
              senderAvatar: currentUser.avatar,
              receiverId: activeTarget.user.id,
              type: 'text',
              content: trimmedText,
              timestamp,
              replyTo,
              readBy: [currentUser.id],
            };
          } else {
            newMessage = {
              id: `msg-${Date.now()}`,
              senderId: currentUser.id,
              senderName: currentUser.nickname,
              senderAvatar: currentUser.avatar,
              type: 'text',
              content: trimmedText,
              timestamp,
              replyTo,
              readBy: [currentUser.id],
            };
          }
          const savedMessage = isTauri() ? await ApiService.sendChatMessage(newMessage) : newMessage;
          setMessages((prev) => appendUniqueMessage(prev, savedMessage));
          sentText = true;
          if (!isTauri() && activeTarget.type === 'user' && activeTarget.user.id !== currentUser.id) {
            const respondent = activeTarget.user;
            setTimeout(() => {
              setMessages((prev) =>
                appendUniqueMessage(prev, {
                  id: `msg-${Date.now() + 1}`,
                  senderId: respondent.id,
                  senderName: respondent.nickname,
                  senderAvatar: respondent.avatar,
                  receiverId: currentUser.id,
                  type: 'text',
                  content: tr('chat:lanChatModal.nodeP2pMessageReceivedAndSavedLocally', { value0: respondent.nickname }),
                  timestamp: new Date().toISOString(),
                  readBy: [respondent.id],
                }),
              );
            }, 1200);
          } else if (!isTauri() && activeTarget.type === 'group') {
            const targetGroup = activeTarget.group;
            const otherMembers = users.filter(
              (u) => Array.isArray(targetGroup.memberIds) && targetGroup.memberIds.includes(u.id) && u.id !== currentUser.id,
            );
            if (otherMembers.length > 0) {
              const respondent = otherMembers[Math.floor(Math.random() * otherMembers.length)];
              setTimeout(() => {
                setMessages((prev) =>
                  appendUniqueMessage(prev, {
                    id: `msg-${Date.now() + 1}`,
                    senderId: respondent.id,
                    senderName: respondent.nickname,
                    senderAvatar: respondent.avatar,
                    groupId: targetGroup.id,
                    type: 'text',
                    content: tr('chat:lanChatModal.memberGroupMessageReceivedAndSavedLocally', { value0: respondent.nickname }),
                    timestamp: new Date().toISOString(),
                    readBy: [respondent.id],
                  }),
                );
              }, 1500);
            }
          }
        }

        for (const image of imagesToSend) {
          const message: LanChatMessage = {
            id: `msg-${crypto.randomUUID()}`,
            senderId: currentUser.id,
            senderName: currentUser.nickname,
            senderAvatar: currentUser.avatar,
            type: 'image',
            content: image.fileName,
            fileName: image.fileName,
            fileUrl: image.dataUrl,
            fileSize: formatFileSize(image.sizeBytes),
            timestamp: new Date().toISOString(),
            readBy: [currentUser.id],
            replyTo,
          };
          if (activeTarget.type === 'group') message.groupId = activeTarget.group.id;
          if (activeTarget.type === 'user') message.receiverId = activeTarget.user.id;
          const saved = isTauri() ? await ApiService.sendChatMessage(message) : message;
          setMessages((previous) => appendUniqueMessage(previous, saved));
          removeImage(image.id);
        }

        if (conversationKeyForTarget(activeTargetRef.current) === activeConversationKey) setQuotedMessage(null);
        return { sentText };
      } catch (error) {
        setSendError(error instanceof Error ? error.message : tr('chat:lanChatModal.couldNotSendMessage'));
        return { sentText };
      } finally {
        sendingMessageRef.current = false;
        setIsSendingMessage(false);
      }
    },
    [activeConversationKey, activeTarget, activeTargetRef, currentUser, isActiveProjectGroupReadOnly, quotedMessage, setMessages, setQuotedMessage, users],
  );

  const handleCaptureScreenshot = useCallback(
    async (hideWindow = false) => {
      if (screenshotInFlightRef.current || isActiveProjectGroupReadOnly) return;
      screenshotInFlightRef.current = true;
      const request = ++screenshotRequestRef.current;
      setIsCapturingScreenshot(true);
      setSendError(null);
      try {
        await ApiService.captureChatScreenshot(hideWindow);
        if (request === screenshotRequestRef.current) composerRef.current?.focus();
      } catch (error) {
        console.error('Failed to capture screenshot', error);
        if (request === screenshotRequestRef.current) {
          setSendError(error instanceof Error && error.message === tr('chat:screenshot.desktopRequired') ? error.message : tr('chat:screenshot.failed'));
        }
      } finally {
        screenshotInFlightRef.current = false;
        setIsCapturingScreenshot(false);
      }
    },
    [composerRef, isActiveProjectGroupReadOnly],
  );

  const handleImageUpload = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const supportedImage =
        ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp', 'image/avif'].includes(file.type.toLowerCase()) ||
        /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(file.name);
      if (!supportedImage) {
        e.target.value = '';
        window.alert(tr('chat:lanChatModal.chooseAPngJpgGifWebpBmp'));
        return;
      }
      const reader = new FileReader();
      reader.onload = async (event) => {
        const newMsg: LanChatMessage = {
          id: `msg-${Date.now()}`,
          senderId: currentUser.id,
          senderName: currentUser.nickname,
          senderAvatar: currentUser.avatar,
          type: 'image',
          content: file.name,
          fileUrl: event.target?.result as string,
          fileName: file.name,
          fileSize: `${(file.size / 1024).toFixed(1)} KB`,
          timestamp: new Date().toISOString(),
          readBy: [currentUser.id],
        };
        if (activeTarget.type === 'group') newMsg.groupId = activeTarget.group.id;
        else if (activeTarget.type === 'user') newMsg.receiverId = activeTarget.user.id;
        try {
          const savedMessage = isTauri() ? await ApiService.sendChatMessage(newMsg) : newMsg;
          setMessages((prev) => appendUniqueMessage(prev, savedMessage));
        } catch (error) {
          console.error('Failed to send LAN image', error);
        }
      };
      reader.readAsDataURL(file);
      e.target.value = '';
    },
    [activeTarget, currentUser, setMessages],
  );

  const handleFileUpload = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (event) => {
        const newMsg: LanChatMessage = {
          id: `msg-${Date.now()}`,
          senderId: currentUser.id,
          senderName: currentUser.nickname,
          senderAvatar: currentUser.avatar,
          type: 'file',
          content: file.name,
          fileUrl: event.target?.result as string,
          fileName: file.name,
          fileSize: `${(file.size / (1024 * 1024)).toFixed(2)} MB`,
          timestamp: new Date().toISOString(),
          readBy: [currentUser.id],
        };
        if (activeTarget.type === 'group') newMsg.groupId = activeTarget.group.id;
        else if (activeTarget.type === 'user') newMsg.receiverId = activeTarget.user.id;
        setMessages((prev) => appendUniqueMessage(prev, newMsg));
      };
      reader.readAsDataURL(file);
      e.target.value = '';
    },
    [activeTarget, currentUser, setMessages],
  );

  const handleDesktopFileUpload = useCallback(async () => {
    try {
      const selected = await open({ multiple: false, directory: false, title: tr('chat:lanChatModal.chooseAFileToSend') });
      if (!selected || Array.isArray(selected)) return;
      const offer = await ApiService.registerFileForTransfer(selected);
      const newMessage: LanChatMessage = {
        id: `msg-${Date.now()}`,
        senderId: currentUser.id,
        senderName: currentUser.nickname,
        senderAvatar: currentUser.avatar,
        type: 'file',
        content: offer.fileName,
        fileUrl: offer.url,
        fileName: offer.fileName,
        fileSize: formatFileSize(offer.sizeBytes),
        timestamp: new Date().toISOString(),
        readBy: [currentUser.id],
      };
      if (activeTarget.type === 'group') newMessage.groupId = activeTarget.group.id;
      if (activeTarget.type === 'user') newMessage.receiverId = activeTarget.user.id;
      const saved = await ApiService.sendChatMessage(newMessage);
      setMessages((previous) => appendUniqueMessage(previous, saved));
    } catch (error) {
      console.error('Failed to prepare LAN file transfer', error);
    }
  }, [activeTarget, currentUser, setMessages]);

  const handleDownloadFile = useCallback(async (message: LanChatMessage) => {
    if (!message.fileUrl) return;
    if (!isTauri() || !message.fileUrl.startsWith('zhiyu-file://')) {
      window.open(message.fileUrl, '_blank');
      return;
    }
    const destination = await save({ defaultPath: message.fileName || tr('chat:lanChatModal.lanmindFiles') });
    if (!destination) return;
    try {
      await ApiService.downloadFileFromPeer(message.fileUrl, destination);
    } catch (error) {
      console.error('Failed to download LAN file', error);
    }
  }, []);

  const handleClearCurrentChat = useCallback(async () => {
    if (isClearingChat) return;
    const conversationType = activeTarget.type === 'group' ? 'group' : activeTarget.type === 'user' ? 'user' : 'broadcast';
    const targetId = activeTarget.type === 'group' ? activeTarget.group.id : activeTarget.type === 'user' ? activeTarget.user.id : undefined;
    setIsClearingChat(true);
    try {
      if (isTauri()) await ApiService.clearChatMessages(currentUser.id, conversationType, targetId);
    } catch (error) {
      console.error('Failed to clear current chat', error);
      return;
    } finally {
      setIsClearingChat(false);
    }
    if (activeTarget.type === 'group') {
      const groupId = activeTarget.group.id;
      setMessages((prev) => prev.filter((m) => m.groupId !== groupId));
    } else if (activeTarget.type === 'user') {
      const targetUserId = activeTarget.user.id;
      setMessages((prev) =>
        prev.filter((m) => m.groupId || !((m.senderId === currentUser.id && m.receiverId === targetUserId) || (m.senderId === targetUserId && m.receiverId === currentUser.id))),
      );
    } else {
      setMessages((prev) => prev.filter((m) => m.groupId || m.receiverId));
    }
  }, [activeTarget, currentUser.id, isClearingChat, setMessages]);

  const handleOpenAnnouncementsModal = useCallback(async () => {
    setShowAnnouncementModal(true);
    if (activeTarget.type === 'group' && isTauri()) {
      for (const ann of announcements.filter((a) => !a.readBy?.includes(currentUser.id))) {
        try {
          const updated = await ApiService.markGroupAnnouncementRead(ann.id, currentUser.id);
          setAnnouncements((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
        } catch (err) {
          console.error('Failed to mark announcement read', err);
        }
      }
    }
  }, [activeTarget.type, announcements, currentUser.id, setAnnouncements, setShowAnnouncementModal]);

  const handleSaveAnnouncement = useCallback(
    async (announcementData: Partial<LanGroupAnnouncement>) => {
      if (activeTarget.type !== 'group') return;
      const sortAnns = (list: LanGroupAnnouncement[]) =>
        list.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.createdAt.localeCompare(a.createdAt));
      if (isTauri()) {
        const saved = await ApiService.saveGroupAnnouncement(announcementData, currentUser.id);
        setAnnouncements((prev) => sortAnns(prev.some((a) => a.id === saved.id) ? prev.map((a) => (a.id === saved.id ? saved : a)) : [saved, ...prev]));
      } else {
        setAnnouncements((prev) =>
          sortAnns([
            {
              id: `ann-${Date.now()}`,
              groupId: activeTarget.group.id,
              title: announcementData.title || '',
              content: announcementData.content || '',
              authorId: currentUser.id,
              authorName: currentUser.nickname || currentUser.username,
              createdAt: new Date().toISOString(),
              pinned: announcementData.pinned || false,
              readBy: [currentUser.id],
            },
            ...prev,
          ]),
        );
      }
    },
    [activeTarget, currentUser, setAnnouncements],
  );

  const handleDeleteAnnouncement = useCallback(
    async (id: string) => {
      if (isTauri()) await ApiService.deleteGroupAnnouncement(id, currentUser.id);
      setAnnouncements((prev) => prev.filter((a) => a.id !== id));
    },
    [currentUser.id, setAnnouncements],
  );

  const handlePinAnnouncement = useCallback(
    async (id: string, pinned: boolean) => {
      const sortAnns = (list: LanGroupAnnouncement[]) =>
        list.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.createdAt.localeCompare(a.createdAt));
      if (isTauri()) {
        const updated = await ApiService.pinGroupAnnouncement(id, pinned, currentUser.id);
        setAnnouncements((prev) => sortAnns(prev.map((a) => (a.id === updated.id ? updated : a))));
      } else {
        setAnnouncements((prev) => sortAnns(prev.map((a) => (a.id === id ? { ...a, pinned } : a))));
      }
    },
    [currentUser.id, setAnnouncements],
  );

  const handleGroupUpdated = useCallback(
    (updatedGroup: LanChatGroup) => {
      setGroups((prev) => prev.map((g) => (g.id === updatedGroup.id ? updatedGroup : g)));
      setActiveTarget((prev) => (prev.type === 'group' && prev.group.id === updatedGroup.id ? { type: 'group', group: updatedGroup } : prev));
      const systemMsg: LanChatMessage = {
        id: `msg-${Date.now()}`,
        senderId: currentUser.id,
        senderName: currentUser.nickname,
        senderAvatar: currentUser.avatar,
        groupId: updatedGroup.id,
        type: 'text',
        content: tr('chat:lanChatModal.updatedTheGroup', { value0: currentUser.nickname, value1: updatedGroup.name }),
        timestamp: new Date().toISOString(),
      };
      if (isTauri()) ApiService.sendChatMessage(systemMsg).catch(console.error);
      setMessages((prev) => appendUniqueMessage(prev, systemMsg));
    },
    [currentUser, setActiveTarget, setGroups, setMessages],
  );

  const handleGroupTransferred = useCallback(
    (updatedGroup: LanChatGroup) => {
      setGroups((prev) => prev.map((g) => (g.id === updatedGroup.id ? updatedGroup : g)));
      setActiveTarget((prev) => (prev.type === 'group' && prev.group.id === updatedGroup.id ? { type: 'group', group: updatedGroup } : prev));
      const newOwner = usersById.get(updatedGroup.createdBy);
      const targetName = newOwner?.nickname || updatedGroup.createdBy;
      const systemMsg: LanChatMessage = {
        id: `msg-${Date.now()}`,
        senderId: currentUser.id,
        senderName: currentUser.nickname,
        senderAvatar: currentUser.avatar,
        groupId: updatedGroup.id,
        type: 'text',
        content: tr('chat:lanChatModal.transferredGroupOwnershipTo', { value0: currentUser.nickname, value1: targetName }),
        timestamp: new Date().toISOString(),
      };
      if (isTauri()) ApiService.sendChatMessage(systemMsg).catch(console.error);
      setMessages((prev) => appendUniqueMessage(prev, systemMsg));
    },
    [currentUser, setActiveTarget, setGroups, setMessages, usersById],
  );

  const handleGroupDeleted = useCallback(
    (groupId: string) => {
      setGroups((prev) => prev.filter((g) => g.id !== groupId));
      if (activeTargetRef.current.type === 'group' && activeTargetRef.current.group.id === groupId) {
        selectTarget({ type: 'broadcast' });
      }
    },
    [activeTargetRef, selectTarget, setGroups],
  );

  return {
    sendError,
    setSendError,
    isSendingMessage,
    isCapturingScreenshot,
    isClearingChat,
    handleCopyText,
    handleCopyImage,
    handleCopyMessage,
    handleQuoteMessage,
    handleOpenForwardModal,
    handleForwardMessage,
    handleCreateTaskFromMessage,
    handleDeleteMessage,
    handleSendPayload,
    handleCaptureScreenshot,
    handleImageUpload,
    handleFileUpload,
    handleDesktopFileUpload,
    handleDownloadFile,
    handleClearCurrentChat,
    handleOpenAnnouncementsModal,
    handleSaveAnnouncement,
    handleDeleteAnnouncement,
    handlePinAnnouncement,
    handleGroupUpdated,
    handleGroupTransferred,
    handleGroupDeleted,
  };
}
