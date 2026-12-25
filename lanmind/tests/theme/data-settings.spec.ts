import { expect, test, type Page } from '@playwright/test';

const getDataSettingsCalls = (page: Page) => page.evaluate(() => (window as Window & {
  dataSettingsCalls?: { command: string; args: Record<string, unknown> }[];
}).dataSettingsCalls ?? []);

const mockDataSettings = (page: Page) =>
  page.addInitScript(() => {
    const calls: { command: string; args: Record<string, unknown> }[] = [];
    const context = { workspaceId: 'test-workspace', userId: 'local-user@desktop', revision: 1 };
    const dialogPaths = ['C:/data/tasks.csv', 'C:/data/backup.json', 'C:/data/document.pdf'];
    const tasks = ['theme-project-1', 'theme-project-2', 'theme-project-3', null].map((projectId, index) => ({
      id: `task-${index + 1}`, title: `Task ${index + 1}`, description: '', priority: 'P2',
      assigneeId: context.userId, projectId, status: 'todo',
    }));
    const history: Record<string, unknown>[] = [];
    let entries = [{
      id: 'wiki:unused.png', name: 'unused.png', status: 'unreferenced', source: null,
      storageName: null, sizeBytes: 12, fingerprint: '12:old', wiki: true, restorable: false,
    }, {
      id: 'wiki:draft.png', name: 'draft.png', status: 'unreferenced', source: null,
      storageName: null, sizeBytes: 15, fingerprint: '15:old', wiki: true, restorable: false,
    }, {
      id: 'project:demo:pf-abc', name: 'document.pdf', status: 'missing', source: null,
      storageName: 'pf-abc', sizeBytes: 24, fingerprint: null, wiki: false, restorable: true,
    }];
    Object.assign(window, {
      isTauri: true,
      dataSettingsCalls: calls,
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener() {} },
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        async invoke(command: string, args: Record<string, unknown> = {}) {
          calls.push({ command, args });
          switch (command) {
            case 'get_workspace_context': return context;
            case 'get_locale_settings': return { preference: 'en-US', locale: 'en-US' };
            case 'review_local_cleanup': return { local: 2, pending: 1, lastPending: 5, lastSequence: 10 };
            case 'plugin:dialog|open': return dialogPaths.shift();
            case 'select_native_path': return args.purpose === 'inspect_task_import' ? [dialogPaths.shift()] : ['C:/exports/tasks.json'];
            case 'plugin:dialog|message': return 'Move to trash';
            case 'inspect_task_import': return String(args.path).endsWith('.csv')
              ? { format: 'CSV', text: 'title,priority\nExample work item,P2' }
              : { format: 'ARCHIVE', taskCount: 4, digest: 'preview-digest' };
            case 'import_task_batch': return { createdCount: 1 };
            case 'import_tasks': return { importedCount: 4, restoredCount: 0, skippedCount: 0, convertedCount: 0 };
            case 'export_tasks': return { exportedCount: 1, path: 'C:/exports/tasks.json', historySaved: true };
            case 'get_tasks': return tasks;
            case 'save_task_export':
              history.unshift({
                id: `export-${history.length + 1}`, exportedBy: 'Local user', exportedOn: '2026-01-01T00:00:00Z',
                scope: args.scope, projectName: 'Project 1, Project 3', format: args.format, taskCount: args.taskCount,
              });
              return history;
            case 'scan_attachment_resources': return { directory: 'C:/storage', entries };
            case 'restore_attachment_resource':
              entries = entries.filter(entry => entry.id !== args.id);
              return null;
            case 'clean_attachment_resources': {
              const selection = args.selection as { id: string; fingerprint: string }[];
              const before = entries.length;
              entries = entries.filter(entry => !selection.some(item => item.id === entry.id && item.fingerprint === entry.fingerprint));
              return { removed: before - entries.length, skipped: 0, failed: 0 };
            }
            case 'list_task_export_history': return history;
            default: return null;
          }
        },
      },
    });
  });

test('data settings import work items, restore and export archives, and locate attachment directories', async ({ page }) => {
  test.setTimeout(90_000);
  await mockDataSettings(page);
  await page.goto('/tests/theme/index.html?view=settings&locale=en-US&many-projects=1');
  await page.getByRole('button', { name: 'Import Data', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Import', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Choose file', exact: true }).click();
  await expect(page.getByText('Read 1 CSV rows')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Import to', exact: true })).toContainText('Personal tasks');
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Successfully imported 1 work items' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'tasks.csv' })).toBeVisible();
  await page.getByRole('button', { name: 'Choose file', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Change file', exact: true })).toBeVisible();
  await expect(page.getByText('Restore 4 archived work items to the current workspace.')).toBeVisible();
  await page.getByRole('button', { name: 'Restore task archive', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Imported 4 tasks' })).toBeVisible();

  await page.getByRole('button', { name: 'Export Data', exact: true }).click();
  const scope = page.getByRole('group', { name: 'Export scope', exact: true });
  const all = scope.getByRole('radio', { name: 'All work items (including personal tasks)', exact: true });
  await expect(all).toBeChecked();
  await all.press('ArrowRight');
  await expect(scope.getByRole('radio', { name: 'Personal tasks (no project)', exact: true })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'CSV', exact: true })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Priority', exact: true })).toHaveCount(0);
  await page.getByRole('radio', { name: 'LanMind task archive (JSON)', exact: true }).check();
  await scope.getByRole('radio', { name: 'Specific projects', exact: true }).check();
  const projectPicker = scope.getByRole('button', { name: 'Select projects', exact: true });
  await expect(projectPicker).toHaveText('Select one or more projects');
  await projectPicker.press('Enter');
  const search = page.getByRole('searchbox', { name: 'Search projects', exact: true });
  await expect(search).toBeFocused();
  await search.fill('missing project');
  await expect(page.getByRole('status').filter({ hasText: 'No matching projects' })).toBeVisible();
  await search.press('Enter');
  await expect(search).toHaveValue('missing project');
  await search.fill('demo8');
  await search.press('Enter');
  const projectList = page.getByRole('listbox', { name: 'Select projects', exact: true });
  await expect(projectList).toHaveAttribute('aria-multiselectable', 'true');
  await expect(search).toBeFocused();
  await search.fill('demo1');
  const firstProject = projectList.getByRole('option', { name: 'Project 1 (DEMO1)', exact: true });
  await firstProject.click();
  await expect(firstProject).toHaveAttribute('aria-selected', 'true');
  await search.fill('');
  await expect(projectList.getByRole('option', { name: 'Project 8 (DEMO8)', exact: true })).toHaveAttribute('aria-selected', 'true');
  await search.press('Escape');
  await expect(projectList).toBeHidden();
  await expect(projectPicker).toBeFocused();
  await expect(projectPicker).toContainText('Project 8 (DEMO8)');
  const attachments = page.getByRole('checkbox', { name: 'Include work item attachments' });
  await expect(attachments).toBeChecked();
  await attachments.press('Space');
  await expect(attachments).not.toBeChecked();
  const filters = page.getByRole('button', { name: /^Filters/ });
  await filters.click();
  await page.getByRole('button', { name: 'Priority', exact: true }).click();
  await page.getByRole('option', { name: 'P2 High', exact: true }).click();
  await expect(filters).toHaveText('Filters (1 active)');
  await filters.click();
  await expect(filters).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeEnabled();

  await page.getByRole('button', { name: 'Attachment resources', exact: true }).click();
  await page.getByRole('button', { name: 'Open resources folder', exact: true }).click();
  const missing = page.getByRole('listitem').filter({ hasText: 'document.pdf' });
  await missing.getByRole('button', { name: 'Open containing folder', exact: true }).click();
  await missing.getByRole('button', { name: 'Restore from file', exact: true }).click();
  await expect(page.getByText('Restored document.pdf.')).toBeVisible();
  const orphan = page.getByRole('checkbox', { name: 'unused.png', exact: true });
  await expect(orphan).toBeEnabled();
  await orphan.press('Space');
  const cleanSelected = page.getByRole('button', { name: 'Clean selected (1)', exact: true });
  const cleanAll = page.getByRole('button', { name: 'Clean all', exact: true });
  const confirmation = page.getByRole('dialog', { name: 'Clean up unreferenced attachments' });
  const cancel = confirmation.getByRole('button', { name: 'Cancel', exact: true });
  const accept = confirmation.getByRole('button', { name: 'Move to trash', exact: true });
  const cleanupCalls = async () => (await getDataSettingsCalls(page)).filter(call => call.command === 'clean_attachment_resources');

  await cleanAll.click();
  await expect(confirmation).toContainText('these 2 attachments');
  await expect(cancel).toBeFocused();
  const overlay = page.locator('.bg-overlay').filter({ has: confirmation });
  await expect(overlay).toHaveCSS('backdrop-filter', /^blur\(/);
  await overlay.click({ position: { x: 8, y: 8 } });
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(accept).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(cleanAll).toBeFocused();
  expect(await cleanupCalls()).toHaveLength(0);
  await expect(orphan).toBeChecked();

  await cleanSelected.click();
  await expect(confirmation).toContainText('these 1 attachments');
  await expect(cancel).toBeFocused();
  expect(await cleanupCalls()).toHaveLength(0);
  await accept.click();
  await expect(orphan).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'draft.png', exact: true })).toBeVisible();

  await cleanAll.click();
  expect(await cleanupCalls()).toHaveLength(1);
  await accept.click();
  await expect(page.getByText('No attachments need attention in this workspace.')).toBeVisible();
  expect((await cleanupCalls()).map(call => call.args.selection)).toEqual([
    [{ id: 'wiki:unused.png', fingerprint: '12:old' }],
    [{ id: 'wiki:draft.png', fingerprint: '15:old' }],
  ]);

  const calls = await getDataSettingsCalls(page);
  expect(calls.filter(call => call.command === 'export_tasks')).toHaveLength(1);
  expect(calls.filter(call => call.command === 'select_native_path' && call.args.purpose !== 'inspect_task_import')).toHaveLength(1);
  expect(calls).toEqual(expect.arrayContaining([
    expect.objectContaining({ command: 'import_tasks', args: expect.objectContaining({ expectedDigest: 'preview-digest' }) }),
    expect.objectContaining({ command: 'import_task_batch', args: expect.objectContaining({ format: 'CSV', projectId: null }) }),
    expect.objectContaining({ command: 'export_tasks', args: expect.objectContaining({
      includeAttachments: false, filter: { scope: { kind: 'projects', ids: ['theme-project-1', 'theme-project-8'] }, priority: 'P2' },
    }) }),
    expect.objectContaining({ command: 'show_item_in_folder', args: expect.objectContaining({ path: 'C:/storage' }) }),
    expect.objectContaining({ command: 'reveal_attachment_directory', args: expect.objectContaining({ id: 'project:demo:pf-abc' }) }),
    expect.objectContaining({ command: 'restore_attachment_resource', args: expect.objectContaining({
      id: 'project:demo:pf-abc', replacement: { kind: 'file', path: 'C:/data/document.pdf' },
    }) }),
  ]));
});

test('data export includes only the checked projects in CSV and JSON', async ({ page }) => {
  await mockDataSettings(page);
  await page.goto('/tests/theme/index.html?view=settings&tab=exports&locale=en-US&few-projects=1');
  const scope = page.getByRole('group', { name: 'Export scope', exact: true });
  const specific = scope.getByRole('radio', { name: 'Specific projects', exact: true });
  await specific.check();
  const projectSelection = scope.getByRole('group', { name: 'Select projects', exact: true });
  const first = projectSelection.getByRole('checkbox', { name: 'Project 1 (DEMO1)', exact: true });
  const third = projectSelection.getByRole('checkbox', { name: 'Project 3 (DEMO3)', exact: true });
  const exportButton = page.getByRole('button', { name: 'Export', exact: true });
  await exportButton.click();
  await expect(page.getByRole('alert')).toHaveText('Select at least one project.');
  await expect(projectSelection).toBeFocused();

  await first.press('Space');
  await third.check();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await exportButton.click();
  await expect(page.getByRole('row').filter({ hasText: 'CSV' })).toContainText('Project 1, Project 3');

  await page.getByRole('radio', { name: 'JSON', exact: true }).check();
  await expect(first).toBeChecked();
  await expect(third).toBeChecked();
  await exportButton.click();
  await expect(page.getByRole('row').filter({ hasText: 'JSON' })).toContainText('Project 1, Project 3');

  const calls = await getDataSettingsCalls(page);
  expect(calls.filter(call => call.command === 'select_native_path' && call.args.purpose !== 'inspect_task_import')).toHaveLength(2);
  const exports = calls.filter(call => call.command === 'save_task_export');
  expect(exports.map(({ args }) => args)).toEqual(['CSV', 'JSON'].map(format => expect.objectContaining({
    scope: { kind: 'projects', ids: ['theme-project-1', 'theme-project-3'] },
    format,
    taskCount: 2,
  })));
  expect(String(exports[0].args.content).split('\n').slice(1).map(row => row.split(',').at(-1))).toEqual([
    '"theme-project-1"', '"theme-project-3"',
  ]);
  expect(JSON.parse(String(exports[1].args.content)).tasks.map((task: { projectId: string }) => task.projectId)).toEqual([
    'theme-project-1', 'theme-project-3',
  ]);
});

test('data cleanup confirms both scopes with a frosted backdrop', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lanmind-glass-effect', 'true'));
  await page.goto('/tests/theme/index.html?view=settings&tab=cleanup&locale=en-US');
  const dialog = page.getByRole('dialog', { name: 'Security Confirmation' });
  const overlay = page.locator('.bg-overlay').filter({ has: dialog }).last();
  for (const [scope, summary] of [['Current Workspace', 'Current Workspace'], ['All Local Data', 'All Local Workspaces']]) {
    await page.getByRole('button', { name: scope, exact: true }).click();
    await page.getByRole('button', { name: /^Clean Selected Data/ }).click();
    await expect(overlay).toHaveCSS('backdrop-filter', /^blur\(/);
    await expect(overlay).toHaveCSS('background-color', /^rgba\(\d+, \d+, \d+, 0\.\d+\)$/);
    await expect(dialog.getByText(summary, { exact: true })).toBeVisible();
    expect((await dialog.boundingBox())!.height).toBeLessThan(440);
    await page.setViewportSize({ width: 640, height: 360 });
    await expect.poll(() => dialog.locator('.ui-dialog-body').evaluate(body => body.scrollHeight > body.clientHeight)).toBe(true);
    await expect(dialog.getByRole('button', { name: 'Confirm and Purge', exact: true })).toBeInViewport();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await overlay.click({ position: { x: 8, y: 8 } });
    await expect(overlay.getByRole('button', { name: 'Confirm and Purge', exact: true })).toBeDisabled();
    await overlay.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(overlay).toHaveCount(0);
  }
});

test('attachment resources restore a cache over 100 MiB in chunks and can retry after an interrupted transfer', async ({ page }) => {
  const bytes = 100 * 1024 * 1024 + 1;
  const displayName = 'quarterly#100%.bin';
  const storedName = `asset_2b478b78-8132-41b4-b310-10833d385f71_${displayName}`;
  await page.addInitScript((name) => {
    const context = { workspaceId: 'test-workspace', userId: 'local-user@desktop', revision: 1 };
    const entry = {
      id: `wiki:${name}`, name, status: 'missing', source: null,
      storageName: null, sizeBytes: null, fingerprint: null, wiki: true, restorable: true,
    };
    const transfer = { rid: 0, size: 0, offset: 0, maxChunk: 0, closed: [] as number[], restored: false, pickerTitle: '' };
    let resume = () => {};
    const paused = new Promise<void>(resolve => { resume = resolve; });
    Object.assign(window, {
      isTauri: true,
      attachmentTransfer: transfer,
      resumeAttachmentTransfer: resume,
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener() {} },
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        async invoke(command: string, args: Record<string, unknown> = {}) {
          switch (command) {
            case 'get_workspace_context': return context;
            case 'get_locale_settings': return { preference: 'en-US', locale: 'en-US' };
            case 'scan_attachment_resources': return { directory: 'C:/storage', entries: transfer.restored ? [] : [entry] };
            case 'plugin:dialog|open':
              transfer.pickerTitle = (args.options as { title: string }).title;
              return null;
            case 'begin_attachment_cache_restore':
              transfer.size = Number(args.sizeBytes);
              transfer.offset = 0;
              return ++transfer.rid;
            case 'append_attachment_cache_restore': {
              if (args.rid !== transfer.rid || args.offset !== transfer.offset) throw new Error('Unexpected chunk offset');
              if (transfer.rid === 1 && transfer.offset > 0) throw 'ATTACHMENT_CACHE_UNAVAILABLE';
              if (transfer.offset === 51 * 1024 * 1024) await paused;
              const chunkSize = atob(String(args.base64)).length;
              transfer.maxChunk = Math.max(transfer.maxChunk, chunkSize);
              transfer.offset += chunkSize;
              return null;
            }
            case 'plugin:resources|close':
              transfer.closed.push(Number(args.rid));
              return null;
            case 'restore_attachment_resource': {
              const replacement = args.replacement as { kind: string; rid: number };
              if (args.id !== entry.id || replacement.kind !== 'cache' || replacement.rid !== transfer.rid || transfer.size !== transfer.offset) {
                throw new Error('Unexpected or incomplete cache restore');
              }
              transfer.restored = true;
              return null;
            }
            default: return null;
          }
        },
      },
    });
  }, storedName);
  await page.goto('/tests/theme/index.html?view=settings&locale=en-US');
  await page.evaluate(async ({ size, name }) => {
    const modulePath = '/src/utils/workspaceContext.ts';
    const { scopedStorageKey } = await import(modulePath);
    const scope = scopedStorageKey('wiki-assets', { workspaceId: 'test-workspace', userId: 'local-user@desktop', revision: 1 });
    const path = `assets/${name}`;
    const bytes = new Uint8Array(size);
    bytes[size - 1] = 255;
    const stored = bytes.buffer;
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('lanmind_wiki_assets_v1', 3);
      request.onupgradeneeded = () => request.result.createObjectStore('scoped-assets', { keyPath: 'key' }).createIndex('scope', 'scope');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('scoped-assets', 'readwrite');
      transaction.objectStore('scoped-assets').put({ key: JSON.stringify([scope, path]), scope, path, blob: stored, sizeBytes: size });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
  }, { size: bytes, name: storedName });

  await page.getByRole('button', { name: 'Attachment resources', exact: true }).click();
  await expect(page.getByText(displayName, { exact: true })).toBeVisible();
  await expect(page.getByTitle(storedName, { exact: true })).toHaveText(`On disk as ${storedName}`);
  await page.getByRole('button', { name: 'Restore from file', exact: true }).click();
  const restore = page.getByRole('button', { name: 'Restore from cache', exact: true });
  await restore.click();
  await expect(page.getByRole('alert')).toHaveText('Could not read the complete attachment from the local cache. Restore from the original file.');
  await restore.click();
  const progress = page.getByRole('progressbar', { name: 'Restoring attachment…' });
  await expect(progress).toHaveAttribute('value', '50');
  await expect(progress).toHaveAccessibleDescription(displayName);
  await expect(page.getByText('50%', { exact: true })).toBeVisible();
  await expect(page.getByText('51.0 MB / 100.0 MB', { exact: true })).toBeVisible();
  await page.evaluate(() => (window as Window & { resumeAttachmentTransfer?: () => void }).resumeAttachmentTransfer?.());
  await expect(page.getByRole('status').filter({ hasText: `Restored ${displayName}.` })).toBeVisible();
  await expect(restore).toHaveCount(0);
  expect(await page.evaluate(() => (window as Window & { attachmentTransfer?: unknown }).attachmentTransfer)).toEqual({
    rid: 2, size: bytes, offset: bytes, maxChunk: 1024 * 1024, closed: [1], restored: true,
    pickerTitle: `Choose a file to restore ${displayName}`,
  });
});
