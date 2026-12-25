import { test, expect, type Page } from '@playwright/test';
import type { UpdateStatus } from '../../src/components/AppUpdates';

declare global {
  interface Window {
    updateTest: { calls: string[]; result(s: UpdateStatus): void; progress(s: UpdateStatus): void; fail(): void; setEnabled(value: boolean): void };
  }
}
const ready = { phase: 'ready', version: '1.10.0', ticket: 'confirmed' } as const;
const calls = (page: Page) => page.evaluate(() => window.updateTest.calls);
const result = (page: Page, value: UpdateStatus) => page.evaluate(data => window.updateTest.result(data), value);
async function start(page: Page, theme = 'light') {
  await page.goto(`/tests/theme/index.html?view=update&locale=en-US&theme=${theme}`);
  await expect(page.getByTestId('about')).toBeEmpty();
  await expect.poll(() => calls(page), { timeout: 12000 }).toEqual(['check']);
}

test('update progress, explicit later, saved work and one confirmed install with recovery', async ({ page }) => {
  await start(page);
  const bar = page.getByRole('status').getByRole('progressbar');
  const dialog = page.getByRole('dialog');
  await page.evaluate(() => window.updateTest.progress({phase:'downloading',version:'1.10.0',received:1,total:null}));
  await expect(bar).toBeVisible();
  await expect(bar).not.toHaveAttribute('aria-valuenow');
  await page.evaluate(() => window.updateTest.progress({phase:'downloading',version:'1.10.0',received:1,total:4}));
  await expect(bar).toHaveAttribute('aria-valuenow', '25');
  await page.evaluate(() => window.updateTest.progress({phase:'verifying',version:'1.10.0'}));
  await expect(page.getByRole('status')).toContainText('Verifying signature');
  await expect(dialog).toHaveCount(0);
  await result(page, ready);
  await expect(dialog).toContainText('1.10.0');
  await expect(dialog.getByRole('button',{name:'Later'})).toBeFocused();
  await page.mouse.click(4,4);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button',{name:'Later'}).click();
  await expect(dialog).toHaveCount(0);
  expect(await calls(page)).toEqual(['check']);
  await page.getByRole('button',{name:'Review update'}).click();
  await page.evaluate(() => window.addEventListener('lanmind:prepare-update', e => e.preventDefault(), {once:true}));
  const confirm = dialog.getByRole('button',{name:'Install and restart'});
  await confirm.click();
  await expect(dialog.getByRole('alert')).toContainText('Save your Wiki drafts');
  expect(await calls(page)).toEqual(['check']);
  await confirm.evaluate(button => { (button as HTMLElement).click(); (button as HTMLElement).click(); });
  await expect(dialog.getByRole('progressbar')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  expect(await calls(page)).toEqual(['check','install:confirmed']);
  await page.evaluate(() => window.updateTest.fail());
  await expect(dialog.getByRole('alert')).toContainText('Installation did not finish');
  await confirm.click();
  expect(await calls(page)).toEqual(['check','install:confirmed','install:confirmed']);
});

test('unreachable GitHub, late results and locked sessions never surface stale prompts', async ({page}) => {
  await start(page, 'dark');
  await result(page,{phase:'hidden'});
  await expect(page.getByTestId('about')).toBeEmpty();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => calls(page)).toHaveLength(2);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await result(page,ready);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => calls(page)).toHaveLength(3);
  await result(page,ready);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.evaluate(() => window.updateTest.setEnabled(false));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('about')).toBeEmpty();
  expect(await calls(page)).toEqual(['check','check','check']);
});

test('no update, failed verification and manual recheck never start installation', async ({page}) => {
  await start(page);
  await result(page,{phase:'current'});
  await expect(page.getByText('Up to date')).toBeVisible();
  await page.getByRole('button',{name:'Check for updates'}).click();
  await result(page,{phase:'failed'});
  await expect(page.getByText(/Could not verify/)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await calls(page)).toEqual(['check','check']);
});

test('recheck suspends confirmation and a failed offline install cannot revive the old prompt', async ({ page }) => {
  await start(page);
  await result(page, ready);
  const dialog = page.getByRole('dialog');
  const install = dialog.getByRole('button', { name: 'Install and restart' });
  await expect(install).toBeEnabled();
  await dialog.dispatchEvent('keydown', { key: 'Escape', isComposing: true });
  await expect(dialog).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(install).toBeDisabled();
  await result(page, { ...ready, ticket: 'new' });
  await install.click();
  await expect(dialog.getByRole('progressbar')).toBeVisible();
  await page.evaluate(() => {
    window.dispatchEvent(new Event('offline'));
    window.updateTest.fail();
  });
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('about')).toBeEmpty();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => calls(page)).toEqual(['check', 'check', 'install:new', 'check']);
  await result(page, { phase: 'current' });
  await expect(page.getByText('Up to date')).toBeVisible();
});
