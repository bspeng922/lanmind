import { expect, test } from '@playwright/test';

for (const role of ['owner', 'admin']) {
  for (const embedded of [false, true]) {
    test(`${role} creates the first group in an empty workspace (${embedded ? 'page' : 'modal'})`, async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem('lanmind-glass-effect', 'true'));
      await page.goto(`/tests/theme/index.html?view=chat-creation&locale=en-US&role=${role}${embedded ? '&embedded' : ''}`);
      const launch = page.getByRole('button', { name: 'Create group', exact: true }).first();
      await expect(launch).toBeVisible();
      await expect(page.locator('.chat-group-item')).toHaveCount(0);
      await launch.click();
      const dialog = page.getByRole('dialog', { name: 'Create group', exact: true });
      const overlay = page.locator('.bg-overlay').filter({ has: dialog });
      await expect(overlay).toHaveCSS('backdrop-filter', /^blur\(/);
      await expect(overlay).toHaveCSS('background-color', /^rgba\(\d+, \d+, \d+, 0\.\d+\)$/);
      expect(await overlay.boundingBox()).toEqual({ x: 0, y: 0, ...page.viewportSize() });
      const form = dialog.locator('#create-group-form');
      await expect(form).toBeVisible();
      await form.getByPlaceholder('e.g. Frontend and AI Team').fill('First workspace group');
      await overlay.click({ position: { x: 8, y: 8 } });
      await expect(form.getByPlaceholder('e.g. Frontend and AI Team')).toHaveValue('First workspace group');
      await form.getByText('Teammate', { exact: true }).click();
      await expect(form.getByRole('checkbox', { name: 'Select member: Teammate', exact: true })).toBeChecked();
      await page.locator('button[form="create-group-form"]').click();
      await expect(form).toHaveCount(0);
      await expect(page.getByText('First workspace group', { exact: true }).first()).toBeVisible();
    });
  }
}

for (const role of ['member', 'guest', 'pending', 'other-workspace']) {
  test(`${role} does not receive workspace manager group-creation privileges`, async ({ page }) => {
    await page.goto(`/tests/theme/index.html?view=chat-creation&locale=en-US&role=${role}&embedded`);
    await expect(page.getByText('No groups', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create group', exact: true })).toHaveCount(0);
  });
}

test('chat opens at the latest page and preserves the viewport when older messages load', async ({ page }) => {
  await page.goto('/tests/theme/index.html?view=chat-creation&locale=en-US&embedded&history');
  await page.getByRole('button', { name: 'Open chat', exact: true }).click();
  const rows = page.locator('[data-chat-message-id]');
  const viewport = rows.first().locator('xpath=../..');
  const latest = page.locator('[data-chat-message-id="history-96"]');
  await expect(rows).toHaveCount(30);
  await expect(latest).toBeInViewport();
  await expect(rows.first()).toHaveAttribute('data-chat-message-id', 'history-67');
  expect(await viewport.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(2);

  await viewport.evaluate(el => { el.scrollTop = 40; });
  await expect(rows).toHaveCount(60);
  await expect(rows.first()).toHaveAttribute('data-chat-message-id', 'history-37');
  const anchor = page.locator('[data-chat-message-id="history-67"]');
  const position = (await anchor.boundingBox())!.y - (await viewport.boundingBox())!.y;
  expect(Math.abs(position)).toBeLessThan(100);

  await page.getByRole('button', { name: 'Leave chat', exact: true }).click();
  await page.getByRole('button', { name: 'Open chat', exact: true }).click();
  await expect(rows).toHaveCount(30);
  await expect(latest).toBeInViewport();
});

test('chat can jump straight to a notification outside the latest page', async ({ page }) => {
  await page.goto('/tests/theme/index.html?view=chat-creation&locale=en-US&embedded&history&notification');
  await page.getByRole('button', { name: 'Open chat', exact: true }).click();
  const target = page.locator('[data-chat-message-id="history-16"]');
  await expect(target).toBeInViewport();
  await expect(page.locator('[data-chat-message-id]')).toHaveCount(31);
});
