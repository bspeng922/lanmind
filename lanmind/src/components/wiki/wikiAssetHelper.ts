/**
 * wikiAssetHelper — 处理编辑器剪贴板粘贴、文件拖拽、附件美化标记与资产下载。
 *
 * CALLING SPEC:
 *   const snippet = await wikiFilesMarkdown(clipboardFiles(clipboardData));
 *   const snippet = await wikiFilesMarkdown(Array.from(dataTransfer.files));
 *   await downloadWikiAsset(url, suggestedName);
 *
 * TOOL CONTRACT:
 *   - 自动将二进制文件存入本地资产库（wikiAssetStore -> assets 目录）
 *   - 返回标准 Markdown 语法片段（图片：![name](path)，附件：[name](path)）
 *   - 绝不产生 Base64 内联膨胀
 */

import { tr } from '../../i18n';
import { downloadFile } from '../../utils/fileTransfer';
import { showToast } from '../../utils/toast';
import { isTauri } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';
import { writeFile } from '@tauri-apps/plugin-fs';
import { canonicalizeWikiAssetUrls, saveWikiAsset, getWikiAssetBlob, getWikiAssetUrl, encodeWikiAssetPath } from './wikiAssetStore';
import type { ReportFileProgress } from '../../hooks/useFileProgress';

const WIKI_ASSET_PATTERN = /^\/?(?:\.\.?\/)*assets\//;

export function isWikiAssetUrl(raw: string): boolean {
  return WIKI_ASSET_PATTERN.test(raw.trim());
}

export function normalizeWikiAssetPath(raw: string): string {
  const cleaned = raw.trim().replace(/^(?:\.\.?\/)+/, '').replace(/^\/+/, '').split(/[?#]/)[0];
  try {
    return decodeURIComponent(cleaned.replace(/%(?![\da-f]{2})/gi, '%25'));
  } catch {
    return cleaned;
  }
}

export function extractWikiAssetFileName(rawPathOrName: string, labelText?: string): string {
  const cleanLabel = labelText?.replace(/^📎\s*/, '').trim();
  if (cleanLabel && /\.[a-zA-Z0-9]{1,10}$/.test(cleanLabel)) return cleanLabel;
  const normalized = normalizeWikiAssetPath(rawPathOrName);
  const base = normalized.split('/').pop() || normalized;
  const stripped = base.replace(/^asset_[a-zA-Z0-9-]+_/, '');
  if (isWikiAssetUrl(rawPathOrName) && stripped) return stripped;
  return cleanLabel || stripped || base || 'attachment';
}

export async function downloadWikiAsset(rawUrl: string, suggestedName?: string): Promise<boolean> {
  if (!rawUrl) return false;
  const trimmed = canonicalizeWikiAssetUrls(rawUrl.trim());
  const fileName = extractWikiAssetFileName(trimmed, suggestedName);
  try {
    if (!isWikiAssetUrl(trimmed)) return Boolean(await downloadFile(trimmed, fileName));
    const blob = await getWikiAssetBlob(trimmed.split(/[?#]/)[0]);
    if (!blob) throw new Error('Wiki attachment is unavailable');
    if (isTauri()) {
      const destination = await save({
        defaultPath: fileName,
        title: tr('common:fileTransfer.saveFile', { value0: fileName }),
      });
      if (!destination) return false;
      await writeFile(destination, new Uint8Array(await blob.arrayBuffer()));
      return true;
    }
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = fileName;
    anchor.hidden = true;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
    return true;
  } catch (error) {
    console.error('Could not download Wiki attachment', error);
    showToast(tr('wiki:wikiEditor.attachmentDownloadFailed', { name: fileName }), 'error');
    return false;
  }
}

export function clipboardFiles(data: DataTransfer): File[] {
  const files = Array.from(data.items || []).filter(item => item.kind === 'file').map(item => item.getAsFile()).filter((file): file is File => !!file);
  return files.length ? files : Array.from(data.files || []);
}

export async function wikiFilesMarkdown(files: File[], report?: ReportFileProgress, isCurrent = () => true): Promise<string> {
  const snippets = [];
  for (const [index, file] of files.entries()) {
    if (!isCurrent()) return '';
    const position = { name: file.name, index: index + 1, count: files.length };
    report?.(position);
    const { assetPath, fileName } = await saveWikiAsset(file, file.name, report && ((loaded, total) => report({ ...position, loaded, total })));
    const label = fileName.replace(/[\\[\]]/g, '\\$&');
    const destination = encodeWikiAssetPath(assetPath);
    snippets.push(file.type.startsWith('image/') ? `![${label}](${destination})` : `[${label}](${destination})`);
  }
  return `\n${snippets.join('\n\n')}\n`;
}

/** Hydrate display-only nodes and tag attachment pills. Canonical URLs are retained in the Markdown model. */
export async function hydrateWikiAssets(root: HTMLElement, allowDetached = false): Promise<void> {
  // Tag Vditor IR inline attachment nodes ([data-type="a"]) without mutating editable markers.
  root.querySelectorAll<HTMLElement>('[data-type="a"]').forEach(node => {
    const marker = node.querySelector(':scope > .vditor-ir__marker--link');
    const raw = marker?.textContent?.replace(/\u200b/g, '').trim() || '';
    if (!isWikiAssetUrl(raw)) return;
    const labelEl = node.querySelector<HTMLElement>(':scope > .vditor-ir__link');
    const fileName = extractWikiAssetFileName(raw, labelEl?.textContent || '');
    node.setAttribute('data-wiki-asset', 'true');
    node.setAttribute('data-wiki-asset-path', raw);
    node.setAttribute('data-wiki-asset-name', fileName);
    node.setAttribute('title', tr('wiki:wikiEditor.downloadAttachmentHint') || 'Ctrl + 单击下载附件');
  });

  await Promise.all(Array.from(root.querySelectorAll<HTMLImageElement | HTMLAnchorElement>('img[src], a[href]')).map(async node => {
    const attribute = node.tagName === 'IMG' ? 'src' : 'href';
    const raw = node.getAttribute(attribute) || '';
    if (!isWikiAssetUrl(raw)) return;
    node.setAttribute('data-wiki-asset-path', raw);
    const assetPath = raw.replace(/^(?:\.\.?\/)+/, '').split(/[?#]/)[0];

    if (node.tagName === 'A') {
      const fileName = extractWikiAssetFileName(assetPath, node.textContent || '');
      node.setAttribute('data-wiki-asset', 'true');
      node.setAttribute('data-wiki-asset-name', fileName);
      if (!node.hasAttribute('download')) {
        node.setAttribute('download', fileName);
      }
      if (!allowDetached && node.textContent?.startsWith('📎')) {
        node.textContent = node.textContent.replace(/^📎\s*/, '');
      }
    }

    const url = await getWikiAssetUrl(assetPath);
    if (url && (allowDetached || node.isConnected) && node.getAttribute(attribute) === raw) {
      node.setAttribute(attribute, url);
    } else if (!url && !raw.startsWith('/')) {
      node.setAttribute(attribute, `/${assetPath}`);
    }
  }));
}
