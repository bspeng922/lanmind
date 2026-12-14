import { UiGlassButton } from '../ui/UiGlassButton';
/**
 * ChatComposer — Isolated message composer owning draft text, pasted images, emoji picker, @mention autocomplete, and portaled screenshot options.
 *
 * CALLING SPEC:
 *   <ChatComposer
 *     ref={composerRef} // exposes focus()
 *     isOpen={boolean}
 *     activeTarget={ActiveTargetType}
 *     activeGroupMembers={User[]}
 *     isReadOnly={boolean}
 *     composerHeight={number}
 *     quotedMessage={LanChatMessage | null}
 *     sendError={string | null}
 *     isSendingMessage={boolean}
 *     isCapturingScreenshot={boolean}
 *     onClearQuote={() => void}
 *     onClearSendError={() => void}
 *     onSetSendError={(msg) => void}
 *     onResizeStart={(e) => void}
 *     onSendPayload={(text, pastedImages, removePastedImage) => Promise<boolean>}
 *     onImageUpload={(e) => void}
 *     onFileUpload={(e) => void}
 *     onDesktopFileUpload={() => void}
 *     onCaptureScreenshot={(hideWindow) => Promise<void>}
 *   />
 */

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isTauri } from '@tauri-apps/api/core';
import {
  AtSign,
  ChevronDown,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Reply,
  Scissors,
  Send,
  Smile,
  X,
} from 'lucide-react';
import { tr } from '../../i18n';
import { localizeMessage } from '../../i18n/messages';
import type { LanChatMessage, User } from '../../types';
import { detectMentionQuery, formatMentionInsertion } from '../../utils/chatMentions';
import { isComposingKeyboardEvent } from '../../utils/keyboard';
import { useFileProgress, type FileProgress } from '../../hooks/useFileProgress';
import { blobToDataUrl } from '../../utils/fileTransfer';
import { ChatMentionPicker } from '../ChatMentionPicker';
import { EmojiPicker } from '../EmojiPicker';
import { FileOperationProgress } from '../common/FileOperationProgress';
import { conversationKeyForTarget, type ActiveTargetType, type PastedImage } from './lanChatHelpers';

export interface ChatComposerHandle {
  focus: (options?: FocusOptions) => void;
}

interface ChatComposerProps {
  isOpen: boolean;
  activeTarget: ActiveTargetType;
  activeGroupMembers: User[];
  isReadOnly: boolean;
  composerHeight: number;
  quotedMessage: LanChatMessage | null;
  sendError: string | null;
  attachmentProgress: FileProgress | null;
  isSendingMessage: boolean;
  isCapturingScreenshot: boolean;
  onClearQuote: () => void;
  onClearSendError: () => void;
  onSetSendError: (message: string | null) => void;
  onResizeStart: (e: React.MouseEvent) => void;
  onSendPayload: (
    text: string,
    images: PastedImage[],
    removeImage: (id: string) => void,
  ) => Promise<{ sentText: boolean }>;
  onImageUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onDesktopFileUpload: () => void;
  onCaptureScreenshot: (hideWindow?: boolean) => Promise<void>;
}

export const ChatComposer = forwardRef<ChatComposerHandle, ChatComposerProps>(({
  isOpen,
  activeTarget,
  activeGroupMembers,
  isReadOnly,
  composerHeight,
  quotedMessage,
  sendError,
  attachmentProgress,
  isSendingMessage,
  isCapturingScreenshot,
  onClearQuote,
  onClearSendError,
  onSetSendError,
  onResizeStart,
  onSendPayload,
  onImageUpload,
  onFileUpload,
  onDesktopFileUpload,
  onCaptureScreenshot,
}, ref) => {
  const activeConversationKey = conversationKeyForTarget(activeTarget);
  const { progress: pasteProgress, run: runPaste } = useFileProgress(`${isOpen}:${activeConversationKey}`);
  const [inputText, setInputText] = useState('');
  const [pastedImages, setPastedImages] = useState<PastedImage[]>([]);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showMentionPicker, setShowMentionPicker] = useState(false);
  const [mentionQuery, setMentionQuery] = useState('');
  const [screenshotMenuPos, setScreenshotMenuPos] = useState<{
    top: number;
    left: number;
    placement: 'top' | 'bottom';
    theme: string | null;
  } | null>(null);

  const messageInputRef = useRef<HTMLTextAreaElement>(null);
  const emojiButtonRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const screenshotMenuRef = useRef<HTMLDivElement>(null);
  const screenshotPopupRef = useRef<HTMLDivElement>(null);
  const screenshotMenuButtonRef = useRef<HTMLButtonElement>(null);
  const activeKeyRef = useRef(activeConversationKey);
  activeKeyRef.current = activeConversationKey;

  useImperativeHandle(ref, () => ({
    focus: (options?: FocusOptions) => {
      messageInputRef.current?.focus(options);
    },
  }), []);

  useEffect(() => {
    setScreenshotMenuPos(null);
    setShowMentionPicker(false);
    setMentionQuery('');
    setPastedImages([]);
  }, [isOpen, activeConversationKey]);

  useEffect(() => {
    if (!screenshotMenuPos) return;
    screenshotPopupRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        !screenshotMenuRef.current?.contains(target) &&
        !screenshotPopupRef.current?.contains(target)
      ) {
        setScreenshotMenuPos(null);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setScreenshotMenuPos(null);
        screenshotMenuButtonRef.current?.focus();
      }
    };
    const closeOnScrollOrResize = () => setScreenshotMenuPos(null);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape);
    window.addEventListener('resize', closeOnScrollOrResize);
    window.addEventListener('scroll', closeOnScrollOrResize, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('resize', closeOnScrollOrResize);
      window.removeEventListener('scroll', closeOnScrollOrResize, true);
    };
  }, [screenshotMenuPos]);

  const toggleScreenshotMenu = () => {
    if (screenshotMenuPos) {
      setScreenshotMenuPos(null);
      return;
    }
    const trigger = screenshotMenuButtonRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const estimatedHeight = 56;
    const placement = rect.top > estimatedHeight + 16 ? 'top' : 'bottom';
    const top = placement === 'top' ? Math.max(8, rect.top - 8) : Math.min(window.innerHeight - 12, rect.bottom + 8);
    const left = Math.max(8, Math.min(window.innerWidth - 180, rect.left));
    const theme = (trigger.closest('[data-theme]') as HTMLElement | null)?.getAttribute('data-theme')
      ?? document.documentElement.getAttribute('data-theme');
    setScreenshotMenuPos({ top, left, placement, theme });
  };

  const handleSelectMention = useCallback(
    (target: { id: string; name: string }) => {
      const textarea = messageInputRef.current;
      const cursor = textarea?.selectionEnd ?? inputText.length;
      const { newText, newCursor } = formatMentionInsertion(inputText, cursor, target.name);
      setInputText(newText);
      setShowMentionPicker(false);
      setMentionQuery('');
      setTimeout(() => {
        if (textarea) {
          textarea.focus();
          textarea.setSelectionRange(newCursor, newCursor);
        }
      }, 0);
    },
    [inputText],
  );

  const handlePasteImage = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (isReadOnly) return;
    const files = Array.from<DataTransferItem>(event.clipboardData.items)
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter((file): file is File => !!file);
    if (files.length === 0) return;
    event.preventDefault();
    void runPaste(async (report, isCurrent) => {
      const images: PastedImage[] = [];
      try {
        for (const [index, file] of files.entries()) {
          const fileName = file.name || `Screenshot-${Date.now()}.png`;
          const position = { name: fileName, index: index + 1, count: files.length };
          report({ ...position, loaded: 0, total: file.size });
          const dataUrl = await blobToDataUrl(file, (loaded, total) => report({ ...position, loaded, total }));
          if (!isCurrent()) return;
          images.push({ id: crypto.randomUUID(), dataUrl, fileName, sizeBytes: file.size });
        }
        setPastedImages((previous) => [...previous, ...images]);
      } catch {
        if (isCurrent()) onSetSendError(tr('chat:screenshot.pasteFailed'));
      }
    });
  };

  const removePastedImage = useCallback((id: string) => {
    setPastedImages((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const submitSend = async () => {
    if (isSendingMessage || isReadOnly || pasteProgress || attachmentProgress) return;
    const trimmed = inputText.trim();
    const snapshotText = inputText;
    const snapshotKey = activeConversationKey;
    if (!trimmed && pastedImages.length === 0) return;
    const result = await onSendPayload(trimmed, pastedImages, removePastedImage);
    if (result.sentText && activeKeyRef.current === snapshotKey) {
      setInputText((current) => (current === snapshotText ? '' : current));
      setShowMentionPicker(false);
      setMentionQuery('');
      setShowEmojiPicker(false);
    }
  };

  const showScreenshotMenu = Boolean(screenshotMenuPos);

  return (
    <div
      className="lan-chat-input-bar flex-shrink-0 bg-canvas/90 border-t border-edge flex flex-col relative"
      style={{ '--chat-composer-height': `${composerHeight}px` } as React.CSSProperties}
    >
      <div
        onMouseDown={onResizeStart}
        className="group absolute -top-1.5 left-0 right-0 h-3 cursor-ns-resize z-30 flex items-center justify-center select-none"
        title="拖动调整对话框大小"
      >
        <div className="h-1 w-12 rounded-full bg-edge/60 group-hover:bg-accent group-hover:w-16 transition-all duration-150" />
      </div>

      {quotedMessage && (
        <div
          className="chat-quoted-bar flex items-center justify-between px-3.5 py-1.5 text-xs border-b border-edge/80 transition-all flex-shrink-0"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-main)',
          }}
        >
          <div className="flex items-center space-x-2 truncate min-w-0">
            <span className="text-info font-semibold flex items-center gap-1 flex-shrink-0 text-xs">
              <Reply className="w-3.5 h-3.5" />
              {tr('chat:lanChatModal.reply')}
              {quotedMessage.senderName}:
            </span>
            <span className="truncate text-xs opacity-80" style={{ color: 'var(--text-sub)' }}>
              {quotedMessage.type === 'file'
                ? tr('chat:lanChatModal.file', { value0: quotedMessage.fileName || quotedMessage.content })
                : quotedMessage.content}
            </span>
          </div>
          <button
            type="button"
            onClick={onClearQuote}
            className="p-1 text-sub hover:text-main rounded-md hover:bg-hover/60 flex-shrink-0 ml-2 transition-colors"
            title={tr('chat:lanChatModal.cancelReply')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="flex flex-1 min-h-0 flex-col p-3">
        <EmojiPicker
          isOpen={showEmojiPicker}
          onClose={() => setShowEmojiPicker(false)}
          onSelect={(emoji) => setInputText((prev) => prev + emoji)}
          triggerRef={emojiButtonRef}
        />

        {sendError && (
          <p role="alert" className="mb-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-1.5 text-caption text-danger">
            {localizeMessage(sendError)}
          </p>
        )}
        {(pasteProgress || attachmentProgress) && <div className="mb-2 space-y-2">
          <FileOperationProgress progress={pasteProgress} label={tr('common:fileTransfer.preparing')} />
          <FileOperationProgress progress={attachmentProgress} label={tr('common:fileTransfer.sending')} />
        </div>}

        <div className="relative flex flex-1 min-h-0 flex-col">
          {showMentionPicker && activeTarget.type === 'group' && (
            <ChatMentionPicker
              query={mentionQuery}
              members={activeGroupMembers}
              onSelect={handleSelectMention}
              onClose={() => setShowMentionPicker(false)}
            />
          )}

          <div
            className="lan-chat-composer-box flex flex-1 min-h-0 flex-col rounded-2xl border border-subtle bg-input shadow-soft transition-colors focus-within:border-accent/70 overflow-hidden"
          >
            {pastedImages.length > 0 && (
              <div role="group" aria-label={tr('chat:screenshot.pastedImages')} className="flex gap-2 overflow-x-auto p-2.5 pb-0">
                {pastedImages.map((image) => (
                  <div key={image.id} className="relative shrink-0 rounded-lg border border-subtle bg-card p-1">
                    <img src={image.dataUrl} alt={image.fileName} className="h-14 max-w-28 rounded-md object-contain" />
                    <button
                      type="button"
                      onClick={() => removePastedImage(image.id)}
                      disabled={isSendingMessage}
                      aria-label={tr('chat:screenshot.removeImage')}
                      title={tr('chat:screenshot.removeImage')}
                      className="absolute -right-1 -top-1 rounded-full border border-subtle bg-surface p-0.5 text-sub hover:text-danger disabled:opacity-40"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <textarea
              ref={messageInputRef}
              rows={2}
              value={inputText}
              disabled={isReadOnly}
              onChange={(e) => {
                if (sendError) onClearSendError();
                const val = e.target.value;
                setInputText(val);
                if (activeTarget.type === 'group') {
                  const cursor = e.target.selectionEnd ?? val.length;
                  const detected = detectMentionQuery(val, cursor);
                  setShowMentionPicker(detected.active);
                  setMentionQuery(detected.query);
                } else if (showMentionPicker) {
                  setShowMentionPicker(false);
                }
              }}
              onPaste={handlePasteImage}
              onKeyDown={(e) => {
                if (isComposingKeyboardEvent(e.nativeEvent)) return;
                if (showMentionPicker && ['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(e.key)) {
                  return;
                }
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void submitSend();
                }
              }}
              placeholder={
                isReadOnly
                  ? tr('chat:lanChatModal.youHaveLeftThisProjectHistoryIs')
                  : activeTarget.type === 'group'
                    ? tr('chat:lanChatModal.messageShiftEnterForANewLine', { value0: activeTarget.group.name })
                    : activeTarget.type === 'user'
                      ? tr('chat:lanChatModal.messageShiftEnterForANewLine2', { value0: activeTarget.user.nickname })
                      : tr('chat:lanChatModal.broadcastToEveryoneShiftEnterForA')
              }
              style={{
                color: 'var(--text-main)',
                backgroundColor: 'transparent',
                border: 'none',
                outline: 'none',
                boxShadow: 'none',
              }}
              className="w-full flex-1 min-h-0 resize-none bg-transparent px-3.5 pt-2.5 pb-1 text-xs placeholder-quiet focus:outline-none min-h-[38px] disabled:cursor-not-allowed disabled:opacity-60 border-0 outline-none rounded-t-2xl shadow-none overflow-y-auto"
            />

            <div className="chat-composer-toolbar flex shrink-0 flex-wrap items-center justify-between gap-2 px-2.5 pb-2 pt-1 border-t border-edge/30">
              <div className="chat-composer-tools flex min-w-0 flex-wrap items-center gap-1">
                <button
                  ref={emojiButtonRef}
                  type="button"
                  onClick={() => setShowEmojiPicker((prev) => !prev)}
                  disabled={isReadOnly}
                  className={`chat-tool-btn p-1.5 rounded-lg transition-all text-xs flex items-center gap-1 disabled:cursor-not-allowed disabled:opacity-40 ${
                    showEmojiPicker
                      ? 'bg-warning/20 text-warning border border-warning/40 shadow-soft'
                      : 'hover:bg-hover text-sub hover:text-warning border border-transparent'
                  }`}
                  title={showEmojiPicker ? tr('chat:lanChatModal.closeEmojisEsc') : tr('chat:lanChatModal.insertEmoji')}
                >
                  <Smile className="w-4 h-4" />
                </button>

                {activeTarget.type === 'group' && (
                  <button
                    type="button"
                    onClick={() => {
                      const textarea = messageInputRef.current;
                      const cursor = textarea?.selectionEnd ?? inputText.length;
                      const before = inputText.slice(0, cursor);
                      const after = inputText.slice(cursor);
                      setInputText(`${before}@${after}`);
                      setShowMentionPicker(true);
                      setMentionQuery('');
                      setTimeout(() => {
                        if (textarea) {
                          textarea.focus();
                          textarea.setSelectionRange(cursor + 1, cursor + 1);
                        }
                      }, 0);
                    }}
                    disabled={isReadOnly}
                    className="chat-tool-btn p-1.5 hover:bg-hover text-sub hover:text-primary rounded-lg transition-all text-xs flex items-center justify-center disabled:cursor-not-allowed disabled:opacity-40"
                    title={tr('chat:lanChatModal.mentionMember')}
                    aria-label={tr('chat:lanChatModal.mentionMember')}
                  >
                    <AtSign className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  disabled={isReadOnly || isSendingMessage || Boolean(attachmentProgress)}
                  className="chat-tool-btn p-1.5 hover:bg-hover text-sub hover:text-feature rounded-lg transition-colors text-xs flex items-center gap-1 disabled:cursor-not-allowed disabled:opacity-40"
                  title={tr('chat:lanChatModal.sendImage')}
                >
                  <ImageIcon className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => (isTauri() ? onDesktopFileUpload() : fileInputRef.current?.click())}
                  disabled={isReadOnly || isSendingMessage || Boolean(attachmentProgress)}
                  className="chat-tool-btn p-1.5 hover:bg-hover text-sub hover:text-info rounded-lg transition-colors text-xs flex items-center gap-1 disabled:cursor-not-allowed disabled:opacity-40"
                  title={tr('chat:lanChatModal.sendFile')}
                >
                  <Paperclip className="w-4 h-4" />
                </button>

                <div ref={screenshotMenuRef} role="group" aria-label={tr('chat:screenshot.capture')} className="chat-screenshot-tools relative inline-flex items-center rounded-lg border border-transparent hover:border-subtle hover:bg-hover">
                  <button
                    type="button"
                    onClick={() => {
                      setScreenshotMenuPos(null);
                      setShowEmojiPicker(false);
                      void onCaptureScreenshot(false);
                    }}
                    disabled={isReadOnly || isCapturingScreenshot}
                    className="chat-tool-btn chat-screenshot-capture transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                    title={tr('chat:screenshot.capture')}
                    aria-label={tr('chat:screenshot.capture')}
                    aria-busy={isCapturingScreenshot}
                  >
                    {isCapturingScreenshot ? <Loader2 className="w-4 h-4 motion-safe:animate-spin" /> : <Scissors className="w-4 h-4" />}
                  </button>
                  <button
                    ref={screenshotMenuButtonRef}
                    type="button"
                    onClick={toggleScreenshotMenu}
                    disabled={isReadOnly || isCapturingScreenshot}
                    className="chat-tool-btn chat-screenshot-options transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                    title={tr('chat:screenshot.options')}
                    aria-label={tr('chat:screenshot.options')}
                    aria-haspopup="menu"
                    aria-expanded={showScreenshotMenu}
                    aria-controls={showScreenshotMenu ? 'chat-screenshot-menu' : undefined}
                  >
                    <ChevronDown className="w-3 h-4" />
                  </button>
                  {showScreenshotMenu && screenshotMenuPos && typeof document !== 'undefined' && createPortal(
                    <div data-glass-surface="popover"
                      ref={screenshotPopupRef}
                      id="chat-screenshot-menu"
                      role="menu"
                      data-theme={screenshotMenuPos.theme ?? undefined}
                      aria-label={tr('chat:screenshot.options')}
                      style={{
                        position: 'fixed',
                        top: `${screenshotMenuPos.top}px`,
                        left: `${screenshotMenuPos.left}px`,
                        transform: screenshotMenuPos.placement === 'top' ? 'translateY(-100%)' : undefined,
                        zIndex: 99999,
                        transition: 'none',
                        boxShadow: 'var(--popover-shadow)',
                      }}
                      className={`min-w-max rounded-xl border border-edge bg-surface p-1.5 shadow-popover select-none ${
                        screenshotMenuPos.placement === 'top' ? 'origin-bottom-left' : 'origin-top-left'
                      }`}
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setScreenshotMenuPos(null);
                          setShowEmojiPicker(false);
                          void onCaptureScreenshot(true);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-main bg-transparent hover:bg-hover focus:bg-hover focus:outline-none transition-colors"
                      >
                        <Scissors className="w-3.5 h-3.5 text-sub" />
                        {tr('chat:screenshot.hideWindow')}
                      </button>
                    </div>,
                    document.body,
                  )}
                </div>

                <input
                  type="file"
                  ref={imageInputRef}
                  onChange={onImageUpload}
                  accept=".png,.jpg,.jpeg,.gif,.webp,.bmp,.avif,image/png,image/jpeg,image/gif,image/webp,image/bmp,image/avif"
                  className="hidden"
                />
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={onFileUpload}
                  className="hidden"
                />
              </div>

              <div className="chat-composer-send ml-auto flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-caption text-quiet font-mono hidden sm:inline select-none">
                  {isReadOnly
                    ? tr('chat:lanChatModal.historyIsKeptNewMessagesAreNo')
                    : tr('chat:lanChatModal.enterToSendShiftEnterForA')}
                </span>
                <UiGlassButton
                  type="button"
                  onClick={() => void submitSend()}
                  disabled={(!inputText.trim() && pastedImages.length === 0) || isReadOnly || isSendingMessage || Boolean(pasteProgress || attachmentProgress)}
                  className="theme-btn-primary px-4 py-1.5 rounded-full text-xs font-semibold flex items-center justify-center space-x-1.5 shadow-soft disabled:opacity-40 transition-all"
                >
                  {isSendingMessage ? <Loader2 className="w-3.5 h-3.5 motion-safe:animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  <span>{tr('chat:lanChatModal.send')}</span>
                </UiGlassButton>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
