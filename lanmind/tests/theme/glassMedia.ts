import type { Page } from '@playwright/test';

export async function glassMedia(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  return (options: { reduce?: boolean; reducedMotion?: boolean; colorScheme?: string; forcedColors?: boolean } = {}) =>
    cdp.send('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-reduced-transparency', value: options.reduce ? 'reduce' : 'no-preference' },
        { name: 'prefers-color-scheme', value: options.colorScheme ?? 'dark' },
        { name: 'prefers-reduced-motion', value: options.reducedMotion ? 'reduce' : 'no-preference' },
        { name: 'prefers-contrast', value: 'no-preference' },
        { name: 'forced-colors', value: options.forcedColors ? 'active' : 'none' },
      ],
    });
}
