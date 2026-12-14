import type { ComponentPropsWithRef } from 'react';
import { UiGlassMaterial } from './UiGlassMaterial';
import { useGlassOptics } from './useGlassOptics';

/** Standalone filled actions supply their tint to the optical layer. */
export function UiGlassButton({ children, ...props }: ComponentPropsWithRef<'button'>) {
  const pressed = props['aria-pressed'];
  const optical = useGlassOptics() && !props.disabled && pressed !== false && pressed !== 'false';
  return (
    <button {...props} data-glass-control="button" data-glass-host={optical ? '' : undefined} data-glass-material={optical ? 'tinted' : undefined}>
      {optical && <UiGlassMaterial material="tinted" blur={3} pull={false} />}
      {children}
    </button>
  );
}
