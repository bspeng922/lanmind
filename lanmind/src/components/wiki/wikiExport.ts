/**
 * wikiExport — Dedicated export utility for Wiki documents.
 *
 * CALLING SPEC:
 *   const saved = await exportWikiDocument(doc, projectName);
 *   const saved = await exportAllWikiDocuments(docs, projects);
 *
 * TOOL CONTRACT:
 *   - Builds clean Markdown documents with title header, metadata, and body
 *   - Supports full Wiki export preserving complete hierarchical folder structure
 *   - Synchronizes referenced images and file attachments into 'assets/'
 *   - Rewrites relative asset links based on folder depth (e.g. '../assets/...') for universal compatibility
 *   - Uses a native single-use save selection on desktop
 *   - Falls back to HTML5 Blob download in web environments
 *   - Deterministic and pure; no class state
 */

import { saveExportFile } from '../../utils/saveExportFile';
import { getWorkspaceContext, sameWorkspace } from '../../utils/workspaceContext';
import { ZipArchive } from '../../utils/zipUtils';
import { isWikiAssetUrl, normalizeWikiAssetPath } from './wikiAssetHelper';
import { renderWikiMarkdown } from './wikiMarkdown';
import {
  canonicalizeWikiAssetUrls,
  encodeWikiAssetPath,
  getWikiAssetBlob,
  sanitizeAssetFileName,
} from './wikiAssetStore';
import type { WikiDocument, WikiProjectOption } from './wikiTypes';

export function getWikiMarkdownFilename(doc: WikiDocument): string {
  const sanitized = sanitizeAssetFileName(doc.title) || '未命名文档';
  return `${sanitized}.md`;
}

export function formatWikiMarkdown(doc: WikiDocument, projectName?: string): string {
  const title = doc.title.trim() || '未命名文档';
  const hasH1Title = doc.content.trim().startsWith('# ');

  const metaLines = [
    `> **文档信息**`,
    `> - 更新时间: ${doc.updatedAt ? new Date(doc.updatedAt).toLocaleString() : new Date().toLocaleString()}`,
  ];
  if (projectName) {
    metaLines.push(`> - 关联项目: ${projectName}`);
  }

  const metaBlock = metaLines.join('\n') + '\n\n';

  if (hasH1Title) {
    return `${metaBlock}${doc.content}`;
  }
  return `# ${title}\n\n${metaBlock}${doc.content}`;
}

function collectMarkdownAssetPaths(markdown: string): Map<string, string> {
  const template = document.createElement('template');
  template.innerHTML = renderWikiMarkdown(markdown);
  const paths = new Map<string, string>();
  for (const node of template.content.querySelectorAll('img[src], a[href]')) {
    const url = node.getAttribute(node.tagName === 'IMG' ? 'src' : 'href')!;
    if (!isWikiAssetUrl(url)) continue;
    const path = normalizeWikiAssetPath(url);
    if (path.split('/').some(part => !part || part === '.' || part === '..' || /[\\:\u0000-\u001f]/.test(part))) {
      throw new Error(`Invalid Wiki attachment path: ${url}`);
    }
    paths.set(path, url.split(/[?#]/)[0]);
  }
  return paths;
}

/** Export a single Wiki document and its attachments in one ZIP file. */
export async function exportWikiDocument(
  doc: WikiDocument,
  projectName?: string
) {
  const content = canonicalizeWikiAssetUrls(doc.content);
  const paths = collectMarkdownAssetPaths(content);
  const zip = new ZipArchive();
  const markdown = formatWikiMarkdown({ ...doc, content: adjustAssetPathsForDepth(content, 0, paths) }, projectName);
  zip.addFile(getWikiMarkdownFilename(doc), markdown, doc.updatedAt ? new Date(doc.updatedAt) : new Date());
  await addWikiAssets(zip, paths);
  return saveBinaryExport(await zip.generateAsync(), doc.title, 'zip', 'application/zip');
}

/**
 * Internal helper to compute the path in the exported directory tree.
 */
function resolveDocExportPath(
  doc: WikiDocument,
  docsMap: Map<string, WikiDocument>,
  childrenMap: Map<string, WikiDocument[]>,
  memo: Map<string, { folderPath: string; filePath: string; depth: number }>,
  names: Map<string, Map<string, number>>,
  visiting = new Set<string>()
): { folderPath: string; filePath: string; depth: number } {
  const saved = memo.get(doc.id);
  if (saved) return saved;
  if (visiting.has(doc.id) || visiting.size >= 64) throw new Error('Invalid or excessively deep Wiki hierarchy');
  visiting.add(doc.id);
  const parent = doc.parentId ? docsMap.get(doc.parentId) : undefined;
  const folder = parent ? resolveDocExportPath(parent, docsMap, childrenMap, memo, names, visiting).folderPath : '';
  const hasChildren = childrenMap.has(doc.id);
  const used = names.get(folder) ?? new Map<string, number>();
  names.set(folder, used);
  const base = sanitizeAssetFileName(doc.title).replace(/[. ]+$/, '') || '未命名文档';
  const entry = (title: string) => (title + (hasChildren ? '' : '.md')).toLowerCase();
  let title = base;
  let suffix = used.get(entry(base)) ?? 2;
  while (used.has(entry(title))) title = `${base} (${suffix++})`;
  used.set(entry(title), 2);
  used.set(entry(base), suffix);
  const folderPath = hasChildren ? [folder, title].filter(Boolean).join('/') : folder;
  const depth = folderPath ? folderPath.split('/').length : 0;
  if (depth > 64) throw new Error('Wiki hierarchy too deep');
  const name = `${title}.md`;
  if (hasChildren) names.set(folderPath, new Map([[name.toLowerCase(), 2]]));
  const result = { folderPath, filePath: [folderPath, name].filter(Boolean).join('/'), depth };
  memo.set(doc.id, result);
  return result;
}

/**
 * Adjust markdown relative asset paths based on directory depth.
 * Depth 0: 'assets/...'
 * Depth 1: '../assets/...'
 * Depth 2: '../../assets/...'
 */
function adjustAssetPathsForDepth(content: string, depth: number, paths: Map<string, string>): string {
  if (!paths.size) return content;
  const prefix = '../'.repeat(depth);
  const entity = document.createElement('textarea');
  const rewrite = (url: string) => {
    const unescaped = url.replace(/\\([!-/:-@[-\x60{-~])/g, '$1').replace(/&(?:#\d+|#x[\da-f]+|\w+);/gi, value => {
      entity.innerHTML = value;
      return entity.value;
    });
    if (!isWikiAssetUrl(unescaped)) return url;
    const path = normalizeWikiAssetPath(unescaped);
    if (!paths.has(path)) return url;
    return prefix + encodeWikiAssetPath(path) + (unescaped.match(/[?#].*$/)?.[0] || '');
  };

  const fence = /^ {0,3}(~{3,}|`{3,})[^\r\n]*\r?\n[\s\S]*?(?:^ {0,3}\1[~`]*[ \t]*(?=\r?$)|(?![\s\S]))/;
  const codeSpan = /(?<ticks>`+)(?!`)[^`]*\k<ticks>(?!`)/;
  const markdownLink = /(\]\([ \t]*|^ {0,3}\[[^\r\n\]]+\]:[ \t]*)(<[^>\r\n]*>|(?:\\[^\r\n]|\([^()\s]*\)|[^\s()<>])+)/;
  const htmlTag = /<[a-z][^<>\r\n]*>/;
  const pattern = new RegExp([fence, codeSpan, markdownLink, htmlTag].map(part => part.source).join('|'), 'gim');
  return content.replace(pattern, (match, _fence, _ticks, opener?: string, destination?: string) => {
    if (opener && destination) {
      if (destination.startsWith('<')) return opener + '<' + rewrite(destination.slice(1, -1)) + '>';
      return opener + rewrite(destination);
    }
    if (/^<[a-z]/i.test(match)) {
      return match.replace(/(\s(?:href|src)\s*=\s*)(["'])(.*?)\2/gi, (original, attribute, quote, url) => {
        const updated = rewrite(url);
        return updated === url ? original : attribute + quote + updated.replace(/&/g, '&amp;') + quote;
      });
    }
    return match;
  });
}

async function addWikiAssets(zip: ZipArchive, paths: Map<string, string>): Promise<void> {
  zip.addFile('assets/', '');
  const scope = getWorkspaceContext();
  for (const [path, url] of paths) {
    const blob = await getWikiAssetBlob(url);
    if (scope && !sameWorkspace(scope)) throw new Error('Workspace changed');
    if (!blob) throw new Error(`Wiki attachment is unavailable: ${path}`);
    zip.addFile(path, blob);
  }
}

/**
 * Export all Wiki documents preserving the full directory tree and attachments as a ZIP archive.
 */
export async function exportAllWikiDocuments(
  documents: WikiDocument[],
  projects: WikiProjectOption[] = []
) {
  if (!documents || documents.length === 0) {
    return null;
  }

  const projectMap = new Map(projects.map((p) => [p.id, p.name]));
  const docsMap = new Map(documents.map((d) => [d.id, d]));
  const childrenMap = new Map<string, WikiDocument[]>();

  documents.forEach((d) => {
    const pId = d.parentId && docsMap.has(d.parentId) ? d.parentId : '';
    const list = childrenMap.get(pId) || [];
    list.push(d);
    childrenMap.set(pId, list);
  });

  if (docsMap.size !== documents.length) throw new Error('Duplicate Wiki document ID');
  const names = new Map([['', new Map([['assets', 2]])]]);
  const pathMemo = new Map<string, { folderPath: string; filePath: string; depth: number }>();
  const zip = new ZipArchive();
  const referencedAssets = new Map<string, string>();

  // 1. Process documents and write markdown files
  for (const doc of documents) {
    const { filePath, depth } = resolveDocExportPath(doc, docsMap, childrenMap, pathMemo, names);
    const projectName = doc.projectId ? projectMap.get(doc.projectId) : undefined;
    const content = canonicalizeWikiAssetUrls(doc.content);
    const paths = collectMarkdownAssetPaths(content);
    for (const [path, url] of paths) referencedAssets.set(path, url);
    const adjustedContent = formatWikiMarkdown({ ...doc, content: adjustAssetPathsForDepth(content, depth, paths) }, projectName);
    zip.addFile(filePath, adjustedContent, doc.updatedAt ? new Date(doc.updatedAt) : new Date());
  }

  // 2. Load and add all referenced assets into the root assets/ folder
  await addWikiAssets(zip, referencedAssets);

  // 3. Generate ZIP binary
  const zipBytes = await zip.generateAsync();
  const todayStr = new Date().toISOString().slice(0, 10);
  return saveBinaryExport(zipBytes, `LanMind-Wiki-Export-${todayStr}`, 'zip', 'application/zip');
}

function saveBinaryExport(bytes: Uint8Array, title: string, extension: string, mime: string) {
  const filename = (sanitizeAssetFileName(title) || '未命名文档') + '.' + extension;
  return saveExportFile(bytes, filename, mime);
}

/** Export a PDF file directly without opening the system print dialog. */
export async function exportWikiPdf(doc: WikiDocument, projectName?: string) {
  const { buildWikiPdf } = await import('./wikiRichExport');
  return saveBinaryExport(await buildWikiPdf(doc, projectName), doc.title, 'pdf', 'application/pdf');
}

/** Export a genuine, editable Office Open XML document. */
export async function exportWikiWord(doc: WikiDocument, projectName?: string) {
  const { buildWikiDocx } = await import('./wikiRichExport');
  return saveBinaryExport(await buildWikiDocx(doc, projectName), doc.title, 'docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
}
