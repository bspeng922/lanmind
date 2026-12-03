/**
 * UiGlass — Conditional Glisse Liquid Glass container wrapper.
 *
 * CALLING SPEC:
 *   <UiGlass variant="regular" interactive={false} className="..." style={...}>
 *     {children}
 *   </UiGlass>
 *
 * SIDE EFFECTS / COMPATIBILITY:
 *   - When `glassEffectEnabled` is true, renders `glisse`'s `<Glass>` with Snell's-law
 *     refraction and corner-matched directional specular rims.
 *   - When `glassEffectEnabled` is false, renders a plain `<div>` with zero optical overhead.
 */

import React, { forwardRef } from 'react';
import { Glass } from 'glisse';
import { useTheme } from '../../context/ThemeContext';

export interface UiGlassProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'regular' | 'clear';
  interactive?: boolean;
  tint?: string;
}

export const UiGlass = forwardRef<HTMLDivElement, UiGlassProps>(function UiGlass(
  { variant = 'regular', interactive = false, tint, children, className, style, ...props },
  forwardedRef,
) {
  const { glassEffectEnabled } = useTheme();

  if (!glassEffectEnabled) {
    return (
      <div ref={forwardedRef} className={className} style={style} {...props}>
        {children}
      </div>
    );
  }

  return (
    <Glass
      ref={forwardedRef}
      variant={variant}
      interactive={interactive}
      tint={tint}
      className={className}
      style={style}
      {...props}
    >
      {children}
    </Glass>
  );
});
