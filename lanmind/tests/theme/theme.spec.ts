import { expect, test, type Locator, type Page } from '@playwright/test';
import { contrastIssues } from './contrast';
import { glassMedia } from './glassMedia';

const themes = ['dark', 'light'];

const open = async (page: Page, view: string, theme = 'light') => {
  await page.goto(`/tests/theme/index.html?view=${view}&theme=${theme}`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
};

for (const theme of themes) {
  for (const glassEffect of [false, true]) {
    test(`${theme}, glass ${glassEffect ? 'on' : 'off'}: task overlays match the project dialog`, async ({ page }) => {
      await page.clock.setFixedTime(new Date('2026-09-14T12:00:00Z'));
      await page.addInitScript(value => localStorage.setItem('lanmind-glass-effect', String(value)), glassEffect);
      await page.goto(`/tests/theme/index.html?view=main&theme=${theme}&locale=en-US`);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('html[data-glass-effect]')).toHaveCount(Number(glassEffect));

      await page.getByRole('button', { name: 'New shared project', exact: true }).click();
      const projectOverlay = page.locator('.bg-overlay').filter({
        has: page.getByRole('heading', { name: 'New project', exact: true }),
      });
      await expect(projectOverlay).toHaveCSS('background-color', /^rgba\(\d+, \d+, \d+, 0\.\d+\)$/);
      await expect(projectOverlay).toHaveCSS('backdrop-filter', /^blur\(/);
      const reference = await projectOverlay.evaluate(element => {
        const { backgroundColor, backdropFilter } = getComputedStyle(element);
        return { backgroundColor, backdropFilter };
      });
      await projectOverlay.getByRole('button', { name: 'Cancel', exact: true }).click();

      const expectProjectBackdrop = async (overlay: Locator) => {
        await expect(overlay).toHaveCSS('background-color', reference.backgroundColor);
        await expect(overlay).toHaveCSS('backdrop-filter', reference.backdropFilter);
      };
      const dialog = page.getByRole('dialog', { name: 'Quick add task', exact: true });
      const overlay = page.locator('.bg-overlay').filter({ has: dialog });
      for (const name of ['Quick add task', 'New work item (C)']) {
        await page.getByRole('button', { name, exact: true }).click();
        await expectProjectBackdrop(overlay);
        const input = dialog.getByRole('textbox');
        await input.fill('Draft task');
        await overlay.click({ position: { x: 8, y: 8 } });
        await expect(input).toHaveValue('Draft task');
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
      }

      const checkTaskDialog = async (name: 'Create task' | 'Edit task') => {
        const taskDialog = page.getByRole('dialog', { name, exact: true });
        const taskOverlay = page.locator('.task-editor-overlay');
        await expectProjectBackdrop(taskOverlay);
        await taskOverlay.click({ position: { x: 8, y: 8 } });
        await expect(taskDialog).toBeVisible();
        await taskDialog.getByRole('button', { name: 'Close', exact: true }).click();
        await expect(taskDialog).toHaveCount(0);
      };

      const sidebar = page.locator('.app-sidebar');
      await sidebar.getByText('All tasks', { exact: true }).click();
      await page.locator('.task-list-view').getByRole('button', { name: 'New task', exact: true }).first().click();
      await checkTaskDialog('Create task');

      await sidebar.getByText('Calendar', { exact: true }).click();
      const day = page.locator('[data-calendar-date="2026-09-14"]');
      await day.getByTitle('Create a task on this date', { exact: true }).click();
      await checkTaskDialog('Create task');
      await day.locator('[data-calendar-task="task-0"]').click();
      await page.getByRole('button', { name: 'Edit', exact: true }).click();
      await checkTaskDialog('Edit task');

      await sidebar.getByText('Timeline', { exact: true }).click();
      await page.locator('.timeline-view').getByRole('button', { name: 'View task: 整理项目资料', exact: true }).click();
      await checkTaskDialog('Edit task');

      await sidebar.getByText('Kanban', { exact: true }).click();
      const kanban = page.locator('.kanban-view');
      await kanban.getByRole('button', { name: /^Create a task in/ }).first().click();
      await checkTaskDialog('Create task');
      await kanban.getByText('整理项目资料', { exact: true }).click();
      await checkTaskDialog('Edit task');
    });
  }

  test(`${theme}: project files, search, folder dialog`, async ({page}, info) => {
    await open(page, 'files', theme);
    await expect(page.getByText('项目说明.md')).toBeVisible();
    const panel = page.locator('.project-files-panel');
    await expect(panel).toHaveCSS('background-color', theme === 'light' ? 'rgb(248, 249, 251)' : 'rgb(21, 24, 30)');
    await page.screenshot({path: info.outputPath('project-files.png')});
    if(theme === 'light') expect(await contrastIssues(page)).toEqual([]);
    await page.getByPlaceholder('搜索项目文件或目录...').fill('不存在的资料');
    await expect(page.getByText('没有找到匹配的文件或目录')).toBeVisible();
    await page.getByRole('button',{name:'新建目录',exact:true}).click();
    const dialog = page.getByRole('dialog',{name:'新建项目目录'});
    const submit = dialog.getByRole('button',{name:'创建目录',exact:true});
    await expect(submit).toBeDisabled();
    await dialog.getByPlaceholder('例如：raw, tmp, docs, reports...').fill('验收资料');
    await expect(submit).toBeEnabled();
    await page.screenshot({path: info.outputPath('create-folder.png')});
    await submit.click();
    await expect(dialog).not.toBeVisible();
    if(theme === 'dark') {
      await open(page,'chat',theme);
      await expect(page.locator('.chat-bubble-self')).toContainText('已收到');
      await expect(page.locator('.chat-bubble-self')).toHaveCSS('color','rgb(255, 255, 255)');
      await expect(page.locator('.lan-chat-modal')).toHaveCSS('background-color', 'rgb(21, 24, 30)');
      await page.screenshot({path: info.outputPath('chat-dark.png')});
    }
  });
}

test('light controls preserve default, hover, focus, contrast and nested theme', async ({page}, info) => {
  await open(page,'controls');
  const hover = page.getByTestId('hover-only');
  await expect(hover).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await hover.hover();
  await expect(hover).toHaveCSS('background-color','rgb(238, 240, 244)');
  await page.getByLabel('测试输入框').focus();
  await expect(page.getByLabel('测试输入框')).toBeFocused();
  await expect(page.getByLabel('测试输入框')).toHaveCSS('outline-style','none');
  await expect(page.getByRole('button',{name:'主要操作',exact:true})).toHaveCSS('color','rgb(255, 255, 255)');
  const nested = page.getByTestId('nested-theme');
  await expect(nested).toHaveCSS('color','rgb(241, 243, 245)');
  await expect(nested.locator('.chat-bubble-self')).toHaveCSS('color','rgb(255, 255, 255)');
  await expect(nested.locator('.desktop-cal-cell')).toHaveCSS('border-right-color','rgba(255, 255, 255, 0.14)');
  const calendarCheckbox = page.getByRole('checkbox',{name:'日历任务完成状态'});
  const calendarBox = page.locator('.desktop-cal-checkbox .theme-checkbox-box');
  await calendarCheckbox.press('Space');
  await expect(calendarCheckbox).toBeChecked();
  await expect(calendarBox).toHaveCSS('background-color','rgba(59, 130, 246, 0.62)');
  await calendarCheckbox.press('Space');
  await expect(calendarCheckbox).not.toBeChecked();
  await page.getByRole('heading', { name: '共用控件' }).hover();
  await expect(calendarBox).toHaveCSS('background-color','rgba(255, 255, 255, 0.55)');
  await page.screenshot({path:info.outputPath('controls.png')});
  expect(await contrastIssues(page)).toEqual([]);
});

test('report switches between markdown content and source tasks', async ({page}) => {
  await open(page, 'report');
  await page.getByRole('button', {name: 'AI 分析并生成汇报', exact: true}).click();

  const markdown = page.locator('.report-markdown');
  await expect(markdown.getByRole('heading', {name: '本周工作汇报'})).toBeVisible();
  await expect(markdown).toContainText('联调验证完成');

  await page.getByRole('tab', {name: '原始任务 (4)'}).click();
  const sourceTasks = page.getByTestId('report-source-tasks');
  await expect(sourceTasks).toContainText('整理项目资料');
  const completed = sourceTasks.getByText('已完成', { exact: true });
  const pending = sourceTasks.getByText('待处理', { exact: true });
  await expect(completed.locator('svg[aria-hidden="true"]')).toBeVisible();
  await expect(pending.locator('svg[aria-hidden="true"]')).toBeVisible();
  expect(await completed.locator('svg').getAttribute('class')).not.toBe(await pending.locator('svg').getAttribute('class'));
  await expect(markdown).not.toBeVisible();

  await page.getByRole('tab', {name: '汇报内容'}).click();
  await expect(markdown).toBeVisible();
});

for(const view of ['markdown','excel','announcement','chat','task','project','settings','report','main','calendar-window','notification','quick-add','group','forward','receipts','chat-files','profile','sync','risk','llm','theme']) {
  test(`light ${view} renders without errors`, async ({page}, info) => {
    if(view === 'notification') await page.setViewportSize({width:420,height:210});
    if(view === 'quick-add') await page.setViewportSize({width:700,height:230});
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await open(page,view);
    const surface = view === 'llm' ? page.getByRole('dialog') : page.locator('#root');
    await expect(surface).not.toBeEmpty();
    await expect.poll(()=>surface.innerText()).not.toBe('');
    if(view === 'markdown') {
      await expect(page.locator('.markdown-body')).toContainText('Theme-aware code');
      await expect(page.locator('.token.keyword').first()).toHaveCSS('color','rgb(109, 40, 217)');
    }
    if(view === 'excel') {
      await page.getByRole('cell',{name:'检查明亮主题',exact:true}).click();
      await expect(page.getByRole('cell',{name:'检查明亮主题',exact:true})).toHaveCSS('color','rgb(17, 19, 24)');
    }
    if(view === 'announcement') {
      await page.getByRole('button',{name:'发布公告',exact:true}).click();
      await page.getByPlaceholder('公告标题...').fill('主题验收通知');
      await page.getByPlaceholder('公告正文内容...').fill('公告表单与正文统一使用明亮配色。');
    }
    await page.screenshot({path:info.outputPath(`${view}.png`)});
    expect(await surface.innerText()).not.toBe('');
    if(!['calendar-window','notification','quick-add'].includes(view)) expect(await contrastIssues(page)).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('theme preference persists, follows OS and propagates between windows', async ({page, context}) => {
  await open(page,'controls');
  const other = await context.newPage();
  await other.goto('/tests/theme/index.html?view=controls');
  await page.getByRole('button',{name:'钛白明亮',exact:true}).click();
  await page.getByRole('option',{name:'深蓝星空',exact:true}).click();
  await expect(other.locator('html')).toHaveAttribute('data-theme','dark');
  // Remove the one-time fixture seed before testing persistence on reload.
  await page.goto('/tests/theme/index.html?view=controls');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await page.getByRole('button',{name:'深蓝星空',exact:true}).click();
  await page.getByRole('option',{name:'跟随系统',exact:true}).click();
  await page.emulateMedia({colorScheme:'light'});
  await expect(page.locator('html')).toHaveAttribute('data-theme','light');
  await page.emulateMedia({colorScheme:'dark'});
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await page.reload();
  await expect(page.getByRole('button',{name:'跟随系统',exact:true})).toBeVisible();
});

test('liquid glass applies immediately and persists independently of the color theme', async ({page, context}, info) => {
  const mainUrl = '/tests/theme/index.html?view=main';
  const setMedia = await glassMedia(page);
  await setMedia();
  const openAppearance = async () => {
    await page.locator('.app-rail').getByRole('button', { name: '系统设置' }).click();
    await page.getByRole('button', { name: '界面主题', exact: true }).click();
  };

  await page.goto(mainUrl);
  await openAppearance();
  await page.getByRole('button', { name: /^明亮 / }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const glass = page.getByRole('switch', { name: '液态玻璃效果', exact: true });
  const navigation = page.locator('.settings-navigation');
  await expect(glass).not.toBeChecked();
  await expect(navigation).toHaveCSS('backdrop-filter', 'none');

  const other = await context.newPage();
  await (await glassMedia(other))();
  await other.goto(mainUrl);
  const sidebar = other.locator('.app-sidebar');
  await expect(sidebar).toHaveCSS('backdrop-filter', 'none');

  await glass.press('Space');
  await expect(glass).toBeChecked();
  await expect(navigation).toHaveCSS('background-color', 'rgba(246, 248, 253, 0.57)');
  await expect(page.locator('.app-shell-topbar')).toHaveCSS('backdrop-filter', /^blur\(/);
  await expect(sidebar).toHaveCSS('background-color', 'rgba(246, 248, 253, 0.57)');
  await expect(navigation).toHaveCSS('backdrop-filter', 'none');
  await expect(sidebar).toHaveCSS('backdrop-filter', 'none');
  await page.locator('.app-shell').screenshot({ path: info.outputPath('glass-light.png'), animations: 'disabled' });

  await setMedia({ colorScheme: 'dark' });
  await page.getByRole('switch', { name: /跟随系统/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(navigation).toHaveCSS('background-color', 'rgba(21, 25, 35, 0.55)');
  await page.locator('.app-shell').screenshot({ path: info.outputPath('glass-dark.png'), animations: 'disabled' });

  await page.reload();
  await openAppearance();
  await expect(glass).toBeChecked();
  await setMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(navigation).toHaveCSS('background-color', 'rgba(246, 248, 253, 0.57)');

  await setMedia({ colorScheme: 'light', forcedColors: true });
  await expect(navigation).toHaveCSS('backdrop-filter', 'none');
  await expect(page.locator('.settings-shell')).toHaveCSS('background-image', 'none');
  await expect(glass).toBeChecked();
  await setMedia({ colorScheme: 'light' });
  await page.getByText('液态玻璃效果', { exact: true }).click();
  await expect(glass).not.toBeChecked();
  await expect(navigation).not.toHaveCSS('background-color', 'rgba(246, 248, 253, 0.57)');
  await expect(sidebar).not.toHaveCSS('background-color', 'rgba(246, 248, 253, 0.57)');
});

test('liquid glass covers workspaces, modals, desktop calendar, and quick-add with reduced-transparency fallback', async ({page}) => {
  const setMedia = await glassMedia(page);
  await setMedia();
  await page.goto('/tests/theme/index.html?view=main');
  await expect(page.locator('#lanmind-liquid-refract')).toHaveCount(0);

  await page.locator('.app-rail').getByRole('button', { name: '系统设置' }).click();
  await page.getByRole('button', { name: '界面主题', exact: true }).click();
  const glass = page.getByRole('switch', { name: '液态玻璃效果', exact: true });
  await glass.press('Space');
  await expect(glass).toBeChecked();
  await expect(page.locator('#lanmind-liquid-refract')).toHaveCount(1);

  await expect(page.locator('.app-shell-canvas')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(page.locator('.app-root')).not.toHaveCSS('background-image', 'none');
  await expect(page.locator('.settings-navigation')).toHaveCSS('backdrop-filter', 'none');
  await expect(page.locator('.settings-footer')).toHaveCSS('backdrop-filter', /blur\(/);
  await expect(page.locator('.settings-card').first()).toHaveCSS('backdrop-filter', 'none');

  await page.locator('.app-rail').getByRole('button', { name: 'AI 助手', exact: true }).click();
  await expect(page.locator('.ai-conversation-sidebar')).toHaveCSS('background-color', 'rgba(21, 25, 35, 0.55)');
  await expect(page.locator('.ai-conversation-sidebar')).toHaveCSS('backdrop-filter', 'none');
  await expect(page.locator('.ai-conversation-header')).toHaveCSS('backdrop-filter', /blur\(/);

  await page.locator('.app-rail').getByRole('button', { name: 'Wiki 知识库', exact: true }).click();
  await expect(page.locator('.wiki-page-tree')).toHaveCSS('background-color', 'rgba(21, 25, 35, 0.55)');
  await expect(page.locator('.wiki-page-tree')).toHaveCSS('backdrop-filter', 'none');

  await page.getByRole('button', { name: '命令面板' }).click();
  const palette = page.locator('.command-palette-dialog');
  await expect(palette).toBeVisible();
  await expect(palette).toHaveCSS('backdrop-filter', /url\("#lanmind-liquid-refract"\)/);
  await expect(palette).toHaveCSS('backdrop-filter', /blur\(/);

  await expect(palette).toHaveCSS('background-color', 'rgba(21, 24, 30, 0.6)');
  await setMedia({ reduce: true });
  await expect(palette).toHaveCSS('background-color', 'rgb(21, 24, 30)');
  await expect(palette).toHaveCSS('backdrop-filter', 'none');
  await expect(page.locator('.app-root')).toHaveCSS('background-image', 'none');
  await setMedia();

  await page.goto('/tests/theme/index.html?view=main');
  await page.locator('.app-sidebar').getByText('看板视图', { exact: true }).click();
  await expect(page.locator('.kanban-card').first()).toHaveCSS('background-color', 'rgba(29, 34, 45, 0.65)');
  await expect(page.locator('.kanban-card').first()).toHaveCSS('backdrop-filter', 'none');

  await page.goto('/tests/theme/index.html?view=settings');
  await expect(page.locator('.settings-dialog')).toHaveCSS('backdrop-filter', /blur\(/);
  await expect(page.locator('.settings-header')).toHaveCSS('backdrop-filter', /blur\(/);

  // Quick-add standalone window gets aurora backdrop & glass card, and fits cleanly at 700x244 without scrollbars
  await page.setViewportSize({ width: 700, height: 244 });
  await page.goto('/tests/theme/index.html?view=quick-add');
  const quickAddHost = page.locator('.quick-add-host-shell');
  await expect(quickAddHost).not.toHaveCSS('background-image', 'none');
  await expect(quickAddHost).toHaveCSS('scrollbar-width', 'none');
  await expect(page.locator('.quick-add-card')).toHaveCSS('backdrop-filter', /blur\(/);
  const quickAddOverflow = await quickAddHost.evaluate((el) => el.scrollHeight - el.clientHeight);
  expect(quickAddOverflow).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1440, height: 1000 });

  // Desktop calendar enables blur when global glass is ON and disables blur (keeps tint) when OFF
  await page.goto('/tests/theme/index.html?view=calendar-window&theme=dark');
  await page.evaluate(() => {
    localStorage.setItem('lanmind_desktop_cal_opacity', '80');
    window.dispatchEvent(new CustomEvent('lanmind-desktop-cal-opacity-change', { detail: 80 }));
  });
  const calWin = page.locator('.desktop-calendar-window');
  await expect(calWin).toHaveAttribute('data-glass-active', 'true');
  await expect(calWin).toHaveCSS('backdrop-filter', /blur\(/);
  await expect(calWin).toHaveCSS('border-radius', '20px');
  await expect(calWin).toHaveCSS('background-color', 'rgba(15, 23, 42, 0.8)');
  const modes = page.locator('.desktop-cal-mode-switch');
  await expect(modes).toHaveAttribute('role', 'radiogroup');
  await expect(modes.locator('canvas')).toHaveCount(1);
  await expect(modes.locator('[data-glass-highlight]')).toHaveCount(1);

  await page.locator('[data-desktop-cal-opacity-btn]').click();
  const calPopover = page.locator('.desktop-cal-popover');
  await expect(calPopover).toBeVisible();
  await expect(calPopover).toHaveCSS('backdrop-filter', /url\("#(lanmind-liquid-refract|glisse-backdrop-\d+)"\)/);
  await expect(calPopover).toHaveCSS('backdrop-filter', /blur\(/);
  await page.locator('[data-desktop-cal-opacity-btn]').click();

  const currentMode = modes.getByRole('radio', { checked: true });
  const nextMode = modes.getByRole('radio', { checked: false });
  const nextModeLabel = await nextMode.innerText();
  await currentMode.press('ArrowRight');
  const selectedMode = modes.getByRole('radio', { checked: true, name: nextModeLabel });
  await expect(selectedMode).toBeFocused();
  await expect(selectedMode.locator('[data-glass-highlight]')).toHaveCount(1);

  await page.evaluate(() => {
    localStorage.setItem('lanmind-glass-effect', 'false');
    window.dispatchEvent(new StorageEvent('storage', { key: 'lanmind-glass-effect', newValue: 'false' }));
  });
  await expect(calWin).not.toHaveAttribute('data-glass-active', 'true');
  await expect(modes.locator('canvas')).toHaveCount(0);
  await expect(calWin).toHaveCSS('backdrop-filter', 'none');
  await expect(calWin).toHaveCSS('border-radius', '0px');
  await expect(calWin).toHaveCSS('background-color', 'rgba(15, 23, 42, 0.8)');
});

test('liquid glass switches, data cleanup cards, and in-app quick-add use glass materials', async ({page}) => {
  await (await glassMedia(page))();
  await page.addInitScript(() => {
    localStorage.setItem('lanmind-glass-effect', 'true');
  });

  await open(page, 'settings&tab=theme', 'light');
  const uncheckedTrack = page.locator('.lg-switch[aria-checked="false"] .lg-switch-track').first();
  await expect(uncheckedTrack).toHaveCSS('box-shadow', /inset/);
  await expect(uncheckedTrack.locator('.lg-switch-thumb')).toHaveCSS('backdrop-filter', 'none');
  await expect(page.locator('.lg-switch canvas, .ui-modal-close-btn canvas')).toHaveCount(0);

  await open(page, 'settings&tab=basic', 'light');
  const sliderCards = page.locator('.settings-card:has(.ui-slider-group)');
  await expect(sliderCards).toHaveCount(2);
  for (let i = 0; i < 2; i += 1) {
    const cardBox = await sliderCards.nth(i).boundingBox();
    const sliderBox = await sliderCards.nth(i).locator('.ui-slider-group').boundingBox();
    expect(cardBox).not.toBeNull();
    expect(sliderBox).not.toBeNull();
    expect(sliderBox!.width).toBeGreaterThanOrEqual(cardBox!.width - 40);
  }

  await open(page, 'settings&tab=cleanup', 'dark');
  await expect(page.locator('.settings-card').first()).toHaveCSS('backdrop-filter', 'none');

  await open(page, 'settings&tab=cleanup', 'light');
  await expect(page.locator('.settings-card').first()).toHaveCSS('backdrop-filter', 'none');
  expect(await contrastIssues(page)).toEqual([]);

  await open(page, 'main', 'light');
  await page.locator('.app-shell-topbar button[title*="快捷"], .app-shell-topbar button[aria-label*="快捷"]').first().click();
  const quickAdd = page.locator('.quick-add-modal-card');
  await expect(quickAdd).toBeVisible();
  await expect(quickAdd).toHaveCSS('border-radius', '20px');
  await expect(quickAdd).toHaveCSS('backdrop-filter', /blur\(/);
  await expect(quickAdd).toHaveCSS('background-color', 'rgba(248, 249, 251, 0.65)');

  await page.keyboard.press('Escape');
  await expect(quickAdd).not.toBeVisible();

  await page.locator('.task-list-card .task-card-title').first().click();
  const editDialog = page.locator('.task-detail-panel--edit');
  await expect(editDialog).toBeVisible();
  await editDialog.locator('.task-detail-header [aria-haspopup="menu"]').click();
  const moreMenu = page.locator('body > [role="menu"]');
  await expect(moreMenu).toBeVisible();
  const menuBox = await moreMenu.boundingBox();
  expect(menuBox).not.toBeNull();
  expect(menuBox!.x).toBeGreaterThan(20);
  expect(menuBox!.y).toBeGreaterThan(20);
  const hitInsideMenu = await moreMenu.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const probe = document.elementFromPoint(r.left + r.width / 2, r.top + r.height - 16);
    return Boolean(probe && el.contains(probe));
  });
  expect(hitInsideMenu).toBe(true);
  await page.keyboard.press('Escape');
  await expect(moreMenu).not.toBeVisible();
  await expect(editDialog).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(editDialog).not.toBeVisible();
  await page.locator('.task-create-button').first().click();
  const createDialog = page.locator('.task-detail-panel--create');
  await expect(createDialog).toBeVisible();
  await createDialog.locator('.task-create-more').click();
  await createDialog.getByRole('button', { name: '选择循环频率' }).click();
  await page.getByRole('option', { name: '每周' }).click();
  const weekdayButtons = createDialog.locator('.task-recurrence-rule-box button');
  await expect(weekdayButtons).toHaveCount(7);
  const monBox = await weekdayButtons.first().boundingBox();
  expect(monBox).not.toBeNull();
  expect(monBox!.width).toBeGreaterThanOrEqual(60);
  expect(monBox!.height).toBeLessThanOrEqual(28);
});

test('token overrides change panel surfaces and chat bubble borders', async ({page}) => {
  await open(page,'files');
  await page.locator('html').evaluate(el=>el.style.setProperty('--bg-surface','#fff8ee'));
  await expect(page.locator('.project-files-panel')).toHaveCSS('background-color','rgb(255, 248, 238)');
  await open(page,'chat');
  await page.locator('html').evaluate(el=>el.style.setProperty('--component-chat-bubble-self-border-color','#a21caf'));
  await expect(page.locator('.chat-bubble-self')).toHaveCSS('border-top-color','rgb(162, 28, 175)');
});

for(const tab of ['theme','shortcuts','llm','mcp','about']) {
  test(`light settings/${tab}`, async ({page}, info) => {
    await open(page,`settings&tab=${tab}`);
    await page.waitForTimeout(500);
    await page.screenshot({path:info.outputPath(`settings-${tab}.png`)});
    expect(await contrastIssues(page)).toEqual([]);
  });
}

for(const view of ['kanban','calendar']) {
  test(`light task ${view}`, async ({page}, info) => {
    await page.goto(`/tests/theme/index.html?view=main&theme=light#${view}`);
    await page.waitForTimeout(700);
    await page.screenshot({path:info.outputPath(`${view}.png`)});
    expect(await contrastIssues(page)).toEqual([]);
  });
}

test('Word keeps original document colours while the preview shell follows the theme', async ({page}, info) => {
  await open(page,'word');
  const text = page.getByText('Original document red text', {exact:true});
  await expect(text).toBeVisible();
  await expect(text).toHaveCSS('color','rgb(192, 0, 0)');
  await page.screenshot({path: info.outputPath('word.png')});
  await page.locator('html').evaluate(el => el.setAttribute('data-theme','dark'));
  await expect(text).toHaveCSS('color','rgb(192, 0, 0)');
});

test('failed file previews keep readable error and action states', async ({page}, info) => {
  await page.route('**/tests/theme/missing-file', route=>route.fulfill({status:404,body:'Not found'}));
  await open(page,'preview-error');
  await expect(page.getByRole('button',{name:'直接下载查看',exact:true})).toBeVisible();
  expect(await contrastIssues(page)).toEqual([]);
  await page.screenshot({path:info.outputPath('preview-error.png')});
});

test('calendar opacity and custom tone are independent of the outer application theme', async ({page}) => {
  await open(page,'calendar-window');
  await expect(page.locator('body')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(page.locator('.desktop-calendar-window')).toHaveCSS('background-color','rgba(248, 250, 252, 0)');
  for(const opacity of [45,90]) {
    await page.evaluate(value=>window.dispatchEvent(new CustomEvent('lanmind-desktop-cal-opacity-change',{detail:value})),opacity);
    await expect(page.locator('.desktop-calendar-window')).toHaveCSS('background-color',`rgba(248, 250, 252, ${opacity/100})`);
    await expect(page.locator('.desktop-calendar-window')).toHaveCSS('opacity','1');
  }
  await page.evaluate(()=>{
    localStorage.setItem('lanmind_desktop_cal_theme_tone','custom');
    localStorage.setItem('lanmind_desktop_cal_custom_color','#1e1b4b');
    localStorage.setItem('lanmind_desktop_cal_opacity','45');
  });
  await page.reload();
  await expect(page.locator('.desktop-calendar-window')).toHaveAttribute('data-theme','dark');
  await expect(page.locator('.desktop-calendar-window')).toHaveCSS('background-color','rgba(30, 27, 75, 0.45)');
  await expect(page.locator('.desktop-calendar-header')).toHaveCSS('color','rgb(241, 243, 245)');
});

test('desktop calendar task checkbox is softer, has no overlap, dynamically scales count, and opens day popover', async ({page}, info) => {
  await page.clock.setFixedTime(new Date('2026-09-14T10:00:00'));
  for (const theme of ['dark', 'light'] as const) {
    await page.setViewportSize({ width: 1024, height: 680 });
    await page.goto(`/tests/theme/index.html?view=calendar-window&theme=${theme}&dense=1`);
    await page.evaluate(() => {
      localStorage.setItem('lanmind_desktop_cal_opacity', '80');
      window.dispatchEvent(new CustomEvent('lanmind-desktop-cal-opacity-change', { detail: 80 }));
    });
    const win = page.locator('.desktop-calendar-window');
    await expect(win).toHaveAttribute('data-theme', theme);

    const todayCell = win.locator('[data-desktop-cal-date="2026-09-14"]');
    const firstCheckboxBox = todayCell.locator('.desktop-cal-checkbox .theme-checkbox-box').first();
    await expect(firstCheckboxBox).toBeVisible();

    const firstRow = firstCheckboxBox.locator('xpath=ancestor::div[@data-desktop-cal-task][1]');
    const firstFlag = firstRow.locator('svg.lucide-flag').first();
    await expect(firstFlag).toBeVisible();

    const cbRect = await firstCheckboxBox.boundingBox();
    const flagRect = await firstFlag.boundingBox();
    expect(cbRect).not.toBeNull();
    expect(flagRect).not.toBeNull();
    expect(cbRect!.x + cbRect!.width).toBeLessThanOrEqual(flagRect!.x - 2);

    await expect(firstCheckboxBox).toHaveCSS(
      'background-color',
      theme === 'light' ? 'rgba(255, 255, 255, 0.55)' : 'rgba(255, 255, 255, 0.14)'
    );

    const normalVisibleCount = await todayCell.locator('[data-desktop-cal-task]').count();
    const moreBtn = todayCell.locator('[data-desktop-cal-more="2026-09-14"]');
    await expect(moreBtn).toBeVisible();

    // Tall window dynamically displays more tasks per cell
    await page.setViewportSize({ width: 1024, height: 1120 });
    await expect.poll(() => todayCell.locator('[data-desktop-cal-task]').count()).toBeGreaterThan(normalVisibleCount);

    // Compact window dynamically reduces visible tasks and keeps "+N 更多" visible
    await page.setViewportSize({ width: 900, height: 480 });
    await expect.poll(() => todayCell.locator('[data-desktop-cal-task]').count()).toBeLessThan(normalVisibleCount);
    await expect(moreBtn).toBeVisible();
    await page.screenshot({ path: info.outputPath(`calendar-tasks-${theme}.png`) });

    // Clicking "+N 更多" opens portal popover with all 7 tasks for 2026-09-14
    await moreBtn.click();
    const popover = page.locator('.desktop-cal-day-popover');
    await expect(popover).toBeVisible();
    await expect(popover.locator('[data-desktop-cal-popover-task]')).toHaveCount(7);
    const timedTasks = popover.locator('[data-desktop-cal-popover-task^="task-dense-"]');
    expect(await timedTasks.evaluateAll((items) => items.map((item) => item.getAttribute('data-desktop-cal-popover-task')))).toEqual([
      'task-dense-1', 'task-dense-2', 'task-dense-3',
    ]);

    const popCbRect = await popover.locator('.desktop-cal-checkbox .theme-checkbox-box').first().boundingBox();
    const popFlagRect = await popover.locator('svg.lucide-flag').first().boundingBox();
    expect(popCbRect).not.toBeNull();
    expect(popFlagRect).not.toBeNull();
    expect(popCbRect!.x + popCbRect!.width).toBeLessThanOrEqual(popFlagRect!.x - 2);

    await page.screenshot({ path: info.outputPath(`calendar-popover-${theme}.png`) });

    await page.keyboard.press('Escape');
    await expect(popover).not.toBeVisible();
  }

  await page.getByText('3日流', { exact: true }).click();
  const dueTimes = page.locator('.desktop-cal-agenda-today .desktop-cal-agenda-item .font-mono').filter({ hasText: /^\d{2}:\d{2}$/ });
  await expect(dueTimes).toHaveText(['09:30', '14:00', '16:30']);
});
