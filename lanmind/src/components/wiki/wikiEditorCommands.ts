/**
 * wikiEditorCommands — Pure formatting, heading, image clipboard, and selection helpers for WikiMarkdownEditor.
 *
 * CALLING SPEC:
 *   applyInlineWrap(editor, prefix, suffix) -> boolean
 *   applyHeadingPrefix(editor, prefix) -> boolean
 *   detectActiveHeadingTag(editor) -> string | null
 *   copyWikiImageToClipboard(urlOrPath) -> Promise<boolean>
 *   placeCaretInElement(element, collapseToStart?) -> void
 */

import type Vditor from 'vditor';
import { getWikiAssetBlob } from './wikiAssetStore';
import { isWikiAssetUrl, normalizeWikiAssetPath } from './wikiAssetHelper';

export function placeCaretInElement(target: HTMLElement, collapseToStart = true): void {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(target);
  range.collapse(collapseToStart);
  selection.removeAllRanges();
  selection.addRange(range);
}

export function applyInlineWrap(editor: Vditor, prefix: string, suffix: string): boolean {
  const mode = editor.getCurrentMode();
  if (mode === 'sv') {
    const textarea = editor.vditor.sv?.element;
    if (!textarea) return false;
    textarea.focus();
    const start = textarea.selectionStart ?? 0;
    const end = textarea.selectionEnd ?? start;
    const selected = textarea.value.slice(start, end);
    const wrapped =
      selected.startsWith(prefix) && selected.endsWith(suffix) && selected.length >= prefix.length + suffix.length
        ? selected.slice(prefix.length, selected.length - suffix.length)
        : `${prefix}${selected}${suffix}`;
    textarea.setRangeText(wrapped, start, end, 'select');
    if (!selected) {
      const innerPos = start + prefix.length;
      textarea.setSelectionRange(innerPos, innerPos);
    }
    return true;
  }

  const irEl = editor.vditor.ir?.element;
  if (!irEl) return false;
  if (document.activeElement !== irEl) irEl.focus();

  const selection = window.getSelection();
  let range = selection?.rangeCount ? selection.getRangeAt(0) : editor.vditor.ir?.range;
  if (!range || !irEl.contains(range.startContainer)) {
    range = document.createRange();
    range.selectNodeContents(irEl);
    range.collapse(false);
  }
  selection?.removeAllRanges();
  selection?.addRange(range);

  const selected = range.toString();
  if (selected) {
    if (selected.startsWith(prefix) && selected.endsWith(suffix) && selected.length >= prefix.length + suffix.length) {
      editor.insertMD(selected.slice(prefix.length, selected.length - suffix.length));
    } else {
      editor.insertMD(`${prefix}${selected}${suffix}`);
    }
    return true;
  }

  // Empty selection: insert prefix+suffix with caret placed right between them.
  const escapedOpen = prefix.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const escapedClose = suffix.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const openNode = document.createElement('span');
  if (prefix.startsWith('<')) {
    openNode.setAttribute('data-type', 'html-inline');
    openNode.className = 'vditor-ir__node';
    openNode.innerHTML = `<code class="vditor-ir__marker">${escapedOpen}</code>`;
  } else {
    openNode.textContent = prefix;
  }
  const textSlot = document.createTextNode('\u200b');
  const closeNode = document.createElement('span');
  if (suffix.startsWith('<')) {
    closeNode.setAttribute('data-type', 'html-inline');
    closeNode.className = 'vditor-ir__node';
    closeNode.innerHTML = `<code class="vditor-ir__marker">${escapedClose}</code>`;
  } else {
    closeNode.textContent = suffix;
  }

  range.deleteContents();
  range.insertNode(closeNode);
  range.insertNode(textSlot);
  range.insertNode(openNode);

  const innerRange = document.createRange();
  innerRange.setStart(textSlot, 1);
  innerRange.collapse(true);
  selection?.removeAllRanges();
  selection?.addRange(innerRange);
  return true;
}

export function detectActiveHeadingTag(editor: Vditor | null): string | null {
  if (!editor) return null;
  if (editor.getCurrentMode() === 'sv') {
    const textarea = editor.vditor.sv?.element;
    if (!textarea) return 'P';
    const pos = textarea.selectionStart ?? 0;
    const lineStart = textarea.value.lastIndexOf('\n', pos - 1) + 1;
    const match = textarea.value.slice(lineStart).match(/^(#{1,6})\s+/);
    return match ? `H${match[1].length}` : 'P';
  }
  const selection = window.getSelection();
  const node = selection?.rangeCount ? selection.getRangeAt(0).startContainer : editor.vditor.ir?.range?.startContainer;
  const el = node instanceof Element ? node : node?.parentElement;
  const heading = el?.closest('h1, h2, h3, h4, h5, h6');
  return heading ? heading.tagName.toUpperCase() : 'P';
}

export function applyHeadingPrefix(editor: Vditor, prefix: string): boolean {
  const mode = editor.getCurrentMode();
  if (mode === 'sv') {
    const textarea = editor.vditor.sv?.element;
    if (!textarea) return false;
    textarea.focus();
    const start = textarea.selectionStart ?? 0;
    const lineStart = textarea.value.lastIndexOf('\n', start - 1) + 1;
    const rawEnd = textarea.value.indexOf('\n', start);
    const lineEnd = rawEnd === -1 ? textarea.value.length : rawEnd;
    const line = textarea.value.slice(lineStart, lineEnd);
    const stripped = line.replace(/^#{1,6}\s+/, '');
    const replacement = `${prefix}${stripped}`;
    textarea.setRangeText(replacement, lineStart, lineEnd, 'end');
    return true;
  }

  const irEl = editor.vditor.ir?.element;
  if (!irEl) return false;
  if (document.activeElement !== irEl) irEl.focus();

  const selection = window.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : editor.vditor.ir?.range;
  const anchorEl = range ? (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement) : null;
  const block = anchorEl?.closest<HTMLElement>('h1, h2, h3, h4, h5, h6, p[data-block], div[data-block]');

  if (block && irEl.contains(block)) {
    const clone = block.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('.vditor-ir__marker--heading').forEach((marker) => marker.remove());
    const innerMd = editor.vditor.lute.VditorIRDOM2Md(clone.innerHTML).replace(/^#{1,6}\s+/, '').trimEnd();
    const spunHtml = editor.vditor.lute.SpinVditorIRDOM(`${prefix}${innerMd || '\n'}`);
    const temp = document.createElement('div');
    temp.innerHTML = spunHtml;
    const nextBlock = temp.firstElementChild as HTMLElement | null;
    if (nextBlock) {
      block.replaceWith(nextBlock);
      placeCaretInElement(nextBlock, false);
      return true;
    }
  }

  if (prefix) {
    editor.insertMD(prefix);
    return true;
  }
  return false;
}

export async function copyWikiImageToClipboard(urlOrPath: string): Promise<boolean> {
  try {
    let blob: Blob | null = null;
    if (isWikiAssetUrl(urlOrPath)) {
      blob = await getWikiAssetBlob(normalizeWikiAssetPath(urlOrPath));
    } else {
      const resp = await fetch(urlOrPath);
      if (resp.ok) blob = await resp.blob();
    }
    if (!blob || typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return false;
    const pngBlob = blob.type === 'image/png' ? blob : blob;
    await navigator.clipboard.write([new ClipboardItem({ [pngBlob.type || 'image/png']: pngBlob })]);
    return true;
  } catch {
    return false;
  }
}
