import { UiGlassButton } from '../ui/UiGlassButton';
import { UiGlassLens } from '../ui/UiGlassLens';
/**
 * WorkspaceSettingsPanel — 工作区设置与管理面板。
 *
 * CALLING SPEC:
 *   <WorkspaceSettingsPanel
 *     workspace={workspace}
 *     users={allUsers}
 *     currentUser={currentUser}
 *     onWorkspaceUpdated={(next) => void}
 *     localDirectory={localDirectory}
 *     onLocalDirectoryChange={(dir) => void}
 *   />
 */

import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Building2,
  Check,
  Copy,
  Globe,
  HardDrive,
  Info,
  Loader2,
  Network,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { tr, useLocale } from '../../i18n';
import { ApiService } from '../../services/api';
import { isComposingKeyboardEvent } from '../../utils/keyboard';
import type {
  LocalDirectory,
  LocalOrgMember,
  LocalOrgUnit,
  User,
  Workspace,
  WorkspaceMember,
  WorkspaceRole,
} from '../../types';
import { ThemeSelect, ThemeSelectOption } from '../ThemeSelect';
import { WorkspaceTimezoneSelect } from './WorkspaceTimezoneSelect';
import { WorkspaceDissolveDialog } from './WorkspaceDissolveDialog';
import { WorkspaceOrgTree } from './org/WorkspaceOrgTree';
import { WorkspaceOrgMemberList } from './org/WorkspaceOrgMemberList';
import { OrgUnitTreeSelect } from './org/OrgUnitTreeSelect';

import { isDefaultWorkspaceName } from '../../utils/workspacePresentation';
import { invoke } from '../../services/api';
import { visiblePolling } from '../../utils/refresh';

interface WorkspaceSyncSummary { localOnly: number; pending: number; rejected: number }

interface WorkspaceSettingsPanelProps {
  workspace: Workspace | null;
  users: User[];
  currentUser: User;
  onWorkspaceUpdated?: (next: Workspace) => void;
  localDirectory?: LocalDirectory;
  onLocalDirectoryChange?: (dir: LocalDirectory) => void;
}

const ROLE_LABEL_KEYS: Record<WorkspaceMember['role'], string> = {
  owner: 'settings:workspaceSettings.role.owner',
  admin: 'settings:workspaceSettings.role.admin',
  member: 'settings:workspaceSettings.role.member',
  guest: 'settings:workspaceSettings.role.guest',
};

export const WorkspaceSettingsPanel: React.FC<WorkspaceSettingsPanelProps> = ({
  workspace,
  users,
  currentUser,
  onWorkspaceUpdated,
  localDirectory = { units: [], members: [] },
  onLocalDirectoryChange,
}) => {
  useLocale();
  const [activeTab, setActiveTab] = useState<'general' | 'users' | 'dissolve'>('general');
  const tabsId = useId();
  const [name, setName] = useState(workspace?.name ?? '');
  const [timezone, setTimezone] = useState(workspace?.timezone ?? '');
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [deliveries, setDeliveries] = useState<Record<string, boolean>>({});
  const [knownCandidates, setKnownCandidates] = useState<User[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [savedAt, setSavedAt] = useState(false);
  const [copiedSlug, setCopiedSlug] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [dissolveOpen, setDissolveOpen] = useState(false);

  // 组织树中当前选中的部门 (null: 根节点全部成员; '__unassigned__': 未分配; 其余为 unitId)
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);

  // 添加成员弹窗状态
  const [showAddMemberModal, setShowAddMemberModal] = useState(false);
  const [selectedAddUserId, setSelectedAddUserId] = useState('');
  const [invitationWorkspaceName, setInvitationWorkspaceName] = useState('');
  const [selectedAddRole, setSelectedAddRole] = useState<WorkspaceRole>('member');
  const [selectedAddUnitId, setSelectedAddUnitId] = useState('');
  const [isAddingMember, setIsAddingMember] = useState(false);

  // 新建部门弹窗状态
  const [createUnitModal, setCreateUnitModal] = useState<{
    isOpen: boolean;
    parentId: string | null;
    unitName: string;
  }>({
    isOpen: false,
    parentId: null,
    unitName: '',
  });

  // 加载工作区成员
  const loadMembers = useCallback(async () => {
    try {
      const list = await ApiService.getWorkspaceMembers(currentUser.id);
      setMembers(list);
    } catch (e) {
      console.warn('Failed to load workspace members:', e);
    }
  }, [currentUser.id]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers, workspace?.id]);

  useEffect(() => {
    setName(workspace?.name ?? '');
    setTimezone(workspace?.timezone ?? '');
    setDissolveOpen(false);
  }, [workspace?.id, workspace?.name, workspace?.timezone]);

  /** 权限判断：所有者或管理员可配置 */
  const canManage = useMemo(() => {
    if (!workspace) return false;
    if (workspace.ownerId === currentUser.id) return true;
    return members.some(
      (m) => m.userId === currentUser.id && m.status === 'member' && (m.role === 'owner' || m.role === 'admin')
    );
  }, [workspace, members, currentUser.id]);

  useEffect(() => {
    let disposed = false;
    setKnownCandidates([]);
    if (canManage && showAddMemberModal) {
      void ApiService.getWorkspaceMemberCandidates(currentUser.id).then(list => {
        if (!disposed) setKnownCandidates(list);
      }).catch(() => {});
    }
    return () => { disposed = true; };
  }, [canManage, showAddMemberModal, workspace?.id, currentUser.id]);

  const isDirty =
    Boolean(workspace) &&
    (name.trim() !== workspace!.name || timezone.trim() !== (workspace!.timezone ?? ''));

  const showNotification = (msg: string, isError = false) => {
    if (isError) {
      setErrorMsg(msg);
      window.setTimeout(() => setErrorMsg(''), 4000);
    } else {
      setSuccessMsg(msg);
      window.setTimeout(() => setSuccessMsg(''), 3000);
    }
  };

  // 保存工作区基本设置
  const handleSave = useCallback(async () => {
    if (!workspace || !name.trim() || isSaving) return;
    setIsSaving(true);
    setErrorMsg('');
    try {
      const next = await ApiService.updateWorkspace(
        { name: name.trim(), timezone: timezone.trim() || workspace.timezone },
        currentUser.id
      );
      onWorkspaceUpdated?.(next);
      setSavedAt(true);
      window.setTimeout(() => setSavedAt(false), 2000);
    } catch (error) {
      showNotification(error instanceof Error ? error.message : String(error), true);
    } finally {
      setIsSaving(false);
    }
  }, [workspace, name, timezone, isSaving, currentUser.id, onWorkspaceUpdated]);

  const handleCopySlug = async () => {
    if (!workspace?.slug) return;
    try {
      await navigator.clipboard.writeText(workspace.slug);
      setCopiedSlug(true);
      window.setTimeout(() => setCopiedSlug(false), 2000);
    } catch (e) {
      console.error(e);
    }
  };

  // 更改成员角色
  const handleRoleChange = async (userId: string, newRole: string) => {
    try {
      await ApiService.updateWorkspaceMemberRole(userId, newRole, currentUser.id);
      setMembers((prev) =>
        prev.map((m) => (m.userId === userId ? { ...m, role: newRole as WorkspaceRole } : m))
      );
      showNotification(tr('settings:workspaceSettings.roleChangeSuccess'));
    } catch (e) {
      showNotification(e instanceof Error ? e.message : String(e), true);
    }
  };

  // 更改成员所属组织
  const handleMemberOrgChange = async (userId: string, newUnitId: string) => {
    const nextMembers = (localDirectory.members || []).filter((m) => m.userId !== userId);
    if (newUnitId) {
      nextMembers.push({ orgUnitId: newUnitId, userId });
    }
    const nextDir: LocalDirectory = { ...localDirectory, members: nextMembers };
    onLocalDirectoryChange?.(nextDir);
    try {
      await ApiService.saveLocalDirectory(nextDir);
      showNotification(tr('settings:workspaceSettings.orgAssignmentUpdated'));
    } catch (e) {
      showNotification(e instanceof Error ? e.message : String(e), true);
    }
  };

  // 移除成员
  const handleRemoveMember = async (userId: string, memberName: string) => {
    if (!window.confirm(`${tr('settings:workspaceSettings.removeMemberConfirm')} (${memberName})`)) {
      return;
    }
    try {
      await ApiService.removeWorkspaceMember(userId, currentUser.id);
      setMembers((prev) => prev.filter((m) => m.userId !== userId));
      // 同时清理组织内该用户映射
      const nextMembers = (localDirectory.members || []).filter((m) => m.userId !== userId);
      const nextDir: LocalDirectory = { ...localDirectory, members: nextMembers };
      onLocalDirectoryChange?.(nextDir);
      void ApiService.saveLocalDirectory(nextDir);
      showNotification(`${tr('settings:workspaceSettings.removeMember')} ${memberName}`);
    } catch (e) {
      showNotification(e instanceof Error ? e.message : String(e), true);
    }
  };

  // 组织树：新建部门
  const handleCreateUnit = (parentId: string | null) => {
    const defaultName = parentId
      ? `子部门 ${(localDirectory.units || []).length + 1}`
      : `部门 ${(localDirectory.units || []).length + 1}`;
    setCreateUnitModal({
      isOpen: true,
      parentId,
      unitName: defaultName,
    });
  };

  const handleConfirmCreateUnit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const unitName = createUnitModal.unitName.trim();
    if (!unitName) return;

    const parentId = createUnitModal.parentId;
    const newUnit: LocalOrgUnit = {
      id: `local-org-${crypto.randomUUID()}`,
      name: unitName,
      parentId,
      sortOrder: (localDirectory.units || []).length,
    };

    const nextUnits = [...(localDirectory.units || []), newUnit];
    const nextDir: LocalDirectory = { ...localDirectory, units: nextUnits };
    onLocalDirectoryChange?.(nextDir);
    setSelectedUnitId(newUnit.id);
    setCreateUnitModal({ isOpen: false, parentId: null, unitName: '' });

    try {
      await ApiService.saveLocalDirectory(nextDir);
      showNotification(`已创建部门: ${newUnit.name}`);
    } catch (err) {
      showNotification(err instanceof Error ? err.message : String(err), true);
    }
  };

  // 组织树：重命名部门
  const handleRenameUnit = async (unitId: string, newName: string) => {
    const nextUnits = (localDirectory.units || []).map((u) =>
      u.id === unitId ? { ...u, name: newName } : u
    );
    const nextDir: LocalDirectory = { ...localDirectory, units: nextUnits };
    onLocalDirectoryChange?.(nextDir);
    try {
      await ApiService.saveLocalDirectory(nextDir);
      showNotification(`部门已更新为: ${newName}`);
    } catch (e) {
      showNotification(e instanceof Error ? e.message : String(e), true);
    }
  };

  // 组织树：删除部门
  const handleDeleteUnit = async (unitId: string) => {
    const targetUnit = (localDirectory.units || []).find((u) => u.id === unitId);
    if (!targetUnit) return;
    if (!window.confirm(tr('settings:workspaceSettings.deleteUnitConfirm'))) {
      return;
    }

    // 级联处理：将其子部门提升到上级
    const replacementParentId = targetUnit.parentId || null;
    const nextUnits = (localDirectory.units || [])
      .map((u) =>
        u.id === targetUnit.id
          ? null
          : u.parentId === targetUnit.id
          ? { ...u, parentId: replacementParentId }
          : u
      )
      .filter((u): u is LocalOrgUnit => u !== null);

    // 清理该部门下的人员映射（自动转为未分配）
    const nextMembers = (localDirectory.members || []).filter((m) => m.orgUnitId !== unitId);

    const nextDir: LocalDirectory = { units: nextUnits, members: nextMembers };
    onLocalDirectoryChange?.(nextDir);
    if (selectedUnitId === unitId) setSelectedUnitId(null);

    try {
      await ApiService.saveLocalDirectory(nextDir);
      showNotification(`已删除部门: ${targetUnit.name}`);
    } catch (e) {
      showNotification(e instanceof Error ? e.message : String(e), true);
    }
  };

  // 添加成员进入工作区
  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invitee || isAddingMember || !canManage || (showInviteName && !invitationWorkspaceName.trim())) return;
    const workspaceName = showInviteName ? invitationWorkspaceName.trim() : undefined;
    setIsAddingMember(true);
    try {
      await ApiService.addWorkspaceMember(invitee.id, selectedAddRole, currentUser.id, workspaceName);

      // 若指定了所属部门
      if (selectedAddUnitId) {
        const nextMembers = (localDirectory.members || []).filter((m) => m.userId !== invitee.id);
        nextMembers.push({ orgUnitId: selectedAddUnitId, userId: invitee.id });
        const nextDir: LocalDirectory = { ...localDirectory, members: nextMembers };
        onLocalDirectoryChange?.(nextDir);
        await ApiService.saveLocalDirectory(nextDir);
      }

      setShowAddMemberModal(false);
      setSelectedAddUserId('');
      setSelectedAddUnitId('');
      setSelectedAddRole('member');
      void loadMembers();
      showNotification(tr('settings:workspaceSettings.memberAddedDelivery'));
    } catch (e) {
      showNotification(e instanceof Error ? e.message : String(e), true);
    } finally {
      setIsAddingMember(false);
    }
  };

  const admittedMembers = useMemo(() => members.filter(member => member.status === 'member'), [members]);
  const candidateUsers = useMemo(
    () => knownCandidates.filter(user => !admittedMembers.some(member => member.userId === user.id)),
    [knownCandidates, admittedMembers],
  );
  const invitee = selectedAddUserId ? candidateUsers.find(user => user.id === selectedAddUserId) : candidateUsers[0];
  const showInviteName = Boolean(workspace && isDefaultWorkspaceName(workspace.name));

  const candidateUserOptions: ThemeSelectOption[] = useMemo(
    () =>
      candidateUsers.map((u) => ({
        value: u.id,
        label: `${u.nickname || u.username} (${u.deviceId || u.ip || '局域网节点'})`,
        tone: 'blue' as const,
      })),
    [candidateUsers]
  );

  const roleSelectOptions: ThemeSelectOption[] = useMemo(
    () => [
      { value: 'admin', label: tr(ROLE_LABEL_KEYS.admin) },
      { value: 'member', label: tr(ROLE_LABEL_KEYS.member) },
      { value: 'guest', label: tr(ROLE_LABEL_KEYS.guest) },
    ],
    []
  );


  const [summary, setSummary] = useState<WorkspaceSyncSummary | null>(null);
  const isOwner = workspace?.ownerId === currentUser.id;
  const visibleTab = activeTab === 'dissolve' && !isOwner ? 'general' : activeTab;
  useEffect(() => {
    setSummary(null);
    if (!workspace?.id || visibleTab !== 'general') return;
    let disposed = false;
    void invoke<WorkspaceSyncSummary>('get_workspace_sync_summary').then(result => {
      if (!disposed && result) setSummary(result);
    }).catch(() => { /* The browser preview has no native sync feed. */ });
    return () => { disposed = true; };
  }, [visibleTab, workspace?.id, currentUser.id]);
  useEffect(() => {
    setDeliveries({});
    if (!canManage || !workspace?.id || visibleTab !== 'users') return;
    let disposed = false;
    const refresh = async () => {
      try {
        const result = await invoke<Record<string, boolean>>('get_workspace_member_deliveries');
        if (!disposed && result) setDeliveries(result);
      } catch {
        // Status stays hidden if a sender cannot query confirmations.
      }
    };
    void refresh();
    const stopPolling = visiblePolling(refresh, 3000);
    return () => { disposed = true; stopPolling(); };
  }, [canManage, visibleTab, workspace?.id]);
  if (!workspace) {
    return <p className="text-xs text-quiet">{tr('settings:workspaceSettings.title')}</p>;
  }
  const tabs = [
    { id: 'general', label: 'settings:workspaceSettings.tabGeneral', Icon: Building2 },
    { id: 'users', label: 'settings:workspaceSettings.tabUsersOrg', Icon: Users },
    { id: 'dissolve', label: 'settings:workspaceSettings.tabDissolve', Icon: ShieldCheck },
  ] as const;
  const visibleTabs = isOwner ? tabs : tabs.slice(0, 2);

  return (
    <div className="workspace-settings-panel flex flex-col space-y-4">
      {/* 消息通知 */}
      {successMsg && (
        <div className="flex items-center gap-2 rounded-xl bg-success/10 border border-success/30 px-3.5 py-2 text-xs text-success animate-in fade-in">
          <Check className="h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl bg-danger/10 border border-danger/30 px-3.5 py-2 text-xs text-danger animate-in fade-in">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div data-glass-host className="workspace-settings-tabs glass-tabs glass-segments sidebar-scroll flex min-w-0 shrink-0 gap-2 overflow-x-auto border-b border-edge" role="tablist" aria-label={tr('settings:workspaceSettings.title')}>
        <UiGlassLens value={visibleTab} />
        {visibleTabs.map(({ id, label, Icon }, index) => (
          <button
            key={id}
            id={`${tabsId}-${id}`}
            type="button"
            role="tab"
            aria-selected={visibleTab === id}
            data-tone={id === 'dissolve' ? 'danger' : undefined}
            tabIndex={visibleTab === id ? 0 : -1}
            onClick={() => setActiveTab(id)}
            onKeyDown={(event) => {
              if (isComposingKeyboardEvent(event.nativeEvent)) return;
              const { key } = event;
              const last = visibleTabs.length - 1;
              let next: number;
              switch (key) {
                case 'ArrowLeft': next = index === 0 ? last : index - 1; break;
                case 'ArrowRight': next = index === last ? 0 : index + 1; break;
                case 'Home': next = 0; break;
                case 'End': next = last; break;
                default: return;
              }
              event.preventDefault();
              const nextTab = visibleTabs[next].id;
              setActiveTab(nextTab);
              document.getElementById(`${tabsId}-${nextTab}`)?.focus();
            }}
            className={`flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 border-transparent px-4 py-2.5 text-xs font-semibold text-sub transition-colors ${
              id === 'dissolve'
                ? 'hover:text-danger aria-selected:border-danger aria-selected:text-danger'
                : 'hover:text-main aria-selected:border-accent aria-selected:text-accent'
            }`}
          >
            {visibleTab === id && <span className="glass-tab-highlight" data-glass-highlight aria-hidden="true" />}
            <Icon className="h-4 w-4" aria-hidden="true" />
            <span>{tr(label)}</span>
            {id === 'users' && (
              <span className="workspace-member-count rounded-full bg-canvas px-1.5 py-0.2 text-caption text-quiet font-mono border border-edge" aria-hidden="true">
                {admittedMembers.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* TAB 1: 常规设置 (网格双卡片布局，彻底优化留白) */}
      {visibleTab === 'general' && (
        <div role="tabpanel" aria-labelledby={`${tabsId}-general`} tabIndex={0} className="space-y-4 animate-in fade-in duration-150">
          <div className="workspace-basics-grid">
            {/* 卡片 1: 工作区基本属性 */}
            <div className="flex flex-col justify-between rounded-2xl border border-edge bg-surface p-4 shadow-2xs space-y-4">
              <div>
                <div className="flex items-center gap-2 pb-2 border-b border-edge/60 mb-3">
                  <Globe className="h-4 w-4 text-accent" />
                  <h4 className="text-xs font-bold text-main">{tr('settings:workspaceSettings.basicAttributes')}</h4>
                </div>

                <div className="space-y-3.5">
                  {/* 工作区名称 */}
                  <div>
                    <label htmlFor="workspace-name" className="mb-1 block text-xs font-semibold text-sub">
                      {tr('settings:workspaceSettings.name')}
                    </label>
                    <input
                      id="workspace-name"
                      type="text"
                      value={name}
                      disabled={!canManage}
                      onChange={(event) => setName(event.target.value)}
                      placeholder={tr('settings:workspaceSettings.workspaceNamePlaceholder')}
                      className="h-9 w-full rounded-xl border border-edge bg-canvas px-3.5 py-1.5 text-xs text-main focus:border-accent focus:outline-none disabled:opacity-60 transition-colors"
                    />
                  </div>

                  {/* 唯一标识 Slug */}
                  <div>
                    <label htmlFor="workspace-slug" className="mb-1 block text-xs font-semibold text-sub">
                      {tr('settings:workspaceSettings.slug')}
                    </label>
                    <div className="relative flex items-center">
                      <input
                        id="workspace-slug"
                        type="text"
                        value={workspace.slug}
                        readOnly
                        className="h-9 w-full rounded-xl border border-edge bg-canvas/60 pl-3.5 pr-9 font-mono text-xs text-quiet focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleCopySlug()}
                        className="absolute right-2.5 text-quiet hover:text-main"
                        title={tr('settings:workspaceSettings.copyIdentifier')}
                      >
                        {copiedSlug ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                    <p className="mt-1 text-meta text-quiet">{tr('settings:workspaceSettings.slugHint')}</p>
                  </div>
                </div>
              </div>

              {/* 保存操作区 */}
              {canManage && (
                <div className="flex items-center gap-3 pt-3 border-t border-edge/60">
                  <UiGlassButton
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={!isDirty || isSaving}
                    className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-on-accent transition-opacity hover:opacity-90 disabled:opacity-50 shadow-soft"
                  >
                    {isSaving && <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" />}
                    {isSaving ? tr('settings:workspaceSettings.saving') : tr('settings:workspaceSettings.save')}
                  </UiGlassButton>
                  {savedAt && (
                    <span className="flex items-center gap-1 text-xs text-success animate-in fade-in">
                      <Check className="h-3.5 w-3.5" /> {tr('settings:workspaceSettings.updated')}
                    </span>
                  )}
                  {isDirty && !savedAt && (
                    <span className="text-meta text-warning">{tr('settings:workspaceSettings.unsavedChanges')}</span>
                  )}
                </div>
              )}
            </div>

            {/* 卡片 2: 时区与运行环境配置 */}
            <div className="flex flex-col justify-between rounded-2xl border border-edge bg-surface p-4 shadow-2xs space-y-4">
              <div>
                <div className="flex items-center gap-2 pb-2 border-b border-edge/60 mb-3">
                  <Network className="h-4 w-4 text-feature" />
                  <h4 className="text-xs font-bold text-main">{tr('settings:workspaceSettings.timezoneAndNetwork')}</h4>
                </div>

                <div className="space-y-3.5">
                  {/* 时区下拉选择器 (带实时时间与搜索) */}
                  <div>
                    <label htmlFor="workspace-timezone-trigger" className="mb-1 block text-xs font-semibold text-sub">
                      {tr('settings:workspaceSettings.timezone')}
                    </label>
                    <WorkspaceTimezoneSelect
                      value={timezone}
                      disabled={!canManage}
                      onChange={(newTz) => setTimezone(newTz)}
                    />
                  </div>

                  {/* 局域网与本地持久化提示 */}
                  <div className="rounded-xl border border-edge/80 bg-canvas/40 p-3 space-y-2 text-meta text-sub">
                    <div className="flex items-center gap-2 font-semibold text-main">
                      <HardDrive className="h-3.5 w-3.5 text-accent" />
                      <span>{tr('settings:workspaceSettings.localFirstTitle')}</span>
                    </div>
                    <p className="leading-relaxed text-quiet">
                      {tr('settings:workspaceSettings.localFirstNote')}
                    </p>
                    {summary && summary.localOnly > 0 && (
                      <p role="status" className="leading-relaxed text-warning">
                        {tr('settings:workspaceSettings.localHistory', { records: summary.localOnly })}
                      </p>
                    )}
                    {summary && (summary.pending > 0 || summary.rejected > 0) && (
                      <p role="status" className="leading-relaxed text-warning">
                        {tr('settings:workspaceSettings.syncReview', { pending: summary.pending, rejected: summary.rejected })}
                      </p>
                    )}
                    <div className="flex items-center justify-between pt-1 border-t border-edge/60 text-caption text-quiet font-mono">
                      <span>{tr('settings:workspaceSettings.nodeIdentifier', { node: currentUser.deviceId || currentUser.ip || 'localhost' })}</span>
                      <span>{tr('settings:workspaceSettings.protocol')}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 工作区资源概览卡片 */}
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-edge/60 text-center">
                <div className="rounded-xl bg-card p-2 border border-edge/50">
                  <div className="text-xs font-mono font-bold text-main">{admittedMembers.length}</div>
                  <div className="text-caption text-quiet">{tr('settings:workspaceSettings.statMembers')}</div>
                </div>
                <div className="rounded-xl bg-card p-2 border border-edge/50">
                  <div className="text-xs font-mono font-bold text-main">
                    {(localDirectory.units || []).length}
                  </div>
                  <div className="text-caption text-quiet">{tr('settings:workspaceSettings.statDepartments')}</div>
                </div>
                <div className="rounded-xl bg-card p-2 border border-edge/50">
                  <div className="text-xs font-mono font-bold text-accent">
                    {members.filter((m) => m.role === 'admin' || m.role === 'owner').length}
                  </div>
                  <div className="text-caption text-quiet">{tr('settings:workspaceSettings.statAdmins')}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {visibleTab === 'dissolve' && (
        <section role="tabpanel" aria-labelledby={`${tabsId}-dissolve`} tabIndex={0} className="rounded-xl border border-danger/30 bg-surface p-4">
          <h4 className="text-xs font-semibold text-danger">{tr('settings:workspaceSettings.dangerZone')}</h4>
          <p className="mt-2 text-xs leading-5 text-sub">{tr('settings:workspaceSettings.dissolveDescription')}</p>
          <button type="button" onClick={() => setDissolveOpen(true)} className="glass-action mt-3 rounded-lg border border-danger/40 px-4 py-2 text-xs font-semibold text-danger hover:bg-danger/10">
            {tr('settings:workspaceSettings.dissolveWorkspace')}
          </button>
        </section>
      )}
      {dissolveOpen && isOwner && (
        <WorkspaceDissolveDialog key={`${workspace.id}:${workspace.name}`} workspace={workspace} currentUserId={currentUser.id} onCancel={() => setDissolveOpen(false)} onDissolved={next => {
          setDissolveOpen(false);
          onWorkspaceUpdated?.(next);
        }} />
      )}

      {/* TAB 2: 用户与组织架构 (一体化左树右人工作台) */}
      {visibleTab === 'users' && (
        <div role="tabpanel" aria-labelledby={`${tabsId}-users`} tabIndex={0} className="workspace-organization rounded-xl border border-edge bg-surface animate-in fade-in duration-150">
          {/* 左侧组织架构树 (占 240px) */}
          <div className="workspace-organization-tree sidebar-scroll border-r border-edge bg-canvas/30 p-4 flex flex-col">
            <WorkspaceOrgTree
              units={localDirectory.units || []}
              members={localDirectory.members || []}
              totalMembersCount={admittedMembers.length}
              selectedUnitId={selectedUnitId}
              onSelectUnit={(unitId) => setSelectedUnitId(unitId)}
              canManage={canManage}
              onCreateUnit={(parentId) => void handleCreateUnit(parentId)}
              onRenameUnit={(unitId, newName) => void handleRenameUnit(unitId, newName)}
              onDeleteUnit={(unitId) => void handleDeleteUnit(unitId)}
            />
          </div>

          {/* 右侧部门成员管理列表 (占剩余空间) */}
          <div className="workspace-organization-members min-w-0 p-4 flex flex-col bg-surface">
            <WorkspaceOrgMemberList
              members={admittedMembers}
              deliveries={deliveries}
              users={users}
              currentUser={currentUser}
              selectedUnitId={selectedUnitId}
              units={localDirectory.units || []}
              orgMembers={localDirectory.members || []}
              canManage={canManage}
              canChangeRoles={isOwner}
              onRoleChange={(userId, role) => void handleRoleChange(userId, role)}
              onOrgChange={(userId, unitId) => void handleMemberOrgChange(userId, unitId)}
              onRemoveMember={(userId, name) => void handleRemoveMember(userId, name)}
              onOpenAddMember={() => {
                setSelectedAddUserId('');
                setInvitationWorkspaceName(workspace?.name ?? '');
                setSelectedAddRole('member');
                // 如果当前正好选中了某个部门，默认预选该部门
                setSelectedAddUnitId(selectedUnitId && selectedUnitId !== '__unassigned__' ? selectedUnitId : '');
                setShowAddMemberModal(true);
              }}
            />
          </div>
        </div>
      )}

      {/* 添加成员浮层弹窗 */}
      {showAddMemberModal && canManage && createPortal(
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-overlay backdrop-blur-sm p-4 animate-in fade-in"
          onClick={(e) => e.stopPropagation()}
        >
          <div data-glass-surface="dialog" role="dialog" aria-modal="true" aria-label={tr('settings:workspaceSettings.addMember')} className="w-full max-w-sm rounded-2xl border border-edge bg-surface p-5 shadow-popover space-y-4">
            <div className="flex items-center justify-between border-b border-edge pb-2.5">
              <h4 className="text-sm font-bold text-main flex items-center gap-2">
                <UserPlus className="h-4 w-4 text-accent" />
                <span>{tr('settings:workspaceSettings.addMember')}</span>
              </h4>
              <button
                type="button"
                onClick={() => setShowAddMemberModal(false)}
                className="text-quiet hover:text-main"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAddMember} className="space-y-3.5">
              <p className="text-xs leading-5 text-sub">{tr('settings:workspaceSettings.managedMembershipHint')}</p>
              {showInviteName && (
                <div>
                  <label htmlFor={`${tabsId}-invite-name`} className="mb-1 block text-xs font-semibold text-sub">
                    {tr('settings:workspaceSettings.invitationWorkspaceName')}
                  </label>
                  <input id={`${tabsId}-invite-name`} required maxLength={120} value={invitationWorkspaceName}
                    onChange={event => setInvitationWorkspaceName(event.target.value)}
                    aria-describedby={`${tabsId}-invite-name-hint`}
                    className="h-8 w-full rounded-lg border border-edge bg-canvas px-2.5 text-xs" />
                  <p id={`${tabsId}-invite-name-hint`} className="mt-1 text-xs text-quiet">
                    {tr('settings:workspaceSettings.invitationWorkspaceNameHint')}
                  </p>
                </div>
              )}
              <div>
                <label className="mb-1 block text-xs font-semibold text-sub">
                  {tr('settings:workspaceSettings.selectUserToAdd')}
                </label>
                {candidateUserOptions.length === 0 ? (
                  <p className="text-xs text-quiet py-2">{tr('settings:workspaceSettings.noAvailableLanUsers')}</p>
                ) : (
                  <ThemeSelect
                    portal
                    value={invitee?.id ?? ''}
                    options={candidateUserOptions}
                    onChange={(val) => setSelectedAddUserId(val)}
                    ariaLabel="选择用户"
                  />
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-sub">分配所属部门</label>
                <OrgUnitTreeSelect
                  portal
                  value={selectedAddUnitId}
                  units={localDirectory.units || []}
                  onChange={(val) => setSelectedAddUnitId(val)}
                  ariaLabel="所属部门"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-sub">
                  {tr('settings:workspaceSettings.initialRole')}
                </label>
                <ThemeSelect
                  portal
                  value={selectedAddRole}
                  options={isOwner ? roleSelectOptions : roleSelectOptions.filter(option => option.value !== 'admin')}
                  onChange={(val) => setSelectedAddRole(val as WorkspaceRole)}
                  ariaLabel="初始角色"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-edge">
                <button
                  type="button"
                  onClick={() => setShowAddMemberModal(false)}
                  className="glass-action rounded-xl border border-edge px-3.5 py-1.5 text-xs text-sub hover:bg-hover"
                >
                  {tr('settings:workspaceSettings.cancel')}
                </button>
                <UiGlassButton
                  type="submit"
                  disabled={!invitee || isAddingMember || (showInviteName && !invitationWorkspaceName.trim())}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-1.5 text-xs font-semibold text-on-accent hover:opacity-90 disabled:opacity-50"
                >
                  {isAddingMember && <Loader2 className="h-3 w-3 motion-safe:animate-spin" />}
                  <span>{tr('settings:workspaceSettings.confirmAdd')}</span>
                </UiGlassButton>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
      {/* 新建部门模态框 */}
      {createUnitModal.isOpen && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay backdrop-blur-sm p-4 animate-in fade-in duration-150"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="w-full max-w-md rounded-2xl border border-edge bg-surface p-6 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-edge pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-feature/10 text-feature flex items-center justify-center border border-feature/20">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-main">
                    {createUnitModal.parentId ? '新建子部门' : '新建部门'}
                  </h3>
                  <p className="text-meta text-sub">
                    {createUnitModal.parentId
                      ? `将在「${(localDirectory.units || []).find((u) => u.id === createUnitModal.parentId)?.name || '上级部门'}」下创建子部门`
                      : '创建新的组织部门，可在部门内分配团队成员'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCreateUnitModal({ isOpen: false, parentId: null, unitName: '' })}
                className="text-quiet hover:text-main p-1 rounded-lg hover:bg-hover transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmCreateUnit} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-sub">
                  部门名称
                </label>
                <input
                  type="text"
                  autoFocus
                  value={createUnitModal.unitName}
                  onChange={(e) =>
                    setCreateUnitModal((prev) => ({ ...prev, unitName: e.target.value }))
                  }
                  placeholder="例如: 研发部、产品设计组"
                  className="w-full rounded-xl border border-edge bg-canvas px-3 py-2 text-xs text-main placeholder:text-muted focus:border-accent focus:outline-hidden"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-edge">
                <button
                  type="button"
                  onClick={() => setCreateUnitModal({ isOpen: false, parentId: null, unitName: '' })}
                  className="glass-action rounded-xl border border-edge px-3.5 py-1.5 text-xs text-sub hover:bg-hover transition-colors"
                >
                  取消
                </button>
                <UiGlassButton
                  type="submit"
                  disabled={!createUnitModal.unitName.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-1.5 text-xs font-semibold text-on-accent hover:opacity-90 disabled:opacity-50 transition-opacity"
                >
                  <span>创建部门</span>
                </UiGlassButton>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
