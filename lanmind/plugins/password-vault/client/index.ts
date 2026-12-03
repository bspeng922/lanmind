import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useSyncExternalStore } from 'react';
import { tr } from '../../../src/i18n';

export interface VaultStatus {
  configured: boolean;
  locked: boolean;
  sessionVersion: number;
  idleMinutes: number;
  hasHint?: boolean;
  hint?: string | null;
  hasRecoveryKey?: boolean;
}
export interface VaultFolder { id: string; name: string; parentId: string | null }
export interface PasswordPolicy { length: number; uppercase: boolean; lowercase: boolean; digits: boolean; symbols: boolean; symbolChars: string; avoidAmbiguous: boolean }
export interface VaultEntry {
  id: string; revision: number; kind: 'login' | 'ssh'; name: string; folderId: string | null; favorite: boolean;
  urls: string[]; username: string; password: string; notes: string; publicKey: string; privateKey: string; keyPassphrase: string;
  fingerprint: string; algorithm: string; createdAt: string; updatedAt: string; deletedAt: string | null; sourceShareId: string | null;
}
export type VaultEntrySummary = Omit<VaultEntry, 'password' | 'privateKey' | 'keyPassphrase' | 'publicKey' | 'notes' | 'sourceShareId'>;
export interface VaultList { entries: VaultEntrySummary[]; folders: VaultFolder[]; policy: PasswordPolicy; idleMinutes: number }
export interface RecipientKey { version: number; userId: string; keyId: string; publicKey: string; fingerprint: string; signature: string; knownFingerprint?: string }
export const defaultPolicy: PasswordPolicy = { length: 20, uppercase: true, lowercase: true, digits: true, symbols: true, symbolChars: '!@#$%^&*()-_=+[]{};:,.?', avoidAmbiguous: true };
export const blankEntry = (folderId: string | null = null): VaultEntry => ({ id: '', revision: 0, kind: 'login', name: '', folderId, favorite: false, urls: [], username: '', password: '', notes: '', publicKey: '', privateKey: '', keyPassphrase: '', fingerprint: '', algorithm: '', createdAt: '', updatedAt: '', deletedAt: null, sourceShareId: null });
export type Transport = (action: string, payload: Record<string, unknown>, version: number) => Promise<any>;
export class VaultClient {
  private status: VaultStatus = { configured: false, locked: true, sessionVersion: 0, idleMinutes: 5 };
  private subscribers = new Set<() => void>();
  private changes = new Set<() => void>();
  private initialization?: Promise<void>;
  constructor(private transport: Transport = (action, payload, version) => invoke('vault_api', { action, payload, sessionVersion: version }), private desktop = true) {}
  snapshot = () => this.status;
  subscribe = (fn: () => void) => { this.subscribers.add(fn); return () => { this.subscribers.delete(fn); }; };
  onChanged = (fn: () => void) => { this.changes.add(fn); return () => { this.changes.delete(fn); }; };
  private publish(status: VaultStatus) {
    if (status.sessionVersion < this.status.sessionVersion) return;
    const previous = this.status;
    if (status.sessionVersion === previous.sessionVersion && status.locked === previous.locked &&
        status.configured === previous.configured && status.idleMinutes === previous.idleMinutes &&
        status.hint === previous.hint && status.hasHint === previous.hasHint &&
        status.hasRecoveryKey === previous.hasRecoveryKey) return;
    this.status = status; this.subscribers.forEach(fn => fn());
  }
  initialize() {
    return this.initialization ??= (async () => {
      if (this.desktop && !isTauri()) throw new Error('desktopOnly');
      const disposers: Array<() => void> = [];
      try {
        if (this.desktop) {
          disposers.push(await listen<VaultStatus>('vault://state', event => this.publish(event.payload)));
          disposers.push(await listen<{ sessionVersion: number }>('vault://changed', ({ payload }) => {
            if (!this.status.locked && payload.sessionVersion === this.status.sessionVersion) {
              this.changes.forEach(fn => fn());
            }
          }));
        }
        this.publish(await this.transport('status', {}, this.status.sessionVersion));
      } catch (error) { disposers.forEach(dispose => dispose()); this.initialization = undefined; throw error; }
    })();
  }
  async call<T = any>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
    const before = this.status.sessionVersion;
    try {
      const result = await this.transport(action, payload, before);
      if (['create', 'unlock', 'lock', 'activity', 'status', 'destroy', 'recoverWithKey', 'resetVault'].includes(action)) {
        const statusOnly = result && typeof result === 'object' ? { ...result } : result;
        if (statusOnly && typeof statusOnly === 'object' && 'recoveryKey' in statusOnly) {
          delete statusOnly.recoveryKey;
        }
        this.publish(statusOnly);
      } else if (action === 'updateHint') {
        if (before !== this.status.sessionVersion || this.status.locked) throw new Error('VAULT_LOCKED');
        this.publish({ ...this.status, hasHint: Boolean(result?.hasHint), hint: result?.hint ?? null });
      } else if (action === 'regenerateRecoveryKey') {
        if (before !== this.status.sessionVersion || this.status.locked) throw new Error('VAULT_LOCKED');
        this.publish({ ...this.status, hasRecoveryKey: true });
      } else if (before !== this.status.sessionVersion || this.status.locked) {
        throw new Error('VAULT_LOCKED');
      }
      // The desktop backend already emits a change after committing the mutation.
      if (!this.desktop && ['save', 'delete', 'restore', 'purge', 'move', 'saveFolder', 'deleteFolder', 'settings', 'import', 'saveShare', 'toggleFavorite'].includes(action)) {
        this.changes.forEach(fn => fn());
      }
      return result;
    } catch (error) {
      if (String(error).includes('VAULT_LOCKED')) this.publish(await this.transport('status', {}, before));
      throw error;
    }
  }
}
export const vaultClient = new VaultClient();
export function useVault(client: VaultClient = vaultClient) { return useSyncExternalStore(client.subscribe, client.snapshot); }
export function vaultError(cause: unknown): string {
  const code = cause instanceof Error ? cause.message : String(cause);
  if (code === 'desktopOnly') return tr('vault:desktopOnly');
  if (code === 'mismatch') return tr('vault:mismatch');
  const key = `vault:errors.${code}`;
  const value = tr(key);
  return value === key || value === `errors.${code}` ? tr('vault:errors.unknown') : value;
}
export function folderPath(folders: VaultFolder[], id: string): string {
  return indexVaultFolders(folders).path(id);
}
export function descendants(folders: VaultFolder[], id: string): Set<string> {
  return indexVaultFolders(folders).descendants(id);
}

export function indexVaultFolders(folders: VaultFolder[]) {
  const byId = new Map(folders.map(folder => [folder.id, folder]));
  const children = new Map<string, string[]>();
  for (const { id, parentId } of folders) {
    if (!parentId) continue;
    const siblings = children.get(parentId) ?? [];
    siblings.push(id);
    children.set(parentId, siblings);
  }
  const paths = new Map<string, string>();
  const path = (id: string) => {
    const cached = paths.get(id);
    if (cached !== undefined) return cached;
    const chain: VaultFolder[] = [];
    const seen = new Set<string>();
    let prefix: string | undefined;
    while (id) {
      prefix = paths.get(id);
      if (prefix !== undefined) break;
      if (seen.has(id)) return chain.reverse().map(folder => folder.name).join(' / ');
      const folder = byId.get(id);
      if (!folder) break;
      chain.push(folder);
      seen.add(id);
      id = folder.parentId ?? '';
    }
    for (const folder of chain.reverse()) {
      prefix = prefix === undefined ? folder.name : `${prefix} / ${folder.name}`;
      paths.set(folder.id, prefix);
    }
    return prefix ?? '';
  };
  const descendantsOf = (id: string) => {
    const found = new Set<string>();
    const pending = [id];
    while (pending.length) {
      const next = pending.pop()!;
      if (found.has(next)) continue;
      found.add(next);
      for (const child of children.get(next) ?? []) pending.push(child);
    }
    return found;
  };
  const totalCounts = (direct: Map<string, number>) => {
    const totals = new Map(direct);
    const remaining = new Map(folders.map(folder => [folder.id, children.get(folder.id)?.length ?? 0]));
    const leaves = folders.filter(folder => remaining.get(folder.id) === 0).map(folder => folder.id);
    while (leaves.length) {
      const id = leaves.pop()!;
      const parent = byId.get(id)?.parentId;
      if (!parent || !byId.has(parent)) continue;
      totals.set(parent, (totals.get(parent) ?? 0) + (totals.get(id) ?? 0));
      const count = remaining.get(parent)! - 1;
      remaining.set(parent, count);
      if (count === 0) leaves.push(parent);
    }
    // Malformed legacy hierarchies may still contain cycles.
    for (const [id, count] of remaining) {
      if (!count) continue;
      let total = 0;
      for (const child of descendantsOf(id)) total += direct.get(child) ?? 0;
      totals.set(id, total);
    }
    return totals;
  };
  return { path, descendants: descendantsOf, totalCounts };
}
