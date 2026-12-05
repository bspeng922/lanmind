import React from 'react';
import { createRoot } from 'react-dom/client';
import { LLMReportStudio } from '../../src/components/LLMReportStudio';
import { ThemeProvider } from '../../src/context/ThemeContext';
import { setLocalePreference } from '../../src/i18n';
import { ApiService } from '../../src/services/api';
import type { Project, ReportGenerationRequest, Task, User } from '../../src/types';
import { getReportDateRange } from '../../src/utils/reportDateRange';
import '../../src/index.css';

const currentUser = { id: 'alice', nickname: 'Alice' } as User;
const projects = [{ id: 'product', name: 'Product' }, { id: 'ops', name: 'Operations' }] as Project[];
const { startDate: today } = getReportDateRange('daily');
const tomorrow = getReportDateRange('daily', new Date(Date.now() + 86400000)).startDate;
const base: Task = {
  id: 'plan', title: 'Review interface', description: 'First line\nExample with a comma, and "quotes".',
  projectId: 'product', priority: 'P2', status: 'todo', creatorId: 'alice', assigneeId: 'alice',
  dueDate: tomorrow, isShared: false, sharedWith: [], subtasks: [], tags: ['planning'],
  createdAt: `${today}T12:00:00`, updatedAt: `${today}T12:00:00`, version: 1,
};
const tasks: Task[] = [
  base,
  { ...base, id: 'done', title: '="Delivered"', status: 'completed', dueDate: today },
  { ...base, id: 'excluded', title: 'Operations activity', projectId: 'ops' },
];

const generate = async (kind: string, params: ReportGenerationRequest) => {
  const response = await fetch(`/api/test-report/${kind}`, { method: 'POST', body: JSON.stringify(params) });
  if (!response.ok) throw new Error('Model returned no result');
  return response.json();
};
ApiService.getPPTTemplates = async () => [];
ApiService.generateReport = (params) => generate('report', params);
ApiService.generatePresentationPlan = (params) => generate('ppt', params);

void setLocalePreference('en-US').then(() => createRoot(document.getElementById('root')!).render(
  <ThemeProvider><div className="flex h-screen"><LLMReportStudio projects={projects} currentUser={currentUser} allTasks={tasks} /></div></ThemeProvider>,
));
