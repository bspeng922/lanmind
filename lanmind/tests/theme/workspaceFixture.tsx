import React, { useRef, useState } from 'react';
import { WikiView } from '../../src/components/wiki/WikiView';
import { setWorkspaceContext } from '../../src/utils/workspaceContext';
import { ApiService, type InitialSyncStatus } from '../../src/services/api';
import { WorkspaceModal } from '../../src/components/workspace/WorkspaceModal';
import { WorkspaceSwitcher } from '../../src/components/workspace/WorkspaceSwitcher';
import { mockIPC } from '@tauri-apps/api/mocks';
import { emit } from '@tauri-apps/api/event';
import type { User, Workspace, WorkspaceMember } from '../../src/types';

let nativeHandler: Parameters<typeof mockIPC>[0] = () => null;
const nativeSwitchWorkspace = ApiService.switchWorkspace;
if (new URLSearchParams(location.search).get('view') === 'workspace-management') {
  mockIPC((command, args) => nativeHandler(command, args), { shouldMockEvents: true });
  Object.defineProperty(window, 'isTauri', { value: true, configurable: true });
}

const user: User = { id: 'alice', username: 'alice', nickname: 'Alice', deviceId: 'fixture', role: 'user', ip: '', isOnline: true, lastActive: '' };
let revision = 1;
if (new URLSearchParams(location.search).get('view') === 'workspace-isolation') {
  ApiService.getProjects = async () => [];
}

export function WorkspaceIsolationFixture() {
  const [scope, setScope] = useState(() => {
    const scope = { workspaceId: 'A', userId: 'alice', revision };
    setWorkspaceContext(scope);
    return scope;
  });
  const switchTo = (workspaceId: string, userId = scope.userId) => {
    const next = { workspaceId, userId, revision: ++revision };
    setWorkspaceContext(next);
    setScope(next);
  };
  return <div className="flex h-screen flex-col">
    <nav>
      <button onClick={() => switchTo('A', 'alice')}>Workspace A</button>
      <button onClick={() => switchTo('B', 'alice')}>Workspace B</button>
      <button onClick={() => switchTo('A', 'bob')}>User Bob in A</button>
    </nav>
    <div className="flex min-h-0 flex-1" key={`${scope.workspaceId}:${scope.userId}:${scope.revision}`}>
      <WikiView workspaceId={scope.workspaceId} />
    </div>
  </div>;
}

export function WorkspaceDissolutionFixture() {
  const params = new URLSearchParams(location.search);
  const role = params.get('role') || 'owner';
  const [workspace, setWorkspace] = useState<Workspace>({ id: 'workspace-a', name: 'Design Team', slug: 'design-team', ownerId: role === 'owner' ? user.id : 'other-owner', timezone: 'Asia/Tokyo', createdAt: '', updatedAt: '' });
  const [open, setOpen] = useState(true);
  const [calls, setCalls] = useState(0);
  const [fail, setFail] = useState(params.has('fail'));
  const [lastRequest, setLastRequest] = useState('');
  const [pending, setPending] = useState<(() => void) | null>(null);
  ApiService.getWorkspaceMembers = async () => [{ workspaceId: workspace.id, userId: user.id, role: role as 'owner' | 'admin' | 'member', status: 'member', requestedAt: '' }];
  ApiService.dissolveWorkspace = async (workspaceId, userId, confirmationName) => {
    setCalls(value => value + 1);
    setLastRequest(JSON.stringify({ workspaceId, userId, confirmationName }));
    if (params.has('defer')) await new Promise<void>(resolve => setPending(() => resolve));
    if (fail) throw new Error('Unable to dissolve workspace. Try again.');
    return { ...workspace, id: 'workspace-b', name: 'My Workspace', slug: 'personal', ownerId: user.id };
  };
  return <div className="min-h-screen bg-canvas p-4 text-main">
    <button onClick={() => setOpen(true)}>Open workspace settings</button>
    <button onClick={() => setFail(false)}>Allow retry</button>
    <button onClick={() => pending?.()}>Finish request</button>
    <output data-testid="dissolution-calls">{calls}</output>
    <output data-testid="dissolution-request">{lastRequest}</output>
    <output data-testid="active-workspace">{workspace.name}</output>
    <WorkspaceModal isOpen={open} onClose={() => setOpen(false)} workspace={workspace} users={[user]} currentUser={user} onWorkspaceUpdated={setWorkspace} />
  </div>;
}

export function WorkspaceManagementFixture() {
  const params = new URLSearchParams(location.search);
  const role = (params.get('role') || 'owner') as WorkspaceMember['role'];
  const initial: Workspace = { id: 'workspace-a', name: params.has('defaultName') ? '我的工作区' : 'Design Team', slug: 'design-team', ownerId: role === 'owner' ? user.id : 'other-owner', timezone: 'Asia/Tokyo', createdAt: '', updatedAt: '' };
  const nativeContext = useRef({ workspaceId: initial.id, userId: user.id, revision: 1 });
  useState(() => { if (params.has('nativeSwitchFailure')) setWorkspaceContext(nativeContext.current); });
  const bob: User = { ...user, id: 'bob', username: 'bob', nickname: 'Bob', deviceId: 'offline-device', isOnline: false };
  const [workspace, setWorkspace] = useState(initial);
  const [workspaces, setWorkspaces] = useState([initial]);
  const [members, setMembers] = useState<WorkspaceMember[]>([{ workspaceId: initial.id, userId: user.id, role, status: params.has('pending') ? 'pending' : 'member', requestedAt: '' }]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [createCalls, setCreateCalls] = useState(0);
  const [switchCalls, setSwitchCalls] = useState(0);
  const [createRequest, setCreateRequest] = useState('');
  const [memberRequest, setMemberRequest] = useState('');
  const [initialSync, setInitialSync] = useState<InitialSyncStatus>('waiting');
  const [failCreate, setFailCreate] = useState(params.has('failCreate'));
  const [failSwitch, setFailSwitch] = useState(params.has('failSwitch'));
  nativeHandler = (command, args) => {
    if (command === 'get_workspace_context') return nativeContext.current;
    if (command === 'get_workspace_sync_summary' && params.has('legacy')) {
      return { localOnly: 7, pending: 3, rejected: 2 };
    }
    if (command === 'switch_workspace') {
      const payload = args as { workspaceContext: typeof nativeContext.current; workspaceId: string };
      setSwitchCalls(value => value + 1);
      if (payload.workspaceContext.revision !== nativeContext.current.revision) throw new Error('Stale workspace context');
      if (failSwitch) {
        nativeContext.current = { ...nativeContext.current, revision: nativeContext.current.revision + 2 };
        throw new Error('Unable to enter workspace. Try again.');
      }
      const next = workspaces.find(item => item.id === payload.workspaceId)!;
      setWorkspace(next);
      return next;
    }
    return null;
  };
  ApiService.getWorkspaces = async () => workspaces;
  ApiService.getWorkspaceMemberCandidates = async () => [bob];
  ApiService.getWorkspaceMembers = async () => members;
  ApiService.createWorkspace = async (name, slug, timezone, currentUserId) => {
    setCreateCalls(value => value + 1);
    setCreateRequest(JSON.stringify({ name, slug, timezone, currentUserId }));
    if (failCreate) throw new Error('Unable to create workspace. Try again.');
    const created = { ...initial, id: 'workspace-new', name, slug: 'new-team', timezone: timezone!, ownerId: currentUserId! };
    setWorkspaces(previous => [...previous, created]);
    return created;
  };
  ApiService.switchWorkspace = async (id) => {
    setSwitchCalls(value => value + 1);
    if (failSwitch) throw new Error('Unable to enter workspace. Try again.');
    const next = workspaces.find(item => item.id === id) || { ...initial, id, name: 'New Team' };
    setWorkspace(next);
    return next;
  };
  if (params.has('nativeSwitchFailure')) ApiService.switchWorkspace = nativeSwitchWorkspace;
  ApiService.addWorkspaceMember = async (userId, memberRole, operator, workspaceName) => {
    setMemberRequest(JSON.stringify({ userId, role: memberRole, operator, workspaceName }));
    if (workspaceName) setWorkspace(previous => ({ ...previous, name: workspaceName }));
    const member: WorkspaceMember = { workspaceId: initial.id, userId, role: memberRole as WorkspaceMember['role'], status: 'member', requestedAt: '' };
    setMembers(previous => [...previous, member]);
    return member;
  };
  const receive = async () => {
    const added = { ...initial, id: 'received-workspace', ownerId: 'bob', ownerName: 'Bob',
      name: params.has('receivedDefault') ? '我的工作区' : 'Research Team' };
    setWorkspaces(previous => [...previous.filter(item => item.id !== added.id), added]);
    await emit('workspace://changed', { action: 'added', workspace: added, inviterName: 'Morgan' });
  };
  return <div className="min-h-screen bg-canvas p-4 text-main">
    <WorkspaceSwitcher workspace={workspace} members={members} initialSync={initialSync} currentUserId={user.id} onOpenWorkspaceSettings={() => setSettingsOpen(true)} />
    <button onClick={() => { setFailCreate(false); setFailSwitch(false); }}>Allow retry</button>
    <button onClick={() => void receive()}>Receive workspace</button>
    {params.has('receivedDefault') && <>
      <button onClick={() => setInitialSync('syncing')}>Start Sync</button>
      <button onClick={() => setInitialSync('complete')}>Complete Sync</button>
    </>}
    <output data-testid="active-workspace">{workspace.name}</output>
    <output data-testid="create-calls">{createCalls}</output>
    <output data-testid="switch-calls">{switchCalls}</output>
    <output data-testid="create-request">{createRequest}</output>
    <output data-testid="member-request">{memberRequest}</output>
    <WorkspaceModal isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} workspace={workspace} users={[user, bob]} currentUser={user} onWorkspaceUpdated={setWorkspace} />
  </div>;
}
