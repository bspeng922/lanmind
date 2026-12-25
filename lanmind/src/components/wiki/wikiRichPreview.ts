import type Vditor from 'vditor';
import { createRichContentSession } from '../richContent/diagramRuntime';
import { renderMath } from '../richContent/richMarkdown';
import { sanitizeRichHtml } from '../richContent/sanitize';
import { renderWikiMarkdown } from './wikiMarkdown';
import { tr } from '../../i18n';
import 'katex/dist/katex.min.css';
import '../richContent/rich-content.css';

/** Preview DOM is never part of Markdown, clipboard serialization or Lute's input. */
export function stripWikiRichPreviews(html: string): string {
  if (!html.includes('wiki-rich-') && !html.includes('wiki-underline-fallback')) return html;
  const template = document.createElement('template'); template.innerHTML = html;
  template.content.querySelectorAll('.wiki-rich-preview').forEach(node => node.remove());
  template.content.querySelectorAll('.wiki-rich-source').forEach(node => node.replaceWith(...Array.from(node.childNodes)));
  template.content.querySelectorAll('.wiki-underline-fallback').forEach(node => node.replaceWith(...Array.from(node.childNodes)));
  return template.innerHTML;
}

/** Pinned Vditor adapter: native remote/math renderers remain disabled. */
export function installWikiRichPreview(editor: Vditor): () => void {
  const root = editor.vditor.ir?.element;
  if (!root) return () => {};
  root.classList.add('rich-content', 'markdown-body');
  const lute = editor.vditor.lute;
  const serialize = lute.VditorIRDOM2Md.bind(lute);
  const spin = lute.SpinVditorIRDOM.bind(lute);
  lute.VditorIRDOM2Md = html => serialize(stripWikiRichPreviews(html));
  lute.SpinVditorIRDOM = html => spin(stripWikiRichPreviews(html));
  const session = createRichContentSession(root);
  const signatures = new WeakMap<Element, string>();
  const highlights = typeof CSS !== 'undefined' && typeof Highlight !== 'undefined' &&
    CSS.supports('selector(::highlight(wiki-underline))') ? CSS.highlights : undefined;
  let frame = 0; let disposed = false;
  const unwrap = (block: HTMLElement) => {
    block.querySelectorAll(':scope > .wiki-rich-preview').forEach(node => node.remove());
    block.querySelectorAll(':scope > .wiki-rich-source').forEach(node => node.replaceWith(...Array.from(node.childNodes)));
    block.removeAttribute('data-wiki-rich-block');
    signatures.delete(block);
  };
  const updateUnderlineHighlights = () => {
    const pairs: [HTMLElement, HTMLElement][] = [];
    const stacks = new Map<Element, HTMLElement[]>();
    for (const marker of root.querySelectorAll<HTMLElement>('[data-type="html-inline"]')) {
      const parent = marker.parentElement;
      if (!parent || marker.closest('.wiki-rich-preview, .wiki-rich-source')) continue;
      const tag = marker.textContent?.replace(/\u200b/g, '').trim().toLowerCase() || '';
      if (tag === '<u>') {
        const stack = stacks.get(parent) || [];
        stack.push(marker);
        stacks.set(parent, stack);
      } else if (tag === '</u>') {
        const opening = stacks.get(parent)?.pop();
        if (opening) pairs.push([opening, marker]);
      }
    }
    if (highlights) {
      const ranges = pairs.map(([opening, closing]) => {
        const range = document.createRange();
        range.setStartAfter(opening);
        range.setEndBefore(closing);
        return range;
      });
      if (ranges.length) highlights.set('wiki-underline', new Highlight(...ranges));
      else highlights.delete('wiki-underline');
      return;
    }

    const kept = new Set<Node>();
    for (const [opening, closing] of pairs) {
      const wrapper = opening.nextSibling;
      if (wrapper instanceof HTMLElement && wrapper.classList.contains('wiki-underline-fallback') &&
          wrapper.nextSibling === closing) kept.add(wrapper);
    }
    const stale = Array.from(root.querySelectorAll<HTMLElement>('.wiki-underline-fallback')).filter(node => !kept.has(node));
    const missing = pairs.filter(([opening, closing]) => opening.nextSibling !== closing && !kept.has(opening.nextSibling!));
    if (!stale.length && !missing.length) return;

    // Moving text nodes keeps their identity. Restore text offsets if the browser moves
    // the selection to a parent while a node is being wrapped or unwrapped.
    const selection = document.activeElement === root ? window.getSelection() : null;
    const anchor = selection?.anchorNode;
    const focus = selection?.focusNode;
    const anchorOffset = selection?.anchorOffset ?? 0;
    const focusOffset = selection?.focusOffset ?? 0;
    stale.forEach(node => node.replaceWith(...Array.from(node.childNodes)));
    for (const [opening, closing] of missing) {
      const wrapper = document.createElement('span');
      wrapper.className = 'wiki-underline-fallback';
      while (opening.nextSibling && opening.nextSibling !== closing) wrapper.append(opening.nextSibling);
      opening.after(wrapper);
    }
    if (anchor instanceof Text && focus instanceof Text && root.contains(anchor) && root.contains(focus)) {
      selection?.setBaseAndExtent(anchor, anchorOffset, focus, focusOffset);
    }
  };

  const refresh = () => {
    frame = 0; if (disposed || editor.getCurrentMode() !== 'ir') return;
    updateUnderlineHighlights();
    const selection = document.activeElement === root ? window.getSelection() : null;
    const anchor = selection?.anchorNode;
    root.querySelectorAll<HTMLElement>('[data-type="code-block"], [data-type="math-block"].vditor-ir__node, p[data-block], li[data-marker]').forEach(block => {
      if (block.closest('.wiki-rich-preview, .wiki-rich-source') || block.closest('code')) return;
      if (block.tagName === 'LI' && block.querySelector(':scope > p[data-block]')) return;
      const selected = anchor && block.contains(anchor) && !(anchor.parentElement?.closest('.wiki-rich-preview'));
      if (selected) { if (block.querySelector(':scope > .wiki-rich-preview')) unwrap(block); return; }
      let html: string;
      let source: string;
      let language = '';
      if (block.tagName === 'P' || block.tagName === 'LI') {
        if (!/\$|\\/.test(block.textContent || '')) return;
        source = serialize(stripWikiRichPreviews(block.outerHTML));
        if (!/\$|\\[([]/.test(source)) return;
        if (signatures.get(block) === JSON.stringify([language, source]) && block.querySelector(':scope > .wiki-rich-preview')) return;
        html = renderWikiMarkdown(source);
        if (!html.includes('data-math-source=')) return;
      } else {
        const code = block.querySelector(':scope > pre > code, :scope > .wiki-rich-source > pre > code'); if (!code) return;
        language = (block.getAttribute('data-type') === 'math-block' ? 'math' : code.className.replace('language-', '')).trim().toLowerCase();
        source = code.textContent || '';
        let width = 3;
        for (const run of source.match(/`+/g) ?? []) width = Math.max(width, run.length + 1);
        const fence = '`'.repeat(width);
        if (signatures.get(block) === JSON.stringify([language, source]) && block.querySelector(':scope > .wiki-rich-preview')) return;
        html = ['math', 'latex', 'tex'].includes(language) ? `<div class="rich-math-display">${sanitizeRichHtml(renderMath(source, true))}</div>`
          : renderWikiMarkdown(`${fence}${language.replace(/[`\r\n]/g, '')}\n${source}\n${fence}`, true);
      }
      const signature = JSON.stringify([language, source]);
      unwrap(block);
      if (block.tagName === 'P' || block.tagName === 'LI') {
        const original = document.createElement('span'); original.className = 'wiki-rich-source'; original.hidden = true;
        original.append(...Array.from(block.childNodes)); block.append(original);
      } else block.setAttribute('data-wiki-rich-block', 'true');
      const preview = document.createElement(block.tagName === 'P' || block.tagName === 'LI' ? 'span' : 'div');
      preview.className = 'wiki-rich-preview rich-content'; preview.contentEditable = 'false';
      if (block.tagName !== 'P' && block.tagName !== 'LI') { preview.classList.add('vditor-ir__preview'); preview.dataset.render = '1'; }
      preview.addEventListener('click', event => event.stopPropagation());
      if (block.tagName === 'P' || block.tagName === 'LI') {
        const temp = document.createElement('div'); temp.innerHTML = html;
        if (block.tagName === 'LI') {
          const item = temp.querySelector('li') || temp.firstElementChild;
          preview.innerHTML = item ? item.innerHTML : html;
        } else {
          const paragraph = temp.firstElementChild;
          preview.innerHTML = paragraph?.tagName === 'P' ? paragraph.innerHTML : html;
        }
      } else preview.innerHTML = html;
      if (preview.querySelector('.rich-code-block')) {
        // The original code node remains the editor's only editable code node.
        preview.querySelectorAll('pre > code').forEach(code => {
          const span = document.createElement('span'); span.className = code.className; span.innerHTML = code.innerHTML; code.replaceWith(span);
        });
        const copy = document.createElement('button'); copy.type = 'button'; copy.textContent = tr('wiki:wikiEditor.copyCode');
        copy.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); void Promise.resolve().then(() => navigator.clipboard.writeText(source)).catch(() => { copy.textContent = tr('common:richContent.actionFailed'); }); });
        copy.className = 'wiki-live-code-copy';
        preview.querySelector('.rich-code-block')?.append(copy);
      }
      block.append(preview); signatures.set(block, signature);
    });
    void session.update();
  };
  const schedule = () => { if (!frame && !disposed) frame = requestAnimationFrame(refresh); };
  const observer = new MutationObserver(records => {
    if (records.some(record => !(record.target instanceof Element ? record.target : record.target.parentElement)?.closest('.wiki-rich-preview'))) schedule();
  });
  observer.observe(root, { childList: true, characterData: true, subtree: true });
  const reveal = (event: MouseEvent) => {
    const target = event.target as HTMLElement;
    const preview = target.closest<HTMLElement>('.wiki-rich-preview');
    if (!preview || target.closest('button, a, summary') || (event.type === 'click' && preview.querySelector('.rich-diagram, .rich-code-block'))) return;
    const block = preview.parentElement!; unwrap(block);
    const range = document.createRange(); const code = block.querySelector('code'); range.selectNodeContents(code || block); range.collapse(false);
    root.focus(); const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range);
    event.preventDefault(); event.stopPropagation();
  };
  root.addEventListener('click', reveal, true); root.addEventListener('dblclick', reveal, true);
  root.addEventListener('blur', schedule); root.addEventListener('keyup', schedule); root.addEventListener('mouseup', schedule);
  schedule();
  return () => {
    disposed = true; cancelAnimationFrame(frame); observer.disconnect(); session.dispose();
    highlights?.delete('wiki-underline');
    root.removeEventListener('click', reveal, true); root.removeEventListener('dblclick', reveal, true);
    root.removeEventListener('blur', schedule); root.removeEventListener('keyup', schedule); root.removeEventListener('mouseup', schedule);
  };
}
