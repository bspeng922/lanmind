import path from 'node:path';
import { test, expect as baseExpect, type Page } from '@playwright/test';

const WASM_FILES: Array<[RegExp, string]> = [
  [/fast_qr_wasm_bg\.wasm/i, path.resolve('node_modules/@raptorqr/fast-qr-wasm/src/wasm/raptorqr_fast_qr_wasm_bg.wasm')],
  [/raptorq_wasm_bg\.wasm/i, path.resolve('node_modules/@raptorqr/raptorq-wasm/src/wasm/raptorqr_raptorq_wasm_bg.wasm')],
  [/zstd\.wasm/i, path.resolve('node_modules/@bokuweb/zstd-wasm/dist/esm/zstd.wasm')],
];

const expect = baseExpect.configure({ timeout: 20_000 });
const FROZEN_NOW = new Date('2026-12-04T10:30:00+08:00');

async function openPreviewApp(
  page: Page,
  options: { theme?: 'dark' | 'light'; glass?: boolean } = {},
) {
  const { theme = 'dark', glass = true } = options;
  await page.clock.install({ time: FROZEN_NOW });
  await page.clock.resume();
  await page.goto(
    `/tests/theme/index.html?view=preview-app&theme=${theme}&glass=${glass ? 'true' : 'false'}&locale=zh-CN`,
  );
  await expect(page.locator('.app-rail')).toBeVisible();
  await expect(page.getByText('核心客户端').first()).toBeVisible();
}

async function openStandalonePreview(
  page: Page,
  view: string,
  options: { theme?: 'dark' | 'light'; glass?: boolean } = {},
) {
  const { theme = 'dark', glass = true } = options;
  await page.clock.install({ time: FROZEN_NOW });
  await page.clock.resume();
  await page.goto(
    `/tests/theme/index.html?view=${view}&theme=${theme}&glass=${glass ? 'true' : 'false'}&locale=zh-CN`,
  );
}

test.describe('Generate High-Definition UI Preview Screenshots', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('capture 01_kanban_view.png', async ({ page }) => {
    await openPreviewApp(page);
    await page.locator('.sidebar-nav-item', { hasText: '看板视图' }).click();
    await expect(page.getByText('跨平台桌面客户端构建与签名验证').first()).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: '../docs/images/01_kanban_view.png' });
  });

  test('capture 02_tasks_list.png', async ({ page }) => {
    await openPreviewApp(page);
    await page.locator('[data-project-drag-id]', { hasText: '核心客户端' }).first().click();
    const card = page.locator('[data-task-id="task-lan-18"]');
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: /展开详情|详情/ }).first().click();
    await expect(card.getByText('Windows NSIS 与双语 MSI 安装包校验')).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: '../docs/images/02_tasks_list.png' });
  });

  test('capture 03_calendar_view.png', async ({ page }) => {
    await openPreviewApp(page);
    await page.locator('.sidebar-nav-item', { hasText: '日历视图' }).click();
    await expect(page.getByText('2026年12月')).toBeVisible();
    await expect(page.getByText('WebView2 液态玻璃边缘折射适配').first()).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: '../docs/images/03_calendar_view.png' });
  });

  test('capture 04_report_studio.png', async ({ page }) => {
    await openPreviewApp(page);
    await page.locator('.sidebar-nav-item', { hasText: '工作汇报' }).click();
    await page.getByRole('button', { name: '周报', exact: true }).click();
    await page.getByRole('button', { name: '生成工作汇报', exact: true }).click();
    await expect(page.getByText('智域协同第 49 周研发协同周报').first()).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: '../docs/images/04_report_studio.png' });
  });

  test('capture 05_llm_settings.png', async ({ page }) => {
    await openPreviewApp(page);
    await page.locator('.app-rail').getByRole('button', { name: '系统设置', exact: true }).click();
    await page.getByRole('button', { name: '模型供应商', exact: true }).click();
    await expect(page.getByText('企业内网 vLLM')).toBeVisible();
    await expect(page.getByText('本机 Ollama')).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: '../docs/images/05_llm_settings.png' });
  });

  test('capture 06_desktop_calendar.png', async ({ page }) => {
    await openStandalonePreview(page, 'preview-desktop-calendar');
    await expect(page.getByText('2026年12月4日').first()).toBeVisible();
    await expect(page.getByText('WebView2 液态玻璃边缘折射适配').first()).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: '../docs/images/06_desktop_calendar.png' });
  });

  test('capture 07_lan_chat.png', async ({ page }) => {
    await openStandalonePreview(page, 'preview-chat');
    await expect(page.getByText('项目组: 核心客户端').first()).toBeVisible();
    await expect(page.getByText('v0.2.5-视觉验收清单.md')).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: '../docs/images/07_lan_chat.png' });
  });

  test('capture 08_optical_transfer.png', async ({ page }) => {
    await page.route(/\.wasm(\?.*)?$/i, async (route) => {
      const url = route.request().url();
      const hit = WASM_FILES.find(([pattern]) => pattern.test(url));
      if (hit) {
        await route.fulfill({ path: hit[1], contentType: 'application/wasm' });
      } else {
        await route.continue();
      }
    });
    await openPreviewApp(page);
    await page.locator('.app-rail').getByRole('button', { name: '光学文件传输', exact: true }).click();
    await expect(page.getByText('选择并准备文件')).toBeVisible();

    // Deterministic incompressible payload so Zstd/RaptorQ generates crisp multi-frame QR stream
    const payload = Buffer.alloc(10_240);
    let state = 0x12345678;
    for (let i = 0; i < payload.length; i++) {
      state = (state * 1664525 + 1013904223) >>> 0;
      payload[i] = (state >>> 24) & 0xff;
    }

    await page.locator('.optical-dropzone input[type="file"]').setInputFiles({
      name: 'v0.2.5-内网验收交付包.zip',
      mimeType: 'application/zip',
      buffer: payload,
    });
    await page.locator('input[type="password"]').fill('LanMind#2026');
    await page.getByRole('button', { name: '准备并生成二维码', exact: true }).click();
    await expect(page.locator('.optical-qr-canvas')).toBeVisible();
    await expect(page.getByText('AES-256 加密').first()).toBeVisible();
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: '暂停', exact: true }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: '../docs/images/08_optical_transfer.png' });
  });

  test('capture 09_wiki_knowledge_base.png', async ({ page }) => {
    await openPreviewApp(page);
    await page.locator('.app-rail').getByRole('button', { name: 'Wiki 知识库', exact: true }).click();
    await expect(page.getByText('智域协同技术架构与产品白皮书').first()).toBeVisible();
    await page.getByRole('group', { name: '页面模式', exact: true }).getByRole('button', { name: '编辑', exact: true }).click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: '../docs/images/09_wiki_knowledge_base.png' });
  });

  test('capture 10_ai_agent_workspace.png', async ({ page }) => {
    await openPreviewApp(page);
    await page.locator('.app-rail').getByRole('button', { name: 'AI 助手', exact: true }).click();
    await expect(page.getByText('排查核心客户端交付风险与排期').first()).toBeVisible();
    const askCard = page.getByRole('region', { name: '需要你确认', exact: true });
    await expect(askCard).toBeVisible();
    const firstOption = askCard.getByRole('checkbox').first();
    if (await firstOption.isVisible()) {
      await firstOption.check();
    }
    await page.waitForTimeout(500);
    await page.screenshot({ path: '../docs/images/10_ai_agent_workspace.png' });
  });

  test('capture 11_workspace_settings.png', async ({ page }) => {
    await openPreviewApp(page);
    await page.getByRole('button', { name: '工作区', exact: true }).click();
    await page.getByRole('menuitem', { name: '工作区设置', exact: true }).click();
    await page.getByRole('tab', { name: /用户与组织/ }).click();
    await expect(page.getByText('研发中心', { exact: true })).toBeVisible();
    await expect(page.getByText('苏晴').first()).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: '../docs/images/11_workspace_settings.png' });
  });

  test('capture 12_task_recycle_bin.png', async ({ page }) => {
    await openPreviewApp(page);
    await page.locator('.sidebar-nav-item', { hasText: '任务回收站' }).click();
    await expect(page.locator('.task-recycle-view')).toBeVisible();
    await expect(page.getByText('旧版构建脚本归档（含 2 个子任务）')).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: '../docs/images/12_task_recycle_bin.png' });
  });

  test('capture 13_timeline_view.png', async ({ page }) => {
    await openPreviewApp(page, { theme: 'light', glass: true });
    await page.locator('.sidebar-nav-item', { hasText: '时间线' }).click();
    await page.locator('.timeline-days-switch').getByRole('button', { name: '14 天' }).click();
    await expect(page.getByText('跨平台桌面客户端构建与签名验证').first()).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: '../docs/images/13_timeline_view.png' });
  });

  test('capture 14_password_vault.png', async ({ page }) => {
    await openStandalonePreview(page, 'preview-vault');
    await expect(page.getByText('GitLab 内网代码托管平台')).toBeVisible();
    await page.getByRole('button', { name: /发布构建机 SSH 密钥/ }).click();
    await expect(page.getByText('SHA256:9xK4mN2pQ7rT1vW8yB3zC5dF6hJ0lM4nP8qR2sT6uV')).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: '../docs/images/14_password_vault.png' });
  });
});
