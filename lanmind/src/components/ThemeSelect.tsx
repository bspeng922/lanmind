import { GlassPopupAnchor, GlassPopupSurface, useGlassPopup } from '../../components/liquid-glass/glass-popup';
import { useGlassOptics } from './ui/useGlassOptics';
import { isComposingKeyboardEvent } from '../utils/keyboard';
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Flag } from 'lucide-react';
import { tr } from '../i18n';

export interface ThemeSelectOption {
  value: string;
  label: string;
  tone?: 'rose' | 'amber' | 'blue' | 'slate' | 'emerald';
  indicator?: 'flag';
}

interface ThemeSelectBaseProps {
  ariaLabel: string;
  ariaDescribedBy?: string;
  options: ThemeSelectOption[];
  width?: number | string;
  disabled?: boolean;
  portal?: boolean;
  popoverOwnerId?: string;
  menuClassName?: string;
  searchable?: boolean;
  placeholder?: string;
  searchLabel?: string;
  emptyMessage?: string;
}
export type ThemeSelectProps = ThemeSelectBaseProps & (
  { multiple?: false; value: string; onChange: (value: string) => void }
  | { multiple: true; value: string[]; onChange: (value: string[]) => void; clearValue?: string }
);

export const ThemeSelect: React.FC<ThemeSelectProps> = (props) => {
  const {
    ariaLabel,
    ariaDescribedBy,
    value,
    options,
    width = '100%',
    disabled = false,
    portal = true,
    popoverOwnerId,
    menuClassName = '',
    searchable = false,
    multiple = false,
    placeholder = tr('tasks:taskLayoutPanel.all'),
    searchLabel = tr('tasks:taskLayoutPanel.searchOptions'),
    emptyMessage,
  } = props;
  const optical = useGlassOptics() && portal && !disabled;
  const popup = useGlassPopup({ tempo: 'quick' });
  const clearValue = props.multiple ? props.clearValue : undefined;
  const [search, setSearch] = useState('');
  const query = search.trim().toLocaleLowerCase();
  const visibleOptions = options.filter((option) => !query || option.value === clearValue || option.label.toLocaleLowerCase().includes(query));
  const selectedValues = Array.isArray(value) ? value : [value];
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(() =>
    Math.max(0, options.findIndex((option) => option.value === value)),
  );

  useEffect(() => {
    setActiveIndex((prev) => {
      if (visibleOptions.length === 0) return 0;
      return prev >= visibleOptions.length ? visibleOptions.length - 1 : prev;
    });
  }, [visibleOptions.length]);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const activeOptionRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuPosition, setMenuPosition] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxHeight: number;
    placement: 'top' | 'bottom';
  } | null>(null);
  const [closingMenu, setClosingMenu] = useState<{ position: NonNullable<typeof menuPosition>; height: number } | null>(null);
  const [menuTheme, setMenuTheme] = useState<string | undefined>();
  const listboxId = useId();
  const activeOptionId = isOpen && visibleOptions[activeIndex] ? `${listboxId}-${activeIndex}` : undefined;
  const selectedOptions = options.filter((option) => selectedValues.includes(option.value));
  const selectedOption = selectedOptions[0] ?? (multiple || !props.placeholder ? options[0] : undefined);
  const selectionSummary = selectedOptions.slice(0, 2).map((option) => option.label).join('、')
    + (selectedOptions.length > 2 ? tr('tasks:taskLayoutPanel.moreSelected', { count: selectedOptions.length - 2 }) : '');
  const selectedLabel = multiple ? selectionSummary || placeholder : selectedOption?.label ?? placeholder;

  const closeMenu = () => {
    if (optical && menuPosition && menuRef.current && buttonRef.current?.hasAttribute('data-glass-anchor')) {
      setClosingMenu({ position: menuPosition, height: menuRef.current.offsetHeight });
    }
    setIsOpen(false);
    setMenuPosition(null);
  };

  useEffect(() => {
    if (!closingMenu) return;
    if (!optical) {
      setClosingMenu(null);
      return;
    }
    const timer = window.setTimeout(() => setClosingMenu(null), 360);
    return () => window.clearTimeout(timer);
  }, [closingMenu, optical]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node) && !menuRef.current?.contains(event.target as Node)) closeMenu();
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [isOpen, optical, menuPosition]);

  const calcPosition = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const below = window.innerHeight - rect.bottom - 14;
    const above = rect.top - 14;
    // Estimated required height: options (30px each) + search input (~38px) + padding/border (12px)
    const estimatedHeight = Math.min(280, (searchable ? 38 : 0) + options.length * 30 + 12);
    const openAbove = below < estimatedHeight && above > below;
    // maxHeight represents the maximum allowable viewport ceiling, not the content height.
    // Content sizes naturally via height: auto up to this maximum, avoiding border-box overflow scrollbars.
    const maxHeight = Math.max(60, Math.min(280, openAbove ? above : below));
    const menuWidth = Math.min(Math.max(rect.width, 160), window.innerWidth - 20);
    const left = Math.max(10, Math.min(rect.left, window.innerWidth - menuWidth - 10));

    if (openAbove) {
      return {
        bottom: Math.max(10, window.innerHeight - rect.top + 6),
        top: undefined,
        left,
        width: menuWidth,
        maxHeight,
        placement: 'top' as const,
      };
    }

    return {
      top: Math.max(10, rect.bottom + 6),
      bottom: undefined,
      left,
      width: menuWidth,
      maxHeight,
      placement: 'bottom' as const,
    };
  };

  useLayoutEffect(() => {
    if (!isOpen || !portal) return;
    const position = () => {
      const pos = calcPosition();
      if (!pos) return;
      setMenuPosition(pos);
      setMenuTheme(rootRef.current?.closest<HTMLElement>('[data-theme]')?.dataset.theme);
    };
    position();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(position) : null;
    if (buttonRef.current) observer?.observe(buttonRef.current);
    const scroll = (event: Event) => { if (!menuRef.current?.contains(event.target as Node)) position(); };
    document.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', position);
    return () => {
      document.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', position);
      observer?.disconnect();
    };
  }, [isOpen, portal, options.length, searchable]);

  useEffect(() => {
    if (!isOpen) return;
    const menu = optical ? menuRef.current?.querySelector('.filter-select-popup-content') : menuRef.current;
    const option = activeOptionRef.current;
    if (!menu || !option) return;
    const item = option.getBoundingClientRect();
    const scrollArea = menu.getBoundingClientRect();
    if (item.top < scrollArea.top) menu.scrollTop -= scrollArea.top - item.top;
    else if (item.bottom > scrollArea.bottom) menu.scrollTop += item.bottom - scrollArea.bottom;
  }, [activeIndex, isOpen, optical]);

  useEffect(() => {
    if (isOpen && searchable) searchRef.current?.focus({ preventScroll: true });
  }, [isOpen, searchable]);

  const openMenu = () => {
    if (disabled) return;
    if (portal) {
      const pos = calcPosition();
      if (!pos) return;
      setMenuPosition(pos);
      setMenuTheme(rootRef.current?.closest<HTMLElement>('[data-theme]')?.dataset.theme);
    }
    setActiveIndex(Math.max(0, options.findIndex((option) => selectedValues.includes(option.value))));
    setClosingMenu(null);
    setIsOpen(true);
    setSearch('');
  };

  const selectOption = (option: ThemeSelectOption) => {
    if (props.multiple === true) {
      const values = props.value.includes(option.value)
        ? props.value.filter((item) => item !== option.value)
        : [...props.value, option.value];
      props.onChange(option.value === clearValue ? [] : values);
      (searchRef.current ?? buttonRef.current)?.focus({ preventScroll: true });
    } else {
      props.onChange(option.value);
      closeMenu();
      buttonRef.current?.focus();
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (isComposingKeyboardEvent(event.nativeEvent)) return;
    if (isOpen && (event.key === 'Home' || event.key === 'End')) {
      event.preventDefault();
      setActiveIndex(event.key === 'Home' ? 0 : Math.max(0, visibleOptions.length - 1));
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!isOpen) {
        openMenu();
        return;
      }
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      if (visibleOptions.length) setActiveIndex((current) => (current + direction + visibleOptions.length) % visibleOptions.length);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!isOpen) openMenu();
      else if (visibleOptions[activeIndex]) selectOption(visibleOptions[activeIndex]);
      return;
    }
    if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
      buttonRef.current?.focus();
    }
  };

  const menuContents = isOpen ? (
    <>
      {searchable && <input ref={searchRef} type="search" aria-label={searchLabel} placeholder={searchLabel}
        aria-controls={listboxId} aria-activedescendant={activeOptionId}
        autoCapitalize="none" autoCorrect="off" spellCheck={false}
        value={search} onChange={(event) => { setSearch(event.target.value); setActiveIndex(0); }} onKeyDown={(event) => {
          if (['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(event.key)) handleKeyDown(event);
        }} className="filter-select-search" />}
      <div id={listboxId} role="listbox" aria-label={ariaLabel} aria-multiselectable={multiple || undefined}>
        {visibleOptions.map((option, index) => {
          const isSelected = option.value === clearValue ? selectedValues.length === 0 : selectedValues.includes(option.value);
          return (
            <button
              ref={index === activeIndex ? activeOptionRef : undefined}
              id={`${listboxId}-${index}`}
              key={option.value}
              type="button"
              role="option"
              style={optical ? { '--glass-i': index } as React.CSSProperties : undefined}
              title={option.label}
              aria-selected={isSelected}
              className="filter-select-option"
              data-active={index === activeIndex}
              data-selected={isSelected}
              onFocus={() => setActiveIndex(index)}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => selectOption(option)}
              onKeyDown={handleKeyDown}
            >
              <span className="filter-select-option-label">
                {option.indicator === 'flag'
                  ? <Flag className="filter-select-flag" data-tone={option.tone} aria-hidden="true" />
                  : <span className="filter-select-dot" data-tone={option.tone || 'theme'} aria-hidden="true" />}
                <span>{option.label}</span>
              </span>
              <Check className="filter-select-check" aria-hidden="true" />
            </button>
          );
        })}
      </div>
      {visibleOptions.length === 0 && emptyMessage && <p role="status" className="px-2 py-1.5 text-xs text-sub">{emptyMessage}</p>}
    </>
  ) : null;

  const closing = !isOpen && optical ? closingMenu : null;
  const visiblePosition = menuPosition ?? closing?.position;
  // Keep the anchor mounted through the return animation only. Idle fields share the panel material.
  const showAnchor = optical && Boolean(visiblePosition);
  const menu = (isOpen || closing) ? (
        <div
          ref={menuRef}
          data-glass-surface="popover"
          data-glass-popup={optical ? '' : undefined}
          data-glass-skip={optical ? '' : undefined}
          data-open={optical && isOpen ? '' : undefined}
          data-ending-style={closing ? '' : undefined}
          data-side={visiblePosition?.placement}
          aria-hidden={closing ? true : undefined}
          className={`filter-select-menu ${visiblePosition?.placement === 'top' ? 'origin-bottom-left' : 'origin-top-left'} ${menuClassName}`}
          data-portal={portal || undefined}
          data-popover-owner={popoverOwnerId}
          data-theme={portal ? menuTheme : undefined}
          style={portal ? (visiblePosition ? {
            position: 'fixed',
            ...(visiblePosition.bottom !== undefined
              ? { bottom: `${visiblePosition.bottom}px`, top: 'auto' }
              : { top: `${visiblePosition.top}px`, bottom: 'auto' }),
            left: `${visiblePosition.left}px`,
            width: `${visiblePosition.width}px`,
            maxHeight: `${visiblePosition.maxHeight}px`,
            minWidth: 0,
            height: closing?.height,
            pointerEvents: closing ? 'none' : undefined,
            zIndex: 99999,
            transition: 'none',
          } : undefined) : undefined}
        >
          {optical && <GlassPopupSurface popup={popup} />}
          {isOpen && (optical ? <div className="filter-select-popup-content">{menuContents}</div> : menuContents)}
        </div>
  ) : null;

  return (
    <div ref={rootRef} className="filter-select" data-open={isOpen} style={{ width }}>
      <button data-glass-control="button" data-glass-host={showAnchor ? '' : undefined}
        ref={buttonRef}
        type="button"
        className="filter-select-trigger"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        title={multiple ? selectedOptions.map((option) => option.label).join('、') || selectedLabel : selectedLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        aria-activedescendant={searchable ? undefined : activeOptionId}
        onClick={() => (isOpen ? closeMenu() : openMenu())}
        onKeyDown={handleKeyDown}
      >
        {showAnchor && <GlassPopupAnchor popup={popup} />}
        <span className="filter-select-value">
          {selectedOption?.indicator === 'flag'
            ? <Flag className="filter-select-flag" data-tone={selectedOption.tone} aria-hidden="true" />
            : <span className="filter-select-dot" data-tone={selectedOption?.tone || 'theme'} aria-hidden="true" />}
          <span>{selectedLabel}</span>
        </span>
        <ChevronDown className="filter-select-chevron" data-open={isOpen} aria-hidden="true" />
      </button>

      {portal ? (visiblePosition && menu ? createPortal(menu, document.body) : null) : menu}
    </div>
  );
};
