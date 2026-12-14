import { useSyncExternalStore } from 'react';

const canRenderGlass = typeof window !== 'undefined' &&
  typeof window.CanvasRenderingContext2D?.prototype.roundRect === 'function' &&
  typeof window.ResizeObserver === 'function' &&
  typeof window.IntersectionObserver === 'function' &&
  typeof window.Element.prototype.animate === 'function';

const opticalPreference = canRenderGlass ? window.matchMedia(
  '(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)',
) : null;
const listeners = new Set<() => void>();
let observer: MutationObserver | undefined;

function notify() {
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
  if (!opticalPreference) return () => {};
  listeners.add(listener);
  if (listeners.size === 1) {
    observer = new MutationObserver(notify);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-glass-effect'] });
    opticalPreference.addEventListener('change', notify);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      observer?.disconnect();
      observer = undefined;
      opticalPreference.removeEventListener('change', notify);
    }
  };
}

const showOptics = () => opticalPreference?.matches === false && document.documentElement.hasAttribute('data-glass-effect');
const noOptics = () => false;

/** The shared CSS material also works for older WebViews and accessibility preferences. */
export function useGlassOptics() {
  return useSyncExternalStore(subscribe, showOptics, noOptics);
}
