import { expect, test, type Page } from '@playwright/test';
const master = 'my test master password';
async function createVault(page: Page, fixtureOption = '') {
  await page.goto(`/tests/theme/vault.html?locale=en-US&theme=light${fixtureOption ? `&${fixtureOption}` : ''}`);
  await page.getByLabel('Master password', { exact: true }).fill(master);
  await page.getByLabel('Confirm password', { exact: true }).fill(master);
  await page.getByRole('button', { name: 'Create vault', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Password Vault', exact: true })).toBeVisible();
}
async function createLogin(page: Page, name = 'Example account') {
  await page.getByRole('button', { name: 'New record', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'New record', exact: true });
  await dialog.getByLabel('Name', { exact: true }).fill(name);
  await dialog.getByLabel('Username', { exact: true }).fill('alice');
  await dialog.getByLabel('Password', { exact: true }).fill('private-site-password');
  await dialog.getByLabel('Notes', { exact: true }).fill('find by confidential notes');
  await page.mouse.click(4, 4);
  await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue(name);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toHaveCount(0);
}
test('create, clone, copy, search notes and lock without persisting secrets in browser storage', async ({ page }, info) => {
  await createVault(page); await createLogin(page);
  await page.screenshot({ path: info.outputPath('vault-light.png') });
  await expect(page.getByText('private-site-password', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Reveal: Password', exact: true }).click();
  await expect(page.getByText('private-site-password', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Copy: Username', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Copied.');
  await page.getByRole('button', { name: 'More actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Clone', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'New record', exact: true });
  await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('Example account (copy)');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByLabel('Search names, usernames, sites and notes').fill('confidential');
  await expect(page.getByRole('button', { name: 'Example account alice', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Lock vault', exact: true }).click();
  await expect(page.getByLabel('Master password', { exact: true })).toBeVisible();
  await expect(page.getByText('private-site-password', { exact: true })).toHaveCount(0);
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(stored).not.toContain('private-site-password'); expect(stored).not.toContain(master);
  await page.getByLabel('Master password', { exact: true }).fill(master); await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Example account (copy) alice', exact: true })).toBeVisible();
});
test('folders and trash restoration retain records', async ({ page }) => {
  await createVault(page);
  await page.getByRole('button', { name: 'New folder', exact: true }).click();
  const folder = page.getByRole('dialog', { name: 'New folder', exact: true });
  await folder.getByLabel('Name', { exact: true }).fill('Personal'); await folder.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Personal', exact: true }).click(); await createLogin(page, 'Folder login');
  await page.getByRole('button', { name: 'More actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
  await page.mouse.click(4, 4);
  await expect(page.getByRole('dialog', { name: 'Delete', exact: true })).toBeVisible();
  await page.getByRole('dialog', { name: 'Delete', exact: true }).getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Trash', exact: true }).click(); await page.getByRole('button', { name: 'Folder login alice', exact: true }).click();
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await page.getByRole('button', { name: 'Personal', exact: true }).click(); await expect(page.getByRole('button', { name: 'Folder login alice', exact: true })).toBeVisible();
});

test('a locked vault can be reset and rebuilt with a different master password', async ({ page }) => {
  await createVault(page);
  await createLogin(page);
  await page.getByRole('button', { name: 'Lock vault', exact: true }).click();
  await page.getByRole('button', { name: 'Forgot master password?' }).click();
  const dialog = page.getByRole('dialog', { name: 'Recover or rebuild vault' });
  const confirm = dialog.getByRole('textbox', { name: 'Type RESET to confirm erasing and rebuilding the vault' });
  const reset = dialog.getByRole('button', { name: 'Erase old vault & rebuild' });
  await confirm.fill('WRONG');
  await expect(reset).toBeDisabled();
  await page.mouse.click(4, 4);
  await expect(dialog).toBeVisible();
  await confirm.fill('reset');
  await reset.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText('Old vault erased. You can now create a new master password.');
  await page.getByLabel('Master password', { exact: true }).fill('fresh rebuilt master password');
  await page.getByLabel('Confirm password', { exact: true }).fill('fresh rebuilt master password');
  await page.getByRole('button', { name: 'Create vault', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Password Vault', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Example account alice', exact: true })).toHaveCount(0);
});

test('vault export success expires and stays cleared when the dialog reopens', async ({ page }) => {
  await createVault(page);
  await page.evaluate(() => {
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        invoke: async (command: string) => command === 'plugin:dialog|save' ? 'D:\\exports\\vault.lmvault' : null,
      },
    });
  });
  await page.clock.install();
  const dialog = page.getByRole('dialog', { name: 'Export', exact: true });
  const folder = dialog.getByRole('button', { name: 'Open containing folder' });
  const openExport = async () => {
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Export', exact: true }).click();
  };
  const exportVault = async () => {
    await dialog.getByRole('button', { name: 'Choose file', exact: true }).click();
    await dialog.getByRole('button', { name: 'Export', exact: true }).click();
    await expect(folder).toBeVisible();
  };
  await openExport();
  await exportVault();
  await page.clock.fastForward(8500);
  await expect(folder).toHaveCount(0);
  await exportVault();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await openExport();
  await expect(folder).toHaveCount(0);
});

test('saving the issued recovery key handles cancellation, failure and success', async ({ page }) => {
  await createVault(page, 'recoveryKey');
  const dialog = page.getByRole('dialog', { name: 'Save your recovery key' });
  const key = dialog.getByText('LMVK-TEST-RECOVERY-KEY', { exact: true });
  const save = dialog.getByRole('button', { name: 'Save as text file' });
  await expect(key).toBeVisible();

  await save.click();
  await expect(save).toBeEnabled();
  await expect(key).toBeVisible();
  await expect(dialog.getByRole('status')).toHaveCount(0);
  await expect(dialog.getByRole('alert')).toHaveCount(0);

  await save.click();
  await expect(dialog.getByRole('alert')).toContainText('Choose a new filename');
  await expect(key).toBeVisible();

  await save.click();
  await expect(dialog.getByRole('status')).toHaveText('The recovery key was saved as a text file.');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'I have saved it safely' }).click();
  await expect(dialog).toHaveCount(0);
});

test('keyboard navigation reaches and opens an offscreen vault record', async ({ page, browserName }) => {
  // Safari uses Option+Tab for full keyboard navigation by default on macOS.
  const tab = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
  await createVault(page, 'manyRecords');
  const rows = page.locator('.vault-record-row');
  await expect(rows).toHaveCount(48);
  const firstDeferredRow = rows.nth(32);
  await expect(firstDeferredRow).not.toBeInViewport();
  await rows.nth(31).getByRole('button', { name: 'Toggle favorite' }).focus();
  await page.keyboard.press(tab);
  await expect(firstDeferredRow.getByRole('checkbox')).toBeFocused();
  await page.keyboard.press(tab);
  await expect(firstDeferredRow.getByRole('button', { name: /Sample record 33/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Sample record 33', exact: true })).toBeVisible();
});

test('nested generator dialog preserves editor and fills generated password', async ({ page }) => {
  await createVault(page); await page.getByRole('button', { name: 'New record', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'New record', exact: true }); await editor.getByLabel('Name', { exact: true }).fill('Generated login');
  await editor.getByRole('button', { name: 'Password generator', exact: true }).click();
  const generator = page.getByRole('dialog', { name: 'Password generator', exact: true });
  await page.mouse.click(4, 4);
  await expect(generator).toBeVisible();
  await expect(editor.getByLabel('Name', { exact: true })).toHaveValue('Generated login');
  await generator.getByRole('button', { name: 'Generate again', exact: true }).click(); await generator.getByRole('button', { name: 'Use this password', exact: true }).click();
  await expect(editor).toBeVisible(); await expect(editor.getByLabel('Password', { exact: true })).toHaveValue('R7!vQ9@kN4#tP8$xW2%z');
  await editor.getByRole('button', { name: 'Password generator', exact: true }).click(); await page.keyboard.press('Escape'); await expect(generator).toHaveCount(0); await expect(editor).toBeVisible();
});
test('Chinese labels and narrow layout remain usable', async ({ page }, info) => {
  await page.setViewportSize({ width: 760, height: 850 }); await page.goto('/tests/theme/vault.html?theme=dark');
  await page.getByLabel('主密码', { exact: true }).fill(master); await page.getByLabel('确认密码', { exact: true }).fill(master); await page.getByRole('button', { name: '创建密码库', exact: true }).click();
  await page.getByRole('button', { name: '新建记录', exact: true }).click(); const dialog = page.getByRole('dialog', { name: '新建记录', exact: true });
  await dialog.getByLabel('名称', { exact: true }).fill('测试记录'); await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByRole('heading', { name: '测试记录', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.screenshot({ path: info.outputPath('vault-narrow-dark.png') });
});
