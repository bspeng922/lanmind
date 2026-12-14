import { scopedStorageKey } from "../utils/workspaceContext";
import { tr, useLocale } from "../i18n";
import React, { useEffect, useState } from 'react';
import { CheckSquare, Edit2, FileText, Link2, Paperclip, X } from 'lucide-react';
import { Project, Task, TaskAttachment, TaskComment, User, WorkItemState } from '../types';
import { ApiService } from '../services/api';
import { TaskMarkdown } from './TaskMarkdown';
import { TaskComments } from './TaskComments';
import { TaskSourceLabel } from './task/TaskSourceLabel';
const FilePreviewModal = React.lazy(() => import('./FilePreviewModal').then(({ FilePreviewModal }) => ({ default: FilePreviewModal })));
import { formatTaskDueDate } from '../utils/taskDateTime';
import { reconcileTaskChecklist } from '../utils/taskChecklist';
import { isCompleted, resolveTaskGroup, resolveTaskStateName } from '../utils/workItemState';

export const TaskInfoModal: React.FC<{ task: Task | null; currentUserId?: string; users: User[]; projects: Project[]; tasks: Task[]; canEdit: boolean; onClose: () => void; onEdit: (task: Task) => void; onOpen: (task: Task) => void; states?: WorkItemState[] }> = ({ task, currentUserId, users, projects, tasks, canEdit, onClose, onEdit, onOpen, states = [] }) => {
  useLocale();
  const [preview, setPreview] = useState<TaskAttachment | null>(null);
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [commentError, setCommentError] = useState('');
  const [commentsLoading, setCommentsLoading] = useState(false);
  useEffect(() => {
    let disposed = false;
    setComments([]); setCommentError('');
    setCommentsLoading(Boolean(task && currentUserId));
    if (task && currentUserId) void ApiService.getTaskComments(task.id, currentUserId).then((items) => { if (!disposed) setComments(items); }).catch(() => { if (!disposed) setCommentError(tr("tasks:taskInfoModal.couldNotLoadComments")); }).finally(() => { if (!disposed) setCommentsLoading(false); });
    return () => { disposed = true; };
  }, [task?.id, currentUserId]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !preview) { event.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [onClose, preview]);
  const children = task ? tasks.filter((item) => item.parentTaskId === task.id) : [];
  const stateDef = (item: Pick<Task, 'stateId' | 'stateGroup' | 'status'>) => (item.stateId ? states.find((state) => state.id === item.stateId) : undefined) ?? null;
  /** 状态点色：状态自定义色优先，其次按状态组取基准色。 */
  const stateColor = (item: Pick<Task, 'stateId' | 'stateGroup' | 'status'>) => stateDef(item)?.color ?? `var(--state-${resolveTaskGroup(item, states)})`;
  const attachments: TaskAttachment[] = task?.attachments?.length ? task.attachments : (() => {
    try { const stored = JSON.parse(localStorage.getItem(scopedStorageKey(`lanmind_task_attachments:${task?.id}`)) || '[]'); return Array.isArray(stored) ? stored : []; } catch { return []; }
  })();
  return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-overlay p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={tr("tasks:taskInfoModal.taskDetails")} onClick={(event) => { event.stopPropagation(); if (event.target === event.currentTarget && !preview) onClose(); }}>
    <section data-glass-surface="dialog" className="desktop-cal-task-info-modal glass-panel flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-edge bg-surface shadow-popover">
      <header className="flex items-center justify-between gap-3 border-b border-edge px-5 py-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-main"><CheckSquare className="h-4 w-4 text-info" />{tr("tasks:taskInfoModal.taskDetails")}</h2>
        <div className="flex items-center gap-2">{task && canEdit && <button type="button" onClick={() => onEdit(task)} className="glass-action inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-sub hover:bg-hover"><Edit2 className="h-3.5 w-3.5" />{tr("tasks:taskInfoModal.editTask")}</button>}<button type="button" onClick={onClose} title={tr("tasks:taskInfoModal.closeTaskDetails")} aria-label={tr("tasks:taskInfoModal.closeTaskDetails")} className="ui-modal-close-btn"><X className="h-4 w-4" /></button></div>
      </header>
      {!task ? <p className="px-5 py-12 text-center text-xs text-sub">{tr("tasks:taskInfoModal.taskNotFoundOrAccessDenied")}</p> : <div className="min-h-0 space-y-5 overflow-y-auto px-5 py-5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="break-words text-lg font-semibold text-main">{task.title}</h3>
          <TaskSourceLabel task={task} currentUserId={currentUserId} />
        </div>
        <dl className="grid grid-cols-2 gap-x-5 gap-y-3 border-y border-edge py-4 text-xs sm:grid-cols-3">
          {[[tr("tasks:taskInfoModal.status"), <span key="state" className="inline-flex items-center gap-1.5"><span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: stateColor(task) }} aria-hidden="true" />{resolveTaskStateName(task, states)}</span>], [tr("tasks:taskInfoModal.priority"), task.priority], [tr("tasks:taskInfoModal.progress"), `${task.progress ?? (isCompleted(task, states) ? 100 : 0)}%`], [tr("tasks:taskInfoModal.project"), projects.find((item) => item.id === task.projectId)?.name || tr("tasks:taskInfoModal.personalTask")], [tr("tasks:taskInfoModal.assignee"), users.find((item) => item.id === task.assigneeId)?.nickname || task.assigneeId], [tr("tasks:taskInfoModal.due"), task.dueDate ? formatTaskDueDate(task.dueDate) : tr("tasks:taskInfoModal.notSet")]].map(([label, value]) => <div key={label as string} className="min-w-0"><dt className="mb-1 text-quiet">{label as string}</dt><dd className="break-words text-main">{value as React.ReactNode}</dd></div>)}
        </dl>
        <TaskMarkdown value={reconcileTaskChecklist(task.description || '', task.subtasks || []).description} attachments={attachments} />
        {children.length > 0 && <div className="space-y-2 border-t border-edge pt-4">
          <h4 className="flex items-center gap-1.5 text-xs font-semibold text-sub"><Link2 className="h-3.5 w-3.5" />{tr("tasks:taskInfoModal.childTasks")}</h4>
          {children.map((child) => (
            <button key={child.id} type="button" onClick={() => onOpen(child)} className="flex w-full flex-wrap items-center gap-2 border-b border-edge py-2 text-left text-xs">
              <span className="min-w-0 flex-1 truncate text-info">{child.title}</span>
              <TaskSourceLabel task={child} currentUserId={currentUserId} />
              <span className="inline-flex shrink-0 items-center gap-1.5 text-quiet"><span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: stateColor(child) }} aria-hidden="true" />{resolveTaskStateName(child, states)}</span>
            </button>
          ))}
        </div>}
        {attachments.length > 0 && <div className="space-y-2 border-t border-edge pt-4"><h4 className="flex items-center gap-1.5 text-xs font-semibold text-sub"><Paperclip className="h-3.5 w-3.5" />{tr("tasks:taskInfoModal.attachments")}</h4>{attachments.map((file) => <button key={file.id} type="button" onClick={() => setPreview(file)} className="flex w-full items-center gap-2 py-1.5 text-left text-xs text-info"><FileText className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{file.name}</span></button>)}</div>}
        {currentUserId && <TaskComments comments={comments} users={users} currentUserId={currentUserId} loading={commentsLoading} error={commentError} />}
      </div>}
    </section>
    {preview && (
      <React.Suspense fallback={null}>
        <FilePreviewModal name={preview.name} type={preview.type} dataUrl={preview.dataUrl} onClose={() => setPreview(null)} />
      </React.Suspense>
    )}
  </div>;
};
