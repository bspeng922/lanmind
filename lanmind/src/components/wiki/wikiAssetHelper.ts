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
import { saveWikiAsset, getWikiAssetBlob, getWikiAssetUrl } from './wikiAssetStore';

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
  return cleanLabel || stripped || base || 'attachment';
}

export async function downloadWikiAsset(rawUrl: string, suggestedName?: string): Promise<boolean> {
  if (!rawUrl) return false;
  const trimmed = rawUrl.trim();
  if (isWikiAssetUrl(trimmed)) {
    const assetPath = normalizeWikiAssetPath(trimmed);
    const fileName = extractWikiAssetFileName(assetPath, suggestedName);
    const blob = await getWikiAssetBlob(assetPath);
    if (!blob) return false;
    const objectUrl = URL.createObjectURL(blob);
    try {
      await downloadFile(objectUrl, fileName);
      return true;
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    }
  }
  const fileName = extractWikiAssetFileName(trimmed, suggestedName);
  await downloadFile(trimmed, fileName);
  return true;
}

export function clipboardFiles(data: DataTransfer): File[] {
  const files = Array.from(data.items || []).filter(item => item.kind === 'file').map(item => item.getAsFile()).filter((file): file is File => !!file);
  return files.length ? files : Array.from(data.files || []);
}

export async function wikiFilesMarkdown(files: File[]): Promise<string> {
  const snippets = [];
  for (const file of files) {
    const { assetPath, fileName } = await saveWikiAsset(file, file.name);
    const label = fileName.replace(/[\\[\]]/g, '\\$&');
    const destination = assetPath.split('/').map(part => encodeURIComponent(part).replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16)}`)).join('/');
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
    const assetPath = normalizeWikiAssetPath(raw);
    const labelEl = node.querySelector<HTMLElement>(':scope > .vditor-ir__link');
    const fileName = extractWikiAssetFileName(assetPath, labelEl?.textContent || '');
    node.setAttribute('data-wiki-asset', 'true');
    node.setAttribute('data-wiki-asset-path', assetPath);
    node.setAttribute('data-wiki-asset-name', fileName);
    node.setAttribute('title', tr('wiki:wikiEditor.downloadAttachmentHint') || 'Ctrl + 单击下载附件');
  });

  await Promise.all(Array.from(root.querySelectorAll<HTMLImageElement | HTMLAnchorElement>('img[src], a[href]')).map(async node => {
    const attribute = node.tagName === 'IMG' ? 'src' : 'href';
    const raw = node.getAttribute(attribute) || '';
    if (!isWikiAssetUrl(raw)) return;
    const assetPath = raw.replace(/^(?:\.\.?\/)+/, '');

    if (node.tagName === 'A') {
      const fileName = extractWikiAssetFileName(assetPath, node.textContent || '');
      node.setAttribute('data-wiki-asset', 'true');
      node.setAttribute('data-wiki-asset-path', normalizeWikiAssetPath(assetPath));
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
