/**
 * Export Screenshot Tool — Composites native pixels and annotations into a high-res cropped PNG.
 *
 * CALLING SPEC:
 *   const dataUrl = exportCroppedScreenshot(image, selection, bounds, annotations);
 *   // input:
 *   //   image: HTMLImageElement (source desktop frame)
 *   //   selection: ScreenshotRegion (in surface screen coordinates)
 *   //   bounds: { width: number; height: number } (surface dimensions)
 *   //   annotations: Annotation[] (in surface screen coordinates)
 *   // output:
 *   //   string: data:image/png;base64,... data URL
 *   // side effects: temporary offscreen canvas
 *   // deterministic: same inputs -> identical PNG output
 */

import type { Annotation, ScreenshotRegion } from '../types';
import { renderAllAnnotations } from './drawAnnotations';
import { createMosaicCanvas } from './mosaicGenerator';

// The preview and encoder must rasterize at the same pixel origin and resolution.
// Translating an already rasterized stroke changes edge coverage at fractional DPI.
export function renderScreenshotCrop(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  selection: ScreenshotRegion,
  bounds: { width: number; height: number },
  annotations: Annotation[],
  cachedMosaic: HTMLCanvasElement | null = null,
) {
  const scaleX = image.naturalWidth / bounds.width;
  const scaleY = image.naturalHeight / bounds.height;

  const cropX = Math.max(0, Math.floor(selection.x * scaleX));
  const cropY = Math.max(0, Math.floor(selection.y * scaleY));
  const cropRight = Math.min(
    image.naturalWidth,
    Math.ceil((selection.x + selection.width) * scaleX),
  );
  const cropBottom = Math.min(
    image.naturalHeight,
    Math.ceil((selection.y + selection.height) * scaleY),
  );
  const cropW = Math.max(1, cropRight - cropX);
  const cropH = Math.max(1, cropBottom - cropY);

  if (canvas.width !== cropW) canvas.width = cropW;
  if (canvas.height !== cropH) canvas.height = cropH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Screenshot canvas unavailable');

  const width = Math.ceil(bounds.width), height = Math.ceil(bounds.height);
  const mosaic = annotations.some(item => item.type === 'mosaic')
    ? cachedMosaic?.width === width && cachedMosaic.height === height
      ? cachedMosaic : createMosaicCanvas(image, width, height)
    : null;
  ctx.clearRect(0, 0, cropW, cropH);
  ctx.drawImage(image, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
  ctx.save();
  try {
    ctx.setTransform(scaleX, 0, 0, scaleY, -cropX, -cropY);
    renderAllAnnotations(ctx, annotations, mosaic);
  } finally {
    ctx.restore();
  }
  return { mosaic, x: cropX / scaleX, y: cropY / scaleY, width: cropW / scaleX, height: cropH / scaleY };
}

export function exportCroppedScreenshot(
  image: HTMLImageElement,
  selection: ScreenshotRegion,
  bounds: { width: number; height: number },
  annotations: Annotation[],
): string {
  const canvas = document.createElement('canvas');
  renderScreenshotCrop(canvas, image, selection, bounds, annotations);
  const png = canvas.toDataURL('image/png');
  if (!png.startsWith('data:image/png;base64,')) throw new Error('PNG export failed');
  return png;
}
