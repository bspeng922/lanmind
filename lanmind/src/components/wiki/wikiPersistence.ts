import { ApiService } from '../../services/api';
import { cleanupFeature, sameWorkspace, type WorkspaceContext } from '../../utils/workspaceContext';
import type { WikiDocument, WikiState } from './wikiTypes';

export const WIKI_SAVE_EVENT = 'wiki:save-result';
interface SaveQueue {
  base: Map<string, WikiDocument>;
  tail: Promise<void>;
  pending: number;
  error: string;
}
const queues = new Map<string, SaveQueue>();
export function wikiSaveError(key: string) {
  try { return queues.get(key)?.error || localStorage.getItem(`${key}:save-error`) || ''; }
  catch { return queues.get(key)?.error || ''; }
}
export function readWikiConflictDraft(key: string): WikiState | null {
  try {
    const value = JSON.parse(localStorage.getItem(`${key}:conflict-draft`) ?? 'null') as WikiState | null;
    return Array.isArray(value?.documents) && Array.isArray(value.expandedIds) ? value : null;
  } catch { return null; }
}
export function wikiSaveBlocked(key: string) {
  const q = queues.get(key);
  return !!q?.pending || !!wikiSaveError(key);
}
export function wikiCleanupBlocked(scope: WorkspaceContext, all: boolean, storage: Storage = localStorage) {
  for (const [key, queue] of queues) {
    if ((queue.pending || queue.error) && cleanupFeature(key, scope, all) === 'lanmind_wiki_documents_v2') return true;
  }
  for (let i = 0; i < storage.length; i++) {
    const feature = cleanupFeature(storage.key(i) ?? '', scope, all);
    if (feature && /^lanmind_wiki_documents_v2:(?:save-error|conflict-draft)$/.test(feature)) return true;
  }
  return false;
}
export function rememberWikiBaseline(key: string, documents: WikiDocument[]) {
  if (!wikiSaveBlocked(key)) queues.set(key, newQueue(documents, ''));
}
export function resetWikiQueue(key: string) {
  queues.delete(key);
  try { localStorage.removeItem(`${key}:save-error`); } catch { /* In-memory recovery still works. */ }
}
function newQueue(documents: WikiDocument[], error: string): SaveQueue {
  const base = new Map(structuredClone(documents).map(doc => [doc.id, doc]));
  return { base, tail: Promise.resolve(), pending: 0, error };
}

// View metadata and server timestamps must never trigger a document write.
function sameDocument(left: WikiDocument, right: WikiDocument): boolean {
  return left.title === right.title && left.content === right.content &&
    left.parentId === right.parentId && left.projectId === right.projectId &&
    left.sortOrder === right.sortOrder && !!left.isLocked === !!right.isLocked &&
    left.icon === right.icon && (left.tags?.length ?? 0) === (right.tags?.length ?? 0) &&
    (left.tags?.every((tag, index) => tag === right.tags?.[index]) ?? true);
}

export function enqueueWikiSave(
  key: string, state: WikiState, previous: WikiDocument[] | (() => WikiDocument[]), scope: WorkspaceContext,
) {
  let q = queues.get(key);
  if (!q) {
    q = newQueue(typeof previous === 'function' ? previous() : previous, wikiSaveError(key));
    queues.set(key, q);
  }
  const queue = q;
  const desired = structuredClone(state);
  queue.pending++;
  window.dispatchEvent(new CustomEvent(WIKI_SAVE_EVENT, { detail: { key, pending: true } }));
  queue.tail = queue.tail.then(async () => {
    if (queues.get(key) !== queue) return;
    if (!sameWorkspace(scope)) throw new Error('WORKSPACE_CHANGED');
    if (queue.error || wikiSaveError(key)) throw new Error(queue.error || wikiSaveError(key));
    const desiredIds = new Set<string>();
    const changes = [];
    const favorites = [];
    for (const document of desired.documents) {
      desiredIds.add(document.id);
      if (document.favorite) favorites.push(document.id);
      const before = queue.base.get(document.id);
      if (!before || !sameDocument(before, document)) {
        changes.push({ document, expectedVersion: before?.version ?? null });
      }
    }
    const deletions = [];
    for (const old of queue.base.values()) {
      if (!desiredIds.has(old.id)) deletions.push({ id: old.id, expectedVersion: old.version ?? null });
    }
    const result = await ApiService.saveWikiChanges({ changes, deletions, view: {
      initialized: true, selectedId: desired.selectedId, expandedIds: desired.expandedIds,
      favorites,
    } }, scope);
    if (queues.get(key) !== queue) return;
    for (const { id } of deletions) queue.base.delete(id);
    for (const saved of result.documents) queue.base.set(saved.id, saved);
    for (const { document } of changes) {
      if (!queue.base.has(document.id)) queue.base.set(document.id, document);
    }
    if (!sameWorkspace(scope)) return;
    window.dispatchEvent(new CustomEvent(WIKI_SAVE_EVENT, { detail: { key, documents: result.documents, pending: queue.pending > 1 } }));
  }).catch(error => {
    if (queues.get(key) !== queue) return;
    queue.error = error instanceof Error ? error.message : String(error);
    // Keep a recoverable copy even after a later refresh/restart.
    try { localStorage.setItem(`${key}:conflict-draft`, JSON.stringify(desired)); localStorage.setItem(`${key}:save-error`, queue.error); } catch { /* The live editor still has the draft. */ }
    window.dispatchEvent(new CustomEvent(WIKI_SAVE_EVENT, { detail: { key, error: queue.error, pending: queue.pending > 1 } }));
  }).finally(() => { queue.pending--; });
  return queue.tail;
}
