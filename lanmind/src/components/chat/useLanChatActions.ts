/**
 * useLanChatActions — Message sending, file upload/download, screenshot capture, announcements, and group mutations for LanChatModal.
 *
 * CALLING SPEC:
 *   const actions = useLanChatActions({ ... });
 */

import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { selectNativePath } from '../../utils/nativeSelection';
import { tr } from '../../i18n';
import { currentLocale } from '../../i18n/core';
import { ApiService } from '../../services/api';
import type { LanChatGroup, LanChatMessage, LanGroupAnnouncement, User } from '../../types';
import { extractMentionIds } from '../../utils/chatMentions';
import { blobToDataUrl, downloadFile } from '../../utils/fileTransfer';
import { getWorkspaceContext, sameWorkspace } from '../../utils/workspaceContext';
import { useFileProgress, type ReportFileProgress } from '../../hooks/useFileProgress';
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
  const { progress: attachmentProgress, run: runAttachmentSend } = useFileProgress(`${isOpen}:${currentUser.id}:${activeConversationKey}`);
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
        fileSizeBytes: forwardingMessage.fileSizeBytes,
        fileSha256: forwardingMessage.fileSha256,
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

        if (imagesToSend.length) {
          const scope = getWorkspaceContext();
          await runAttachmentSend(async (report, isCurrent) => {
            for (const [index, image] of imagesToSend.entries()) {
              if (!isCurrent() || (scope && !sameWorkspace(scope))) return;
              report({ name: image.fileName, index: index + 1, count: imagesToSend.length });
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
              if (scope && !sameWorkspace(scope)) return;
              setMessages((previous) => appendUniqueMessage(previous, saved));
              if (isCurrent()) removeImage(image.id);
            }
          });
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
    [activeConversationKey, activeTarget, activeTargetRef, currentUser, isActiveProjectGroupReadOnly, quotedMessage, runAttachmentSend, setMessages, setQuotedMessage, users],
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

  const sendAttachment = useCallback(async (type: 'image' | 'file', prepare: (report: ReportFileProgress) => Promise<{
    fileName: string; url: string; sizeBytes: number; sha256?: string;
  }>) => {
    const scope = getWorkspaceContext();
    const inWorkspace = () => !scope || sameWorkspace(scope);
    await runAttachmentSend(async (report, isCurrent) => {
      setSendError(null);
      try {
        const file = await prepare(report);
        if (!isCurrent() || !inWorkspace()) return;
        report({ name: file.fileName });
        const message: LanChatMessage = {
          id: `msg-${Date.now()}`,
          senderId: currentUser.id,
          senderName: currentUser.nickname,
          senderAvatar: currentUser.avatar,
          type,
          content: file.fileName,
          fileUrl: file.url,
          fileName: file.fileName,
          fileSize: formatFileSize(file.sizeBytes),
          fileSizeBytes: file.sizeBytes,
          fileSha256: file.sha256,
          timestamp: new Date().toISOString(),
          readBy: [currentUser.id],
        };
        if (activeTarget.type === 'group') message.groupId = activeTarget.group.id;
        if (activeTarget.type === 'user') message.receiverId = activeTarget.user.id;
        const saved = isTauri() ? await ApiService.sendChatMessage(message) : message;
        if (inWorkspace()) setMessages((previous) => appendUniqueMessage(previous, saved));
      } catch (error) {
        console.error('Failed to send LAN attachment', error);
        if (isCurrent() && inWorkspace()) setSendError(tr('common:fileTransfer.sendFailed'));
      }
    });
  }, [activeTarget, currentUser, runAttachmentSend, setMessages]);

  const sendPickedFile = (event: React.ChangeEvent<HTMLInputElement>, type: 'image' | 'file') => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (type === 'image'
      && !['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp', 'image/avif'].includes(file.type.toLowerCase())
      && !/\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(file.name)) {
      window.alert(tr('chat:lanChatModal.chooseAPngJpgGifWebpBmp'));
      return;
    }
    void sendAttachment(type, async (report) => {
      report({ name: file.name, loaded: 0, total: file.size });
      const url = await blobToDataUrl(file, (loaded, total) => report({ name: file.name, loaded, total }));
      return { fileName: file.name, url, sizeBytes: file.size };
    });
  };

  const handleDesktopFileUpload = async () => {
    const scope = getWorkspaceContext();
    try {
      const selected = await selectNativePath('register_file_for_transfer', { multiple: false, directory: false, title: tr('chat:lanChatModal.chooseAFileToSend') });
      if (!selected || Array.isArray(selected) || (scope && !sameWorkspace(scope))
        || conversationKeyForTarget(activeTargetRef.current) !== activeConversationKey) return;
      await sendAttachment('file', (report) => {
        report({ name: selected.split(/[/\\]/).at(-1) });
        return ApiService.registerFileForTransfer(selected, report);
      });
    } catch (error) {
      console.error('Failed to select LAN attachment', error);
      if (!scope || sameWorkspace(scope)) setSendError(tr('common:fileTransfer.sendFailed'));
    }
  };

  const handleDownloadFile = useCallback(async (message: LanChatMessage) => {
    if (!message.fileUrl) return;
    const name = message.fileName || tr('chat:lanChatModal.lanmindFiles');
    if (!message.fileUrl.startsWith('zhiyu-file://')) {
      await downloadFile(message.fileUrl, name).catch(() => {});
      return;
    }
    const scope = getWorkspaceContext();
    try {
      if (!isTauri()) throw new Error('LAN attachments require the desktop app');
      const destination = await selectNativePath('download_file_from_peer', { defaultPath: name });
      if (!destination || (scope && !sameWorkspace(scope))) return;
      await ApiService.downloadFileFromPeer(message.fileUrl, destination);
    } catch (error) {
      console.error('Failed to download LAN file', error);
      if (!scope || sameWorkspace(scope)) window.alert(tr('chat:lanChatModal.attachmentDownloadFailed'));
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
    attachmentProgress,
    handleImageUpload: (event: React.ChangeEvent<HTMLInputElement>) => sendPickedFile(event, 'image'),
    handleFileUpload: (event: React.ChangeEvent<HTMLInputElement>) => sendPickedFile(event, 'file'),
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
