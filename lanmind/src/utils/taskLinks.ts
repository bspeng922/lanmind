import { getWorkspaceContext } from "./workspaceContext";
import { tr } from "../i18n";
import { isTauri } from '@tauri-apps/api/core';
import { Task } from '../types';

export function parseTaskReference(link: string): { id: string; workspaceId: string | null } | null {
  try {
    const url = new URL(link, 'https://lanmind.local/');
    const workspaceId = url.searchParams.get('workspace');
    if (url.protocol === 'lanmind:' && url.hostname === 'task' && /^\/[^/]+\/?$/.test(url.pathname)) {
      return { id: decodeURIComponent(url.pathname.replace(/^\/|\/$/g, '')), workspaceId };
    }
    if (/^https?:$/.test(url.protocol) && /^#task\/[^/]+$/.test(url.hash)) return { id: decodeURIComponent(url.hash.slice(6)), workspaceId };
  } catch { /* Invalid or incomplete links are ordinary text. */ }
  return null;
}

export function taskIdFromLink(link: string): string | null {
  const reference = parseTaskReference(link);
  return reference && (!reference.workspaceId || reference.workspaceId === getWorkspaceContext()?.workspaceId) ? reference.id : null;
}

export function taskReferenceUrl(task: Pick<Task, 'id'>) {
  const scope=getWorkspaceContext();
  const query=scope ? `?workspace=${encodeURIComponent(scope.workspaceId)}` : '';
  return isTauri() ? `lanmind://task/${encodeURIComponent(task.id)}${query}`
    : `${window.location.origin}${window.location.pathname}${query || window.location.search}#task/${encodeURIComponent(task.id)}`;
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));

export function taskReferenceMarkdown(task: Pick<Task, 'title'>, url: string) {
  return tr("common:taskLinks.task", { value0: task.title.replace(/\\/g, '\\\\').replace(/([\[\]])/g, '\\$1').replace(/[\r\n]/g, ' '), value1: url });
}

export function taskReferenceHtml(task: Pick<Task, 'title'>, url: string) {
  return tr("common:taskLinks.aDataLanmindTaskTrueHrefStyle", { value0: escapeHtml(url), value1: escapeHtml(task.title) });
}

export async function copyTaskReference(task: Pick<Task, 'id' | 'title'>) {
  const url = taskReferenceUrl(task);
  const plain = taskReferenceMarkdown(task, url);
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([plain], { type: 'text/plain' }),
        'text/html': new Blob([taskReferenceHtml(task, url)], { type: 'text/html' }),
      })]);
      return;
    } catch { /* Some clipboard hosts support only plain text. */ }
  }
  if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(plain); return; }
  let copied = false;
  const copy = (event: ClipboardEvent) => {
    event.preventDefault();
    event.clipboardData?.setData('text/plain', plain);
    event.clipboardData?.setData('text/html', taskReferenceHtml(task, url));
    copied = Boolean(event.clipboardData);
  };
  document.addEventListener('copy', copy);
  try { document.execCommand('copy'); } finally { document.removeEventListener('copy', copy); }
  if (!copied) throw new Error(tr("common:taskLinks.clipboardUnavailable"));
}

export function taskReferenceFromPaste(data: DataTransfer): string | null {
  const html = data.getData('text/html');
  if (!html) return null;
  const document = new DOMParser().parseFromString(html, 'text/html');
  const anchor = document.querySelector<HTMLAnchorElement>('a[data-lanmind-task]');
  const url = anchor?.getAttribute('href');
  if (!anchor || !url || !taskIdFromLink(url)) return null;
  return taskReferenceMarkdown({ title: (anchor.textContent || '').replace(/^\s*任务\s*/, '').trim() }, url);
}
