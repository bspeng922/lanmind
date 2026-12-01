/**
 * SessionGate — Bootstraps local identity for Tauri desktop or browser fallback mode.
 *
 * CALLING SPEC:
 *   <SessionGate onReady={(ready: boolean) => void}>
 *     {(initialUser) => <MainApp initialUser={initialUser} />}
 *   </SessionGate>
 */

import React, { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { AlertCircle, LoaderCircle, RefreshCw } from 'lucide-react';
import { tr, useLocale } from '../i18n';
import { localizeMessage } from '../i18n/messages';
import { initializeFeatures } from '../modules/state';
import { ApiService } from '../services/api';
import type { User } from '../types';

const BROWSER_FALLBACK_USER: User = {
  id: 'local-user@desktop',
  username: 'local-user',
  deviceId: 'desktop',
  get nickname() { return tr('common:app.localUser'); },
  role: 'admin',
  ip: '127.0.0.1',
  isOnline: true,
  lastActive: new Date().toISOString(),
};

export interface SessionGateProps {
  onReady: (ready: boolean) => void;
  children: (initialUser: User) => React.ReactNode;
}

export const SessionGate: React.FC<SessionGateProps> = ({ onReady, children }) => {
  useLocale();
  const desktop = isTauri();
  const [desktopUser, setDesktopUser] = useState<User | null>(null);
  const [bootstrapError, setBootstrapError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    onReady(!desktop || Boolean(desktopUser) || Boolean(bootstrapError));
  }, [desktop, desktopUser, bootstrapError, onReady]);

  useEffect(() => {
    if (!desktop) {
      void initializeFeatures();
      return;
    }
    let cancelled = false;
    setBootstrapError('');

    const loadBootstrap = async () => {
      let lastError: unknown;
      for (const retryDelay of [0, 200, 500, 1000, 2000]) {
        if (retryDelay > 0) await new Promise((resolve) => window.setTimeout(resolve, retryDelay));
        if (cancelled) return;
        try {
          await initializeFeatures();
          const bootstrap = await ApiService.getBootstrap();
          if (!bootstrap) throw new Error(tr('common:app.theDesktopSessionReturnedNoLocalIdentity'));
          if (!cancelled) setDesktopUser(bootstrap.currentUser);
          return;
        } catch (error) {
          lastError = error;
        }
      }

      if (!cancelled) {
        setBootstrapError(
          lastError instanceof Error
            ? lastError.message
            : typeof lastError === 'string'
              ? lastError
              : tr('common:app.couldNotReadTheLocalIdentity'),
        );
      }
    };

    void loadBootstrap();
    return () => {
      cancelled = true;
    };
  }, [attempt, desktop]);

  if (!desktop) return <>{children(BROWSER_FALLBACK_USER)}</>;
  if (desktopUser) return <>{children(desktopUser)}</>;

  return (
    <div
      className="flex h-screen w-screen items-center justify-center bg-canvas p-6 text-main"
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="flex max-w-sm flex-col items-center text-center">
        {bootstrapError ? (
          <AlertCircle className="h-8 w-8 text-danger" aria-hidden="true" />
        ) : (
          <LoaderCircle className="h-8 w-8 motion-safe:animate-spin text-info" aria-hidden="true" />
        )}
        <h1 className="mt-3 text-sm font-bold text-main">
          {bootstrapError ? tr('common:app.couldNotLoadTheLocalIdentity') : tr('common:app.loadingLocalIdentity')}
        </h1>
        {bootstrapError && (
          <>
            <p className="mt-2 text-xs leading-5 text-sub">{localizeMessage(bootstrapError)}</p>
            <button
              type="button"
              className="ui-cancel-button mt-4 flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold"
              onClick={() => setAttempt((current) => current + 1)}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {tr('common:app.retry')}
            </button>
          </>
        )}
      </div>
    </div>
  );
};
