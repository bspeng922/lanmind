import { expect, test } from '@playwright/test';

test('Open AI in the command palette opens the working AI workspace', async ({ page }) => {
  await page.goto('/tests/theme/index.html?view=command-palette&locale=en-US');
  await expect(page.getByRole('navigation', { name: 'Primary navigation' })).toBeVisible();
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByRole('textbox', { name: 'Search commands and workspace' }).fill('Open AI');
  await palette.getByRole('button', { name: 'Open AI', exact: false }).click();
  await expect(palette).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('button', { name: 'AI Assistant', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('textbox', { name: 'Prompt', exact: true })).toBeVisible();
});

test('command palette finds older work items by identifier and description', async ({ page }) => {
  await page.goto('/tests/theme/index.html?view=command-palette&locale=en-US&many-tasks=1');
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  const search = palette.getByRole('textbox', { name: 'Search commands and workspace' });
  const result = palette.getByRole('button', { name: /^Older work item 45/ });
  await expect(search).toBeFocused();
  await expect(result).toHaveCount(0);
  await search.fill('DEMO-45');
  await expect(result).toBeVisible();
  await search.fill('Procurement plan 45');
  await expect(result).toBeVisible();
  await search.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Task title', exact: true })).toHaveValue('Older work item 45');
});

test('command palette searches saved Wiki pages and AI messages and opens the selected result', async ({ page }) => {
  await page.addInitScript(() => {
    const scope = { workspaceId: 'fixture', userId: 'local-user@desktop', revision: 1 };
    const time = '2026-11-02T12:00:00Z';
    const user = { id: scope.userId, username: 'tester', nickname: 'Tester', deviceId: 'desktop', role: 'admin' };
    const workspace = { id: scope.workspaceId, name: 'Fixture workspace', ownerId: user.id, createdAt: time, updatedAt: time };
    const documents = [
      { id: 'initial-page', title: 'Home', content: 'First page' },
      { id: 'onboarding', title: 'Onboarding', content: 'Review the equipment register for new starters.' },
    ].map(document => ({
      ...document, workspaceId: scope.workspaceId, parentId: null, sortOrder: 0,
      createdAt: time, updatedAt: time, version: 1, tags: [],
    }));
    const conversation = {
      id: 'budget', title: 'Quarterly planning', createdAt: time, updatedAt: time, revision: 1,
      messageCount: 1, branchId: 'main', headMessageId: 'answer', models: {}, titleLocked: false, pinned: false,
    };
    const answer = 'Confirm the invoice protocol before quarter end.';
    const view = {
      conversation, alternatives: [], runs: [],
      messages: [{
        id: 'answer', role: 'user', content: answer, createdAt: time, branchId: 'main',
        status: 'completed', parentMessageId: null, runId: null, userMessageId: null,
      }],
    };
    const delayedSearch = { waiting: false, release: () => {} };
    Object.assign(window, {
      isTauri: true,
      __commandSearchFixture: delayedSearch,
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener() {} },
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        async invoke(command: string, args: { action?: string; feature?: string; payload?: { id?: string; query?: string } } = {}) {
          switch (command) {
            case 'get_app_lock_status':
              return { enabled: false, locked: false, idleMinutes: 5, passwordConfigured: false, revision: 0 };
            case 'get_bootstrap': return { workspaceId: workspace.id, workspaceName: workspace.name, workspace, currentUser: user, deviceId: 'desktop' };
            case 'get_workspace_context': return scope;
            case 'get_workspace': return workspace;
            case 'get_workspaces': return [workspace];
            case 'get_locale_settings': return { preference: 'en-US', locale: 'en-US' };
            case 'get_local_directory': return { units: [], members: [] };
            case 'get_chat_unread_summaries':
            case 'get_task_assignment_notifications': return [];
            case 'plugin_api':
              if (args.action === 'pendingPermissions') return [];
              if (args.action === 'list') return { installed: [], sharing: false, jobs: [] };
              return null;
            case 'get_workspace_data':
              return args.feature === 'wiki' ? { documents, selectedId: 'initial-page', expandedIds: [] } : null;
            case 'ai_api':
              switch (args.action) {
                case 'conversations.search':
                  if (args.payload?.query === 'outdated query') {
                    delayedSearch.waiting = true;
                    await new Promise<void>(resolve => { delayedSearch.release = resolve; });
                    return [{ conversation: { ...conversation, id: 'stale', title: 'Stale result' }, snippet: 'Outdated query' }];
                  }
                  return args.payload?.query === 'invoice protocol' ? [{ conversation, snippet: answer }] : [];
                case 'bootstrap':
                  return {
                    schemaVersion: 2, catalog: { schemaVersion: 2, connections: [], defaults: {} },
                    conversations: [conversation], extensions: [], schedules: [], roots: [],
                  };
                case 'conversations': return [conversation];
                case 'conversation.view': return args.payload?.id === conversation.id ? view : null;
              }
              return null;
            default: return null;
          }
        },
      },
    });
  });
  await page.goto('/tests/theme/index.html?view=command-palette&locale=en-US&native-search=1');
  await expect(page.getByRole('navigation', { name: 'Primary navigation' })).toBeVisible();
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  const search = palette.getByRole('textbox', { name: 'Search commands and workspace' });
  await search.fill('equipment register');
  const wikiResult = palette.getByRole('button', { name: 'Onboarding', exact: true });
  await expect(wikiResult).toHaveAccessibleDescription(/equipment register/);
  await wikiResult.click();
  await expect(palette).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Page title', exact: true })).toHaveValue('Onboarding');

  await page.keyboard.press('Control+k');
  await search.fill('outdated query');
  type SearchFixtureWindow = Window & { __commandSearchFixture?: { waiting: boolean; release: () => void } };
  await expect.poll(() => page.evaluate(() => (window as SearchFixtureWindow).__commandSearchFixture?.waiting)).toBe(true);
  await search.fill('invoice protocol');
  const aiResult = palette.getByRole('button', { name: 'Quarterly planning', exact: true });
  await expect(aiResult).toHaveAccessibleDescription(/invoice protocol/);
  await page.evaluate(() => (window as SearchFixtureWindow).__commandSearchFixture?.release());
  await expect(palette.getByRole('button', { name: 'Stale result', exact: true })).toHaveCount(0);
  await search.press('Enter');
  await expect(palette).toHaveCount(0);
  await expect(page.getByText('Confirm the invoice protocol before quarter end.', { exact: true })).toBeVisible();
});

test('disabled modules have no command-palette entries', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('lanmind-feature-modules-v1', JSON.stringify({ ai: false, wiki: false, optical: false, vault: false, chat: false }));
  });
  await page.goto('/tests/theme/index.html?view=command-palette&locale=en-US');
  await expect(page.getByRole('navigation', { name: 'Primary navigation' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('button', { name: 'AI Assistant', exact: true })).toHaveCount(0);
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette).toBeVisible();
  for (const name of ['Open AI', 'Open Wiki', 'Open Chat', 'Open Optical Transfer']) {
    await expect(palette.getByRole('button', { name, exact: false })).toHaveCount(0);
  }
  await expect(palette.getByRole('button', { name: 'Open Work', exact: false })).toBeVisible();
});

test('command palette input has no blue focus ring, quick add shortcut works, and back returns on first click', async ({ page }) => {
  await page.goto('/tests/theme/index.html?view=command-palette&locale=en-US');
  const nav = page.getByRole('navigation', { name: 'Primary navigation' });
  await expect(nav).toBeVisible();

  // Command palette input focus should not paint a focus ring or outline
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  const searchInput = palette.getByRole('textbox', { name: 'Search commands and workspace' });
  await expect(searchInput).toBeFocused();
  await expect(searchInput).toHaveCSS('outline-style', 'none');
  await expect(searchInput).toHaveCSS('box-shadow', /^(?:none|(?:rgba\(0, 0, 0, 0\) 0px 0px 0px 0px(?:, )?)+)$/);
  await page.keyboard.press('Escape');
  await expect(palette).toHaveCount(0);

  // Navigate to AI, then click Back once — must immediately return to All tasks
  await nav.getByRole('button', { name: 'AI Assistant', exact: true }).click();
  await expect(nav.getByRole('button', { name: 'AI Assistant', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(nav.getByRole('button', { name: 'All tasks', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('button', { name: 'Forward', exact: true })).toBeEnabled();

  // Ctrl+Shift+Space opens Quick Add in-app
  await page.keyboard.press('Control+Shift+Space');
  await expect(page.getByRole('textbox').first()).toBeVisible();
});

test('standalone quick add waits for the lock status and refocuses its draft when reopened', async ({ page }) => {
  await page.addInitScript(() => {
    let eventId = 0;
    const callbacks = new Map<number, (event: unknown) => void>();
    const handlers = new Map<string, number>();
    let releaseLockStatus!: () => void;
    const lockStatus = new Promise((resolve) => {
      releaseLockStatus = () => resolve({ enabled: false, locked: false, idleMinutes: 5, passwordConfigured: false, revision: 0 });
    });
    const mock = {
      ready: [] as boolean[],
      featureReads: 0,
      hides: 0,
      releaseLockStatus,
      open: () => {
        const event = 'quick-add://opened';
        const callback = callbacks.get(handlers.get(event)!);
        callback?.({ event, payload: null });
      },
    };
    Object.assign(window, {
      isTauri: true,
      __quickAddFixture: mock,
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'quick-add' } },
        transformCallback: (callback: (event: unknown) => void) => {
          callbacks.set(++eventId, callback);
          return eventId;
        },
        invoke: async (command: string, args: { event?: string; handler?: number; ready?: boolean }) => {
          if (command === 'get_feature_modules') {
            mock.featureReads++;
            throw new Error('App state is not ready');
          }
          if (command === 'get_workspace_context') return { workspaceId: 'test', userId: 'local', revision: 0 };
          if (command === 'get_app_lock_status') return lockStatus;
          if (command === 'plugin:event|listen') {
            handlers.set(args.event!, args.handler!);
            return ++eventId;
          }
          if (command === 'quick_add_window_ready') mock.ready.push(Boolean(args.ready));
          if (command === 'plugin:window|hide') mock.hides++;
          return null;
        },
      },
    });
  });
  await page.setViewportSize({ width: 700, height: 230 });
  await page.goto('/quick-add.html');
  const input = page.getByRole('textbox');
  await expect(page.locator('[data-app-lock-initializing]')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__quickAddFixture.ready)).toEqual([]);
  await page.evaluate(() => (window as any).__quickAddFixture.releaseLockStatus());
  await expect.poll(() => page.evaluate(() => (window as any).__quickAddFixture.ready)).toEqual([true]);
  expect(await page.evaluate(() => (window as any).__quickAddFixture.featureReads)).toBe(1);
  await expect(input).toBeVisible();
  const surface = page.locator('#root .fixed.inset-0').filter({ has: input });
  await expect(surface).toHaveCSS('border-top-left-radius', '16px');
  await expect(surface).toHaveCSS('padding', '0px');
  expect(await surface.boundingBox()).toEqual({ x: 0, y: 0, width: 700, height: 230 });
  await expect(surface.locator(':scope > div')).toHaveCSS('border-top-width', '0px');
  await expect(input).not.toBeFocused();
  await page.evaluate(() => (window as any).__quickAddFixture.open());
  await expect(input).toBeFocused();
  await page.keyboard.type('Create a task');
  await input.blur();
  await page.evaluate(() => (window as any).__quickAddFixture.open());
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('Create a task');
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => (window as any).__quickAddFixture.hides)).toBe(1);
  await expect(input).toHaveValue('');
});

test('a saved app shortcut leaves text editing shortcuts available in forms', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('p2p_studio_shortcuts', JSON.stringify([
      { id: 'openInbox', code: 'KeyA', keyLabel: 'Ctrl + A', ctrlKey: true, altKey: false, shiftKey: false },
    ]));
  });
  await page.goto('/tests/theme/index.html?view=command-palette&locale=en-US');
  const navigation = page.getByRole('navigation', { name: 'Primary navigation' });
  const ai = navigation.getByRole('button', { name: 'AI Assistant', exact: true });
  await ai.click();
  const prompt = page.getByRole('textbox', { name: 'Prompt', exact: true });
  await prompt.fill('Original text');
  await expect(prompt).toHaveCSS('user-select', 'text');
  await prompt.press('Control+a');
  await page.keyboard.type('Updated text');
  await expect(prompt).toHaveValue('Updated text');
  await expect(ai).toHaveAttribute('aria-current', 'page');

  await ai.focus();
  await page.keyboard.press('Control+a');
  await expect(navigation.getByRole('button', { name: 'All tasks', exact: true })).toHaveAttribute('aria-current', 'page');
});
