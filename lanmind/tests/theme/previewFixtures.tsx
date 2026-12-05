/**
 * previewFixtures.tsx — Deterministic realistic scene fixtures for README preview screenshots.
 *
 * CALLING SPEC:
 *   - PreviewAppFixture: full <App /> shell with seeded workspace, projects, tasks, Wiki, AI, and Settings
 *   - PreviewChatFixture: <AppShell> + embedded <LanChatModal /> with online LAN peers & rich thread
 *   - PreviewDesktopCalendarFixture: <DesktopCalendarWindow /> over a twilight wallpaper to showcase translucency
 *   - PreviewVaultFixture: <AppShell> + unlocked <VaultApp /> with folders, credentials, and Ed25519 SSH keys
 *   - WikiPreviewFixture / WorkspaceSettingsPreviewFixture: retained standalone preview routes
 */

import React, { useEffect, useMemo, useState } from 'react';
import App from '../../src/App';
import { AppRail } from '../../src/app/AppRail';
import { AppShell } from '../../src/app/AppShell';
import { Header } from '../../src/components/Header';
import { LanChatModal } from '../../src/components/LanChatModal';
import { AI, type Bootstrap, type RunRequest, type View } from '../../src/components/ai/aiClient';
import { WikiView } from '../../src/components/wiki/WikiView';
import { getWikiStorageKey } from '../../src/components/wiki/wikiStore';
import { WorkspaceSettingsPanel } from '../../src/components/workspace/WorkspaceSettingsPanel';
import DesktopCalendarWindow from '../../src/DesktopCalendarWindow';
import { initializeFeatures } from '../../src/modules/state';
import { ApiService } from '../../src/services/api';
import type { LocalDirectory, User, Workspace } from '../../src/types';
import { DEFAULT_PROJECT_LAYOUT } from '../../src/utils/taskLayout';
import { BUILTIN_PPT_TEMPLATES } from '../../src/utils/reportDateRange';
import { scopedStorageKey, setWorkspaceContext } from '../../src/utils/workspaceContext';
import VaultApp from '../../plugins/password-vault/components/VaultApp';
import { VaultClient, blankEntry, defaultPolicy } from '../../plugins/password-vault/client';
import { createPreviewSeedData, PREVIEW_WORKSPACE_ID } from './previewSeedData';

const noop = () => {};

function seedPreviewEnvironment() {
  const seed = createPreviewSeedData();
  const scope = { workspaceId: PREVIEW_WORKSPACE_ID, userId: seed.currentUser.id, revision: 1 };
  setWorkspaceContext(scope);

  localStorage.setItem(
    getWikiStorageKey(PREVIEW_WORKSPACE_ID, scope),
    JSON.stringify({
      version: 2,
      selectedId: 'doc-arch',
      expandedIds: ['doc-arch', 'doc-team'],
      documents: seed.wikiDocuments,
    }),
  );

  localStorage.setItem(scopedStorageKey('lan_chat_groups_v2', scope), JSON.stringify(seed.chatGroups));
  localStorage.setItem(scopedStorageKey('lan_chat_messages_v2', scope), JSON.stringify(seed.chatMessages));
  localStorage.setItem(scopedStorageKey('lan-chat-active-conv', scope), JSON.stringify({ kind: 'group', targetId: 'group-proj-proj-lan' }));

  const showAllLayout = JSON.stringify({ ...DEFAULT_PROJECT_LAYOUT, showCompleted: true });
  localStorage.setItem(scopedStorageKey(`lanmind_task_layout:${seed.currentUser.id}:all`, scope), showAllLayout);
  for (const proj of seed.projects) {
    localStorage.setItem(scopedStorageKey(`lanmind_task_layout:${seed.currentUser.id}:${proj.id}`, scope), showAllLayout);
  }
  localStorage.setItem(scopedStorageKey('ai-last-active-conversation', scope), 'conv-risk-review');

  const tasksState = [...seed.tasks];
  let localDirState = structuredClone(seed.localDirectory);
  let recycleState = [...seed.recycleEntries];

  ApiService.getWorkspaceOverview = async () => ({
    revision: 'preview-v1',
    users: seed.users,
    localDirectory: localDirState,
    projects: seed.projects,
    tasks: tasksState,
    latestVersion: 128,
    riskCount: 2,
    assignmentNotifications: [],
    states: seed.states,
    workspace: seed.workspace,
    workspaceMembers: seed.workspaceMembers,
  });
  ApiService.getBootstrap = async () => ({
    workspaceId: seed.workspace.id,
    workspaceName: seed.workspace.name,
    workspace: seed.workspace,
    currentUser: seed.currentUser,
    deviceId: seed.currentUser.deviceId,
  });
  ApiService.getWorkspaces = async () => [seed.workspace];
  ApiService.getWorkspace = async () => seed.workspace;
  ApiService.getUsers = async () => seed.users;
  ApiService.getProjects = async () => seed.projects;
  ApiService.getTasks = async () => tasksState;
  ApiService.getStates = async (projectId) =>
    projectId ? seed.states.filter((s) => s.projectId === projectId) : seed.states;
  ApiService.getWorkspaceMembers = async () => seed.workspaceMembers;
  ApiService.getWorkspaceMemberCandidates = async () => [];
  ApiService.getLocalDirectory = async () => localDirState;
  ApiService.saveLocalDirectory = async (dir) => { localDirState = dir; return dir; };
  ApiService.getPPTTemplates = async () => BUILTIN_PPT_TEMPLATES;
  ApiService.generateReport = async () => seed.report;
  ApiService.getRiskWarnings = async () => [];
  ApiService.getSyncLogsPage = async (req = {}) => ({ items: [], total: 0, page: 1, pageSize: req.pageSize || 20, snapshot: 1, latestVersion: 128 });
  ApiService.getTaskComments = async () => [];
  ApiService.getTaskActivityPage = async (_id, _u, req = {}) => ({ items: [], total: 0, page: 1, pageSize: req.pageSize || 20, snapshot: 1 });
  ApiService.getProjectFiles = async () => [];
  ApiService.getProjectFolders = async () => [];
  ApiService.getChatGroups = async () => seed.chatGroups;
  ApiService.getGroupAnnouncements = async () => [];
  ApiService.taskRecycle = async <T,>(action: string, req: Record<string, unknown>): Promise<T> => {
    if (action === 'list') {
      const q = String(req.query || '').trim().toLowerCase();
      const pid = req.projectId ? String(req.projectId) : '';
      const items = recycleState.filter((item) => {
        if (pid === 'personal' && item.projectId !== null) return false;
        if (pid && pid !== 'personal' && item.projectId !== pid) return false;
        if (q && !item.title.toLowerCase().includes(q) && !(item.identifier || '').toLowerCase().includes(q)) return false;
        return true;
      });
      return { items, total: items.length, page: 1, pageSize: 50 } as T;
    }
    if (action === 'restore' || action === 'purge') {
      const sel = (req.selection as Array<{ id: string }>) || [];
      const ids = new Set(sel.map((s) => s.id));
      recycleState = recycleState.filter((r) => !ids.has(r.id));
      return { ids: Array.from(ids) } as T;
    }
    return { items: [], total: 0, page: 1, pageSize: 50 } as T;
  };

  // Seed AI workspace & model catalog
  const views = new Map<string, View>(
    seed.aiPresetConversations.map((entry) => [
      entry.conv.id,
      {
        conversation: entry.conv,
        messages: entry.messages,
        alternatives: entry.messages.filter((m) => m.role === 'assistant'),
        runs: entry.runs,
      },
    ]),
  );
  const bootstrap: Bootstrap = {
    schemaVersion: 2,
    catalog: {
      schemaVersion: 2,
      connections: seed.aiConnections,
      defaults: {
        chat: { connectionId: 'conn-vllm', modelEntryId: 'm-qwen-72b' },
        agent: { connectionId: 'conn-vllm', modelEntryId: 'm-qwen-72b' },
      },
    },
    conversations: seed.aiPresetConversations.map((e) => e.conv),
    extensions: [
      {
        id: 'skill-planner',
        name: '交付排期核查助手',
        description: '结合任务状态组、阻塞项与截止时间分析迭代交付风险',
        kind: 'skill',
        enabled: true,
        revision: 1,
        hasCredential: false,
        config: { builtin: true, body: '', version: '1.0.0', files: {} },
      },
    ],
    schedules: [],
    roots: [],
  };

  AI.bootstrap = async () => structuredClone(bootstrap);
  AI.call = async <T,>(action: string, payload: unknown = {}): Promise<T> => {
    const p = payload as Record<string, any>;
    switch (action) {
      case 'bootstrap': return structuredClone(bootstrap) as T;
      case 'catalog': return structuredClone(bootstrap.catalog) as T;
      case 'conversations': return structuredClone(bootstrap.conversations) as T;
      case 'extensions': return structuredClone(bootstrap.extensions) as T;
      case 'schedules': return [] as T;
      case 'roots': return [] as T;
      case 'conversation.view': return structuredClone(views.get(p.id) || null) as T;
      case 'conversation.poll': return null as T;
      case 'conversations.search': return [] as T;
      case 'run.start': {
        const req = payload as RunRequest;
        const view = views.get(req.conversationId);
        return structuredClone(view?.runs[0] || null) as T;
      }
      default: return null as T;
    }
  };

  void initializeFeatures();
  return seed;
}

export function PreviewAppFixture() {
  useState(() => seedPreviewEnvironment());
  return <App />;
}

export function PreviewChatFixture() {
  const [seed] = useState(() => seedPreviewEnvironment());
  const header = (
    <Header
      onOpenQuickAdd={noop}
      onOpenLLMConfig={noop}
      onOpenRiskScanner={noop}
      onOpenSyncMonitor={noop}
      onOpenProfileModal={noop}
      onOpenThemeModal={noop}
      riskCount={2}
      syncVersion={128}
      workspace={seed.workspace}
      workspaceMembers={seed.workspaceMembers}
      currentUserId={seed.currentUser.id}
      onOpenWorkspaceSettings={noop}
    />
  );
  const rail = (
    <AppRail
      activeSection="chat"
      onWork={noop}
      onWiki={noop}
      onAI={noop}
      onChat={noop}
      onTransfer={noop}
      onVault={noop}
      onSettings={noop}
      currentUser={seed.currentUser}
    />
  );
  return (
    <div className="h-screen w-screen overflow-hidden bg-canvas text-main">
      <AppShell rail={rail} topbar={header}>
        <div className="app-view-slot flex h-full w-full flex-1 flex-col overflow-hidden bg-canvas">
          <LanChatModal
            isOpen
            embedded
            currentUser={seed.currentUser}
            users={seed.users}
            projects={seed.projects}
            localDirectory={seed.localDirectory}
            workspace={seed.workspace}
            workspaceMembers={seed.workspaceMembers}
            initialConversation={{ kind: 'group', targetId: 'group-proj-proj-lan' }}
          />
        </div>
      </AppShell>
    </div>
  );
}

export function PreviewDesktopCalendarFixture() {
  useState(() => {
    seedPreviewEnvironment();
    localStorage.setItem('lanmind_desktop_cal_opacity', '68');
    localStorage.setItem('lanmind_desktop_cal_theme_tone', 'system');
    localStorage.setItem('lanmind_desktop_cal_mode', 'month');
  });

  return (
    <div
      className="preview-cal-frame relative flex h-screen w-screen items-center justify-center overflow-hidden p-12"
      style={{
        background:
          'radial-gradient(circle at 18% 22%, rgba(56, 189, 248, 0.36), transparent 44%), ' +
          'radial-gradient(circle at 82% 24%, rgba(139, 92, 246, 0.32), transparent 46%), ' +
          'radial-gradient(circle at 52% 88%, rgba(16, 185, 129, 0.24), transparent 45%), ' +
          'linear-gradient(135deg, #090d1a 0%, #111b36 48%, #0c1428 100%)',
      }}
    >
      <style>{`.preview-cal-frame .desktop-calendar-window { width: 1040px !important; height: 680px !important; }`}</style>
      {/* Subtle geometric wallpaper horizon to demonstrate frosted glass translucency */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-56 opacity-45"
        style={{
          background:
            'linear-gradient(180deg, transparent 0%, rgba(15, 23, 42, 0.72) 100%), ' +
            'radial-gradient(ellipse at 35% 100%, rgba(59, 130, 246, 0.35), transparent 60%)',
        }}
      />
      <div className="relative shrink-0 overflow-hidden rounded-2xl border border-white/15 shadow-2xl" style={{ width: 1040, height: 680 }}>
        <DesktopCalendarWindow />
      </div>
    </div>
  );
}

export function PreviewVaultFixture() {
  const [seed] = useState(() => seedPreviewEnvironment());
  const vaultClient = useMemo(() => {
    let entries = structuredClone(seed.vaultEntries);
    const folders = structuredClone(seed.vaultFolders);
    const status = { configured: true, locked: false, sessionVersion: 1, idleMinutes: 5, hasRecoveryKey: true };
    return new VaultClient(async (action, payload) => {
      if (action === 'status' || action === 'activity') return { ...status };
      if (action === 'list') {
        return {
          entries: entries.map(({ password: _p, privateKey: _pk, keyPassphrase: _kp, publicKey: _pub, notes: _n, sourceShareId: _s, ...summary }) => summary),
          folders,
          policy: defaultPolicy,
          idleMinutes: 5,
        };
      }
      if (action === 'get') {
        return structuredClone(entries.find((e) => e.id === payload.id) || null);
      }
      if (action === 'toggleFavorite') {
        entries = entries.map((e) => (e.id === payload.id ? { ...e, favorite: !e.favorite, revision: e.revision + 1 } : e));
        const next = entries.find((e) => e.id === payload.id)!;
        const { password: _p, privateKey: _pk, keyPassphrase: _kp, publicKey: _pub, notes: _n, sourceShareId: _s, ...summary } = next;
        return summary;
      }
      if (action === 'search') {
        const q = String(payload.query || '').toLowerCase();
        return entries.filter((e) => `${e.name} ${e.username} ${e.notes}`.toLowerCase().includes(q)).map((e) => e.id);
      }
      if (action === 'save') {
        const next = { ...blankEntry(), ...(payload.entry as any), revision: 1 };
        entries = [...entries.filter((e) => e.id !== next.id), next];
        return next;
      }
      return null;
    }, false);
  }, [seed]);

  const header = (
    <Header
      onOpenQuickAdd={noop}
      onOpenLLMConfig={noop}
      onOpenRiskScanner={noop}
      onOpenSyncMonitor={noop}
      onOpenProfileModal={noop}
      onOpenThemeModal={noop}
      riskCount={2}
      syncVersion={128}
      workspace={seed.workspace}
      workspaceMembers={seed.workspaceMembers}
      currentUserId={seed.currentUser.id}
      onOpenWorkspaceSettings={noop}
    />
  );
  const rail = (
    <AppRail
      activeSection="vault"
      onWork={noop}
      onWiki={noop}
      onAI={noop}
      onChat={noop}
      onTransfer={noop}
      onVault={noop}
      onSettings={noop}
      currentUser={seed.currentUser}
    />
  );
  return (
    <div className="h-screen w-screen overflow-hidden bg-canvas text-main">
      <AppShell rail={rail} topbar={header}>
        <VaultApp client={vaultClient} users={seed.users} currentUserId={seed.currentUser.id} />
      </AppShell>
    </div>
  );
}

export function WikiPreviewFixture() {
  const [seed, setSeed] = useState<ReturnType<typeof createPreviewSeedData> | null>(null);
  useEffect(() => {
    const seed = createPreviewSeedData();
    const scope = { workspaceId: PREVIEW_WORKSPACE_ID, userId: seed.currentUser.id, revision: 1 };
    setWorkspaceContext(scope);
    localStorage.setItem(
      getWikiStorageKey(PREVIEW_WORKSPACE_ID, scope),
      JSON.stringify({
        version: 2,
        selectedId: 'doc-arch',
        expandedIds: ['doc-arch', 'doc-team'],
        documents: seed.wikiDocuments,
      }),
    );
    setSeed(seed);
  }, []);

  if (!seed) return null;
  return (
    <div className="flex h-screen w-screen flex-col bg-canvas text-main">
      <WikiView workspaceId={PREVIEW_WORKSPACE_ID} currentUser={seed.currentUser} users={seed.users} />
    </div>
  );
}

export function WorkspaceSettingsPreviewFixture({ user, peer }: { user: User; peer: User }) {
  const [workspace, setWorkspace] = useState<Workspace>({
    id: 'ws-main',
    name: '智域协同核心研发工作区',
    description: '负责跨平台客户端、局域网 P2P 同步内核与多模型自主智能体的研发与协同',
    slug: 'preview',
    ownerId: user.id,
    timezone: 'Asia/Shanghai',
    createdAt: '2026-09-01T08:00:00Z',
    updatedAt: '2026-10-21T12:00:00Z',
  });

  const [localDir, setLocalDir] = useState<LocalDirectory>({
    units: [
      { id: 'u-rd', name: '研发中心', parentId: null, sortOrder: 1 },
      { id: 'u-client', name: '桌面客户端组', parentId: 'u-rd', sortOrder: 1 },
      { id: 'u-ai', name: 'AI 与智能体内核组', parentId: 'u-rd', sortOrder: 2 },
      { id: 'u-qa', name: '安全与质量交付组', parentId: 'u-rd', sortOrder: 3 },
    ],
    members: [
      { userId: user.id, orgUnitId: 'u-client' },
      { userId: peer.id, orgUnitId: 'u-ai' },
      { userId: 'user-rust', orgUnitId: 'u-client' },
      { userId: 'user-sec', orgUnitId: 'u-qa' },
    ],
  });

  const mockUsers: User[] = [
    user,
    peer,
    { id: 'user-rust', username: 'rust_dev', nickname: '李工-Rust内核', role: 'user', isOnline: true, deviceId: 'dev-2', ip: '192.0.2.109', lastActive: '' },
    { id: 'user-sec', username: 'sec_dev', nickname: '孙工-安全工程', role: 'user', isOnline: false, deviceId: 'dev-3', ip: '192.0.2.110', lastActive: '' },
  ];

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-black/60 p-6">
      <div className="flex h-full max-h-[820px] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-edge bg-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-edge px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-500/20 font-bold text-blue-400">
              WS
            </div>
            <div>
              <h2 className="text-base font-semibold text-main">工作区设置与组织架构</h2>
              <p className="text-xs text-sub">管理多工作区隔离、成员权限、本地组织层级与网络安全伺服</p>
            </div>
          </div>
          <button className="rounded-lg p-1.5 text-sub hover:bg-elevated hover:text-main">✕</button>
        </div>
        <div className="flex-1 overflow-y-auto p-6">
          <WorkspaceSettingsPanel
            workspace={workspace}
            users={mockUsers}
            currentUser={user}
            onWorkspaceUpdated={setWorkspace}
            localDirectory={localDir}
            onLocalDirectoryChange={setLocalDir}
          />
        </div>
      </div>
    </div>
  );
}
