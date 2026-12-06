import { UserRound, UserRoundPlus } from 'lucide-react';
import { tr } from '../../i18n';
import { taskSourceKey, type TaskSourceFields } from '../../utils/taskSource';

interface TaskSourceLabelProps {
  task: TaskSourceFields;
  currentUserId?: string;
  compact?: boolean;
}

export function TaskSourceLabel({ task, currentUserId, compact = false }: TaskSourceLabelProps) {
  const sourceKey = taskSourceKey(task, currentUserId);
  if (!sourceKey) return null;
  const label = tr(sourceKey);

  if (compact) {
    const Icon = sourceKey === 'tasks:taskSource.createdByMe' ? UserRound : UserRoundPlus;
    return (
      <span className="inline-flex shrink-0 items-center" title={label}>
        <Icon size={12} aria-hidden="true" />
        <span className="sr-only">{label}</span>
      </span>
    );
  }

  return (
    <span className="inline-block w-fit max-w-full rounded bg-hover px-1.5 py-0.5 text-[length:var(--font-size-meta)] leading-tight text-sub">
      {label}
    </span>
  );
}
