import type { TaskAttachment } from '../../types';
import { createId } from '../../utils/createId';
import { getWorkspaceContext, sameWorkspace } from '../../utils/workspaceContext';
import { AI, type GeneratedImage, type Message } from './aiClient';

export async function readGeneratedImage(id: string) {
  const base64 = await AI.call<string>('image.read', { id });
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index++) bytes[index] = raw.charCodeAt(index);
  return { base64, bytes };
}

export function generatedImageFileName(image: GeneratedImage) {
  const extension = image.mimeType === 'image/jpeg' ? 'jpg' : image.mimeType.split('/')[1];
  return `lanmind-${image.id}.${extension}`;
}

export async function prepareReplyConversion(message: Message, destination: 'task' | 'wiki') {
  const attachments: TaskAttachment[] = [];
  if (!message.images?.length) return { content: message.content, attachments };

  const scope = getWorkspaceContext();
  const wikiAssets = destination === 'wiki' ? await import('../wiki/wikiAssetStore') : null;
  const paragraphs = [message.content];
  const addedAt = new Date().toISOString();
  for (const image of message.images) {
    if (!sameWorkspace(scope)) throw new Error('工作区已切换 / Workspace changed');
    const { base64, bytes } = await readGeneratedImage(image.id);
    const name = generatedImageFileName(image);
    const alt = (image.description.trim() || name).replace(/\s+/g, ' ').replace(/[\\[\]]/g, '\\$&');
    if (wikiAssets) {
      const blob = new Blob([bytes], { type: image.mimeType });
      const { assetPath } = await wikiAssets.saveWikiAsset(blob, name);
      paragraphs.push(`![${alt}](${wikiAssets.encodeWikiAssetPath(assetPath)})`);
    } else {
      const id = createId();
      attachments.push({ id, name, size: bytes.length, type: image.mimeType, dataUrl: `data:${image.mimeType};base64,${base64}`, addedAt });
      paragraphs.push(`![${alt}](lanmind-attachment:${encodeURIComponent(id)})`);
    }
  }
  if (!sameWorkspace(scope)) throw new Error('工作区已切换 / Workspace changed');
  return { content: paragraphs.filter(Boolean).join('\n\n'), attachments };
}
