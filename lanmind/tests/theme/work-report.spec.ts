import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('shows the complete editable report and PPT prompts and submits them verbatim', async ({ page }) => {
  await page.route('**/api/test-report/**', route => route.fulfill({ status: 400 }));
  await page.goto('/tests/theme/report.html');
  const report = page.getByRole('textbox', { name: 'Report instructions' });
  await expect(report).toBeVisible();
  await expect(report).toHaveValue(/completedInPeriod[\s\S]*Return only Markdown/);
  expect(await report.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  const text = '  Custom report\nLeave this line as entered.  ';
  await report.fill(text);
  const reportRequest = page.waitForRequest('**/api/test-report/report');
  await page.getByRole('button', { name: 'Generate report', exact: true }).click();
  expect((await reportRequest).postDataJSON().promptOverride).toBe(text);

  await page.getByRole('button', { name: 'Presentation', exact: true }).click();
  const ppt = page.getByRole('textbox', { name: 'Presentation instructions' });
  await expect(ppt).toHaveValue(/Return only a JSON object[\s\S]*speakerNotes[\s\S]*Allowed visual.kind/);
  expect(await ppt.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  await ppt.fill('  Custom slides\nwith spacing.  ');
  const pptRequest = page.waitForRequest('**/api/test-report/ppt');
  await page.getByRole('button', { name: 'Generate slide plan' }).click();
  expect((await pptRequest).postDataJSON().promptOverride).toBe('  Custom slides\nwith spacing.  ');
  await page.getByRole('button', { name: 'Restore default instructions' }).click();
  await expect(ppt).toHaveValue(/Return only a JSON object/);
});

test('exports the selected project and period as JSON or spreadsheet-safe CSV', async ({ page }) => {
  await page.goto('/tests/theme/report.html');
  await page.getByRole('button', { name: 'Filter report tasks by project' }).click();
  await page.getByRole('option', { name: 'Product' }).click();
  const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Review interface' }) });
  await expect(card.getByText('Planned', { exact: true })).toBeVisible();
  await expect(card.getByText('Created by me', { exact: true })).toBeVisible();
  await expect(card.getByText('Due after period')).toBeVisible();
  await expect(page.getByText('Operations activity')).toHaveCount(0);

  const exportButton = page.getByRole('button', { name: 'Export period tasks' });
  const csvDownload = page.waitForEvent('download');
  await exportButton.click();
  const csv = await csvDownload;
  expect(csv.suggestedFilename()).toMatch(/\.csv$/);
  const csvText = await readFile((await csv.path())!, 'utf8');
  expect(csvText.charCodeAt(0)).toBe(0xfeff);
  expect(csvText).toContain(`"'=""Delivered"""`);
  expect(csvText).toContain('First line\nExample with a comma, and ""quotes"".');
  expect(csvText).not.toContain('Operations activity');

  await page.getByRole('button', { name: 'Export format' }).click();
  await page.getByRole('option', { name: 'JSON' }).click();
  const jsonDownload = page.waitForEvent('download');
  await exportButton.click();
  const json = await jsonDownload;
  expect(json.suggestedFilename()).toMatch(/\.json$/);
  const payload = JSON.parse(await readFile((await json.path())!, 'utf8'));
  expect(payload.project).toEqual({ id: 'product', name: 'Product' });
  expect(payload.startDate).toBe(payload.endDate);
  expect(payload.tasks).toHaveLength(2);
  expect(payload.tasks).toContainEqual(expect.objectContaining({ id: 'plan', planned: true, reasons: ['created', 'upcomingDue'] }));
});
