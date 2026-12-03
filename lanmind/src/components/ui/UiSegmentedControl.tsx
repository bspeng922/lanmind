/**
 * UiSegmentedControl — Apple Liquid Glass single-DOM segmented pill control.
 *
 * CALLING SPEC:
 *   <UiSegmentedControl items={[...]} value={val} onChange={setVal} size="sm" />
 *
 * SIDE EFFECTS / COMPATIBILITY:
 *   - When `glassEffectEnabled` is true, renders a crisp single-label Liquid Glass capsule
 *     with spring-eased sliding thumb pill and zero duplicated offscreen label copies.
 *   - Supports ArrowLeft / ArrowRight / Home / End keyboard navigation per ARIA radiogroup.
 *   - When disabled, renders standard segmented `<button>` elements preserving fallback classes.
 */

import React, { useRef } from 'react';
import { useTheme } from '../../context/ThemeContext';

export interface UiSegmentedItem {
  value: string;
  label: React.ReactNode;
  title?: string;
  buttonClassName?: string;
}

export interface UiSegmentedControlProps {
  items: UiSegmentedItem[];
  value: string;
  onChange: (value: string) => void;
  size?: 'sm' | 'md';
  ariaLabel?: string;
  className?: string;
  fallbackClassName?: string;
  getFallbackItemClassName?: (item: UiSegmentedItem, selected: boolean) => string;
}

export const UiSegmentedControl: React.FC<UiSegmentedControlProps> = ({
  items,
  value,
  onChange,
  size = 'sm',
  ariaLabel,
  className = '',
  fallbackClassName = '',
  getFallbackItemClassName,
}) => {
  const { glassEffectEnabled } = useTheme();
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);

  if (glassEffectEnabled) {
    const rawIndex = items.findIndex((item) => item.value === value);
    const selectedIndex = rawIndex >= 0 ? rawIndex : 0;
    const count = Math.max(items.length, 1);

    const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
      if (items.length === 0) return;
      let nextIndex = -1;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        nextIndex = (index + 1) % items.length;
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        nextIndex = (index - 1 + items.length) % items.length;
      } else if (event.key === 'Home') {
        nextIndex = 0;
      } else if (event.key === 'End') {
        nextIndex = items.length - 1;
      }
      if (nextIndex < 0) return;
      event.preventDefault();
      const targetItem = items[nextIndex];
      if (targetItem) {
        onChange(targetItem.value);
        buttonRefs.current[nextIndex]?.focus();
      }
    };

    return (
      <div
        role="radiogroup"
        aria-label={ariaLabel}
        data-size={size}
        data-ready=""
        className={`ui-glisse-segmented lg-segmented ${className}`.trim()}
        style={{
          ['--lg-tabs' as string]: count,
          ['--lg-index' as string]: selectedIndex,
        }}
      >
        <span className="lg-glass lg-tab-bar-glass" aria-hidden="true" />
        <div
          className="ui-segmented-track"
          style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
        >
          <span
            className="ui-segmented-thumb"
            aria-hidden="true"
            style={{
              width: `calc(100% / ${count})`,
              transform: `translateX(${selectedIndex * 100}%)`,
            }}
          />
          {items.map((item, index) => {
            const selected = item.value === value;
            return (
              <button
                key={item.value}
                ref={(el) => {
                  buttonRefs.current[index] = el;
                }}
                type="button"
                role="radio"
                title={item.title}
                aria-checked={selected}
                data-selected={selected ? '' : undefined}
                tabIndex={selected || (rawIndex < 0 && index === 0) ? 0 : -1}
                onClick={() => onChange(item.value)}
                onKeyDown={(e) => handleKeyDown(e, index)}
                className="lg-tab ui-segmented-btn"
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div role="group" aria-label={ariaLabel} className={fallbackClassName}>
      {items.map((item) => {
        const selected = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            title={item.title}
            aria-pressed={selected}
            onClick={() => onChange(item.value)}
            className={
              getFallbackItemClassName
                ? getFallbackItemClassName(item, selected)
                : item.buttonClassName || ''
            }
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
};
