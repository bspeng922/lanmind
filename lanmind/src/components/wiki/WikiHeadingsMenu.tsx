/**
 * WikiHeadingsMenu — Portaled heading level dropdown replacing Vditor's clipped inline headings hint.
 *
 * CALLING SPEC:
 *   <WikiHeadingsMenu
 *     isOpen={boolean}
 *     menuPos={{ top: number; left: number } | null}
 *     activeTag={string | null}
 *     onSelect={(tagPrefix: string) => void}
 *     onClose={() => void}
 *   />
 */

import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Check, Pilcrow } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { tr } from '../../i18n';

export interface WikiHeadingsMenuProps {
  isOpen: boolean;
  menuPos: { top: number; left: number } | null;
  activeTag: string | null;
  onSelect: (markdownPrefix: string) => void;
  onClose: () => void;
}

const HEADING_ITEMS = [
  { tag: 'P', prefix: '', labelKey: 'wiki:headings.paragraph', fallback: '正文', fontClass: 'text-xs font-normal' },
  { tag: 'H1', prefix: '# ', labelKey: 'wiki:headings.h1', fallback: '一级标题', fontClass: 'text-base font-bold' },
  { tag: 'H2', prefix: '## ', labelKey: 'wiki:headings.h2', fallback: '二级标题', fontClass: 'text-sm font-bold' },
  { tag: 'H3', prefix: '### ', labelKey: 'wiki:headings.h3', fallback: '三级标题', fontClass: 'text-[13px] font-semibold' },
  { tag: 'H4', prefix: '#### ', labelKey: 'wiki:headings.h4', fallback: '四级标题', fontClass: 'text-xs font-semibold' },
  { tag: 'H5', prefix: '##### ', labelKey: 'wiki:headings.h5', fallback: '五级标题', fontClass: 'text-xs font-medium' },
  { tag: 'H6', prefix: '###### ', labelKey: 'wiki:headings.h6', fallback: '六级标题', fontClass: 'text-[11px] font-medium text-sub' },
] as const;

export const WikiHeadingsMenu: React.FC<WikiHeadingsMenuProps> = ({
  isOpen,
  menuPos,
  activeTag,
  onSelect,
  onClose,
}) => {
  const { currentTheme } = useTheme();
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-type="headings"]')) return;
      if (menuRef.current && !menuRef.current.contains(target)) onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    const onViewportChange = () => onClose();
    document.addEventListener('mousedown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [isOpen, onClose]);

  if (!isOpen || !menuPos) return null;

  return createPortal(
    <div data-glass-surface="popover"
      ref={menuRef}
      role="menu"
      data-theme={currentTheme.id}
      aria-label={tr('wiki:headings.menuLabel') || '标题级别'}
      style={{
        position: 'fixed',
        top: `${menuPos.top}px`,
        left: `${menuPos.left}px`,
        zIndex: 99999,
        transition: 'none',
      }}
      onMouseDown={(e) => e.preventDefault()}
      className="origin-top-left w-52 rounded-xl border border-edge bg-surface p-1.5 text-main shadow-popover select-none"
    >
      <div className="space-y-0.5">
        {HEADING_ITEMS.map((item) => {
          const active = (activeTag || 'P') === item.tag;
          return (
            <button
              key={item.tag}
              type="button"
              role="menuitem"
              onClick={() => {
                onSelect(item.prefix);
                onClose();
              }}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                active ? 'bg-accent/12 text-accent' : 'text-main hover:bg-hover'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className="w-5 shrink-0 font-mono text-[10px] text-quiet">
                  {item.tag === 'P' ? <Pilcrow className="h-3 w-3 inline" /> : item.tag}
                </span>
                <span className={`truncate ${item.fontClass}`}>
                  {tr(item.labelKey) || item.fallback}
                </span>
              </span>
              {active && <Check className="h-3.5 w-3.5 shrink-0 text-accent" />}
            </button>
          );
        })}
      </div>
    </div>,
    document.body,
  );
};
