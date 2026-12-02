import { useId } from 'react';
import { tr } from '../../i18n';
import type { FileProgress } from '../../hooks/useFileProgress';
import { formatFileSize } from '../../utils/fileTransfer';

export function FileOperationProgress({ progress, label }: { progress: FileProgress | null; label: string }) {
  const id = useId();
  if (!progress) return null;
  const { name, index, count, loaded, total } = progress;
  const transfer = typeof loaded === 'number' && Number.isFinite(loaded)
    && typeof total === 'number' && Number.isFinite(total) && total > 0
    ? { loaded: Math.min(Math.max(loaded, 0), total), total }
    : null;
  const percent = transfer ? Math.floor(transfer.loaded / transfer.total * 100) : undefined;
  const position = index !== undefined && count !== undefined && count > 1
    ? tr('common:fileTransfer.fileCount', { index, count })
    : null;

  return <div className="min-w-0 rounded-lg border border-edge bg-surface px-3 py-2.5 text-xs">
    <div className="flex items-baseline justify-between gap-3">
      <span id={id} className="font-semibold text-main">{label}</span>
      {percent !== undefined && <span aria-hidden="true" className="shrink-0 font-semibold tabular-nums text-accent-text">{percent}%</span>}
    </div>
    <progress aria-labelledby={id} aria-describedby={name ? `${id}-file` : undefined}
      max={100} value={percent} className="file-operation-progress-bar mt-2" />
    {(name || position || transfer) && <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-caption text-sub">
      {name && <bdi id={`${id}-file`} className="min-w-0 flex-[1_1_7rem] truncate" title={name}>{name}</bdi>}
      {position && <span className="shrink-0">{position}</span>}
      {transfer && <span className="ms-auto shrink-0 tabular-nums">{formatFileSize(transfer.loaded)} / {formatFileSize(transfer.total)}</span>}
    </div>}
  </div>;
}
