/**
 * liquidGlassFilters — Deterministic DOM injector for SVG optical edge refraction filters.
 *
 * CALLING SPEC:
 *   syncLiquidGlassFilters(enabled: boolean) -> void
 *     - When `enabled` is true and `document` exists, ensures a single hidden
 *       SVG `<defs>` node (`data-lanmind-glass-filters`) is attached to `document.body`
 *       (or `document.documentElement`).
 *     - Defines Snell-inspired curved bezel displacement filters (`#lanmind-liquid-refract`,
 *       `#lanmind-liquid-refract-subtle`) with soft specular blur dispersion for Chromium/WebView2.
 *     - When `enabled` is false, removes the node if present.
 *
 * TOOL CONTRACT:
 *   - Idempotent: repeated calls with the same state never duplicate SVG nodes.
 *   - Safe in SSR/Node environments (`typeof document === 'undefined'` is a no-op).
 *   - Uses `width: 0; height: 0; position: fixed` (never `display: none`) so Chromium/WebView2
 *     retains filter rasterization for `backdrop-filter: url(#...)`.
 */

const FILTER_HOST_ATTR = 'data-lanmind-glass-filters';
const SVG_NS = 'http://www.w3.org/2000/svg';

const createChannelSvgUri = (stops: string, horizontal: boolean): string => {
  const attrs = horizontal ? 'x1="0" y1="0" x2="1" y2="0"' : 'x1="0" y1="0" x2="0" y2="1"';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><defs><linearGradient id="g" ${attrs}>${stops}</linearGradient></defs><rect width="100" height="100" fill="url(#g)"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
};

// Smoother bezel curve matching curved spherical rim (0 -> 2% -> 8% -> flat center -> 92% -> 98% -> 100%)
const X_DISPLACEMENT_MAP = createChannelSvgUri(
  '<stop offset="0%" stop-color="rgb(245,0,0)"/>'
  + '<stop offset="4%" stop-color="rgb(176,0,0)"/>'
  + '<stop offset="10%" stop-color="rgb(128,0,0)"/>'
  + '<stop offset="90%" stop-color="rgb(128,0,0)"/>'
  + '<stop offset="96%" stop-color="rgb(80,0,0)"/>'
  + '<stop offset="100%" stop-color="rgb(12,0,0)"/>',
  true,
);

const Y_DISPLACEMENT_MAP = createChannelSvgUri(
  '<stop offset="0%" stop-color="rgb(0,245,0)"/>'
  + '<stop offset="5%" stop-color="rgb(0,176,0)"/>'
  + '<stop offset="12%" stop-color="rgb(0,128,0)"/>'
  + '<stop offset="88%" stop-color="rgb(0,128,0)"/>'
  + '<stop offset="95%" stop-color="rgb(0,80,0)"/>'
  + '<stop offset="100%" stop-color="rgb(0,12,0)"/>',
  false,
);

const buildFilterMarkup = (id: string, scale: number, blurStdDev: number): string =>
  `<filter id="${id}" x="-2%" y="-2%" width="104%" height="104%" color-interpolation-filters="sRGB">`
  + `<feImage href="${X_DISPLACEMENT_MAP}" x="0%" y="0%" width="100%" height="100%" preserveAspectRatio="none" result="xMap"/>`
  + `<feImage href="${Y_DISPLACEMENT_MAP}" x="0%" y="0%" width="100%" height="100%" preserveAspectRatio="none" result="yMap"/>`
  + `<feComposite in="xMap" in2="yMap" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="dispMap"/>`
  + `<feGaussianBlur in="SourceGraphic" stdDeviation="${blurStdDev}" result="blurredBg"/>`
  + `<feDisplacementMap in="blurredBg" in2="dispMap" scale="${scale}" xChannelSelector="R" yChannelSelector="G"/>`
  + '</filter>';

export const syncLiquidGlassFilters = (enabled: boolean): void => {
  if (typeof document === 'undefined') return;
  const existing = document.querySelector(`[${FILTER_HOST_ATTR}]`);
  if (!enabled) {
    existing?.remove();
    return;
  }
  if (existing) return;

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute(FILTER_HOST_ATTR, 'true');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none;';
  const defs = document.createElementNS(SVG_NS, 'defs');
  defs.innerHTML =
    buildFilterMarkup('lanmind-liquid-refract', 18, 0.35)
    + buildFilterMarkup('lanmind-liquid-refract-subtle', 9, 0.2);
  svg.appendChild(defs);
  (document.body ?? document.documentElement).appendChild(svg);
};
