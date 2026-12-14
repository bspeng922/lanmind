import { tr, useLocale } from "../../i18n";
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Globe, Plus, Settings2, X } from 'lucide-react';
import { isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { WorkspaceCreateDialog } from './WorkspaceCreateDialog';
import type { Workspace, WorkspaceMember } from '../../types';
import { ApiService, type InitialSyncStatus } from '../../services/api';
import { workspaceDisplayName } from '../../utils/workspacePresentation';

/**
 * WorkspaceSwitcher — 顶栏的工作区切换器。
 *
 * CALLING SPEC:
 *   <WorkspaceSwitcher
 *     workspace={workspace}
 *     members={members}
 *     currentUserId={currentUser.id}
 *     onOpenWorkspaceSettings={() => ...}
 *   />
 */
interface WorkspaceSwitcherProps {
  workspace: Workspace | null;
  members?: WorkspaceMember[];
  initialSync?: InitialSyncStatus;
  currentUserId?: string;
  onOpenWorkspaceSettings: () => void;
  className?: string;
}

const ROLE_LABEL_KEYS: Record<WorkspaceMember['role'], string> = {
  owner: 'settings:workspaceSettings.role.owner',
  admin: 'settings:workspaceSettings.role.admin',
  member: 'settings:workspaceSettings.role.member',
  guest: 'settings:workspaceSettings.role.guest',
};

export const WorkspaceSwitcher: React.FC<WorkspaceSwitcherProps> = ({
  workspace,
  members = [],
  initialSync,
  currentUserId,
  onOpenWorkspaceSettings,
  className = '',
}) => {
  useLocale();
  const [isOpen, setIsOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [notice, setNotice] = useState<{ workspace: Workspace; inviterName?: string } | null>(null);
  const [switchError, setSwitchError] = useState('');
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [menuPosition, setMenuPosition] = useState<{ top: number; left: number } | null>(null);
  const [menuTheme, setMenuTheme] = useState<string | undefined>();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => { setIsOpen(false); setMenuPosition(null); }, []);

  const loadWorkspaces = useCallback(async () => {
    try {
      const list = await ApiService.getWorkspaces();
      setWorkspaces(list);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (isOpen || (workspace && workspace.ownerId !== currentUserId)) void loadWorkspaces();
  }, [isOpen, workspace?.id, workspace?.ownerId, currentUserId, loadWorkspaces]);

  useEffect(() => {
    if (!isTauri()) return;
    const subscription = listen<{ action: string; workspace?: Workspace; inviterName?: string }>('workspace://changed', ({ payload }) => {
      if (payload.action === 'added' && payload.workspace) {
        setNotice({ workspace: payload.workspace, inviterName: payload.inviterName });
      }
      void loadWorkspaces();
    });
    return () => { void subscription.then(unlisten => unlisten()); };
  }, [loadWorkspaces]);

  const calcMenuPosition = useCallback(() => {
    if (!buttonRef.current) return null;
    const rect = buttonRef.current.getBoundingClientRect();
    return {
      top: rect.bottom + 6,
      left: Math.max(10, Math.min(rect.left, window.innerWidth - 260)),
    };
  }, []);

  useLayoutEffect(() => {
    if (!isOpen) return;
    const update = () => {
      const pos = calcMenuPosition();
      if (pos) setMenuPosition(pos);
      setMenuTheme(rootRef.current?.closest<HTMLElement>('[data-theme]')?.dataset.theme);
    };
    update();
    const handleScroll = () => update();
    const handleResize = () => update();
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [isOpen, calcMenuPosition]);

  useEffect(() => {
    if (!isOpen) return;
    const outside = (event: PointerEvent) => {
      if (
        !rootRef.current?.contains(event.target as Node) &&
        !menuRef.current?.contains(event.target as Node)
      ) {
        closeMenu();
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeMenu();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape);
    };
  }, [isOpen, closeMenu]);

  const entries = workspaces.map(item => workspace?.id === item.id
    ? { ...workspace, ownerName: item.ownerName ?? workspace.ownerName }
    : item);
  if (workspace && !entries.some(item => item.id === workspace.id)) entries.push(workspace);
  const activeWorkspace = entries.find(item => item.id === workspace?.id);
  const name = activeWorkspace ? workspaceDisplayName(activeWorkspace, currentUserId) : tr('settings:workspaceSettings.title');
  const admittedMembers = members.filter(member => member.status === 'member');
  const currentMember = admittedMembers.find(member => member.userId === currentUserId);
  const syncLabel = activeWorkspace && activeWorkspace.ownerId !== currentUserId && initialSync
    ? tr(`settings:workspaceSettings.initialSync.${initialSync}`)
    : '';

  const handleSwitch = async (targetId: string) => {
    if (targetId === workspace?.id || !currentUserId) return;
    setSwitchError('');
    try {
      await ApiService.switchWorkspace(targetId, currentUserId);
      setNotice(null);
      closeMenu();
    } catch (e) {
      setSwitchError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleToggle = () => {
    if (isOpen) {
      closeMenu();
    } else {
      const pos = calcMenuPosition();
      if (!pos) return;
      setMenuPosition(pos);
      setMenuTheme(rootRef.current?.closest<HTMLElement>('[data-theme]')?.dataset.theme);
      setIsOpen(true);
    }
  };

  const menu = isOpen && menuPosition ? (
    <div data-glass-surface="popover"
      ref={menuRef}
      role="menu"
      aria-label={tr('settings:workspaceSettings.title')}
      data-theme={menuTheme}
      style={{
        position: 'fixed',
        top: menuPosition.top,
        left: menuPosition.left,
        zIndex: 99999,
        transition: 'none',
      }}
      className="min-w-64 rounded-xl border border-edge bg-elevated p-1.5 shadow-popover motion-safe:animate-in fade-in duration-100 select-none origin-top-left"
    >
      <div className="px-2.5 py-1.5">
        <div className="text-[10px] font-bold uppercase tracking-wider text-quiet">
          {tr('settings:workspaceSettings.workspaces')}
        </div>
      </div>

      <div className="space-y-0.5 max-h-48 overflow-y-auto">
        {entries.map((ws) => {
          const isCurrent = ws.id === workspace?.id;
          const title = workspaceDisplayName(ws, currentUserId);
          const owner = ws.ownerId === currentUserId ? tr('settings:workspaceSettings.you') : ws.ownerName;
          const duplicate = entries.some(other => other.id !== ws.id
            && workspaceDisplayName(other, currentUserId) === title
            && (other.ownerId === currentUserId ? tr('settings:workspaceSettings.you') : other.ownerName) === owner);
          const detail = [owner ? tr('settings:workspaceSettings.workspaceOwnerLabel', { name: owner }) : null,
            !owner || duplicate ? `#${ws.id.slice(-8)}` : null].filter(Boolean).join(' · ');
          return (
            <button
              key={ws.id}
              type="button"
              onClick={() => void handleSwitch(ws.id)}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                isCurrent
                  ? 'bg-info/10 text-info font-bold'
                  : 'text-main hover:bg-hover'
              }`}
            >
              <div className="min-w-0 flex-1 truncate">
                <span className="block truncate">{title}</span>
                <span className="block truncate text-[10px] text-quiet">{detail}</span>
              </div>
              {isCurrent && <Check className="h-3.5 w-3.5 text-info shrink-0" />}
            </button>
          );
        })}
      </div>

      <div className="my-1 border-t border-edge" />

      <div className="flex items-center justify-between px-2.5 py-1 text-[11px] text-sub">
        <span>{tr('settings:workspaceSettings.members')}</span>
        <span className="font-mono text-quiet">{admittedMembers.length}</span>
      </div>
      {currentMember && (
        <div className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] text-sub">
          <Check className="h-3 w-3 text-success" />
          <span>{tr(ROLE_LABEL_KEYS[currentMember.role])}</span>
        </div>
      )}

      <div className="my-1 border-t border-edge" />

      {switchError && <p role="alert" className="px-2.5 py-1.5 text-xs text-danger">{switchError}</p>}
      {syncLabel && <p className="px-2.5 py-1 text-[11px] text-sub">{syncLabel}</p>}
      {currentUserId && <button type="button" role="menuitem" onClick={() => { closeMenu(); setCreateOpen(true); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-main hover:bg-hover focus:bg-hover focus:outline-none">
        <Plus className="h-3.5 w-3.5 text-sub" />{tr('settings:workspaceSettings.createWorkspace')}
      </button>}
      <button
        type="button"
        role="menuitem"
        onClick={() => { closeMenu(); onOpenWorkspaceSettings(); }}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-main transition-colors hover:bg-hover focus:bg-hover focus:outline-none"
      >
        <Settings2 className="h-3.5 w-3.5 text-sub" />
        {tr('settings:workspaceSettings.workspaceSettings')}
      </button>
    </div>
  ) : null;

  return (
    <div ref={rootRef} className={`relative min-w-0 ${className}`}>
      <button
        ref={buttonRef}
        type="button"
        data-no-drag
        onClick={handleToggle}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label={tr('settings:workspaceSettings.title')}
        className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-left transition-colors hover:bg-hover"
      >
        <span className="flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded-md bg-accent/15 text-accent border border-accent/20 text-[10px] font-bold">
          {workspace?.logo
            ? <img src={workspace.logo} alt="" className="h-full w-full object-cover" />
            : <Globe className="h-3 w-3" />}
        </span>
        <span className="max-w-[140px] truncate text-xs font-semibold text-main">{name}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-sub" />
      </button>

      <p role="status" title={syncLabel || undefined} className={syncLabel && initialSync !== 'complete'
        ? 'max-w-[140px] truncate px-2 text-[10px] leading-tight text-sub' : 'sr-only'}>{syncLabel}</p>
      {typeof document !== 'undefined' && isOpen && menuPosition && menu ? createPortal(menu, document.body) : null}
      {createOpen && currentUserId && <WorkspaceCreateDialog currentUserId={currentUserId} onClose={() => { setCreateOpen(false); buttonRef.current?.focus(); }} onCreated={next => setWorkspaces(previous => [...previous.filter(item => item.id !== next.id), next])} />}
      {notice && <div role="status" className="fixed right-4 top-14 z-[100] max-w-sm rounded-xl border border-edge bg-surface p-4 text-xs text-main shadow-popover">
        <p>{notice.inviterName
          ? tr('settings:workspaceSettings.invitedBy', { inviter: notice.inviterName, name: workspaceDisplayName(notice.workspace, currentUserId) })
          : tr('settings:workspaceSettings.addedToWorkspace', { name: workspaceDisplayName(notice.workspace, currentUserId) })}</p>
        {switchError && <p role="alert" className="mt-2 text-danger">{switchError}</p>}
        <div className="mt-3 flex items-center justify-end gap-3">
          <button type="button" onClick={() => void handleSwitch(notice.workspace.id)} className="text-accent">{tr('settings:workspaceSettings.switchWorkspace')}</button>
          <button type="button" aria-label={tr('common:header.close')} onClick={() => setNotice(null)}><X className="h-3.5 w-3.5" /></button>
        </div>
      </div>}
    </div>
  );
};

