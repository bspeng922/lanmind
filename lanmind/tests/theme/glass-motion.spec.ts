import { expect, test } from '@playwright/test';
import { glassMedia } from './glassMedia';

const main = '/tests/theme/index.html?view=main&theme=light&locale=en-US';

test('glass page, dialog, and menu entrances respect reduced motion and keep the menu anchored', async ({ page }) => {
  const setMedia = await glassMedia(page);
  await setMedia({ colorScheme: 'light' });
  await page.addInitScript(() => localStorage.setItem('lanmind-glass-effect', 'true'));
  await page.goto(main);

  const sidebar = page.locator('.app-sidebar');
  const calendar = page.locator('.calendar-view');
  await sidebar.getByText('Calendar', { exact: true }).click();
  await expect(calendar).toBeVisible({ timeout: 20_000 });
  await expect(calendar).toHaveCSS('animation-name', 'glass-surface-enter');
  await sidebar.getByText('All tasks', { exact: true }).click();
  await page.locator('.task-list-card .task-card-title').first().click();
  const dialog = page.locator('.task-detail-panel--edit');
  await expect(dialog).toHaveCSS('animation-name', 'glass-dialog-enter');
  const menuButton = dialog.locator('.task-detail-header [aria-haspopup="menu"]');
  await menuButton.click();
  const menu = page.locator('body > [role="menu"]');
  await expect(menu).toHaveCSS('animation-name', 'glass-popover-enter');
  await expect(menu).toHaveCSS('transition-property', 'none');
  await expect(menu).toHaveCSS('transform', 'none');
  const bounds = await menu.boundingBox();
  expect(bounds?.x).toBeGreaterThan(0);
  expect(bounds?.y).toBeGreaterThan(0);
  await expect(menu).toHaveCSS('opacity', '1');
  expect(await menu.boundingBox()).toEqual(bounds);
  await page.keyboard.press('Escape');
  await expect(menu).not.toBeVisible();
  await expect(dialog).toBeVisible();

  await setMedia({ colorScheme: 'light', reducedMotion: true });
  await expect(dialog).not.toHaveCSS('animation-name', 'glass-dialog-enter');
  await menuButton.click();
  await expect(menu).not.toHaveCSS('animation-name', 'glass-surface-enter');
  expect(await menu.boundingBox()).toEqual(bounds);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await sidebar.getByText('Calendar', { exact: true }).click();
  await expect(calendar).toBeVisible({ timeout: 20_000 });
  await expect(calendar).not.toHaveCSS('animation-name', 'glass-surface-enter');
});

test('project settings and task risk analysis animate their glass dialogs', async ({ page }) => {
  const setMedia = await glassMedia(page);
  await page.addInitScript(() => localStorage.setItem('lanmind-glass-effect', 'true'));

  for (const view of ['project', 'risk']) {
    await setMedia({ colorScheme: 'light' });
    await page.goto(`/tests/theme/index.html?view=${view}&theme=light&locale=en-US`);
    const dialog = page.locator('[data-glass-surface="dialog"]');
    await expect(dialog).toHaveCSS('backdrop-filter', /blur\(/);
    await expect(dialog).toHaveCSS('animation-name', 'glass-dialog-enter');

    await setMedia({ colorScheme: 'light', reducedMotion: true });
    await expect(dialog).toHaveCSS('animation-name', 'none');
  }
});

test('optical tabs animate pointer selection and keep keyboard selection when motion is reduced', async ({ page }) => {
  test.setTimeout(90_000);
  const setMedia = await glassMedia(page);
  await setMedia();
  await page.addInitScript(() => localStorage.setItem('lanmind-glass-effect', 'true'));
  await page.goto('/optical-transfer.html');

  const tabs = page.getByRole('tablist');
  const canvas = tabs.locator('canvas');
  await expect(canvas).toHaveAttribute('aria-hidden', 'true', { timeout: 20_000 });
  const selected = tabs.getByRole('tab', { selected: true });
  const receive = tabs.getByRole('tab', { selected: false });
  await tabs.evaluate((element) => {
    const observer = new MutationObserver(() => {
      if (element.hasAttribute('data-glass-moving')) {
        element.setAttribute('data-observed-motion', 'true');
        observer.disconnect();
      }
    });
    observer.observe(element, { attributes: true, attributeFilter: ['data-glass-moving'] });
  });
  await receive.click();
  await expect(tabs).toHaveAttribute('data-observed-motion', 'true');
  await expect(tabs).not.toHaveAttribute('data-glass-moving');
  await expect(page.getByRole('tabpanel')).toBeVisible();

  const importButton = page.getByRole('tabpanel').locator('.optical-secondary').first();
  const box = await importButton.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await expect(importButton).toHaveCSS('scale', '0.96');
  await page.mouse.move(0, 0);
  await page.mouse.up();

  await setMedia({ reducedMotion: true });
  await expect(canvas).toHaveCount(0);
  const previousName = await tabs.getByRole('tab', { selected: false }).innerText();
  await selected.press('ArrowLeft');
  const focused = tabs.getByRole('tab', { name: previousName, selected: true });
  await expect(focused).toBeFocused();
  await expect(focused.locator('[data-glass-highlight]')).toHaveCSS('opacity', '1');
});

test('glass tabs retain their selection highlight without Canvas roundRect', async ({ page }) => {
  await (await glassMedia(page))();
  await page.addInitScript(() => {
    localStorage.setItem('lanmind-glass-effect', 'true');
    Object.defineProperty(CanvasRenderingContext2D.prototype, 'roundRect', { value: undefined });
  });
  await page.goto('/optical-transfer.html');
  const tabs = page.getByRole('tablist');
  await expect(tabs.locator('canvas')).toHaveCount(0);
  const name = await tabs.getByRole('tab', { selected: false }).innerText();
  await tabs.getByRole('tab', { selected: true }).press('End');
  const selected = tabs.getByRole('tab', { name, selected: true });
  await expect(selected).toBeFocused();
  await expect(selected.locator('[data-glass-highlight]')).toHaveCSS('opacity', '1');
});

test('glass settings keep a neutral field focus and share one lens per tab list', async ({ page }) => {
  const setMedia = await glassMedia(page);
  await setMedia({ colorScheme: 'light' });
  await page.addInitScript(() => localStorage.setItem('lanmind-glass-effect', 'true'));
  await page.goto('/tests/theme/index.html?view=workspace-dissolution&theme=light&locale=en-US');
  const tabs = page.getByRole('tablist');
  const selected = tabs.getByRole('tab', { selected: true });
  const field = page.getByRole('tabpanel').getByRole('textbox').first();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('html')).toHaveAttribute('data-glass-effect', '');
  const border = await field.evaluate(input => getComputedStyle(input).getPropertyValue('--glass-field-border').trim());
  await expect(field).toHaveCSS('border-color', border);
  await field.fill('Operations');
  await expect(field).toHaveCSS('outline-style', 'none');
  await expect(field).toHaveCSS('border-color', border);
  await expect(field).toHaveCSS('box-shadow', /inset/);
  await expect(tabs.locator('canvas')).toHaveCount(1);
  await expect(selected).toHaveCSS('border-bottom-width', '0px');
  await expect(selected).toHaveCSS('box-shadow', 'none');
  await page.setViewportSize({ width: 415, height: 740 });
  await selected.press('End');
  await expect(selected).toBeFocused();
  await expect(selected).toHaveAccessibleName('Dissolve workspace');
  await expect.poll(() => tabs.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);

  await page.goto('/tests/theme/plugins.html?theme=light&locale=en-US');
  await expect(tabs.locator('canvas')).toHaveCount(1);
  await expect(page.locator('article canvas')).toHaveCount(0);
  await setMedia({ reducedMotion: true, colorScheme: 'light' });
  await selected.press('ArrowRight');
  await expect(selected).toBeFocused();
  await expect(selected).toHaveAccessibleName('Plugin marketplace');
  await expect(tabs.locator('canvas')).toHaveCount(0);
  const highlight = selected.locator('[data-glass-highlight]');
  await expect(highlight).toHaveCSS('opacity', '1');
  await expect(highlight).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

test('shared task controls draw optical glass, keep popup coordinates, and release on close', async ({ page }) => {
  test.setTimeout(90_000);
  const setMedia = await glassMedia(page);
  await setMedia();
  await page.addInitScript(() => localStorage.setItem('lanmind-glass-effect', 'true'));
  await page.goto('/tests/theme/index.html?view=task&locale=en-US&theme=dark');
  const dialog = page.getByRole('dialog', { name: 'Edit task', exact: true });
  const save = dialog.getByRole('button', { name: 'Save changes', exact: true });
  const status = dialog.getByRole('button', { name: 'Choose task status', exact: true });
  const popup = page.locator('.filter-select-menu[data-glass-popup]');
  await expect(save).toHaveAttribute('data-glass-ready', '', { timeout: 20_000 });
  await expect(dialog.locator('.lg-slider-thumb')).toHaveAttribute('data-glass-ready', '');
  await expect(dialog.locator('.filter-select-trigger canvas, .task-detail-header canvas')).toHaveCount(0);
  await expect(dialog.locator('.task-detail-header button').first()).toHaveCSS('box-shadow', 'none');
  const painted = await save.locator('canvas').evaluate((element: HTMLCanvasElement) => {
    const context = element.getContext('2d');
    const pixels = context?.getImageData(0, 0, element.width, element.height).data;
    return pixels?.some((channel, index) => index % 4 === 3 && channel > 0) ?? false;
  });
  expect(painted).toBe(true);
  const button = (await save.boundingBox())!;
  await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
  await page.mouse.down();
  const scale = () => save.evaluate(element => parseFloat(getComputedStyle(element).scale) || 1);
  await expect.poll(scale).toBeGreaterThan(1.045);
  await page.mouse.move(2, 2);
  await page.mouse.up();
  await expect.poll(scale).toBeCloseTo(1, 2);

  await status.press('Enter');
  await expect(popup).toBeVisible();
  await expect(status).toHaveAttribute('data-glass-anchor', '');
  await expect(dialog.locator('.filter-select-trigger canvas')).toHaveCount(1);
  await expect(popup).toHaveCSS('transition-property', 'none');
  await expect(popup).not.toHaveAttribute('data-glass-off');
  const bounds = await popup.boundingBox();
  expect(bounds?.x).toBeGreaterThan(0);
  expect(bounds?.y).toBeGreaterThan(0);
  await expect(popup.getByRole('listbox')).toHaveCSS('opacity', '1');
  expect(await popup.boundingBox()).toEqual(bounds);

  await popup.evaluate(element => {
    const observer = new MutationObserver(() => {
      if (!element.hasAttribute('data-ending-style')) return;
      document.documentElement.dataset.observedClosingPopup = getComputedStyle(element).pointerEvents;
      observer.disconnect();
    });
    observer.observe(element, { attributes: true, attributeFilter: ['data-ending-style'] });
  });
  await status.press('Escape');
  await expect(status).toHaveAttribute('aria-expanded', 'false');
  await expect(status).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('data-observed-closing-popup', 'none');
  await expect(popup).toHaveCount(0);
  await expect(status.locator('canvas')).toHaveCount(0);

  await setMedia({ reducedMotion: true });
  await expect(save).not.toHaveAttribute('data-glass-ready');
  await expect(status).not.toHaveAttribute('data-glass-anchor');
  await status.press('Enter');
  const fallback = page.locator('.filter-select-menu');
  await expect(fallback.getByRole('listbox')).toBeVisible();
  await expect(fallback).toHaveCSS('backdrop-filter', /blur\(/);
  await expect(fallback).not.toHaveCSS('animation-name', 'glass-popover-enter');
});
