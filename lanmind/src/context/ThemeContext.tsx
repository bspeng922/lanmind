import React, { createContext, useCallback, useContext, useState, useEffect } from 'react';
import { ThemeConfig, ThemePreference } from '../types';
import { LocaleProvider } from '../i18n';
import {
  applyGlassEffect,
  applyTheme,
  DEFAULT_THEME_ID,
  GLASS_EFFECT_STORAGE_KEY,
  migrateThemePreference,
  readGlassEffectPreference,
  resolveThemePreference,
} from '../utils/theme';

import { THEME_PRESETS } from '../styles/themes/registry';
export { THEME_PRESETS } from '../styles/themes/registry';

const systemPrefersLight = () => window.matchMedia('(prefers-color-scheme: light)').matches;
const GLASS_EFFECT_CHANGE_EVENT = 'lanmind-glass-effect-change';
const TAURI_GLASS_EFFECT_EVENT = 'theme://glass-effect-changed';
const isTauriEnv = (): boolean =>
  typeof window !== 'undefined' &&
  Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);

interface ThemeContextType {
  currentTheme: ThemeConfig;
  themePreference: ThemePreference;
  setThemeId: (id: ThemePreference) => void;
  allThemes: ThemeConfig[];
  glassEffectEnabled: boolean;
  setGlassEffectEnabled: (enabled: boolean) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [themePreference, setThemePreference] = useState<ThemePreference>(() => {
    const saved = localStorage.getItem('lanmind-theme') || localStorage.getItem('p2p_studio_theme');
    // 已保存的取值可能是收敛前的旧主题标识，需要先映射再解析。
    return migrateThemePreference(saved) ?? DEFAULT_THEME_ID;
  });
  const [prefersLight, setPrefersLight] = useState(systemPrefersLight);
  const [glassEffectEnabled, setGlassEffect] = useState(readGlassEffectPreference);

  const resolvedThemeId = resolveThemePreference(themePreference, prefersLight);
  const currentTheme = THEME_PRESETS.find((theme) => theme.id === resolvedThemeId) || THEME_PRESETS[0];

  const setThemeId = useCallback((id: ThemePreference) => {
    setThemePreference(id);
    localStorage.setItem('lanmind-theme', id);
    localStorage.setItem('p2p_studio_theme', id);
    window.dispatchEvent(new CustomEvent('lanmind-theme-change', { detail: id }));
  }, []);

  const setGlassEffectEnabled = useCallback((enabled: boolean) => {
    localStorage.setItem(GLASS_EFFECT_STORAGE_KEY, String(enabled));
    setGlassEffect(enabled);
    window.dispatchEvent(new Event(GLASS_EFFECT_CHANGE_EVENT));
    if (isTauriEnv()) {
      void import('@tauri-apps/api/event')
        .then(({ emit }) => emit(TAURI_GLASS_EFFECT_EVENT, { enabled }))
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: light)');
    const handleSystemThemeChange = () => {
      setPrefersLight(mediaQuery.matches);
    };
    handleSystemThemeChange();
    mediaQuery.addEventListener('change', handleSystemThemeChange);
    return () => mediaQuery.removeEventListener('change', handleSystemThemeChange);
  }, []);

  useEffect(() => {
    const syncGlassEffect = () => setGlassEffect(readGlassEffectPreference());
    const handleStorage = (e: StorageEvent) => {
      if (e.key === GLASS_EFFECT_STORAGE_KEY || e.key === null) {
        syncGlassEffect();
        return;
      }
      if (e.key !== 'lanmind-theme' && e.key !== 'p2p_studio_theme') return;
      const migrated = migrateThemePreference(e.newValue);
      if (migrated) setThemePreference(migrated);
    };
    const handleCustom = (e: Event) => {
      const custom = e as CustomEvent<ThemePreference>;
      const migrated = migrateThemePreference(custom.detail);
      if (migrated) setThemePreference(migrated);
    };
    window.addEventListener('storage', handleStorage);
    window.addEventListener('lanmind-theme-change', handleCustom);
    window.addEventListener(GLASS_EFFECT_CHANGE_EVENT, syncGlassEffect);
    let disposed = false;
    let unlistenGlass: (() => void) | undefined;
    if (isTauriEnv()) {
      void import('@tauri-apps/api/event')
        .then(({ listen }) => {
          if (disposed) return undefined;
          return listen<{ enabled?: boolean }>(TAURI_GLASS_EFFECT_EVENT, (event) => {
            if (disposed || typeof event.payload?.enabled !== 'boolean') return;
            localStorage.setItem(GLASS_EFFECT_STORAGE_KEY, String(event.payload.enabled));
            setGlassEffect(event.payload.enabled);
          });
        })
        .then((dispose) => {
          if (!dispose) return;
          if (disposed) dispose();
          else unlistenGlass = dispose;
        })
        .catch(() => {});
    }
    return () => {
      disposed = true;
      unlistenGlass?.();
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('lanmind-theme-change', handleCustom);
      window.removeEventListener(GLASS_EFFECT_CHANGE_EVENT, syncGlassEffect);
    };
  }, []);

  useEffect(() => {
    applyTheme(resolvedThemeId);
  }, [resolvedThemeId]);

  useEffect(() => {
    applyGlassEffect(glassEffectEnabled);
  }, [glassEffectEnabled]);

  return (
    <LocaleProvider>
      <ThemeContext.Provider value={{
        currentTheme,
        themePreference,
        setThemeId,
        allThemes: THEME_PRESETS,
        glassEffectEnabled,
        setGlassEffectEnabled,
      }}>
        {children}
      </ThemeContext.Provider>
    </LocaleProvider>
  );
};

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};

/**
 * Safe dark-mode hook that works both inside ThemeProvider and in isolated
 * fixtures/windows where `html[data-theme]` may be toggled directly.
 */
export const useIsDarkTheme = (): boolean => {
  const context = useContext(ThemeContext);
  const [domDark, setDomDark] = useState<boolean>(() => {
    if (typeof document === 'undefined') return true;
    return document.documentElement.getAttribute('data-theme') !== 'light';
  });

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const sync = () => {
      setDomDark(document.documentElement.getAttribute('data-theme') !== 'light');
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  if (context) {
    return context.currentTheme.id === 'dark';
  }
  return domDark;
};
