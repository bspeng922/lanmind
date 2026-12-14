import React, { useRef } from 'react';
import { useTheme } from '../../context/ThemeContext';
import { isComposingKeyboardEvent } from '../../utils/keyboard';
import { UiGlassLens } from './UiGlassLens';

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
    const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
      if (items.length === 0 || isComposingKeyboardEvent(event.nativeEvent)) return;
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
        data-glass-host
        className={`ui-segmented-control ${className}`.trim()}
      >
        <UiGlassLens value={rawIndex >= 0 ? value : null} />
        {items.map((item, index) => {
          const selected = item.value === value;
          return (
            <button
              key={item.value}
              ref={(el) => { buttonRefs.current[index] = el; }}
              type="button"
              role="radio"
              title={item.title}
              aria-checked={selected}
              tabIndex={selected || (rawIndex < 0 && index === 0) ? 0 : -1}
              onClick={() => onChange(item.value)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              className="ui-segmented-option"
            >
              {selected && <span className="ui-segmented-highlight" data-glass-highlight aria-hidden="true" />}
              <span className="ui-segmented-label">{item.label}</span>
            </button>
          );
        })}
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
