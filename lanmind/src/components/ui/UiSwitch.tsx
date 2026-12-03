/**
 * UiSwitch — Unified Apple macOS Liquid Glass toggle switch shared across Settings, AI, Plugins, and Feature panels.
 *
 * CALLING SPEC:
 *   <UiSwitch checked={bool} onChange={(next) => ...} label="..." />
 *
 * SIDE EFFECTS / COMPATIBILITY:
 *   - Uses a pure CSS spring-motion pill switch (`role="switch"`, `aria-checked`, `data-state`) with
 *     high-contrast Light/Dark glass rims and luminous ON track so controls never disappear inside
 *     nested `backdrop-filter` / scrolling WebView2 containers.
 */

import React from 'react';
import { useTheme } from '../../context/ThemeContext';

export interface UiSwitchProps {
  id?: string;
  checked: boolean;
  disabled?: boolean;
  label?: string;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  size?: 'sm' | 'md';
  onChange: (next: boolean) => void;
  className?: string;
}

export const UiSwitch: React.FC<UiSwitchProps> = ({
  id,
  checked,
  disabled = false,
  label,
  ariaLabelledBy,
  ariaDescribedBy,
  size = 'md',
  onChange,
  className = '',
}) => {
  const { glassEffectEnabled } = useTheme();
  const isSmall = size === 'sm';

  if (glassEffectEnabled) {
    return (
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        data-state={checked ? 'checked' : 'unchecked'}
        data-size={size}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`ui-glisse-switch lg-switch ${isSmall ? 'is-sm' : ''} ${className}`.trim()}
      >
        <span aria-hidden="true" className="lg-switch-track">
          <span className="lg-switch-thumb" />
        </span>
      </button>
    );
  }

  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-labelledby={ariaLabelledBy}
      aria-describedby={ariaDescribedBy}
      data-state={checked ? 'checked' : 'unchecked'}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex shrink-0 items-center rounded-full border transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 ${
        isSmall ? 'h-[18px] w-[32px]' : 'h-[22px] w-[38px]'
      } ${
        checked
          ? 'border-accent bg-accent'
          : 'border-edge-strong bg-muted hover:bg-hover'
      } ${className}`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none block rounded-full bg-on-solid shadow-soft transition-transform duration-150 ${
          isSmall
            ? `h-3.5 w-3.5 ${checked ? 'translate-x-[15px]' : 'translate-x-[1px]'}`
            : `h-4 w-4 ${checked ? 'translate-x-[18px]' : 'translate-x-[2px]'}`
        }`}
      />
    </button>
  );
};
