/**
 * VaultDialogs — Consolidated modals and confirmations for unlocked VaultApp.
 *
 * CALLING SPEC:
 *   <VaultDialogs ... />
 */

import React from 'react';
import { AlertTriangle, FolderInput, Trash2 } from 'lucide-react';
import { tr } from '../../../src/i18n';
import type { User } from '../../../src/types';
import type { VaultClient, VaultEntry, VaultFolder, VaultList } from '../client';
import { DestroyVaultModal } from './DestroyVaultModal';
import { EditPanel, GeneratorPanel, SettingsPanel, SharePanel, TransferPanel } from './Panels';
import { FolderEditor, ReceivePanel } from './VaultDetailParts';
import { Button, Check, Field, FolderSelect, Modal } from './ui';

interface VaultDialogsProps {
  client: VaultClient;
  data: VaultList;
  users: User[];
  currentUserId: string;
  entry: VaultEntry | null;
  edit: VaultEntry | null;
  panel: 'generator' | 'settings' | 'import' | 'export' | 'share' | 'destroy' | null;
  folder: VaultFolder | null;
  deleteFolder: VaultFolder | null;
  deleteRecords: boolean;
  confirm: 'delete' | 'purge' | null;
  move: boolean;
  moveTo: string | null;
  selected: string[];
  visible: VaultList['entries'];
  folderIds: Set<string>;
  busy: boolean;
  incomingMessageId?: string | null;
  onShareHandled?: () => void;
  onSetEdit: (entry: VaultEntry | null) => void;
  onCloseEdit: () => void;
  onClosePanel: () => void;
  onSetFolder: (folder: VaultFolder | null) => void;
  onSetDeleteFolder: (folder: VaultFolder | null) => void;
  onSetDeleteRecords: (checked: boolean) => void;
  onSetConfirm: (c: 'delete' | 'purge' | null) => void;
  onSetMove: (m: boolean) => void;
  onSetMoveTo: (id: string | null) => void;
  onSetSelected: (ids: string[]) => void;
  onSetEntry: (entry: VaultEntry | null) => void;
  onSetView: (view: string) => void;
  onOpenEntry: (id: string) => void;
  onRefresh: () => Promise<void>;
  onRun: (operation: () => Promise<void>) => Promise<void>;
}

export const VaultDialogs: React.FC<VaultDialogsProps> = ({
  client,
  data,
  users,
  currentUserId,
  entry,
  edit,
  panel,
  folder,
  deleteFolder,
  deleteRecords,
  confirm,
  move,
  moveTo,
  selected,
  visible,
  folderIds,
  busy,
  incomingMessageId,
  onShareHandled,
  onSetEdit,
  onCloseEdit,
  onClosePanel,
  onSetFolder,
  onSetDeleteFolder,
  onSetDeleteRecords,
  onSetConfirm,
  onSetMove,
  onSetMoveTo,
  onSetSelected,
  onSetEntry,
  onSetView,
  onOpenEntry,
  onRefresh,
  onRun,
}) => (
  <>
    {edit && (
      <EditPanel
        client={client}
        initial={edit}
        data={data}
        onClose={onCloseEdit}
        onSaved={(id) => {
          onSetEdit(null);
          void onRefresh();
          onOpenEntry(id);
        }}
      />
    )}
    {panel === 'generator' && (
      <GeneratorPanel client={client} initial={data.policy} idleMinutes={data.idleMinutes} onClose={onClosePanel} />
    )}
    {panel === 'settings' && <SettingsPanel client={client} data={data} onClose={onClosePanel} />}
    {(panel === 'import' || panel === 'export') && (
      <TransferPanel
        client={client}
        direction={panel}
        ids={selected.length ? selected : entry ? [entry.id] : []}
        visibleIds={visible.map((e) => e.id)}
        allowSshExport={
          selected.length
            ? selected.length === 1 && data.entries.find((e) => e.id === selected[0])?.kind === 'ssh'
            : entry?.kind === 'ssh'
        }
        onClose={onClosePanel}
      />
    )}
    {panel === 'share' && entry && (
      <SharePanel client={client} entry={entry} users={users} currentUserId={currentUserId} onClose={onClosePanel} />
    )}
    {panel === 'destroy' && <DestroyVaultModal isOpen onClose={onClosePanel} client={client} />}
    {folder && (
      <FolderEditor
        folder={folder}
        data={data}
        client={client}
        onClose={() => onSetFolder(null)}
        onDelete={() => {
          onSetDeleteFolder(folder);
          onSetFolder(null);
          onSetDeleteRecords(false);
        }}
        onSaved={() => {
          onSetFolder(null);
          void onRefresh();
        }}
      />
    )}
    {deleteFolder && (
      <Modal
        icon={<Trash2 className="h-4 w-4 text-danger" />}
        title={tr('vault:deleteFolder')}
        description={tr('vault:deleteFolderHelp')}
        onClose={() => onSetDeleteFolder(null)}
        footer={
          <>
            <Button onClick={() => onSetDeleteFolder(null)} className="ui-cancel-button">
              {tr('vault:cancel')}
            </Button>
            <Button
              danger
              disabled={busy}
              onClick={() =>
                void onRun(async () => {
                  await client.call('deleteFolder', { id: deleteFolder.id, deleteEntries: deleteRecords });
                  onSetDeleteFolder(null);
                  onSetView('all');
                  await onRefresh();
                })
              }
            >
              {tr('vault:delete')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-xs text-sub leading-relaxed">{tr('vault:deleteFolderHelp')}</p>
          <p className="text-xs font-semibold text-main">
            {tr('vault:affectedRecords', {
              count: data.entries.filter((e) => e.folderId && folderIds.has(e.folderId)).length,
            })}
          </p>
          <Check label={tr('vault:deleteFolderRecords')} checked={deleteRecords} onChange={onSetDeleteRecords} />
        </div>
      </Modal>
    )}
    {confirm && entry && (
      <Modal
        icon={<AlertTriangle className="h-4 w-4 text-danger" />}
        title={tr(`vault:${confirm}`)}
        onClose={() => onSetConfirm(null)}
        footer={
          <>
            <Button onClick={() => onSetConfirm(null)} className="ui-cancel-button">
              {tr('vault:cancel')}
            </Button>
            <Button
              danger
              disabled={busy}
              onClick={() =>
                void onRun(async () => {
                  await client.call(confirm, { id: entry.id, revision: entry.revision });
                  onSetConfirm(null);
                  onSetEntry(null);
                  await onRefresh();
                })
              }
            >
              {tr(`vault:${confirm}`)}
            </Button>
          </>
        }
      >
        <p className="text-xs leading-relaxed text-sub">
          {tr(confirm === 'delete' ? 'vault:deleteConfirm' : 'vault:purgeConfirm')}
        </p>
      </Modal>
    )}
    {move && (
      <Modal
        icon={<FolderInput className="h-4 w-4" />}
        title={tr('vault:move')}
        onClose={() => onSetMove(false)}
        footer={
          <>
            <Button onClick={() => onSetMove(false)} className="ui-cancel-button">
              {tr('vault:cancel')}
            </Button>
            <Button
              primary
              disabled={busy}
              onClick={() =>
                void onRun(async () => {
                  await client.call('move', { ids: selected, folderId: moveTo });
                  onSetMove(false);
                  onSetSelected([]);
                  onSetEntry(null);
                  await onRefresh();
                })
              }
            >
              {tr('vault:move')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label={tr('vault:folder')}>
            <FolderSelect folders={data.folders} value={moveTo} onChange={onSetMoveTo} />
          </Field>
        </div>
      </Modal>
    )}
    {incomingMessageId && (
      <ReceivePanel
        client={client}
        messageId={incomingMessageId}
        data={data}
        onClose={() => onShareHandled?.()}
        onSaved={() => {
          onShareHandled?.();
          void onRefresh();
        }}
      />
    )}
  </>
);
