import { expect, test } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { openWikiSource } from './wikiEditorHelpers';

const require = createRequire(import.meta.url);
const JSZip = require('jszip') as typeof import('jszip');
const mammoth = require('mammoth') as typeof import('mammoth');

test.setTimeout(90_000);

test('single-page ZIP exports Markdown with referenced assets and safe relative links', async ({ page }) => {
  await page.goto('/tests/theme/wiki.html?view=workspace-isolation&theme=light&locale=en-US', { waitUntil: 'domcontentloaded' });
  await openWikiSource(page);
  await page.getByRole('textbox', { name: 'Page title', exact: true }).fill('ZIP 测试');
  const markdown = await page.evaluate(async () => {
    const assetStorePath = '/src/components/wiki/wikiAssetStore.ts';
    const { saveWikiAsset, encodeWikiAssetPath } = await import(assetStorePath);
    const image = await saveWikiAsset(new Blob([Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 1])], { type: 'image/png' }), '图片 #1.png');
    const attachment = await saveWikiAsset(new Blob(['附件内容']), '计划(最终)#100%.txt');
    const imagePath = encodeWikiAssetPath(image.assetPath);
    const attachmentPath = encodeWikiAssetPath(attachment.assetPath);
    return [
      `![图片](${imagePath})`,
      `[附件](<${attachmentPath}>)`,
      `[引用附件][download]`,
      '',
      `[download]: ${attachmentPath}`,
      '',
      `\`${imagePath}\``,
      '',
      '```text',
      attachmentPath,
      '```',
      '',
      '[外链](https://example.invalid/file.txt)',
    ].join('\n');
  });
  const body = page.getByRole('textbox', { name: 'Markdown body', exact: true });
  await body.fill(markdown);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'More actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Export page and attachments (ZIP)', exact: true }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('ZIP_测试.zip');
  const zip = await JSZip.loadAsync(await readFile((await download.path())!));
  const markdownFile = zip.file('ZIP_测试.md');
  expect(markdownFile).toBeTruthy();
  expect(zip.files['assets/']?.dir).toBe(true);
  const exportedMarkdown = await markdownFile!.async('string');
  expect(exportedMarkdown).toContain('![图片](assets/');
  expect(exportedMarkdown).toContain('[附件](<assets/');
  expect(exportedMarkdown).toContain('[download]: assets/');
  expect(exportedMarkdown).toContain('https://example.invalid/file.txt');
  expect(exportedMarkdown).toContain(`\`${markdown.match(/\x60([^\x60]+)\x60/)?.[1]}\``);
  expect(exportedMarkdown).toContain(markdown.match(/```text\n([^\n]+)\n```/)?.[1]);
  const assets = Object.entries(zip.files).filter(([name, entry]) => name.startsWith('assets/') && !entry.dir);
  expect(assets).toHaveLength(2);
  const contents = await Promise.all(assets.map(async ([, entry]) => entry.async('uint8array')));
  expect(contents.map(bytes => Buffer.from(bytes).toString()).sort()).toEqual(['附件内容', Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 1]).toString()]);
});

test('Word and PDF downloads contain real documents, Chinese text, tables and pictures', async ({ page }, testInfo) => {
  await page.goto('/tests/theme/wiki.html?locale=en-US&theme=dark');
  await openWikiSource(page);
  await page.getByRole('textbox', { name: 'Page title', exact: true }).fill('中文导出测试');
  const body = page.getByRole('textbox', { name: 'Markdown body', exact: true });
  await body.fill('## 格式验证\n\n**加粗文字**和中文内容\n\n| 名称 | 内容 |\n| --- | --- |\n| 表格 | 测试 |\n\n[测试链接](https://example.com)\n\n' + Array.from({ length: 36 }, (_, i) => `段落 ${i + 1}：用于验证长文档分页，不应裁断中文行。`).join('\n\n'));
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 240; canvas.height = 100;
    const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#2563eb'; ctx.fillRect(0, 0, 240, 100);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await body.press('Control+Home');
  await page.locator('input[type=file]').setInputFiles({ name: '中文图片.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(body).toHaveValue(/assets\//);
  await page.evaluate(() => { window.print = () => { throw new Error('System print must not be used'); }; });
  for (const format of ['Word (.docx)', 'PDF']) {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'More actions', exact: true }).click();
    await page.getByRole('menuitem', { name: `Export as ${format}`, exact: true }).click();
    const download = await pending;
    const path = testInfo.outputPath(download.suggestedFilename()); await download.saveAs(path);
    const bytes = await readFile(path);
    if (format.startsWith('Word')) {
      expect(download.suggestedFilename()).toBe('中文导出测试.docx');
      const zip = await JSZip.loadAsync(bytes);
      expect(zip.file('[Content_Types].xml')).toBeTruthy();
      const xml = await zip.file('word/document.xml')!.async('string');
      expect(xml).toContain('<w:tbl>'); expect(xml).toContain('<w:b/>');
      expect(Object.keys(zip.files).some(name => name.startsWith('word/media/') && name.endsWith('.png'))).toBe(true);
      const parsed = await mammoth.extractRawText({ buffer: bytes });
      expect(parsed.value).toContain('中文导出测试'); expect(parsed.value).toContain('格式验证'); expect(parsed.value).toContain('段落 36');
    } else {
      expect(download.suggestedFilename()).toBe('中文导出测试.pdf');
      expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
      const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const loading = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true });
      const pdf = await loading.promise;
      expect(pdf.numPages).toBeGreaterThanOrEqual(2);
      expect((await pdf.getMetadata()).info).toMatchObject({ Title: '中文导出测试' });
      for (let i = 1; i <= pdf.numPages; i++) {
        const pdfPage = await pdf.getPage(i);
        expect((await pdfPage.getOperatorList()).fnArray.length).toBeGreaterThan(0);
        const viewport = pdfPage.getViewport({ scale: 1 });
        const canvas = require('@napi-rs/canvas').createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        await pdfPage.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
        await writeFile(testInfo.outputPath(`pdf-page-${i}.png`), canvas.toBuffer('image/png'));
      }
      await loading.destroy();
    }
  }
});

test('desktop export writes binary bytes and canceling a save does not create a file', async ({ page }) => {
  await page.goto('/tests/theme/wiki.html?locale=en-US');
  const result = await page.evaluate(async () => {
    const calls: { command: string; args: any }[] = [];
    (window as any).isTauri = true;
    (window as any).__TAURI_INTERNALS__ = { invoke: async (command: string, args: any) => {
      calls.push({ command, args });
      if (command === 'plugin:dialog|save') return calls.filter(call => call.command === command).length === 1 ? 'C:\\exports\\note.docx' : null;
      return null;
    } };
    const path = '/src/components/wiki/wikiExport.ts';
    const { exportWikiWord, exportWikiPdf } = await import(path);
    const doc = { title: 'Desktop', content: '## 正文', updatedAt: '2026-10-26T00:00:00Z' } as any;
    const word = await exportWikiWord(doc); const pdf = await exportWikiPdf(doc);
    delete (window as any).__TAURI_INTERNALS__;
    delete (window as any).isTauri;
    const write = calls.find(call => call.command === 'plugin:fs|write_file');
    return { word, pdf, commands: calls.map(call => call.command), writeBytes: write ? Array.from(new Uint8Array(write.args)) : [] };
  });
  expect(result.word).toEqual({ path: 'C:\\exports\\note.docx' }); expect(result.pdf).toBeNull();
  expect(result.commands.filter(command => command === 'plugin:fs|write_file')).toHaveLength(1);
  expect(result.writeBytes.slice(0, 2)).toEqual([80, 75]);
});

test('desktop Wiki export notices open the saved folder and expire or clear on navigation', async ({ page }) => {
  await page.goto('/tests/theme/wiki.html?locale=en-US');
  await openWikiSource(page);
  await page.evaluate(() => {
    const trace: { command: string; args: unknown }[] = [];
    Object.assign(window, {
      isTauri: true,
      exportCommands: trace,
      __TAURI_INTERNALS__: { invoke: async (command: string, args: unknown) => {
        trace.push({ command, args });
        if (command === 'plugin:dialog|save') return 'D:\\Team exports\\Wiki export.zip';
        if (command === 'plugin:fs|write_file') await (window as any).exportWriteBarrier;
        return null;
      } },
    });
  });
  await page.getByRole('button', { name: 'More actions', exact: true }).click();
  await page.getByRole('menuitem', { name: /Export page and attachments/ }).click();
  const folder = page.getByRole('button', { name: 'Open containing folder' });
  await expect(folder).toBeVisible();
  await folder.click();
  const trace = await page.evaluate(() => (window as any).exportCommands);
  expect(trace.at(-1)).toMatchObject({ command: 'show_item_in_folder', args: { path: 'D:\\Team exports\\Wiki export.zip' } });
  await expect(folder).toHaveCount(0);

  await page.clock.install();
  const exportPage = async () => {
    await page.getByRole('button', { name: 'More actions', exact: true }).click();
    await page.getByRole('menuitem', { name: /Export page and attachments/ }).click();
  };
  await exportPage();
  await page.getByRole('button', { name: 'Dismiss notification' }).click();
  await expect(folder).toHaveCount(0);

  await exportPage();
  await expect(folder).toBeVisible();
  await folder.focus();
  await page.clock.fastForward(8500);
  await expect(folder).toBeVisible();
  await page.getByRole('button', { name: 'Workspace A', exact: true }).focus();
  await page.clock.fastForward(8500);
  await expect(folder).toHaveCount(0);

  await exportPage();
  await expect(folder).toBeVisible();
  await page.getByRole('button', { name: 'Workspace B', exact: true }).click();
  await expect(folder).toHaveCount(0);

  await page.getByRole('button', { name: 'Workspace A', exact: true }).click();
  await openWikiSource(page);
  const writes = () => page.evaluate(() => (window as any).exportCommands.filter(
    ({ command }: { command: string }) => command === 'plugin:fs|write_file',
  ).length);
  const previousWrites = await writes();
  await page.evaluate(() => {
    const fixture = window as any;
    fixture.exportWriteBarrier = new Promise<void>((resolve) => { fixture.releaseExportWrite = resolve; });
  });
  await exportPage();
  await expect.poll(writes).toBe(previousWrites + 1);
  await page.getByRole('button', { name: 'Workspace B', exact: true }).click();
  await page.evaluate(async () => {
    (window as any).releaseExportWrite();
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await expect(folder).toHaveCount(0);
});

test('an unavailable image reports an export error without creating an incomplete document', async ({ page }) => {
  await page.route('**/assets/missing.png', route => route.fulfill({ status: 404, body: '' }));
  await page.goto('/tests/theme/wiki.html?locale=en-US');
  await openWikiSource(page);
  await page.getByRole('textbox', { name: 'Markdown body', exact: true }).fill('![Missing image](assets/missing.png)');
  const downloads: string[] = [];
  page.on('download', download => downloads.push(download.suggestedFilename()));
  await page.getByRole('button', { name: 'More actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Export as Word (.docx)', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Export failed');
  expect(downloads).toHaveLength(0);
});
