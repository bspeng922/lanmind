/**
 * TaskModalMoreMenu — Dropdown menu for TaskModal header actions
 *
 * CALLING SPEC:
 *   <TaskModalMoreMenu
 *     task={Task}
 *     canEdit={boolean}
 *     onCopyLink={() => Promise<void> | void}
 *     onDuplicate={() => Promise<void> | void}
 *     onViewActivity={() => void}
 *     onDelete={() => Promise<void> | void}
 *   />
 */
import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { tr, useLocale } from '../i18n';
import { currentLocale } from '../i18n/core';
import { Task } from '../types';
import {
  MoreHorizontal,
  Link2,
  Copy,
  History,
  Trash2,
  Check,
} from 'lucide-react';

export interface TaskModalMoreMenuProps {
  task: Task;
  canEdit: boolean;
  onCopyLink: () => Promise<void> | void;
  onDuplicate: () => Promise<void> | void;
  onViewActivity: () => void;
  onDelete: () => Promise<void> | void;
}

interface MoreMenuPosition {
  top?: number;
  bottom?: number;
  right: number;
  maxHeight: number;
  placement: 'top' | 'bottom';
}

export const TaskModalMoreMenu: React.FC<TaskModalMoreMenuProps> = ({
  task,
  canEdit,
  onCopyLink,
  onDuplicate,
  onViewActivity,
  onDelete,
}) => {
  useLocale();
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<MoreMenuPosition | null>(null);
  const [menuTheme, setMenuTheme] = useState<string | undefined>();
  const [copied, setCopied] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const closeMenu = useCallback(() => {
    setOpen(false);
    setMenuPos(null);
  }, []);

  const calcMenuPosition = useCallback((): MoreMenuPosition | null => {
    const trigger = triggerRef.current;
    if (!trigger) return null;
    const rect = trigger.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - 10;
    const above = rect.top - 10;
    const estimatedHeight = 240;
    const openAbove = below < estimatedHeight && above > below;
    const minOnScreenWidth = Math.min(240, window.innerWidth - 16);
    const anchorRight = Math.max(
      Math.min(window.innerWidth - 8, minOnScreenWidth + 8),
      Math.min(rect.right, window.innerWidth - 8),
    );
    const right = window.innerWidth - anchorRight;
    if (openAbove) {
      return {
        bottom: Math.max(8, window.innerHeight - rect.top + 6),
        right,
        maxHeight: Math.max(100, above),
        placement: 'top',
      };
    }
    return {
      top: Math.max(8, rect.bottom + 6),
      right,
      maxHeight: Math.max(100, below),
      placement: 'bottom',
    };
  }, []);

  const toggleMenu = useCallback(() => {
    if (open) {
      closeMenu();
      return;
    }
    const pos = calcMenuPosition();
    if (!pos) return;
    setMenuPos(pos);
    setMenuTheme(
      triggerRef.current?.closest<HTMLElement>('[data-theme]')?.dataset.theme
        ?? document.documentElement.dataset.theme,
    );
    setOpen(true);
  }, [open, calcMenuPosition, closeMenu]);

  useLayoutEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const pos = calcMenuPosition();
      if (pos) setMenuPos(pos);
      setMenuTheme(
        triggerRef.current?.closest<HTMLElement>('[data-theme]')?.dataset.theme
          ?? document.documentElement.dataset.theme,
      );
    };
    updatePosition();
    const observer = new ResizeObserver(updatePosition);
    if (triggerRef.current) observer.observe(triggerRef.current);
    const onScroll = (event: Event) => {
      if (!menuRef.current?.contains(event.target as Node)) updatePosition();
    };
    window.addEventListener('resize', updatePosition);
    document.addEventListener('scroll', onScroll, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updatePosition);
      document.removeEventListener('scroll', onScroll, true);
    };
  }, [open, calcMenuPosition]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        closeMenu();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeMenu();
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', handleOutside, true);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', handleOutside, true);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, closeMenu]);

  const handleMenuKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'),
    );
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    let nextIndex: number;
    if (event.key === 'ArrowDown') nextIndex = (index + 1) % items.length;
    else if (event.key === 'ArrowUp') nextIndex = (index - 1 + items.length) % items.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = items.length - 1;
    else return;
    event.preventDefault();
    items[nextIndex]?.focus();
  }, []);

  const createdDateText = useMemo(() => {
    if (!task.createdAt) return null;
    const date = new Date(task.createdAt);
    if (Number.isNaN(date.getTime())) return null;
    const hour = String(date.getHours()).padStart(2, '0');
    const minute = String(date.getMinutes()).padStart(2, '0');
    const dateStr = date.toLocaleDateString(currentLocale(), {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    return tr("tasks:taskModal.addedAt", {
      value0: dateStr,
      value1: `${hour}:${minute}`,
    });
  }, [task.createdAt]);

  const handleCopyLinkClick = async () => {
    try {
      await onCopyLink();
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } finally {
      closeMenu();
    }
  };

  const handleDuplicateClick = async () => {
    closeMenu();
    await onDuplicate();
  };

  const handleViewActivityClick = () => {
    closeMenu();
    onViewActivity();
  };

  const handleDeleteClick = async () => {
    closeMenu();
    await onDelete();
  };

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleMenu}
        className={`inline-flex h-7 px-1.5 items-center justify-center rounded-md transition-colors ${
          open ? 'bg-hover text-main' : 'text-sub hover:bg-hover hover:text-main'
        }`}
        title={tr("tasks:taskModal.moreActions")}
        aria-label={tr("tasks:taskModal.moreActions")}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>

      {open && menuPos && typeof document !== 'undefined' && createPortal(
        <div data-glass-surface="popover"
          ref={menuRef}
          role="menu"
          aria-label={tr("tasks:taskModal.moreActions")}
          data-theme={menuTheme}
          style={{
            position: 'fixed',
            ...(menuPos.bottom !== undefined
              ? { bottom: `${menuPos.bottom}px`, top: 'auto' }
              : { top: `${menuPos.top}px`, bottom: 'auto' }),
            right: `${menuPos.right}px`,
            maxHeight: `${menuPos.maxHeight}px`,
            maxWidth: 'min(320px, calc(100vw - 16px))',
            zIndex: 99999,
            transition: 'none',
          }}
          onKeyDown={handleMenuKeyDown}
          className={`min-w-56 w-max overflow-y-auto rounded-xl border border-edge bg-surface/95 backdrop-blur-md p-1.5 shadow-popover select-none ${
            menuPos.placement === 'top' ? 'origin-bottom-right' : 'origin-top-right'
          }`}
        >
          {createdDateText && (
            <div className="px-3 py-2 text-[11px] text-quiet border-b border-edge/60 mb-1 select-text whitespace-nowrap">
              {createdDateText}
            </div>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={handleCopyLinkClick}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-main bg-transparent hover:bg-hover focus:bg-hover focus:outline-none transition-colors"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-success" />
            ) : (
              <Link2 className="h-3.5 w-3.5 text-sub" />
            )}
            <span>{copied ? tr("tasks:taskModal.taskLinkCopied") : tr("tasks:taskModal.copyTaskLink")}</span>
          </button>

          {canEdit && (
            <button
              type="button"
              role="menuitem"
              onClick={handleDuplicateClick}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-main bg-transparent hover:bg-hover focus:bg-hover focus:outline-none transition-colors"
            >
              <Copy className="h-3.5 w-3.5 text-sub" />
              <span>{tr("tasks:taskModal.duplicateTask")}</span>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={handleViewActivityClick}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-main bg-transparent hover:bg-hover focus:bg-hover focus:outline-none transition-colors"
          >
            <History className="h-3.5 w-3.5 text-sub" />
            <span>{tr("tasks:taskModal.viewTaskActivity")}</span>
          </button>

          {canEdit && (
            <>
              <div className="my-1 border-t border-edge" />
              <button
                type="button"
                role="menuitem"
                onClick={handleDeleteClick}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-danger bg-transparent hover:bg-rose-500/10 focus:bg-rose-500/10 focus:outline-none transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5 text-danger" />
                <span className="font-semibold">{tr("tasks:taskModal.deleteTask")}</span>
              </button>
            </>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
};
