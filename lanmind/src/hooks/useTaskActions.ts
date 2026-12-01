/**
 * useTaskActions — Encapsulates task update, deletion, duplication, and save CRUD handlers plus permissions.
 *
 * CALLING SPEC:
 *   canWriteTask(task, userId, projects) -> boolean
 *   useTaskActions(params) -> { handleUpdateTask, handleDeleteTask, taskDeleteConfirmation, handleDuplicateTask, handleSaveTask }
 */

import type React from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { tr } from '../i18n';
import { ApiService } from '../services/api';
import type { Project, Task } from '../types';
import { calculateNextDueDate } from '../utils/recurrence';
import { calculateReminderTime, inferReminderMinutes } from '../utils/taskDateTime';
import { buildTaskDuplicate } from '../utils/taskDuplicate';
import { scopedStorageKey } from '../utils/workspaceContext';
import type { MainView } from '../components/Sidebar';
import { useTaskDeletion } from './useTaskDeletion';

export const canWriteTask = (task: Task, userId: string, projects: Project[]): boolean => {
  const project = task.projectId
    ? projects.find((item) => item.id === task.projectId)
    : undefined;
  const isProjectAdmin = Boolean(
    project && (project.createdBy === userId || project.admins.includes(userId)),
  );
  if (isProjectAdmin) return true;
  if (task.creatorId === userId || task.assigneeId === userId) return true;
  if (task.projectId && task.isShared) {
    return Boolean(
      project &&
      (project.createdBy === userId ||
        project.admins.includes(userId) ||
        project.members.includes(userId)),
    );
  }
  return !task.isShared && (task.sharedWith || []).includes(userId);
};

export interface UseTaskActionsParams {
  tasks: Task[];
  projects: Project[];
  currentUserId: string;
  taskToEdit: Task | null;
  setTasks: React.Dispatch<React.SetStateAction<Task[]>>;
  refreshAllData: () => Promise<void>;
  setTaskRecycleProject: React.Dispatch<React.SetStateAction<string | null>>;
  setSelectedProjectId: React.Dispatch<React.SetStateAction<string | null>>;
  setCurrentView: React.Dispatch<React.SetStateAction<MainView>>;
}

export function useTaskActions({
  tasks,
  projects,
  currentUserId,
  taskToEdit,
  setTasks,
  refreshAllData,
  setTaskRecycleProject,
  setSelectedProjectId,
  setCurrentView,
}: UseTaskActionsParams) {
  const handleUpdateTask = async (id: string, updates: Partial<Task>) => {
    try {
      const targetTask = tasks.find((t) => t.id === id);
      if (targetTask && !canWriteTask(targetTask, currentUserId, projects)) return;
      const updatedTask = await ApiService.updateTask(id, updates, currentUserId);
      setTasks((previous) => previous.map((task) => (task.id === updatedTask.id ? updatedTask : task)));
      if (
        !isTauri() &&
        targetTask &&
        updates.status === 'completed' &&
        targetTask.status !== 'completed' &&
        updatedTask.recurrence &&
        updatedTask.recurrence !== 'none'
      ) {
        const nextDueDate = calculateNextDueDate(
          updatedTask.dueDate,
          updatedTask.recurrence,
          updatedTask.recurrenceRule,
          new Date(),
        );
        const reminderMinutes = inferReminderMinutes(updatedTask.dueDate, updatedTask.reminderTime);
        await ApiService.createTask(
          {
            title: updatedTask.title,
            description: updatedTask.description,
            priority: updatedTask.priority,
            status: 'todo',
            dueDate: nextDueDate,
            reminderTime: calculateReminderTime(nextDueDate, reminderMinutes),
            recurrence: updatedTask.recurrence,
            recurrenceRule: updatedTask.recurrenceRule || null,
            creatorId: updatedTask.creatorId,
            assigneeId: updatedTask.assigneeId,
            projectId: updatedTask.projectId,
            isShared: updatedTask.isShared,
            sharedWith: updatedTask.sharedWith || [],
            subtasks: (updatedTask.subtasks || []).map((subtask) => ({ ...subtask, completed: false })),
            tags: updatedTask.tags || [],
          },
          currentUserId,
        );
      }
      void refreshAllData();
    } catch (e) {
      console.error('Failed to update task', e);
    }
  };

  const { requestDelete: handleDeleteTask, confirmation: taskDeleteConfirmation } = useTaskDeletion({
    tasks,
    projects,
    userId: currentUserId,
    setTasks,
    refresh: refreshAllData,
    onOpenRecycle: () => {
      setTaskRecycleProject(null);
      setSelectedProjectId(null);
      setCurrentView('task_recycle');
    },
  });

  const handleDuplicateTask = async (source: Task) => {
    if (!canWriteTask(source, currentUserId, projects)) return;
    try {
      const copy = buildTaskDuplicate(source, tasks, currentUserId);
      const duplicate = await ApiService.saveTaskWithChildren(null, copy.task, copy.childTasks, [], currentUserId);
      setTasks((previous) => [duplicate, ...previous]);
      void refreshAllData();
    } catch (error) {
      console.error('Failed to duplicate task', error);
    }
  };

  const handleSaveTask = async (taskData: any) => {
    try {
      const { childTasks = [], detachedChildIds = [], ...taskPayload } = taskData || {};
      if (taskToEdit && !canWriteTask(taskToEdit, currentUserId, projects)) {
        throw new Error(tr('common:app.youDoNotHavePermissionToEdit'));
      }
      const saved = await ApiService.saveTaskWithChildren(
        taskToEdit?.id || null,
        taskPayload,
        childTasks,
        detachedChildIds,
        currentUserId,
        taskToEdit?.version,
      );
      localStorage.removeItem(scopedStorageKey(`lanmind_task_attachments:${saved.id}`));
      setTasks((previous) => [saved, ...previous.filter((task) => task.id !== saved.id)]);
      await refreshAllData();
    } catch (e) {
      console.error('Failed to save task', e);
      throw e;
    }
  };

  return {
    handleUpdateTask,
    handleDeleteTask,
    taskDeleteConfirmation,
    handleDuplicateTask,
    handleSaveTask,
  };
}
