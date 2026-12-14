/**
 * WikiEditorContextMenu — Portal right-click menu for Wiki tables, images, and attachments.
 *
 * CALLING SPEC:
 *   <WikiEditorContextMenu
 *     target={WikiContextTarget | null}
 *     onClose={() => void}
 *     onTableAction={(action, table, cell) => void}
 *     onDownloadAsset={(url, name?) => void}
 *     onCopyImage={(url) => void}
 *     onPreviewImage={(url, name?) => void}
 *   />
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpToLine,
  Copy,
  Download,
  Maximize2,
  Trash2,
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { tr } from '../../i18n';

export type WikiTableAction =
  | 'row-above'
  | 'row-below'
  | 'col-left'
  | 'col-right'
  | 'delete-row'
  | 'delete-col'
  | 'delete-table'
  | 'align-left'
  | 'align-center'
  | 'align-right';

export type WikiContextTarget =
  | {
      kind: 'table';
      x: number;
      y: number;
      table: HTMLTableElement;
      cell: HTMLTableCellElement;
    }
  | {
      kind: 'image';
      x: number;
      y: number;
      src: string;
      assetPath?: string;
      name: string;
    }
  | {
      kind: 'attachment';
      x: number;
      y: number;
      assetPath: string;
      name: string;
    };

export interface WikiEditorContextMenuProps {
  target: WikiContextTarget | null;
  onClose: () => void;
  onTableAction?: (action: WikiTableAction, table: HTMLTableElement, cell: HTMLTableCellElement) => void;
  onDownloadAsset: (urlOrPath: string, name?: string) => void;
  onCopyImage?: (urlOrPath: string) => void;
  onPreviewImage?: (urlOrPath: string, name?: string) => void;
}

export const WikiEditorContextMenu: React.FC<WikiEditorContextMenuProps> = ({
  target,
  onClose,
  onTableAction,
  onDownloadAsset,
  onCopyImage,
  onPreviewImage,
}) => {
  const { currentTheme } = useTheme();
  const menuRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(() =>
    target ? { top: Math.max(8, Math.min(target.y, window.innerHeight - 280)), left: Math.max(8, Math.min(target.x, window.innerWidth - 220)) } : null,
  );

  useLayoutEffect(() => {
    if (!target) {
      setCoords(null);
      return;
    }
    const width = menuRef.current?.offsetWidth || 208;
    const height = menuRef.current?.offsetHeight || (target.kind === 'table' ? 320 : 120);
    setCoords({
      top: Math.max(8, Math.min(target.y, window.innerHeight - height - 8)),
      left: Math.max(8, Math.min(target.x, window.innerWidth - width - 8)),
    });
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose();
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
  }, [target, onClose]);

  if (!target || !coords) return null;

  const itemBtn =
    'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-main hover:bg-hover transition-colors cursor-pointer';
  const dangerBtn =
    'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-danger hover:bg-danger/10 transition-colors cursor-pointer';

  return createPortal(
    <div data-glass-surface="popover"
      ref={menuRef}
      role="menu"
      data-theme={currentTheme.id}
      style={{
        position: 'fixed',
        top: `${coords.top}px`,
        left: `${coords.left}px`,
        zIndex: 99999,
        transition: 'none',
      }}
      onContextMenu={(e) => e.preventDefault()}
      onMouseDown={(e) => e.stopPropagation()}
      className="origin-top-left min-w-[196px] max-w-[240px] rounded-xl border border-edge bg-surface p-1.5 text-main shadow-popover select-none"
    >
      {target.kind === 'table' && onTableAction && (
        <div className="space-y-0.5">
          <button type="button" role="menuitem" className={itemBtn} onClick={() => { onTableAction('row-above', target.table, target.cell); onClose(); }}>
            <ArrowUpToLine className="h-3.5 w-3.5 text-sub" />
            <span>{tr('wiki:tableMenu.insertRowAbove')}</span>
          </button>
          <button type="button" role="menuitem" className={itemBtn} onClick={() => { onTableAction('row-below', target.table, target.cell); onClose(); }}>
            <ArrowDownToLine className="h-3.5 w-3.5 text-sub" />
            <span>{tr('wiki:tableMenu.insertRowBelow')}</span>
          </button>
          <button type="button" role="menuitem" className={itemBtn} onClick={() => { onTableAction('col-left', target.table, target.cell); onClose(); }}>
            <ArrowLeftToLine className="h-3.5 w-3.5 text-sub" />
            <span>{tr('wiki:tableMenu.insertColLeft')}</span>
          </button>
          <button type="button" role="menuitem" className={itemBtn} onClick={() => { onTableAction('col-right', target.table, target.cell); onClose(); }}>
            <ArrowRightToLine className="h-3.5 w-3.5 text-sub" />
            <span>{tr('wiki:tableMenu.insertColRight')}</span>
          </button>

          <div className="my-1 border-t border-edge/60" />

          <div className="flex items-center gap-1 px-1.5 py-0.5">
            <span className="text-[11px] text-quiet flex-1">{tr('wiki:tableMenu.align')}</span>
            <button type="button" title={tr('wiki:tableMenu.alignLeft')} aria-label={tr('wiki:tableMenu.alignLeft')}
              onClick={() => { onTableAction('align-left', target.table, target.cell); onClose(); }}
              className="rounded p-1 text-sub hover:bg-hover hover:text-main cursor-pointer">
              <AlignLeft className="h-3.5 w-3.5" />
            </button>
            <button type="button" title={tr('wiki:tableMenu.alignCenter')} aria-label={tr('wiki:tableMenu.alignCenter')}
              onClick={() => { onTableAction('align-center', target.table, target.cell); onClose(); }}
              className="rounded p-1 text-sub hover:bg-hover hover:text-main cursor-pointer">
              <AlignCenter className="h-3.5 w-3.5" />
            </button>
            <button type="button" title={tr('wiki:tableMenu.alignRight')} aria-label={tr('wiki:tableMenu.alignRight')}
              onClick={() => { onTableAction('align-right', target.table, target.cell); onClose(); }}
              className="rounded p-1 text-sub hover:bg-hover hover:text-main cursor-pointer">
              <AlignRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="my-1 border-t border-edge/60" />

          <button type="button" role="menuitem" className={dangerBtn} onClick={() => { onTableAction('delete-row', target.table, target.cell); onClose(); }}>
            <Trash2 className="h-3.5 w-3.5" />
            <span>{tr('wiki:tableMenu.deleteRow')}</span>
          </button>
          <button type="button" role="menuitem" className={dangerBtn} onClick={() => { onTableAction('delete-col', target.table, target.cell); onClose(); }}>
            <Trash2 className="h-3.5 w-3.5" />
            <span>{tr('wiki:tableMenu.deleteCol')}</span>
          </button>
          <button type="button" role="menuitem" className={dangerBtn} onClick={() => { onTableAction('delete-table', target.table, target.cell); onClose(); }}>
            <Trash2 className="h-3.5 w-3.5" />
            <span>{tr('wiki:tableMenu.deleteTable')}</span>
          </button>
        </div>
      )}

      {target.kind === 'image' && (
        <div className="space-y-0.5">
          {onPreviewImage && (
            <button type="button" role="menuitem" className={itemBtn} onClick={() => { onPreviewImage(target.src, target.name); onClose(); }}>
              <Maximize2 className="h-3.5 w-3.5 text-sub" />
              <span>{tr('wiki:assetMenu.previewImage')}</span>
            </button>
          )}
          <button type="button" role="menuitem" className={itemBtn} onClick={() => { onDownloadAsset(target.assetPath || target.src, target.name); onClose(); }}>
            <Download className="h-3.5 w-3.5 text-sub" />
            <span>{tr('wiki:assetMenu.downloadImage')}</span>
          </button>
          {onCopyImage && (
            <button type="button" role="menuitem" className={itemBtn} onClick={() => { onCopyImage(target.assetPath || target.src); onClose(); }}>
              <Copy className="h-3.5 w-3.5 text-sub" />
              <span>{tr('wiki:assetMenu.copyImage')}</span>
            </button>
          )}
        </div>
      )}

      {target.kind === 'attachment' && (
        <div className="space-y-0.5">
          <button type="button" role="menuitem" className={itemBtn} onClick={() => { onDownloadAsset(target.assetPath, target.name); onClose(); }}>
            <Download className="h-3.5 w-3.5 text-sub" />
            <span>{tr('wiki:assetMenu.downloadAttachment')}</span>
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
};
