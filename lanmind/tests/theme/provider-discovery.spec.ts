import { expect, test, type Page } from '@playwright/test';

async function openProvider(page: Page) {
  await page.goto('/tests/theme/index.html?view=ai-agent&locale=en-US');
  await page.getByRole('button', { name: 'Models and Agent settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Models and Agent settings' });
  await settings.getByRole('button', { name: /Anthropic Compatible/ }).click();
  return page.getByRole('dialog', { name: 'New Model Provider' });
}

test('discovers with the current draft without saving and only marks the active action busy', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lanmind-glass-effect', 'true'));
  const provider = await openProvider(page);
  await expect(provider).toHaveCSS('backdrop-filter', /^blur\(/);
  await provider.getByRole('textbox', { name: 'Name', exact: true }).fill('Draft gateway');
  await provider.getByText('Base URL', { exact: true }).click();
  const address = provider.getByRole('textbox', { name: 'Base URL', exact: true });
  await expect(address).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('http://draft.invalid/v1');
  await expect(address).toHaveValue('http://draft.invalid/v1');
  await provider.locator('input[type="password"]').fill('fixture-draft-key');
  await page.evaluate(() => { (window as any).__aiFixture.deferConnectionAction = 'connection.discover'; });
  const discover = provider.getByRole('button', { name: 'Discover models', exact: true });
  const save = provider.getByRole('button', { name: 'Save Provider', exact: true });
  await discover.click();
  await expect(discover).toHaveAttribute('aria-busy', 'true');
  await expect(discover.getByRole('progressbar')).toHaveCount(1);
  await expect(save).toHaveAttribute('aria-busy', 'false');
  await expect(save.getByRole('progressbar')).toHaveCount(0);
  await expect(save).toBeDisabled();
  expect(await page.evaluate(() => (window as any).__aiFixture.connectionRequests)).toEqual([
    { action: 'connection.discover', payload: { draft: {
      id: null, expectedRevision: null, name: 'Draft gateway', providerType: 'anthropic-compatible',
      baseUrl: 'http://draft.invalid/v1', enabled: true, bound: true, parameters: {}, models: [],
      credentialChange: { action: 'replace', value: 'fixture-draft-key' },
    } } },
  ]);
  expect(await page.evaluate(() => (window as any).__aiFixture.data.catalog.connections.length)).toBe(2);
  await page.evaluate(() => (window as any).__aiFixture.releaseConnectionAction());
  const models = page.getByRole('dialog', { name: 'Fetch Models', exact: true });
  await expect(models).toBeVisible();
  await models.click({ position: { x: 4, y: 4 } });
  await expect(models).toBeVisible();
  await expect(provider).toBeVisible();
  await models.getByText('another-model', { exact: true }).click();
  await models.getByRole('button', { name: 'Apply selection', exact: true }).click();
  await expect(models).toHaveCount(0);
  await expect(provider.getByText('another-model', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__aiFixture.data.catalog.connections.length)).toBe(2);
  await page.evaluate(() => { (window as any).__aiFixture.deferConnectionAction = 'connection.save'; });
  await save.click();
  await expect(save).toHaveAttribute('aria-busy', 'true');
  await expect(save.getByRole('progressbar')).toHaveCount(1);
  await expect(discover).toHaveAttribute('aria-busy', 'false');
  await expect(discover.getByRole('progressbar')).toHaveCount(0);
  await page.evaluate(() => (window as any).__aiFixture.releaseConnectionAction());
  await expect(provider).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__aiFixture.data.catalog.connections.length)).toBe(3);
});

test('failed discovery preserves the draft and allows manual models or a retry', async ({ page }) => {
  const provider = await openProvider(page);
  const name = provider.getByRole('textbox', { name: 'Name', exact: true });
  await name.fill('Retry gateway');
  await page.evaluate(() => { (window as any).__aiFixture.deferConnectionAction = 'connection.discover'; });
  const discover = provider.getByRole('button', { name: 'Discover models', exact: true });
  await discover.click();
  await expect(discover).toHaveAttribute('aria-busy', 'true');
  await page.evaluate(() => (window as any).__aiFixture.releaseConnectionAction('Model catalog is unavailable'));
  await expect(provider.getByRole('alert')).toContainText('Model catalog is unavailable');
  await expect(name).toHaveValue('Retry gateway');
  await expect(discover).toBeEnabled();
  await provider.click({ position: { x: 4, y: 4 } });
  await expect(name).toHaveValue('Retry gateway');
  const model = provider.getByRole('textbox', { name: 'Remote model ID', exact: true });
  await model.fill('manual-model');
  await model.press('Enter');
  await discover.click();
  const models = page.getByRole('dialog', { name: 'Fetch Models', exact: true });
  await expect(models).toBeVisible();
  await models.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(provider.getByText('manual-model', { exact: true })).toBeVisible();
  await provider.getByRole('button', { name: 'Save Provider', exact: true }).click();
  await expect(provider).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__aiFixture.data.catalog.connections.find((c: any) => c.name === 'Retry gateway')?.models[0]?.remoteModelId)).toBe('manual-model');
});

test('an existing provider discovers with edited type and address without updating its saved revision', async ({ page }) => {
  await page.goto('/tests/theme/index.html?view=ai-agent&locale=en-US');
  await page.getByRole('button', { name: 'Models and Agent settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Models and Agent settings' });
  await settings.locator('div.group').filter({ hasText: 'Local Ollama' }).getByTitle('Edit provider', { exact: true }).click();
  const provider = page.getByRole('dialog', { name: /^Edit Model Provider:/ });
  await expect(provider).toHaveCSS('backdrop-filter', /^blur\(/);
  await provider.getByRole('button', { name: 'Provider Type', exact: true }).click();
  await page.getByRole('option', { name: 'Anthropic Compatible (Messages API)', exact: true }).click();
  await provider.getByRole('textbox', { name: 'Base URL', exact: true }).fill('http://edited.invalid/v1');
  await provider.getByRole('button', { name: 'Discover models', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Fetch Models', exact: true })).toBeVisible();
  const snapshot = await page.evaluate(() => {
    const fixture = (window as any).__aiFixture;
    return { draft: fixture.connectionRequests[0].payload.draft, saved: fixture.data.catalog.connections.find((c: any) => c.id === 'local') };
  });
  expect(snapshot.draft).toMatchObject({ id: 'local', providerType: 'anthropic-compatible', baseUrl: 'http://edited.invalid/v1', credentialChange: { action: 'keep' } });
  expect(snapshot.saved).toMatchObject({ revision: 1, providerType: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1' });
});

test('replacing an existing provider model keeps the removed model unselected after saving', async ({ page }) => {
  await page.goto('/tests/theme/index.html?view=ai-agent&locale=en-US');
  await page.getByRole('button', { name: 'Models and Agent settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Models and Agent settings' });
  const card = settings.locator('.provider-connection').filter({ hasText: 'Local Ollama' });
  const edit = card.getByTitle('Edit provider', { exact: true });
  const provider = page.getByRole('dialog', { name: 'Edit Model Provider: Local Ollama' });
  const models = page.getByRole('dialog', { name: 'Fetch Models', exact: true });
  const discover = provider.getByRole('button', { name: 'Discover models', exact: true });
  const save = provider.getByRole('button', { name: 'Save Provider', exact: true });

  await edit.click();
  await discover.click();
  await models.getByRole('checkbox', { name: 'same-model', exact: true }).uncheck();
  await models.getByRole('checkbox', { name: 'another-model', exact: true }).check();
  await models.getByRole('button', { name: 'Apply selection', exact: true }).click();
  await save.click();
  await expect(provider).toBeHidden();
  await expect(card.getByText('1 models', { exact: true })).toBeVisible();
  await expect(card.getByText('Same model', { exact: true })).toHaveCount(0);
  await expect(card.getByText('another-model', { exact: true })).toBeVisible();

  await edit.click();
  await expect(provider.getByText('1 available models selected')).toBeVisible();
  await expect(provider.getByText('Same model', { exact: true })).toHaveCount(0);
  await discover.click();
  await expect(models.getByRole('checkbox', { name: 'same-model', exact: true })).not.toBeChecked();
  await expect(models.getByRole('checkbox', { name: 'another-model', exact: true })).toBeChecked();
  await models.getByRole('checkbox', { name: 'same-model', exact: true }).check();
  await models.getByRole('button', { name: 'Apply selection', exact: true }).click();
  await expect(provider.getByText('Same model', { exact: true })).toBeVisible();
  await save.click();
  await expect(provider).toBeHidden();
  expect(await page.evaluate(() => (window as any).__aiFixture.data.catalog.connections
    .find((c: any) => c.id === 'local').models.find((m: any) => m.remoteModelId === 'same-model')))
    .toMatchObject({ id: 'local-model', enabled: true });
});

test('discovery allows removing a configured model missing from the upstream list', async ({ page }) => {
  const provider = await openProvider(page);
  const model = provider.getByRole('textbox', { name: 'Remote model ID', exact: true });
  await model.fill('manual-model');
  await model.press('Enter');
  await provider.getByRole('button', { name: 'Discover models', exact: true }).click();
  const models = page.getByRole('dialog', { name: 'Fetch Models', exact: true });
  await models.getByRole('button', { name: 'Existing Models (1)', exact: true }).click();
  const manual = models.getByRole('checkbox', { name: 'manual-model', exact: true });
  await expect(manual).toBeChecked();
  await manual.press('Space');
  await expect(manual).not.toBeChecked();
  await models.getByRole('button', { name: 'Apply selection', exact: true }).click();
  await expect(provider.getByText('0 available models selected')).toBeVisible();
  await expect(provider.getByText('manual-model', { exact: true })).toHaveCount(0);
});

test('a channel explains why its connection test is unavailable', async ({ page }) => {
  await page.goto('/tests/theme/index.html?view=ai-agent&locale=en-US');
  await page.evaluate(() => {
    const [local, gpu] = (window as any).__aiFixture.data.catalog.connections;
    local.bound = false;
    gpu.enabled = false;
  });
  await page.getByRole('button', { name: 'Models and Agent settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Models and Agent settings' });
  const local = settings.locator('.provider-connection').filter({ hasText: 'Local Ollama' });
  const gpu = settings.locator('.provider-connection').filter({ hasText: 'GPU vLLM' });
  const testName = 'Test connection and model availability';
  const localTest = local.getByRole('button', { name: testName });
  const gpuTest = gpu.getByRole('button', { name: testName });
  await expect(localTest).toBeDisabled();
  await expect(localTest).toHaveAccessibleDescription(/Not enabled in this workspace/);
  await expect(gpuTest).toBeDisabled();
  await expect(gpuTest).toHaveAccessibleDescription(/This channel is off/);
  await local.getByRole('switch').click();
  await expect(localTest).toBeEnabled();
  await localTest.click();
  await expect(page.getByText(/Test.*Local Ollama/)).toBeVisible();
});

test('removes only failed models in one save and allows removing a single untested model', async ({ page }) => {
  await page.goto('/tests/theme/index.html?view=ai-agent&locale=en-US');
  await page.evaluate(() => {
    const fixture = (window as any).__aiFixture;
    const local = fixture.data.catalog.connections.find((item: any) => item.id === 'local');
    const model = local.models[0];
    local.hasCredential = true;
    local.models.push(...['bad-a', 'bad-b', 'untested'].map((id) => ({ ...model, id, remoteModelId: id, displayName: id })));
    fixture.modelTestFailures.push('bad-a', 'bad-b');
  });
  await page.getByRole('button', { name: 'Models and Agent settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Models and Agent settings' });
  const local = settings.locator('.provider-connection').filter({ hasText: 'Local Ollama' });
  await local.getByRole('button', { name: 'Test connection and model availability' }).click();
  const testDialog = page.getByRole('dialog', { name: 'Test Channel Connection: Local Ollama' });
  const filter = testDialog.getByRole('textbox', { name: 'Filter models...' });
  const failed = testDialog.getByRole('button', { name: 'Remove failed models (2)', exact: true });
  const confirm = page.getByRole('dialog', { name: 'Remove models', exact: true });
  const deleteModels = confirm.getByRole('button', { name: 'Confirm deletion' });

  await filter.fill('bad-');
  await testDialog.getByRole('button', { name: 'Test All 2 Models' }).click();
  await expect(failed).toBeEnabled();
  await filter.fill('same-model');
  await testDialog.getByRole('button', { name: 'Test this model' }).click();
  await expect(testDialog.getByText('1 / 4 Passed')).toBeVisible();

  await failed.click();
  await expect(confirm).toHaveAccessibleDescription(/all 2 models/);
  await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.mouse.click(15, 15);
  await expect(confirm).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(confirm).toBeHidden();
  await expect(testDialog).toBeVisible();
  expect(await page.evaluate(() => (window as any).__aiFixture.connectionRequests)).toEqual([]);

  await failed.click();
  await page.evaluate(() => { (window as any).__aiFixture.deferConnectionAction = 'connection.save'; });
  await deleteModels.click();
  await expect(failed).toBeDisabled();
  await page.evaluate(() => (window as any).__aiFixture.releaseConnectionAction('Could not save models'));
  await expect(testDialog.getByRole('alert')).toHaveText('Could not save models');
  await expect(failed).toBeEnabled();
  await failed.click();
  await deleteModels.click();
  await expect(testDialog.getByText('1 / 2 Passed')).toBeVisible();
  await expect(failed).toHaveCount(0);

  await filter.clear();
  await expect(testDialog.getByText('bad-a', { exact: true })).toHaveCount(0);
  await expect(testDialog.getByText('bad-b', { exact: true })).toHaveCount(0);
  await expect(testDialog.getByText('Untested', { exact: true })).toBeVisible();
  await testDialog.getByRole('button', { name: 'Remove untested', exact: true }).click();
  await expect(confirm).toHaveAccessibleDescription(/Remove untested/);
  await deleteModels.click();
  await expect(testDialog.getByText('1 / 1 Passed')).toBeVisible();
  await testDialog.getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(local.getByText('1 models', { exact: true })).toBeVisible();
  await local.getByTitle('Edit provider', { exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Edit Model Provider: Local Ollama' }).getByText('1 available models selected')).toBeVisible();

  const requests = await page.evaluate(() => (window as any).__aiFixture.connectionRequests.map(({ payload }: any) => ({
    revision: payload.expectedRevision,
    models: payload.models.map((model: any) => model.remoteModelId),
    credential: payload.credentialChange.action,
  })));
  expect(requests).toEqual([
    { revision: 1, models: ['same-model', 'untested'], credential: 'keep' },
    { revision: 1, models: ['same-model', 'untested'], credential: 'keep' },
    { revision: 2, models: ['same-model'], credential: 'keep' },
  ]);
});
