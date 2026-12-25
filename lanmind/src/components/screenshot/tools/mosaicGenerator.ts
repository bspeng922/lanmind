/**
 * Mosaic Canvas Generator — Pure function to create pixelated versions of images.
 *
 * CALLING SPEC:
 *   const mosaicCanvas = createMosaicCanvas(source, blockSize);
 *   // input: source (CanvasImageSource), width (number), height (number), blockSize (number)
 *   // output: HTMLCanvasElement containing pixelated image
 *   // side effects: none
 *   // deterministic: same inputs -> same output
 */

export function createMosaicCanvas(
  source: CanvasImageSource,
  width: number,
  height: number,
  blockSize = 12,
): HTMLCanvasElement {
  if (![width, height, blockSize].every(Number.isFinite) || width <= 0 || height <= 0 || blockSize < 2) {
    throw new Error('Invalid mosaic dimensions');
  }
  const block = Math.floor(blockSize);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Mosaic rendering failed');
  // Browser downsampling may select just one pixel per block. Average the
  // actual source pixels instead, including the partial blocks on both edges.
  const sourceW = source instanceof HTMLImageElement ? source.naturalWidth : width;
  const sourceH = source instanceof HTMLImageElement ? source.naturalHeight : height;
  if (sourceW < 1 || sourceH < 1) throw new Error('Mosaic source unavailable');
  const strip = document.createElement('canvas');
  strip.width = sourceW;
  strip.height = Math.ceil(block * sourceH / height);
  const sample = strip.getContext('2d', { willReadFrequently: true });
  if (!sample) throw new Error('Mosaic sampling failed');
  for (let top = 0; top < height; top += block) {
    const y = Math.floor(top * sourceH / height);
    const rows = Math.max(1, Math.floor(Math.min(height, top + block) * sourceH / height) - y);
    sample.clearRect(0, 0, sourceW, rows);
    sample.drawImage(source, 0, y, sourceW, rows, 0, 0, sourceW, rows);
    const pixels = sample.getImageData(0, 0, sourceW, rows).data;
    for (let left = 0; left < width; left += block) {
      const x = Math.floor(left * sourceW / width);
      const end = Math.max(x + 1, Math.floor(Math.min(width, left + block) * sourceW / width));
      let r = 0, g = 0, b = 0;
      for (let row = 0; row < rows; row++) {
        for (let col = x; col < end; col++) {
          const i = (row * sourceW + col) * 4;
          r += pixels[i]; g += pixels[i + 1]; b += pixels[i + 2];
        }
      }
      const count = (end - x) * rows;
      context.fillStyle = `rgb(${Math.round(r / count)},${Math.round(g / count)},${Math.round(b / count)})`;
      context.fillRect(left, top, block, block);
    }
  }
  return canvas;
}
