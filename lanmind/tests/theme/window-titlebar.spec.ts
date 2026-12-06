import { expect, test, type Page } from '@playwright/test';

async function setPlatform(page: Page, platform: string) {
  await page.addInitScript((value) => {
    Object.defineProperty(navigator, 'platform', { value });
    Object.defineProperty(navigator, 'userAgent', { value });
  }, platform);
}

for (const theme of ['light', 'dark']) {
  for (const width of [1320, 1120, 900]) {
    test(`macOS ${theme} at ${width}px keeps a separate toolbar row below the native title bar`, async ({ page }) => {
      await setPlatform(page, 'MacIntel');
      await page.setViewportSize({ width, height: 820 });
      await page.goto(`/tests/theme/window-titlebar.html?theme=${theme}`);
      const titlebar = page.locator('.app-shell-native-titlebar');
      const topbar = page.locator('.app-shell-topbar');
      const header = page.locator('.app-header');
      await expect(titlebar).toBeVisible();
      const title = titlebar.getByRole('heading', { name: 'LanMind', exact: true });
      await expect(title).toBeVisible();
      const titleBounds = await title.boundingBox();
      expect(titleBounds!.x + titleBounds!.width / 2).toBeCloseTo(width / 2, 0);
      await expect(titlebar).toHaveAttribute('data-tauri-drag-region', 'deep');
      await expect(titlebar.locator('button')).toHaveCount(0);
      await expect(topbar).toHaveCSS('padding-left', '0px');
      await expect(header.locator('.app-header-brand')).toHaveCount(0);
      await expect(header.locator('.window-control-button')).toHaveCount(0);
      await expect(page.locator('.app-rail h1')).toHaveCount(0);
      await expect(header.locator('button').first()).toBeVisible();
      const topbarBounds = await topbar.boundingBox();
      expect(topbarBounds!.x).toBe(0);
      expect(topbarBounds!.width).toBe(width);
      const titlebarBounds = await titlebar.boundingBox();
      expect(titlebarBounds!.y + titlebarBounds!.height).toBeLessThanOrEqual(topbarBounds!.y);
      await expect(header.locator('[data-tauri-drag-region]')).toHaveCount(0);
      const contentBounds = await page.locator('output').boundingBox();
      expect(topbarBounds!.y + topbarBounds!.height).toBeLessThanOrEqual(contentBounds!.y);
      for (const name of ['Back', 'Forward', 'Workspace', 'Command palette', 'Quick add task']) {
        const button = header.getByRole('button', { name, exact: true });
        await expect(button).toBeVisible();
        const buttonBounds = await button.boundingBox();
        expect(buttonBounds!.y).toBeGreaterThanOrEqual(topbarBounds!.y);
        expect(buttonBounds!.y + buttonBounds!.height).toBeLessThanOrEqual(topbarBounds!.y + topbarBounds!.height);
      }
      await expect.poll(() => header.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
      await header.getByRole('button', { name: 'Back', exact: true }).click();
      await expect(page.locator('output')).toHaveText('back');
      await header.getByRole('button', { name: 'Forward', exact: true }).click();
      await expect(page.locator('output')).toHaveText('forward');
      await header.getByRole('button', { name: 'Workspace', exact: true }).click();
      const menu = page.getByRole('menu', { name: 'Workspace', exact: true });
      await expect(menu).toBeVisible();
      expect((await menu.boundingBox())!.y).toBeGreaterThan(0);
      await menu.getByRole('menuitem', { name: 'Workspace Settings', exact: true }).click();
      await expect(page.locator('output')).toHaveText('workspace-settings');
      await header.getByRole('button', { name: 'Quick add task', exact: true }).click();
      await expect(page.locator('output')).toHaveText('quick-add');
      await header.getByRole('button', { name: 'Command palette', exact: true }).click();
      await expect(page.locator('output')).toHaveText('search');
      await header.dispatchEvent('dblclick');
      expect(await page.evaluate(() => (window as any).__titleBarFixture.commands)).not.toContain('plugin:window|toggle_maximize');
      if (width === 900) {
        const toggle = page.getByTestId('mobile-navigation-toggle');
        expect((await toggle.boundingBox())!.x).toBeGreaterThanOrEqual(0);
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      }
    });
  }
}

for (const platform of ['Win32', 'Linux x86_64']) {
  test(`${platform} uses the desktop window buttons and header branding`, async ({ page }) => {
    await setPlatform(page, platform);
    await page.goto('/tests/theme/window-titlebar.html');
    const header = page.locator('.app-header');
    await expect(page.locator('.app-shell-native-titlebar')).toHaveCount(0);
    await expect(header.locator('.app-header-brand')).toBeVisible();
    await expect(header.locator('.window-control-button')).toHaveCount(3);
    await expect(page.locator('.app-rail h1')).toHaveCount(0);
    await header.getByRole('button', { name: 'Maximize window', exact: true }).click();
    await expect(header.getByRole('button', { name: 'Restore window', exact: true })).toBeVisible();
    await header.getByRole('button', { name: 'Restore window', exact: true }).click();
    await header.getByRole('button', { name: 'Minimize window', exact: true }).click();
    await header.getByRole('button', { name: 'Close window', exact: true }).click();
    expect(await page.evaluate(() => (window as any).__titleBarFixture.commands)).toEqual(expect.arrayContaining([
      'plugin:window|toggle_maximize', 'plugin:window|minimize', 'plugin:window|close',
    ]));
  });
}

test('macOS browser uses the web header layout', async ({ page }) => {
  await setPlatform(page, 'MacIntel');
  await page.goto('/tests/theme/window-titlebar.html?desktop=false');
  await expect(page.locator('.app-shell-native-titlebar')).toHaveCount(0);
  await expect(page.locator('.app-header-brand')).toBeVisible();
  await expect(page.locator('.app-rail h1')).toHaveCount(0);
});

for (const platform of ['MacIntel', 'Win32', 'Linux x86_64']) {
  test(`${platform} lock screen uses the platform title bar and unlocks`, async ({ page }) => {
    await setPlatform(page, platform);
    await page.goto('/tests/theme/window-titlebar.html?locked');
    const lock = page.getByRole('dialog', { name: 'Application lock', exact: true });
    const titlebar = lock.locator('.app-shell-native-titlebar');
    const topbar = page.locator('.app-lock-topbar');
    if (platform === 'MacIntel') {
      await expect(titlebar).toBeVisible();
      await expect(titlebar.getByRole('heading', { name: 'LanMind', exact: true })).toBeVisible();
      await expect(topbar).toHaveCount(0);
      await expect(topbar.locator('.window-control-button')).toHaveCount(0);
    } else {
      await expect(titlebar).toHaveCount(0);
      await expect(topbar).toBeVisible();
      await expect(topbar.locator('.window-control-button')).toHaveCount(2);
      await expect(topbar).toHaveCSS('padding-left', '16px');
    }
    await page.getByLabel('Unlock password', { exact: true }).fill('fixture password');
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(topbar).toHaveCount(0);
    await expect(page.locator('.app-header')).toBeVisible();
  });
}
