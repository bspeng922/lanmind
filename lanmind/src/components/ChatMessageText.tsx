/**
 * ChatMessageText — Renders chat message text with highlighted @mentions and task links.
 *
 * CALLING SPEC:
 *   <ChatMessageText
 *     content={message.content}
 *     currentUserId={currentUser.id}
 *     currentUserNickname={currentUser.nickname}
 *     currentUserUsername={currentUser.username}
 *   />
 */

import React, { useEffect, useRef, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { tr } from '../i18n';
import { parsePluginInviteMessage } from '../plugins/inviteMessage';
import { invoke } from '../services/api';
import { TaskReferenceText } from './TaskReferenceText';

interface ChatMessageTextProps {
  content: string;
  currentUserId: string;
  currentUserNickname?: string;
  currentUserUsername?: string;
  messageId: string;
  timestamp?: string;
  canAcceptInvite: boolean;
}

function PluginInviteText({ invite, messageId, timestamp, canAccept }: {
  invite: NonNullable<ReturnType<typeof parsePluginInviteMessage>>;
  messageId: string;
  timestamp?: string;
  canAccept: boolean;
}) {
  const [status, setStatus] = useState<'idle' | 'pending' | 'accepted' | 'stale' | 'failed'>('idle');
  const [available, setAvailable] = useState(false);
  const sending = useRef(false);
  useEffect(() => {
    if (!canAccept || !isTauri() || status === 'accepted' || status === 'stale') return;
    let disposed = false;
    let timer: number | undefined;
    const refresh = async () => {
      const active = await invoke<boolean>('chat_plugin_invite_available', { id: invite.id }).catch(() => false);
      if (disposed) return;
      setAvailable(active);
      if (active || Date.now() - Date.parse(timestamp ?? '') < 150_000) timer = window.setTimeout(refresh, 2000);
    };
    void refresh();
    return () => { disposed = true; window.clearTimeout(timer); };
  }, [canAccept, invite.id, status, timestamp]);
  const accept = async () => {
    if (sending.current || status === 'accepted' || status === 'stale') return;
    sending.current = true;
    setStatus('pending');
    try {
      await invoke('respond_plugin_notification', { id: invite.id, actionId: 'accept', messageId });
      setStatus('accepted');
    } catch (error) {
      setStatus(String(error).includes('PLUGIN_NOTIFICATION_STALE') ? 'stale' : 'failed');
    } finally {
      sending.current = false;
    }
  };
  const waiting = status === 'pending';
  const completed = status === 'accepted' || status === 'stale' || (!available && !waiting);
  return (
    <span className="whitespace-pre-wrap">
      {invite.text}
      {canAccept && isTauri() && (
        <>
          <br />
          {completed ? (
            <span role="status" className="text-xs opacity-90">
              {tr(status === 'accepted' ? 'chat:pluginInvite.accepted' : 'chat:pluginInvite.stale')}
            </span>
          ) : (
            <button type="button"
              className="rounded py-0.5 font-semibold underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 aria-disabled:opacity-60"
              aria-disabled={waiting} onClick={() => void accept()}>
              {waiting ? tr('common:notificationWindow.pluginActionPending') : invite.label}
            </button>
          )}
          {status === 'failed' && <span role="status" className="ml-2 text-xs">{tr('common:notificationWindow.pluginActionFailed')}</span>}
        </>
      )}
    </span>
  );
}

export const ChatMessageText: React.FC<ChatMessageTextProps> = ({
  content,
  currentUserNickname,
  currentUserUsername,
  messageId,
  timestamp,
  canAcceptInvite,
}) => {
  const invite = parsePluginInviteMessage(messageId, content);
  if (invite) return <PluginInviteText key={messageId} invite={invite} messageId={messageId} timestamp={timestamp} canAccept={canAcceptInvite} />;
  if (!content || !content.includes('@')) {
    return <TaskReferenceText value={content} />;
  }

  // Regex to match @mentions: @所有人, @all, or @[word/characters up to space/punctuation]
  // In Chinese or English: @[\u4e00-\u9fa5a-zA-Z0-9_\-\.]+
  const mentionRegex = /(@所有人|@all|@[\u4e00-\u9fa5a-zA-Z0-9_\-\.]+)/g;

  const parts = content.split(mentionRegex);

  return (
    <span>
      {parts.map((part, index) => {
        if (!part) return null;

        if (part.startsWith('@')) {
          const mentionName = part.slice(1);
          const isAll = part === '@所有人' || part.toLowerCase() === '@all';
          const isMe =
            (currentUserNickname && mentionName === currentUserNickname) ||
            (currentUserUsername && mentionName === currentUserUsername);

          if (isAll || isMe) {
            return (
              <span
                key={index}
                className="inline-flex items-center rounded bg-amber-500/20 text-warning font-bold px-1 py-0.5 mx-0.5 text-[11px] align-baseline border border-amber-500/30"
              >
                {part}
              </span>
            );
          }

          return (
            <span
              key={index}
              className="inline-flex items-center rounded bg-primary/10 text-primary font-semibold px-1 py-0.5 mx-0.5 text-[11px] align-baseline border border-primary/20"
            >
              {part}
            </span>
          );
        }

        return <TaskReferenceText key={index} value={part} />;
      })}
    </span>
  );
};
