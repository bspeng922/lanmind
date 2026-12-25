import { expect, test } from '@playwright/test';

test('Word preserves original colours in isolated pages and switches back from reading mode', async ({ page }) => {
  const workers: string[] = [];
  page.on('worker', worker => workers.push(worker.url()));
  await page.goto('/tests/theme/index.html?view=word');
  const text = page.getByText('Original document red text', { exact: true });
  await expect(text).toHaveCSS('color', 'rgb(192, 0, 0)', { timeout: 20000 });
  expect(await page.locator('.docx-render-wrapper').evaluate(node => !!node.shadowRoot)).toBe(true);
  await page.getByRole('button', { name: '阅读模式' }).click();
  await expect(page.locator('article')).toContainText('Original document red text', { timeout: 20000 });
  await page.getByRole('button', { name: '分页视图' }).click();
  await expect(text).toHaveCSS('color', 'rgb(192, 0, 0)', { timeout: 20000 });
  expect(workers.some(url => url.includes('docx.worker'))).toBe(true);
});

test('incomplete Word data leaves no stale pages or pending spinner', async ({ page }) => {
  await page.goto('/tests/theme/index.html?view=word-invalid');
  await expect(page.getByText('Word 文档解析失败')).toBeVisible({ timeout: 20000 });
  await expect(page.locator('.docx')).toHaveCount(0);
  await expect(page.locator('.animate-spin')).toHaveCount(0);
});
