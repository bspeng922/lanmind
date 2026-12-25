import { expect, test } from '@playwright/test';

test('mosaic strokes cover the same pixels in preview and the exported PNG', async ({ page }) => {
  await page.goto('/tests/theme/index.html');
  const results = await page.evaluate(async () => {
    const tools = '/src/components/screenshot/tools/';
    const { exportCroppedScreenshot, renderScreenshotCrop } = await import(`${tools}exportScreenshot.ts`);
    const { createMosaicCanvas } = await import(`${tools}mosaicGenerator.ts`);
    const load = async (src: string) => { const image = new Image(); image.src = src; await image.decode(); return image; };
    const surface = (width: number, height: number) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      return canvas.getContext('2d', { willReadFrequently: true })!;
    };
    const results = [];
    for (const scale of [1, 1.5, 2]) {
      const bounds = { width: 160, height: 100 };
      const rect = { x: 20, y: 10, width: 120, height: 80 };
      const full = surface(160 * scale, 100 * scale);
      for (let x = 0; x < full.canvas.width; x++) {
        full.fillStyle = x % 2 ? 'white' : 'black';
        full.fillRect(x, 0, 1, full.canvas.height);
      }
      const image = await load(full.canvas.toDataURL());
      const mosaic = createMosaicCanvas(image, 160, 100);
      const display = surface(1, 1);
      const original = full.getImageData(20 * scale, 10 * scale, 120 * scale, 80 * scale).data;
      for (const path of [[[60,50]], [[35,50],[125,50]], [[35,50],[60,50],[125,50]], [[35,50],[60,40],[125,50]], [[20,10],[140,10]], [[42,26],[42,26]], [[20,10],[20,62],[96,62]], []]) {
        const items = path.length ? [{ type: 'mosaic', radius: 8, points: path.map(([x,y]) => ({ x, y })) }] : [];
        const crop = renderScreenshotCrop(display.canvas, image, rect, bounds, items, mosaic);
        if (crop.x !== rect.x || crop.y !== rect.y || crop.width !== rect.width || crop.height !== rect.height) {
          throw new Error('Preview moved outside the selection');
        }
        const preview = display.getImageData(0, 0, display.canvas.width, display.canvas.height).data;
        const png = await load(exportCroppedScreenshot(image, rect, bounds, items));
        const out = surface(png.width, png.height);
        out.drawImage(png, 0, 0);
        const actual = out.getImageData(0, 0, png.width, png.height).data;
        // Verify the source stripes have actually disappeared inside each stroke.
        for (let p = 0; p < path.length; p++) {
          const [x, y] = path[p], [nextX, nextY] = path[p + 1] ?? path[p];
          for (let step = 0; step < 20; step++) {
            const px = Math.min(png.width - 2, Math.floor((x - rect.x + (nextX - x) * step / 20) * scale));
            const py = Math.floor((y - rect.y + (nextY - y) * step / 20) * scale);
            const start = (py * png.width + px) * 4;
            if (Math.abs(actual[start] - actual[start + 4]) === 255) throw new Error(`Unmasked source stripe at ${scale}x, ${px},${py} in ${JSON.stringify(path)}`);
          }
        }
        let changed = 0, mismatch = 0, outside = 0;
        for (let i = 0; i < original.length; i += 4) {
          if (actual[i] !== preview[i] || actual[i + 1] !== preview[i + 1] || actual[i + 2] !== preview[i + 2] || actual[i + 3] !== preview[i + 3]) mismatch++;
          if (original[i] !== actual[i]) {
            changed++;
            if (i / 4 >= png.width * 65 * scale) outside++;
          }
        }
        results.push({ scale, path, changed, mismatch, outside });
      }
    }
    return results;
  });
  for (const item of results) {
    expect(item.outside).toBe(0);
    expect(item.mismatch, JSON.stringify(item)).toBe(0);
    if (item.path.length) expect(item.changed).toBeGreaterThan(new Set(item.path.map(point => point.join())).size > 1 ? 600 : 50);
    else expect(item.changed).toBe(0);
  }
});
