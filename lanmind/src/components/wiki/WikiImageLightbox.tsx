import { UiGlassButton } from '../ui/UiGlassButton';
/**
 * WikiImageLightbox — Portal image viewer overlay with download button and Escape dismissal.
 *
 * CALLING SPEC:
 *   <WikiImageLightbox
 *     image={{ url: string; assetPath?: string; name: string } | null}
 *     onClose={() => void}
 *     onDownload={(urlOrPath: string, name?: string) => void}
 *   />
 */

import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Download, X } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { tr } from '../../i18n';

export interface WikiLightboxImage {
  url: string;
  assetPath?: string;
  name: string;
}

export interface WikiImageLightboxProps {
  image: WikiLightboxImage | null;
  onClose: () => void;
  onDownload: (urlOrPath: string, name?: string) => void;
}

export const WikiImageLightbox: React.FC<WikiImageLightboxProps> = ({
  image,
  onClose,
  onDownload,
}) => {
  const { currentTheme } = useTheme();

  useEffect(() => {
    if (!image) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [image, onClose]);

  if (!image) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={image.name}
      data-theme={currentTheme.id}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      className="fixed inset-0 z-[99999] flex flex-col items-center justify-center bg-overlay p-6 backdrop-blur-sm"
    >
      <div data-glass-surface="popover"
        onClick={(e) => e.stopPropagation()}
        className="glass-popover mb-3 flex w-full max-w-5xl items-center justify-between gap-3 rounded-xl border border-edge bg-surface/95 px-4 py-2 text-xs text-main shadow-popover"
      >
        <span className="truncate font-mono" title={image.name}>{image.name}</span>
        <div className="flex shrink-0 items-center gap-2">
          <UiGlassButton
            type="button"
            onClick={() => onDownload(image.assetPath || image.url, image.name)}
            className="flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-on-accent hover:opacity-90 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{tr('wiki:assetMenu.downloadImage')}</span>
          </UiGlassButton>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr('common:header.close')}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-sub hover:bg-hover hover:text-main cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <img
        src={image.url}
        alt={image.name}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[80vh] max-w-[90vw] rounded-xl border border-edge/60 object-contain shadow-popover"
      />
    </div>,
    document.body,
  );
};
