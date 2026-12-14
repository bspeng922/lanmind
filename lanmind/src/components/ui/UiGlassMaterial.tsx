import { lazy, Suspense } from 'react';
import type { GlassLayerProps } from '../../../components/liquid-glass/glass-layer';

const GlassLayer = lazy(() => import('../../../components/liquid-glass/glass-layer'));

export function UiGlassMaterial(props: GlassLayerProps) {
  return (
    <Suspense fallback={null}>
      <GlassLayer {...props} />
    </Suspense>
  );
}
