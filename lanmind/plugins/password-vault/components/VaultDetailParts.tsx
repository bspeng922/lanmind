/**
 * VaultDetailParts — Entry field displays, URL actions, portaled RecordMoreMenu, FolderEditor, and ReceivePanel.
 *
 * CALLING SPEC:
 *   formatDate(isoString) -> string
 *   <DetailField client entry field value secret? />
 *   <DetailUrls client urls onEdit />
 *   <RecordMoreMenu onClone onMove onDelete />
 *   <FolderEditor client folder data onClose onSaved onDelete />
 *   <ReceivePanel client messageId data onClose onSaved />
 */

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check as CheckIcon,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Folder,
  FolderInput,
  Globe,
  MoreHorizontal,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { tr } from '../../../src/i18n';
import {
  descendants,
  vaultError,
  type VaultClient,
  type VaultEntry,
  type VaultFolder,
  type VaultList,
} from '../client';
import { ErrorLine } from './Panels';
import { Button, Field, FolderSelect, Modal, inputClass } from './ui';

export function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

export function DetailField({
  client,
  entry,
  field,
  value,
  secret = false,
}: {
  client: VaultClient;
  entry: VaultEntry;
  field: string;
  value: string;
  secret?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorNotice, setErrorNotice] = useState('');

  useEffect(() => {
    setVisible(false);
    setCopied(false);
    setErrorNotice('');
  }, [entry.id, value]);

  const copyValue = () => {
    void client
      .call('copy', { id: entry.id, field })
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      })
      .catch((e) => setErrorNotice(vaultError(e)));
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs text-sub font-medium">
        <span>{tr(`vault:${field}`)}</span>
        {copied && (
          <span role="status" className="flex items-center gap-1 text-meta text-accent font-semibold animate-in fade-in">
            <CheckIcon className="h-3 w-3" />
            {tr('vault:copied')}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2 rounded-xl border border-edge bg-surface px-3.5 py-2.5 shadow-soft">
        <pre className="min-w-0 flex-1 whitespace-pre-wrap break-all font-mono text-xs leading-relaxed text-main select-all">
          {secret && !visible ? '••••••••••••••••' : value || '—'}
        </pre>
        <div className="flex items-center gap-1 shrink-0 ml-1">
          {secret && (
            <button
              type="button"
              aria-label={`${tr(visible ? 'vault:hide' : 'vault:reveal')}: ${tr(`vault:${field}`)}`}
              onClick={() => setVisible((v) => !v)}
              className="p-1.5 rounded-lg text-sub hover:text-main hover:bg-hover transition-colors"
            >
              {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          )}
          <button
            type="button"
            disabled={!!entry.deletedAt || !value}
            aria-label={`${tr('vault:copy')}: ${tr(`vault:${field}`)}`}
            onClick={copyValue}
            className="p-1.5 rounded-lg text-sub hover:text-main hover:bg-hover transition-colors disabled:opacity-30"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      {errorNotice && <p role="status" className="text-xs text-danger font-medium">{errorNotice}</p>}
    </div>
  );
}

export function DetailUrls({
  client,
  urls,
  onEdit,
}: {
  client: VaultClient;
  urls: string[];
  onEdit: () => void;
}) {
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const validUrls = urls.map((u) => u.trim()).filter(Boolean);

  const openUrl = (url: string) => {
    const isHttp = /^https?:\/\//i.test(url);
    const fullUrl = isHttp ? url : `https://${url}`;
    void client.call('openUrl', { url: fullUrl }).catch(() => {
      window.open(fullUrl, '_blank', 'noopener,noreferrer');
    });
  };

  const copyUrl = (url: string) => {
    void client
      .call('copyGenerated', { value: url })
      .then(() => {
        setCopiedUrl(url);
        setTimeout(() => setCopiedUrl(null), 2000);
      })
      .catch(() => {
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          navigator.clipboard
            .writeText(url)
            .then(() => {
              setCopiedUrl(url);
              setTimeout(() => setCopiedUrl(null), 2000);
            })
            .catch(() => {});
        }
      });
  };

  if (validUrls.length === 0) {
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs text-sub font-medium">
          <span>{tr('vault:url')}</span>
        </div>
        <div className="flex items-center justify-between gap-2 rounded-xl border border-edge bg-surface px-3.5 py-2.5 shadow-soft">
          <span className="text-xs font-mono text-quiet">—</span>
          <button
            type="button"
            onClick={onEdit}
            className="flex items-center gap-1 text-meta font-semibold text-accent hover:underline transition-colors"
          >
            <Edit3 className="h-3 w-3" />
            <span>{tr('vault:edit')}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs text-sub font-medium">
        <span>{tr('vault:url')}</span>
        {copiedUrl && (
          <span role="status" className="flex items-center gap-1 text-meta text-accent font-semibold animate-in fade-in">
            <CheckIcon className="h-3 w-3" />
            {tr('vault:copied')}
          </span>
        )}
      </div>
      <div className="space-y-2">
        {validUrls.map((url, i) => (
          <div
            key={`${i}:${url}`}
            className="flex items-center justify-between gap-2 rounded-xl border border-edge bg-surface px-3.5 py-2.5 shadow-soft"
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <Globe className="h-3.5 w-3.5 text-sub shrink-0" />
              <button
                type="button"
                onClick={() => openUrl(url)}
                className="truncate text-left text-xs font-medium text-accent hover:underline cursor-pointer"
                title={url}
              >
                {url}
              </button>
            </div>
            <div className="flex items-center gap-1 shrink-0 ml-1">
              <button
                type="button"
                onClick={() => openUrl(url)}
                aria-label={`${tr('vault:openSite')}: ${url}`}
                title={tr('vault:openSite')}
                className="p-1.5 rounded-lg text-sub hover:text-main hover:bg-hover transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label={`${tr('vault:copy')}: ${url}`}
                title={tr('vault:copy')}
                onClick={() => copyUrl(url)}
                className="p-1.5 rounded-lg text-sub hover:text-main hover:bg-hover transition-colors"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function RecordMoreMenu({
  onClone,
  onMove,
  onDelete,
}: {
  onClone: () => void;
  onMove: () => void;
  onDelete: () => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    placement: 'top' | 'bottom';
    theme: string | null;
  } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const closeMenu = () => {
    setIsOpen(false);
    setMenuPos(null);
  };

  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isOpen) {
      closeMenu();
      return;
    }
    const trigger = triggerRef.current;
    const rect = trigger?.getBoundingClientRect();
    if (!rect || !trigger) return;
    const menuWidth = 156;
    const estimatedHeight = 132;
    const spaceBelow = window.innerHeight - rect.bottom;
    const placement = spaceBelow < estimatedHeight + 12 && rect.top > spaceBelow ? 'top' : 'bottom';
    const top = placement === 'top' ? Math.max(8, rect.top - 6) : Math.min(window.innerHeight - 12, rect.bottom + 6);
    const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.right - menuWidth));
    const theme =
      (trigger.closest('[data-theme]') as HTMLElement | null)?.getAttribute('data-theme') ??
      document.documentElement.getAttribute('data-theme');
    setMenuPos({ top, left, placement, theme });
    setIsOpen(true);
  };

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        !triggerRef.current?.contains(event.target as Node) &&
        !(event.target as HTMLElement).closest('.vault-more-menu')
      ) {
        closeMenu();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeMenu();
        triggerRef.current?.focus();
      }
    };
    const closeOnViewport = () => closeMenu();
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', closeOnViewport);
    window.addEventListener('scroll', closeOnViewport, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', closeOnViewport);
      window.removeEventListener('scroll', closeOnViewport, true);
    };
  }, [isOpen]);

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label={tr('vault:moreActions')}
        onClick={toggle}
        className="flex h-8 w-8 items-center justify-center rounded-xl border border-edge bg-surface text-sub hover:text-main hover:bg-hover hover:border-edge-focus transition-all shadow-soft"
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>

      {isOpen &&
        menuPos &&
        createPortal(
          <div data-glass-surface="popover"
            role="menu"
            data-theme={menuPos.theme ?? undefined}
            className={`vault-more-menu fixed z-[99999] min-w-[150px] rounded-2xl border border-subtle bg-surface p-1.5 shadow-popover text-xs select-none ${
              menuPos.placement === 'top' ? 'origin-bottom-right' : 'origin-top-right'
            }`}
            style={{
              top: `${menuPos.top}px`,
              left: `${menuPos.left}px`,
              transform: menuPos.placement === 'top' ? 'translateY(-100%)' : undefined,
              transition: 'none',
            }}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                closeMenu();
                onClone();
              }}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-main hover:bg-hover transition-colors"
            >
              <Copy className="h-3.5 w-3.5 text-sub" />
              <span>{tr('vault:clone')}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                closeMenu();
                onMove();
              }}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-main hover:bg-hover transition-colors"
            >
              <FolderInput className="h-3.5 w-3.5 text-sub" />
              <span>{tr('vault:move')}</span>
            </button>
            <div className="my-1 border-t border-edge/60" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                closeMenu();
                onDelete();
              }}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-danger hover:bg-danger/10 transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{tr('vault:delete')}</span>
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
}

export function FolderEditor({
  client,
  folder,
  data,
  onClose,
  onSaved,
  onDelete,
}: {
  client: VaultClient;
  folder: VaultFolder;
  data: VaultList;
  onClose: () => void;
  onSaved: () => void;
  onDelete: () => void;
}) {
  const [value, setValue] = useState(folder);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  return (
    <Modal
      icon={<Folder className="h-4 w-4" />}
      title={tr(folder.id ? 'vault:renameFolder' : 'vault:newFolder')}
      onClose={onClose}
      footerLeft={
        folder.id ? (
          <Button danger disabled={busy} onClick={onDelete}>
            <Trash2 className="h-3.5 w-3.5 mr-1" />
            {tr('vault:deleteFolder')}
          </Button>
        ) : undefined
      }
      footer={
        <>
          <Button onClick={onClose} className="ui-cancel-button">
            {tr('vault:cancel')}
          </Button>
          <Button type="submit" form="vault-folder-form" primary disabled={busy}>
            {tr('vault:save')}
          </Button>
        </>
      }
    >
      <form
        id="vault-folder-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          void client
            .call('saveFolder', { folder: value })
            .then(onSaved)
            .catch((e) => setError(vaultError(e)))
            .finally(() => setBusy(false));
        }}
      >
        <Field label={tr('vault:name')} required>
          <input
            className={inputClass}
            required
            maxLength={256}
            value={value.name}
            onChange={(e) => setValue((v) => ({ ...v, name: e.target.value }))}
            placeholder={tr('vault:name')}
          />
        </Field>
        <Field label={tr('vault:parentFolder')}>
          <FolderSelect
            value={value.parentId}
            folders={data.folders}
            emptyLabel={tr('vault:rootFolder')}
            exclude={folder.id ? descendants(data.folders, folder.id) : undefined}
            onChange={(parentId) => setValue((v) => ({ ...v, parentId }))}
          />
        </Field>
        <ErrorLine error={error} />
      </form>
    </Modal>
  );
}

export function ReceivePanel({
  client,
  messageId,
  data,
  onClose,
  onSaved,
}: {
  client: VaultClient;
  messageId: string;
  data: VaultList;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [entry, setEntry] = useState<VaultEntry | null>(null);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);

  useEffect(() => {
    let active = true;
    void client
      .call<VaultEntry>('receive', { messageId })
      .then((entry) => {
        if (active) setEntry(entry);
      })
      .catch((e) => {
        if (active) setError(vaultError(e));
      });
    return () => {
      active = false;
    };
  }, [client, messageId]);

  return (
    <Modal
      icon={<ShieldCheck className="h-4 w-4 text-accent" />}
      title={tr('vault:shareCard')}
      description={tr('vault:saveShare')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} className="ui-cancel-button">
            {tr('vault:cancel')}
          </Button>
          <Button
            disabled={busy || !entry}
            primary
            onClick={() => {
              setBusy(true);
              void client
                .call('saveShare', { messageId, folderId })
                .then(onSaved)
                .catch((e) => setError(vaultError(e)))
                .finally(() => setBusy(false));
            }}
          >
            {tr('vault:saveShare')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <ErrorLine error={error} />
        {entry && (
          <>
            <div className="rounded-xl border border-edge bg-surface/50 p-4 space-y-2">
              <h3 className="font-bold text-main">{entry.name}</h3>
              {entry.urls.length > 0 && <p className="break-all text-xs text-sub">{entry.urls.join('\n')}</p>}
              {entry.username && <p className="text-xs font-mono text-accent">{entry.username}</p>}
            </div>

            {entry.kind === 'ssh' ? (
              <div className="rounded-xl border border-edge bg-surface/50 p-4 space-y-2">
                <pre className="whitespace-pre-wrap break-all font-mono text-xs">{entry.publicKey}</pre>
                <p className="break-all text-meta text-sub font-mono">{entry.fingerprint}</p>
              </div>
            ) : (
              entry.password && (
                <div>
                  <Field label={tr('vault:password')}>
                    <div className="flex gap-2">
                      <input
                        type={show ? 'text' : 'password'}
                        readOnly
                        value={entry.password}
                        className={`${inputClass} flex-1 font-mono`}
                        autoComplete="off"
                      />
                      <Button onClick={() => setShow((v) => !v)}>
                        {show ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        {tr(show ? 'vault:hide' : 'vault:reveal')}
                      </Button>
                    </div>
                  </Field>
                </div>
              )
            )}
            <Field label={tr('vault:folder')}>
              <FolderSelect folders={data.folders} value={folderId} onChange={setFolderId} />
            </Field>
          </>
        )}
      </div>
    </Modal>
  );
}
