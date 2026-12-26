import MarkdownIt from 'markdown-it';
import ins from 'markdown-it-ins';
import mark from 'markdown-it-mark';
import sub from 'markdown-it-sub';
import sup from 'markdown-it-sup';
import type { IPureNode } from 'markmap-common';
import { sanitizeRichHtml } from './sanitize';

const markdown = new MarkdownIt({ html: true, breaks: true }).use(ins).use(mark).use(sub).use(sup);

/** Read the outline from an inert template. Only sanitized labels reach Markmap. */
export function markmapTree(source: string): IPureNode {
  if (source.length > 100_000) throw new Error('Mind map source is too large');
  const template = document.createElement('template');
  template.innerHTML = markdown.render(source);
  const root: IPureNode = { content: '', children: [] };
  const headings = [{ level: 0, node: root }];
  let count = 0;

  function append(parent: IPureNode, html: string): IPureNode {
    if (++count > 1000) throw new Error('Too many mind map nodes');
    const label = document.createElement('template');
    label.innerHTML = sanitizeRichHtml(html);
    label.content.querySelectorAll('img,svg,math').forEach(el => el.replaceWith(document.createTextNode(el.getAttribute('alt') || '')));
    const node: IPureNode = { content: label.innerHTML.trim(), children: [] };
    const fold = html.match(/<!--\s*markmap:\s*(foldAll|fold)\s*-->/)?.[1];
    if (fold) node.payload = { fold: fold === 'foldAll' ? 2 : 1 };
    parent.children.push(node);
    return node;
  }

  function list(element: Element, parent: IPureNode, depth: number) {
    if (depth > 40) throw new Error('Mind map list is too deep');
    let index = element instanceof HTMLOListElement ? element.start : 0;
    for (const item of Array.from(element.children)) {
      if (item.localName !== 'li') continue;
      const nested = Array.from(item.children).filter(child => child.matches('ul,ol'));
      nested.forEach(child => child.remove());
      const prefix = element.localName === 'ol' ? `${index++}. ` : '';
      const node = append(parent, prefix + item.innerHTML.trim());
      for (const child of nested) list(child, node, depth + 1);
    }
  }

  function blocks(container: ParentNode, depth: number) {
    if (depth > 40) throw new Error('Mind map blocks are too deep');
    for (const element of Array.from(container.children)) {
      const tag = element.localName;
      if (/^h[1-6]$/.test(tag)) {
        const level = Number(tag[1]);
        while (headings[headings.length - 1].level >= level) headings.pop();
        const node = append(headings[headings.length - 1].node, element.innerHTML);
        headings.push({ level, node });
        continue;
      }
      const parent = headings[headings.length - 1].node;
      if (tag === 'ul' || tag === 'ol') list(element, parent, 1);
      else if (tag === 'pre' || tag === 'table') append(parent, element.outerHTML);
      else if (tag === 'div') blocks(element, depth + 1);
      else if (tag === 'p' && element.firstElementChild?.matches('img:only-child')) append(parent, element.innerHTML);
    }
  }

  blocks(template.content, 0);
  if (!root.children.length) throw new Error('No mind map headings or list items');
  return root.children.length === 1 ? root.children[0] : root;
}
