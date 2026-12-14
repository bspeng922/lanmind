import { tr, useLocale } from "../i18n";
import React from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { Upload, ScanLine, Minus, Square, X } from 'lucide-react';
import { handleGlassTabKeyDown, UiGlassLens } from '../components/ui/UiGlassLens';

export interface OpticalTitleBarProps {
  tab: 'send' | 'receive';
  onTabChange: (tab: 'send' | 'receive') => void;
  receiverOnly?: boolean;
  tabId: string;
}

export const OpticalTitleBar: React.FC<OpticalTitleBarProps> = ({
  tab,
  onTabChange,
  receiverOnly = false,
  tabId,
}) => {
  useLocale();

  if (receiverOnly) return null;

  const isStandaloneDesktopWindow =
    isTauri() && typeof window !== 'undefined' && window.location.pathname.includes('optical');

  const runWindowAction = async (action: 'minimize' | 'maximize' | 'close') => {
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      const win = getCurrentWindow();
      if (action === 'minimize') await win.minimize();
      else if (action === 'maximize') await win.toggleMaximize();
      else await win.close();
    } catch {
      // Ignore outside Tauri window context
    }
  };

  return (
    <header
      data-tauri-drag-region
      className="optical-titlebar relative min-h-12 shrink-0 bg-surface border-b border-edge text-main px-4 py-1.5 flex items-center justify-center z-30 select-none"
    >
      <div data-no-drag data-glass-host role="tablist" aria-label={tr("native:titles.optical")} onKeyDown={handleGlassTabKeyDown} className="optical-mode-switch glass-tabs flex items-center bg-muted/70 p-1 rounded-full border border-subtle shadow-soft">
        <UiGlassLens value={tab} />
        <button
          type="button"
          role="tab"
          id={`${tabId}-send-tab`}
          aria-controls={`${tabId}-send-panel`}
          aria-selected={tab === 'send'}
          tabIndex={tab === 'send' ? 0 : -1}
          onClick={() => onTabChange('send')}
          className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs transition-all ${
            tab === 'send'
              ? 'bg-card text-main font-semibold shadow-soft'
              : 'text-sub font-medium hover:text-main'
          }`}
        >
          {tab === 'send' && <span className="glass-tab-highlight" data-glass-highlight aria-hidden="true" />}
          <span className="glass-tab-label flex items-center gap-1.5">
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            {tr("optical:opticalTitleBar.sendFiles")}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          id={`${tabId}-receive-tab`}
          aria-controls={`${tabId}-receive-panel`}
          aria-selected={tab === 'receive'}
          tabIndex={tab === 'receive' ? 0 : -1}
          onClick={() => onTabChange('receive')}
          className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs transition-all ${
            tab === 'receive'
              ? 'bg-card text-main font-semibold shadow-soft'
              : 'text-sub font-medium hover:text-main'
          }`}
        >
          {tab === 'receive' && <span className="glass-tab-highlight" data-glass-highlight aria-hidden="true" />}
          <span className="glass-tab-label flex items-center gap-1.5">
            <ScanLine className="h-3.5 w-3.5" aria-hidden="true" />
            {tr("optical:opticalTitleBar.receive")}
          </span>
        </button>
      </div>

      {isStandaloneDesktopWindow && (
        <div data-no-drag className="absolute right-0 top-0 bottom-0 flex items-stretch border-l border-edge/80">
          <button
            type="button"
            onClick={() => void runWindowAction('minimize')}
            className="window-control-button flex h-full w-10 items-center justify-center"
            title={tr("common:header.minimize")}
            aria-label={tr("common:header.minimizeWindow")}
          >
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void runWindowAction('maximize')}
            className="window-control-button flex h-full w-10 items-center justify-center"
            title={tr("common:header.maximize")}
            aria-label={tr("common:header.maximizeWindow")}
          >
            <Square className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void runWindowAction('close')}
            className="window-control-button window-control-button-close flex h-full w-10 items-center justify-center"
            title={tr("common:header.close")}
            aria-label={tr("common:header.closeWindow")}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </header>
  );
};
