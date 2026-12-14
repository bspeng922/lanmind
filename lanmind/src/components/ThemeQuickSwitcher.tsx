import { tr, useLocale } from "../i18n";
/**
 * ThemeQuickSwitcher — Fast Header Theme Selection Popover
 *
 * CALLING SPEC:
 *   <ThemeQuickSwitcher onOpenFullCustomizer={() => ...} />
 *
 *   Provides immediate one-click theme switching directly from the app header
 *   without navigating away or opening heavy full-screen dialogs.
 */

import React, { useState, useRef, useEffect, useId } from 'react';
import { useTheme } from '../context/ThemeContext';
import { Palette, Check, ChevronDown, Monitor, Sparkles } from 'lucide-react';
import { ThemePreference } from '../types';
import { UiSwitch } from './ui/UiSwitch';

interface ThemeQuickSwitcherProps {
  onOpenFullCustomizer?: () => void;
}

export const ThemeQuickSwitcher: React.FC<ThemeQuickSwitcherProps> = ({
  onOpenFullCustomizer,
}) => {
  useLocale();
  const { currentTheme, themePreference, setThemeId, allThemes, glassEffectEnabled, setGlassEffectEnabled } = useTheme();
  const glassSwitchId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // Close dropdown on click outside
  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handlePointerDown);
    }
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [isOpen]);

  const handleSelect = (id: ThemePreference) => {
    setThemeId(id);
    setIsOpen(false);
  };

  return (
    <div className="theme-quick-switcher relative" ref={containerRef} data-no-drag onKeyDown={(event) => {
      if (!isOpen || event.key !== 'Escape') return;
      event.stopPropagation();
      setIsOpen(false);
      triggerRef.current?.focus();
    }}>
      {/* Trigger Button */}
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="flex h-8 w-10 items-center justify-center gap-1 rounded-lg border border-subtle/80 bg-card/80 text-main transition-colors hover:border-subtle hover:bg-hover/90 motion-safe:active:scale-95"
        title={tr("settings:themeQuickSwitcher.changeTheme", { value0: currentTheme.name, value1: themePreference === 'system' ? tr('common:labels.systemSuffix') : '' })}
        aria-label={tr("settings:themeQuickSwitcher.changeThemeCurrently", { value0: currentTheme.name, value1: themePreference === 'system' ? tr('common:labels.systemDescription') : '' })}
        aria-expanded={isOpen}
      >
        <span
          className="h-3 w-3 rounded-full shadow-soft ring-1 ring-white/20 transition-transform group-hover:scale-110"
          style={{ background: currentTheme.previewColor }}
        />
        <ChevronDown
          className={`h-3 w-3 text-sub motion-safe:transition-transform duration-150 ${
            isOpen ? 'rotate-180 text-main' : ''
          }`}
        />
      </button>

      {/* Floating Theme Menu */}
      {isOpen && (
        <div data-glass-surface="popover" className="theme-quick-switcher-menu absolute right-0 top-full mt-2 w-72 origin-top-right rounded-xl border border-subtle/80 bg-surface p-2 shadow-popover backdrop-blur-md z-50 animate-in fade-in zoom-in-95 duration-120">
          <div className="flex items-center justify-between px-2 py-1.5 border-b border-edge/80 mb-1">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-sub">
              <Palette className="h-3.5 w-3.5 text-info" />
              <span>{tr("settings:themeQuickSwitcher.chooseTheme")}</span>
            </div>
            <span className="text-[10px] text-quiet font-mono">{tr("settings:themeQuickSwitcher.appliesImmediately")}</span>
          </div>

          <div className="space-y-1">
            <button
              type="button"
              onClick={() => handleSelect('system')}
              className={`flex w-full items-center justify-between rounded-lg p-2 text-left transition-all ${
                themePreference === 'system'
                  ? 'bg-card/90 text-main ring-1 ring-blue-500/50 shadow-soft'
                  : 'text-sub hover:bg-hover/60 hover:text-main'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-4 w-4 shrink-0 items-center justify-center text-sub">
                  <Monitor className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold">{tr("settings:themeQuickSwitcher.followSystem")}</div>
                  <div className="truncate text-[10px] text-sub">
                    {tr("settings:themeQuickSwitcher.useTitaniumLightInLightModeAnd")}</div>
                </div>
              </div>
              {themePreference === 'system' && (
                <span className="ml-2 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-blue-600 text-on-solid shadow-soft">
                  <Check className="h-2.5 w-2.5" />
                </span>
              )}
            </button>

            {allThemes.map((theme) => {
              const isSelected = themePreference === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => handleSelect(theme.id)}
                  className={`flex w-full items-center justify-between rounded-lg p-2 text-left transition-all ${
                    isSelected
                      ? 'bg-card/90 text-main ring-1 ring-blue-500/50 shadow-soft'
                      : 'text-sub hover:bg-hover/60 hover:text-main'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="h-4 w-4 shrink-0 rounded-full shadow-soft ring-1 ring-white/20"
                      style={{ background: theme.previewColor }}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold">{theme.name}</div>
                      <div className="text-[10px] text-sub truncate">{theme.description}</div>
                    </div>
                  </div>

                  {isSelected && (
                    <span className="ml-2 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-blue-600 text-on-solid shadow-soft">
                      <Check className="h-2.5 w-2.5" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <label htmlFor={glassSwitchId} className="mt-1.5 flex cursor-pointer items-center justify-between gap-3 border-t border-edge px-2 pt-2 text-xs font-semibold text-main">
            {tr('settings:settingsModal.glassEffect')}
            <UiSwitch id={glassSwitchId} checked={glassEffectEnabled} onChange={setGlassEffectEnabled} size="sm" />
          </label>

          {onOpenFullCustomizer && (
            <div className="mt-1.5 border-t border-edge/80 pt-1.5 px-1">
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onOpenFullCustomizer();
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] text-sub hover:bg-hover hover:text-info transition-colors"
              >
                <Sparkles className="h-3 w-3" />
                <span>{tr("settings:themeQuickSwitcher.moreAppearanceSettings")}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
