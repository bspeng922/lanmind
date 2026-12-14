import { lazy, Suspense, type KeyboardEvent } from 'react';
import { useGlassOptics } from './useGlassOptics';
import { isComposingKeyboardEvent } from '../../utils/keyboard';

const GlassLens = lazy(() => import('../../../components/liquid-glass/glass-lens'));

export function handleGlassTabKeyDown(event: KeyboardEvent<HTMLElement>) {
  if (isComposingKeyboardEvent(event.nativeEvent)) return;
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)'));
  const index = tabs.indexOf(event.target as HTMLButtonElement);
  if (index < 0) return;

  let next: number;
  switch (event.key) {
    case 'ArrowRight': next = (index + 1) % tabs.length; break;
    case 'ArrowLeft': next = (index - 1 + tabs.length) % tabs.length; break;
    case 'Home': next = 0; break;
    case 'End': next = tabs.length - 1; break;
    default: return;
  }
  event.preventDefault();
  tabs[next].focus();
  if (next !== index) tabs[next].click();
}

export function UiGlassLens({ value }: { value: string | null }) {
  const optical = useGlassOptics();
  return optical && (
    <Suspense fallback={null}>
      <GlassLens value={value} />
    </Suspense>
  );
}
