/**
 * UiSlider — Unified full-width Apple macOS Liquid Glass slider with optional aligned scale ticks.
 *
 * CALLING SPEC:
 *   <UiSlider min={0} max={100} value={val} onChange={(next) => ...} ticks={[...]} />
 *
 * SIDE EFFECTS / COMPATIBILITY:
 *   - Uses a full-width CSS track (`20px` capsule thumb) aligned by exact linear formula
 *     `calc(10px + (100% - 20px) * progress)` so thumb center, track fill, and tick pips
 *     line up identically without dead end gaps or WebGL2 backdrop-mask clipping.
 */

import React from 'react';
import { useTheme } from '../../context/ThemeContext';

export interface UiSliderTick {
  value: number;
  label: React.ReactNode;
  active?: boolean;
  onClick?: () => void;
}

export interface UiSliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  accentTone?: 'accent' | 'warning' | 'info';
  ticks?: UiSliderTick[];
  onChange: (next: number) => void;
}

const SLIDER_TONE_COLOR: Record<NonNullable<UiSliderProps['accentTone']>, string> = {
  accent: 'var(--accent)',
  warning: 'var(--warning)',
  info: 'var(--info)',
};

function computeFraction(value: number, min: number, max: number): number {
  if (max <= min) return 0;
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}

export const UiSlider: React.FC<UiSliderProps> = ({
  value,
  min,
  max,
  step = 1,
  disabled = false,
  ariaLabel,
  className = '',
  accentTone = 'accent',
  ticks,
  onChange,
}) => {
  const { glassEffectEnabled } = useTheme();
  const progress = computeFraction(value, min, max);
  const sliderStyle = {
    '--ui-slider-progress': String(progress),
    '--ui-slider-accent': SLIDER_TONE_COLOR[accentTone],
  } as React.CSSProperties;

  const renderScale = () => {
    if (!ticks || ticks.length === 0) return null;
    return (
      <div className="ui-slider-scale" aria-hidden="false">
        {ticks.map((tick, idx) => {
          const frac = computeFraction(tick.value, min, max);
          const isStart = frac <= 0.001;
          const isEnd = frac >= 0.999;
          const alignClass = isStart
            ? 'is-start'
            : isEnd
              ? 'is-end'
              : 'is-mid';
          const tickPos = {
            left: `calc(10px + (100% - 20px) * ${frac})`,
          } as React.CSSProperties;

          return (
            <div
              key={`${tick.value}-${idx}`}
              className={`ui-slider-tick ${alignClass}`}
              style={tickPos}
            >
              <span aria-hidden="true" className="ui-slider-pip" />
              {tick.onClick ? (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={tick.onClick}
                  className={`ui-slider-tick-label ${tick.active ? 'is-active' : ''}`}
                >
                  {tick.label}
                </button>
              ) : (
                <span className={`ui-slider-tick-label ${tick.active ? 'is-active' : ''}`}>
                  {tick.label}
                </span>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  if (glassEffectEnabled) {
    return (
      <div className={`ui-slider-group ${className}`.trim()} style={sliderStyle}>
        <div className={`ui-glisse-slider lg-slider ${disabled ? 'is-disabled' : ''}`}>
          <div aria-hidden="true" className="lg-slider-track">
            <div className="lg-slider-fill" />
          </div>
          <div aria-hidden="true" className="lg-slider-thumb" />
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            disabled={disabled}
            value={value}
            aria-label={ariaLabel}
            onChange={(event) => onChange(Number(event.target.value))}
            className="ui-slider-native"
          />
        </div>
        {renderScale()}
      </div>
    );
  }

  return (
    <div className={`ui-slider-group ui-slider-group--flat ${className}`.trim()} style={sliderStyle}>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={value}
        aria-label={ariaLabel}
        onChange={(event) => onChange(Number(event.target.value))}
        className="w-full h-1.5 bg-card rounded-lg appearance-none cursor-pointer accent-accent disabled:cursor-not-allowed disabled:opacity-40"
      />
      {renderScale()}
    </div>
  );
};
