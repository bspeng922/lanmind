import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { AppRail } from '../../src/app/AppRail';
import { AppShell } from '../../src/app/AppShell';
import { AppLockGate } from '../../src/components/AppLockGate';
import { Header } from '../../src/components/Header';
import { ThemeProvider } from '../../src/context/ThemeContext';
import { setLocalePreference } from '../../src/i18n';
import '../../src/index.css';

const params = new URLSearchParams(location.search);
const desktop = params.get('desktop') !== 'false';
const controls = { commands: [] as string[], maximized: false };
const noop = () => {};

localStorage.setItem('lanmind-theme', params.get('theme') || 'light');
void setLocalePreference('en-US');
Object.assign(window, { isTauri: desktop, __titleBarFixture: controls });
mockWindows('main');
mockIPC((command) => {
  controls.commands.push(command);
  switch (command) {
    case 'get_app_lock_status':
      return { revision: 0, enabled: true, idleMinutes: 5, passwordConfigured: true, locked: params.has('locked') };
    case 'unlock_app':
      return { revision: 1, enabled: true, idleMinutes: 5, passwordConfigured: true, locked: false };
    case 'plugin:window|is_maximized': return controls.maximized;
    case 'plugin:window|toggle_maximize':
      controls.maximized = !controls.maximized;
      return;
    case 'plugin_api': return { installed: [], sharing: false, jobs: [] };
    case 'get_workspaces': return [];
    case 'is_desktop_calendar_visible': return false;
    default: return null;
  }
}, { shouldMockEvents: true });

function WindowTitleBarFixture() {
  const [action, setAction] = useState('');
  return (
    <ThemeProvider>
      <AppLockGate>
        <div className="flex h-screen">
          <AppShell
            rail={<AppRail activeSection="work" onWork={noop} onWiki={noop} onAI={noop} onChat={noop} onTransfer={noop} onSettings={noop} />}
            sidebar={<aside className="app-sidebar">Navigation</aside>}
            topbar={<Header
              onOpenQuickAdd={() => setAction('quick-add')}
              onOpenCommandPalette={() => setAction('search')}
              onOpenLLMConfig={noop}
              onOpenRiskScanner={noop}
              onOpenSyncMonitor={noop}
              onOpenProfileModal={noop}
              onOpenThemeModal={noop}
              onNavigateBack={() => setAction('back')}
              onNavigateForward={() => setAction('forward')}
              canNavigateBack
              canNavigateForward
              onOpenWorkspaceSettings={() => setAction('workspace-settings')}
              riskCount={0}
              syncVersion={0}
            />}
          >
            <output>{action}</output>
          </AppShell>
        </div>
      </AppLockGate>
    </ThemeProvider>
  );
}

createRoot(document.getElementById('root')!).render(<WindowTitleBarFixture />);
