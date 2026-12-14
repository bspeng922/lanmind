import React, { useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import { tr } from '../../i18n';
import { saveExportFile } from '../../utils/saveExportFile';
import { beginExportNotice } from '../../utils/toast';
import { aiError, type GeneratedImage } from './aiClient';
import { generatedImageFileName, readGeneratedImage } from './aiGeneratedImages';

export function AIGeneratedImage({ image, onError }: {
  image: GeneratedImage;
  onError: (message: string) => void;
}) {
  const container = useRef<HTMLElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [source, setSource] = useState<{ url: string; blob: Blob } | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let disposed = false;
    let url: string | undefined;
    const load = async () => {
      try {
        const { bytes } = await readGeneratedImage(image.id);
        if (disposed) return;
        const blob = new Blob([bytes], { type: image.mimeType });
        url = URL.createObjectURL(blob);
        setSource({ url, blob });
      } catch {
        if (!disposed) setLoadFailed(true);
      }
    };
    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver === 'function' && container.current) {
      observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer?.disconnect();
        void load();
      }, { rootMargin: '320px' });
      observer.observe(container.current);
    } else {
      void load();
    }
    return () => {
      disposed = true;
      observer?.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [image.id, image.mimeType]);

  const preview = () => {
    if (typeof dialog.current?.showModal === 'function') dialog.current.showModal();
    else setExpanded((value) => !value);
  };

  const download = async () => {
    if (!source || saving) return;
    const notify = beginExportNotice();
    setSaving(true);
    try {
      const saved = await saveExportFile(source.blob, generatedImageFileName(image), image.mimeType);
      if (saved) notify(saved.path);
    } catch (error) {
      onError(aiError(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <figure ref={container} className="mt-3 min-w-0">
      <div className="max-w-full" style={{ width: Math.min(image.width, expanded ? 960 : 520) }}>
        {source && !loadFailed ? (
          <button type="button" aria-label={tr('ai:image.previewNamed', { name: image.description })}
            onClick={preview}
            className="block w-full cursor-zoom-in overflow-hidden rounded-lg border border-edge bg-surface focus-visible:outline-2 focus-visible:-outline-offset-2">
            <img src={source.url} alt={image.description} width={image.width} height={image.height}
              onError={() => setLoadFailed(true)} className="block h-auto w-full max-h-[75vh] object-contain" />
          </button>
        ) : (
          <div style={{ aspectRatio: `${image.width} / ${image.height}` }} className="min-h-10 max-h-[75vh] rounded-lg border border-edge bg-surface">
            {loadFailed && <p role="status" className="p-3 text-xs text-sub">{tr('ai:image.loadFailed')}</p>}
          </div>
        )}
        {source && (
          <button type="button" onClick={() => void download()} disabled={saving} className="ai-v2-btn mt-1.5 min-h-6">
            <Download size={14} aria-hidden="true" /> {tr('ai:image.download')}
          </button>
        )}
      </div>
      {source && !loadFailed && (
        <dialog data-glass-surface="dialog" ref={dialog} aria-label={tr('ai:image.preview')}
          className="m-auto max-h-[calc(100vh-2rem)] max-w-[calc(100vw-2rem)] overflow-auto overscroll-contain rounded-xl border border-edge bg-surface p-3 text-main shadow-popover backdrop:overflow-hidden backdrop:overscroll-contain backdrop:bg-overlay backdrop:backdrop-blur-sm">
          <form method="dialog" className="mb-2 flex justify-end">
            <button type="submit" autoFocus aria-label={tr('ai:image.closePreview')} className="ai-v2-btn min-h-8 min-w-8">
              <X size={16} aria-hidden="true" />
            </button>
          </form>
          <img src={source.url} alt={image.description} width={image.width} height={image.height}
            className="block h-auto max-h-[80vh] max-w-full object-contain" />
        </dialog>
      )}
    </figure>
  );
}
