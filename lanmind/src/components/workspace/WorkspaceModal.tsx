/**
 * WorkspaceModal — 工作区管理与组织架构配置独立弹窗。
 *
 * CALLING SPEC:
 *   <WorkspaceModal
 *     isOpen={boolean}
 *     onClose={() => void}
 *     workspace={workspace}
 *     users={users}
 *     currentUser={currentUser}
 *     onWorkspaceUpdated={(ws) => void}
 *     localDirectory={localDirectory}
 *     onLocalDirectoryChange={(dir) => void}
 *   />
 */

import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Globe, X } from 'lucide-react';
import { tr, useLocale } from '../../i18n';
import type { LocalDirectory, User, Workspace } from '../../types';
import { WorkspaceSettingsPanel } from './WorkspaceSettingsPanel';

interface WorkspaceModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspace: Workspace | null;
  users: User[];
  currentUser: User;
  onWorkspaceUpdated?: (next: Workspace) => void;
  localDirectory?: LocalDirectory;
  onLocalDirectoryChange?: (dir: LocalDirectory) => void;
}

export const WorkspaceModal: React.FC<WorkspaceModalProps> = ({
  isOpen,
  onClose,
  workspace,
  users,
  currentUser,
  onWorkspaceUpdated,
  localDirectory,
  onLocalDirectoryChange,
}) => {
  useLocale();

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr('settings:workspaceSettings.title')}
      onClick={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay backdrop-blur-sm p-4"
    >
      <div
        data-glass-surface="dialog"
        className="workspace-dialog relative flex max-h-[88vh] w-full flex-col rounded-2xl border border-edge bg-surface shadow-popover animate-in fade-in zoom-in-95 duration-150 overflow-hidden"
      >
        {/* Header */}
        <header className="workspace-dialog-header flex shrink-0 items-center justify-between gap-3 border-b border-edge px-5 py-3 bg-card/40">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <span className="workspace-dialog-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent border border-accent/20">
              {workspace?.logo ? (
                <img src={workspace.logo} alt="" className="h-full w-full object-cover rounded-lg" />
              ) : (
                <Globe className="h-4 w-4" />
              )}
            </span>
            <div className="min-w-0">
              <h2 className="text-section font-semibold text-main flex flex-wrap items-center gap-2 break-words">
                {workspace?.name || tr('settings:workspaceSettings.title')}
                <span className="rounded bg-accent/10 px-1.5 py-0.5 text-caption font-medium text-accent">
                  {tr('settings:workspaceSettings.managementBadge')}
                </span>
              </h2>
              <p className="mt-1 text-meta text-sub">
                {tr('settings:workspaceSettings.managementSubtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="ui-icon-button text-sub hover:bg-hover hover:text-main transition-colors"
            title={tr('common:header.close')}
            aria-label={tr('common:header.closeWindow')}
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Body */}
        <main className="workspace-dialog-body min-h-0 min-w-0 flex-1 overflow-y-auto p-5">
          <WorkspaceSettingsPanel
            workspace={workspace}
            users={users}
            currentUser={currentUser}
            onWorkspaceUpdated={onWorkspaceUpdated}
            localDirectory={localDirectory}
            onLocalDirectoryChange={onLocalDirectoryChange}
          />
        </main>
      </div>
    </div>,
    document.body
  );
};
