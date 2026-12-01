/**
 * wikiEditorHelpers — Script loader, Vditor undo-stack bridge, and table/asset context helpers.
 *
 * CALLING SPEC:
 *   loadVditorScript(path, id) -> Promise<void>
 *   installWikiUndoHistory(editor, readValue) -> void
 *   resolveWikiEditorContextTarget(event, readOnly) -> WikiContextTarget | null
 *   executeWikiTableCommand(editor, action, table, cell) -> void
 */

import type Vditor from 'vditor';
import { tr } from '../../i18n';
import { downloadWikiAsset, extractWikiAssetFileName, isWikiAssetUrl } from './wikiAssetHelper';
import { placeCaretInElement } from './wikiEditorCommands';
import { navigateReferenceUrl } from './wikiLinks';
import { wikiReferenceLinkUrl } from './wikiMarkdown';
import type { WikiContextTarget, WikiTableAction } from './WikiEditorContextMenu';
import type { WikiLightboxImage } from './WikiImageLightbox';
import {
  deleteEntireTable,
  deleteTableColumn,
  deleteTableRow,
  insertTableColumn,
  insertTableRow,
  setTableColumnAlign,
} from './wikiTableActions';

const scriptLoads = new Map<string, Promise<void>>();

export function loadVditorScript(path: string, id: string): Promise<void> {
  const pending = scriptLoads.get(id);
  if (pending && document.getElementById(id)) return pending;
  if (document.getElementById(id)) return Promise.resolve();
  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.id = id;
    script.src = `${import.meta.env.BASE_URL}vendor/vditor/dist/js/${path}`;
    script.onload = () => resolve();
    script.onerror = (error) => {
      script.remove();
      scriptLoads.delete(id);
      reject(error);
    };
    document.head.appendChild(script);
  });
  scriptLoads.set(id, promise);
  return promise;
}

/** Vditor also records caret/DOM changes when switching modes. Keep undo steps tied to content. */
export function installWikiUndoHistory(editor: Vditor, readValue: (editor: Vditor) => string): void {
  const undo = editor.vditor.undo;
  if (!undo) return;
  const recorded = new Map([[editor.getCurrentMode(), readValue(editor)]]);
  const add = undo.addToUndoStack.bind(undo);
  undo.addToUndoStack = (state) => {
    const value = readValue(editor);
    if (recorded.get(editor.getCurrentMode()) === value) return;
    add(state);
    recorded.set(editor.getCurrentMode(), value);
  };
  for (const action of ['undo', 'redo'] as const) {
    const perform = undo[action].bind(undo);
    undo[action] = (state) => {
      perform(state);
      recorded.set(editor.getCurrentMode(), readValue(editor));
    };
  }
  const clear = undo.clearStack.bind(undo);
  undo.clearStack = (state) => {
    recorded.clear();
    clear(state);
  };
}

export function resolveWikiEditorContextTarget(
  target: Element | null,
  x: number,
  y: number,
  readOnly: boolean,
): WikiContextTarget | null {
  if (!target) return null;
  const cell = !readOnly ? target.closest<HTMLTableCellElement>('td, th') : null;
  const table = cell?.closest('table');
  if (cell && table && target.closest('.vditor-ir')) {
    return { kind: 'table', x, y, table, cell };
  }
  if (target instanceof HTMLImageElement && target.src && target.closest('.vditor-ir')) {
    const imgNode = target.closest<HTMLElement>('.vditor-ir__node');
    const assetMarker =
      imgNode?.querySelector('.vditor-ir__marker--link')?.textContent?.replace(/\u200b/g, '').trim() || '';
    return {
      kind: 'image',
      x,
      y,
      src: target.src,
      assetPath: isWikiAssetUrl(assetMarker) ? assetMarker : undefined,
      name: target.alt || extractWikiAssetFileName(assetMarker || target.src, 'image.png'),
    };
  }
  const link = target.closest<HTMLElement>('[data-type="a"], a[href]');
  if (link) {
    const marker = link.querySelector(':scope > .vditor-ir__marker--link');
    const url =
      link.dataset.wikiAssetPath ||
      link.getAttribute('href') ||
      marker?.textContent?.replace(/\u200b/g, '').trim() ||
      '';
    if (link.dataset.wikiAsset === 'true' || isWikiAssetUrl(url)) {
      const label = link.querySelector(':scope > .vditor-ir__link')?.textContent || link.textContent || '';
      return {
        kind: 'attachment',
        x,
        y,
        assetPath: url,
        name: link.dataset.wikiAssetName || extractWikiAssetFileName(url, label),
      };
    }
  }
  return null;
}

export function executeWikiTableCommand(
  editor: Vditor,
  action: WikiTableAction,
  table: HTMLTableElement,
  cell: HTMLTableCellElement,
): void {
  let nextFocus: HTMLElement | null = cell;
  if (action === 'row-above') nextFocus = insertTableRow(table, cell, 'above');
  else if (action === 'row-below') nextFocus = insertTableRow(table, cell, 'below');
  else if (action === 'col-left') nextFocus = insertTableColumn(table, cell, 'left');
  else if (action === 'col-right') nextFocus = insertTableColumn(table, cell, 'right');
  else if (action === 'delete-row') nextFocus = deleteTableRow(table, cell);
  else if (action === 'delete-col') nextFocus = deleteTableColumn(table, cell);
  else if (action === 'delete-table') nextFocus = deleteEntireTable(table);
  else if (action === 'align-left') setTableColumnAlign(table, cell, 'left');
  else if (action === 'align-center') setTableColumnAlign(table, cell, 'center');
  else if (action === 'align-right') setTableColumnAlign(table, cell, 'right');

  editor.focus();
  if (nextFocus && nextFocus.isConnected) {
    placeCaretInElement(nextFocus, false);
  }
  editor.vditor.undo?.addToUndoStack(editor.vditor);
}

export function attachWikiLinkHandlers(
  container: HTMLElement,
  options: {
    getValue: () => string;
    onOpenLightbox: (img: WikiLightboxImage) => void;
    onKeyTrigger: () => void;
  },
): () => void {
  const linkSelector = '[data-type="a"], [data-type="link-ref"], a[href]';
  const resolveLink = (target: EventTarget | null) => {
    const link = target instanceof Element ? target.closest<HTMLElement>(linkSelector) : null;
    if (!link) return { url: '', name: '', el: null as HTMLElement | null };
    if (link.tagName === 'A') {
      const assetPath = link.dataset.wikiAssetPath || '';
      const href = link.getAttribute('href') || '';
      return {
        url: assetPath || href,
        name: link.dataset.wikiAssetName || extractWikiAssetFileName(assetPath || href, link.textContent || ''),
        el: link,
      };
    }
    const marker = link.querySelector(':scope > .vditor-ir__marker--link');
    const value = marker?.textContent?.replace(/\u200b/g, '').trim() || '';
    const resolved = link.dataset.type === 'link-ref' ? wikiReferenceLinkUrl(options.getValue(), value) : value;
    const textEl = link.querySelector(':scope > .vditor-ir__link');
    return {
      url: link.dataset.wikiAssetPath || resolved,
      name: link.dataset.wikiAssetName || extractWikiAssetFileName(resolved, textEl?.textContent || ''),
      el: link,
    };
  };

  const handleMouseDown = (e: MouseEvent) => {
    if (e.button !== 0 || (!e.ctrlKey && !e.metaKey)) return;
    const { url } = resolveLink(e.target);
    if (!url) return;
    e.preventDefault();
    e.stopPropagation();
  };

  const handleContainerClick = (e: MouseEvent) => {
    if (e.detail === 2 && e.target instanceof HTMLImageElement && e.target.src) {
      const imgNode = e.target.closest<HTMLElement>('.vditor-ir__node');
      const assetMarker = imgNode?.querySelector('.vditor-ir__marker--link')?.textContent?.replace(/\u200b/g, '').trim() || '';
      options.onOpenLightbox({
        url: e.target.src,
        assetPath: isWikiAssetUrl(assetMarker) ? assetMarker : undefined,
        name: e.target.alt || extractWikiAssetFileName(assetMarker || e.target.src, 'image.png'),
      });
      return;
    }
    if (e.button !== 0 || (!e.ctrlKey && !e.metaKey)) return;
    const { url, name, el } = resolveLink(e.target);
    if (!url) return;
    e.preventDefault();
    e.stopPropagation();
    if (el?.dataset.wikiAsset === 'true' || isWikiAssetUrl(url) || url.startsWith('blob:')) {
      void downloadWikiAsset(url, name);
      return;
    }
    navigateReferenceUrl(url);
  };

  const handleMouseOver = (e: MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const aElement = target.closest<HTMLElement>(linkSelector);
    if (aElement && !aElement.getAttribute('title')) {
      const isAsset = aElement.dataset.wikiAsset === 'true' || isWikiAssetUrl(resolveLink(aElement).url);
      aElement.setAttribute(
        'title',
        isAsset
          ? (tr('wiki:wikiEditor.downloadAttachmentHint') || 'Ctrl + 单击或右键下载附件')
          : (tr('wiki:wikiEditor.followLinkHint') || 'Ctrl + 单击以访问链接'),
      );
    }
  };

  const handleKeyUp = (e: KeyboardEvent) => {
    if (e.key === '[' || e.key === '(') options.onKeyTrigger();
  };

  container.addEventListener('mousedown', handleMouseDown, true);
  container.addEventListener('click', handleContainerClick, true);
  container.addEventListener('mouseover', handleMouseOver);
  container.addEventListener('keyup', handleKeyUp);
  return () => {
    container.removeEventListener('mousedown', handleMouseDown, true);
    container.removeEventListener('click', handleContainerClick, true);
    container.removeEventListener('mouseover', handleMouseOver);
    container.removeEventListener('keyup', handleKeyUp);
  };
}

export function bindWikiToolbarElement(
  toolbar: HTMLElement,
  onToggleHeadings: (btn: HTMLButtonElement) => void,
): void {
  toolbar.addEventListener('mousedown', (event) => {
    if (event.target instanceof Element && event.target.closest('button')) {
      event.preventDefault();
    }
  });
  toolbar.addEventListener('click', (event) => {
    const btn = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button[data-type="headings"]') : null;
    if (!btn || btn.disabled) return;
    event.preventDefault();
    event.stopPropagation();
    btn.parentElement?.querySelector<HTMLElement>('.vditor-hint')?.style.setProperty('display', 'none');
    onToggleHeadings(btn);
  }, true);
}
