import { tr } from '../i18n';
import type { Workspace } from '../types';

export function isDefaultWorkspaceName(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  return normalized === '我的工作区' || normalized === 'my workspace';
}

export function workspaceDisplayName(workspace: Workspace, currentUserId?: string): string {
  if (!isDefaultWorkspaceName(workspace.name)) return workspace.name;
  if (workspace.ownerId === currentUserId) return tr('settings:workspaceSettings.personalWorkspace');
  return workspace.ownerName
    ? tr('settings:workspaceSettings.ownedWorkspaceName', { name: workspace.ownerName })
    : tr('settings:workspaceSettings.sharedDefaultName');
}
