import { expect, test, type Page } from '@playwright/test';

type OverviewFixture = {
  revision: string;
  taskTitle: string;
  requests: Array<string | null>;
  emit: (event: string) => void;
};

declare global {
  interface Window { __workspaceOverviewFixture: OverviewFixture }
}

function overviewRequests(page: Page) {
  return page.evaluate(() => window.__workspaceOverviewFixture.requests);
}

test('desktop refresh reuses an unchanged overview and reloads on polling and sync events', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    const context = { workspaceId: 'overview-workspace', userId: 'member@desktop', revision: 1 };
    const user = { id: context.userId, username: 'member', nickname: 'Member', deviceId: 'desktop', role: 'admin' };
    const time = '2026-11-02T12:00:00Z';
    const workspace = { id: context.workspaceId, slug: 'planning', name: 'Planning', timezone: 'UTC', ownerId: user.id, createdAt: time, updatedAt: time };
    const callbacks = new Map<number, (event: { event: string; id: number; payload: unknown }) => void>();
    const listeners = new Map<number, string>();
    let callbackId = 0;
    const workspaceOverview: OverviewFixture = {
      revision: 'revision-1',
      taskTitle: 'Initial task',
      requests: [],
      emit(event) {
        for (const [id, name] of listeners) {
          if (name === event) callbacks.get(id)?.({ event, id, payload: {} });
        }
      },
    };

    Object.assign(window, {
      __workspaceOverviewFixture: workspaceOverview,
      isTauri: true,
      __TAURI_EVENT_PLUGIN_INTERNALS__: {
        unregisterListener(_event: string, id: number) { listeners.delete(id); },
      },
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback(callback: (event: { event: string; id: number; payload: unknown }) => void) {
          callbacks.set(++callbackId, callback);
          return callbackId;
        },
        async invoke(command: string, args: {
          action?: string;
          event?: string;
          handler?: number;
          ifRevision?: string;
          workspaceContext?: typeof context;
        } = {}) {
          switch (command) {
            case 'plugin:event|listen': listeners.set(args.handler!, args.event!); return args.handler;
            case 'get_app_lock_status': return { enabled: false, locked: false, idleMinutes: 5, passwordConfigured: false, revision: 0 };
            case 'get_bootstrap': return { workspaceId: workspace.id, workspaceName: workspace.name, workspace, currentUser: user, deviceId: 'desktop' };
            case 'get_workspace_context': return context;
            case 'get_locale_settings': return { preference: 'en-US', locale: 'en-US' };
            case 'get_feature_modules': return {};
            case 'get_chat_unread_summaries': return [];
            case 'plugin_api':
              if (args.action === 'pendingPermissions') return [];
              if (args.action === 'list') return { installed: [], sharing: false, jobs: [] };
              return null;
            case 'get_workspace_overview':
              if (args.workspaceContext?.workspaceId !== context.workspaceId) throw new Error('Workspace context missing');
              workspaceOverview.requests.push(args.ifRevision ?? null);
              if (args.ifRevision === workspaceOverview.revision) return null;
              return {
                revision: workspaceOverview.revision, users: [user], projects: [], states: [], workspace,
                workspaceMembers: [], assignmentNotifications: [], riskCount: 0, latestVersion: 1,
                localDirectory: { units: [], members: [] },
                tasks: [{
                  id: 'task', title: workspaceOverview.taskTitle, description: '', priority: 'P3', status: 'todo',
                  creatorId: user.id, assigneeId: user.id, createdAt: time, updatedAt: time,
                  sharedWith: [], subtasks: [], attachments: [], tags: [], version: 1,
                }],
              };
            default: return null;
          }
        },
      },
    });
  });

  await page.goto('/');
  const title = page.locator('.task-card-title');
  await expect(title).toHaveText('Initial task');
  expect((await overviewRequests(page))[0]).toBeNull();

  await page.clock.fastForward(5_000);
  await expect.poll(() => overviewRequests(page)).toContain('revision-1');
  await expect(title).toHaveText('Initial task');

  await page.evaluate(() => {
    const fixture = window.__workspaceOverviewFixture;
    fixture.revision = 'revision-2';
    fixture.taskTitle = 'Polled update';
  });
  await page.clock.fastForward(5_000);
  await expect(title).toHaveText('Polled update');

  await page.evaluate(() => {
    const fixture = window.__workspaceOverviewFixture;
    fixture.taskTitle = 'Sync update';
    fixture.emit('sync://operation');
  });
  await expect(title).toHaveText('Sync update');
  expect((await overviewRequests(page)).at(-1)).toBeNull();
});
