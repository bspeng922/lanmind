export interface TaskSourceFields {
  creatorId?: string | null;
  assigneeId?: string | null;
}

export function taskSourceKey(task: TaskSourceFields, currentUserId?: string) {
  if (!currentUserId || !task.creatorId?.trim()) return undefined;
  if (task.creatorId === currentUserId) return 'tasks:taskSource.createdByMe';
  if (task.assigneeId === currentUserId) return 'tasks:taskSource.createdBySomeoneElse';
  return undefined;
}
