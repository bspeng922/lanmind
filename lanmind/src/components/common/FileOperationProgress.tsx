import { useId } from 'react';
import { tr } from '../../i18n';
import type { FileProgress } from '../../hooks/useFileProgress';

export function FileOperationProgress({ progress, label }: { progress: FileProgress | null; label: string }) {
  const id = useId();
  if (!progress) return null;
  const { name, index, count, loaded, total } = progress;
  const percent = typeof loaded === 'number' && typeof total === 'number' && total > 0
    ? Math.floor(Math.min(loaded / total, 1) * 100)
    : undefined;

  return <div className="min-w-0 space-y-1 text-xs text-sub">
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
      <span id={id}>{label}</span>
      {name && <span id={`${id}-file`} className="min-w-0 flex-1 truncate" title={name}>{name}</span>}
      {index !== undefined && count !== undefined && count > 1 && (
        <span>{tr('common:fileTransfer.fileCount', { index, count })}</span>
      )}
      {percent !== undefined && <span aria-hidden="true" className="ml-auto tabular-nums">{percent}%</span>}
    </div>
    <progress aria-labelledby={id} aria-describedby={name ? `${id}-file` : undefined} max={100} value={percent} className="block h-1.5 w-full accent-current text-info" />
  </div>;
}
