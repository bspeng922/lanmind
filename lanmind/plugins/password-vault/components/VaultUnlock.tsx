import { UiGlassButton } from '../../../src/components/ui/UiGlassButton';
/**
 * VaultUnlock — Master password unlock / initial vault creation view.
 *
 * CALLING SPEC:
 *   <VaultUnlock
 *     client={VaultClient}
 *     configured={boolean}
 *     hasHint={boolean}
 *     hint={string | null}
 *     hasRecoveryKey={boolean}
 *     resetNotice={string}
 *     onClearResetNotice={() => void}
 *     onRecoveryKeyIssued={(key) => void}
 *     onVaultReset={() => void}
 *   />
 */

import React, { useEffect, useState } from 'react';
import { LockKeyhole } from 'lucide-react';
import { tr } from '../../../src/i18n';
import { vaultError, type VaultClient } from '../client';
import { ForgotPasswordModal } from './ForgotPasswordModal';
import { ErrorLine } from './Panels';
import { Field, inputClass, primaryClass } from './ui';

interface VaultUnlockProps {
  client: VaultClient;
  configured: boolean;
  hasHint: boolean;
  hint: string | null;
  hasRecoveryKey: boolean;
  resetNotice: string;
  onClearResetNotice: () => void;
  onRecoveryKeyIssued: (recoveryKey: string) => void;
  onVaultReset: () => void;
}

export const VaultUnlock: React.FC<VaultUnlockProps> = ({
  client,
  configured,
  hasHint,
  hint,
  hasRecoveryKey,
  resetNotice,
  onClearResetNotice,
  onRecoveryKeyIssued,
  onVaultReset,
}) => {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [hintInput, setHintInput] = useState('');
  const [showHint, setShowHint] = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setPassword('');
    setConfirm('');
    setHintInput('');
    setShowHint(false);
    setError('');
  }, [configured]);

  return (
    <div className="vault-unlock-view flex h-full w-full items-center justify-center overflow-auto bg-canvas p-6">
      <form
        className="vault-unlock-card w-full max-w-md space-y-5 rounded-2xl border border-edge bg-surface p-7 shadow-popover"
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault();
          setError('');
          onClearResetNotice();
          if (!configured && password !== confirm) {
            setError(tr('vault:mismatch'));
            return;
          }
          setBusy(true);
          void client
            .call(
              configured ? 'unlock' : 'create',
              configured
                ? { password }
                : { password, ...(hintInput.trim() ? { hint: hintInput.trim() } : {}) },
            )
            .then((result) => {
              if (!configured && typeof result?.recoveryKey === 'string' && result.recoveryKey) {
                onRecoveryKeyIssued(result.recoveryKey);
              }
            })
            .catch((e) => {
              setError(vaultError(e));
              setPassword('');
              setConfirm('');
            })
            .finally(() => setBusy(false));
        }}
      >
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-accent border border-accent/20">
          <LockKeyhole className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-lg font-bold tracking-tight text-main">
            {tr(configured ? 'vault:title' : 'vault:createVault')}
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-sub">
            {tr(configured ? 'vault:unlockHelp' : 'vault:createHelp')}
          </p>
        </div>
        {resetNotice && !configured && (
          <div role="status" className="rounded-xl border border-accent/25 bg-accent/10 px-3.5 py-2.5 text-xs font-medium text-accent">
            {resetNotice}
          </div>
        )}
        <Field label={tr('vault:masterPassword')} required>
          <input
            type="password"
            required
            minLength={configured ? 1 : 12}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="off"
            className={inputClass}
          />
        </Field>
        {!configured && (
          <>
            <Field label={tr('vault:confirmPassword')} required>
              <input
                type="password"
                required
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                className={inputClass}
              />
            </Field>
            <Field label={tr('vault:passwordHint')}>
              <input
                type="text"
                maxLength={200}
                value={hintInput}
                onChange={(e) => setHintInput(e.target.value)}
                placeholder={tr('vault:passwordHintPlaceholder')}
                className={inputClass}
              />
              <span className="text-[11px] leading-relaxed text-quiet font-normal">
                {tr('vault:passwordHintHelp')}
              </span>
            </Field>
          </>
        )}
        {configured && showHint && hint && (
          <div className="rounded-xl border border-edge bg-canvas/60 px-3.5 py-2.5 text-xs text-main">
            <span className="font-semibold text-sub">{tr('vault:hintLabel')}：</span>
            <span className="break-words">{hint}</span>
          </div>
        )}
        <ErrorLine error={error} />
        <UiGlassButton type="submit" disabled={busy} className={`${primaryClass} w-full py-2.5`}>
          {tr(configured ? 'vault:unlock' : 'vault:createVault')}
        </UiGlassButton>
        {configured && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
            {hasHint && hint ? (
              <button
                type="button"
                onClick={() => setShowHint((prev) => !prev)}
                className="text-sub hover:text-main underline-offset-4 hover:underline transition-colors"
              >
                {tr(showHint ? 'vault:hideHint' : 'vault:showHint')}
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={() => setShowForgot(true)}
              className="text-sub hover:text-accent underline-offset-4 hover:underline transition-colors"
            >
              {tr('vault:forgotPassword')}
            </button>
          </div>
        )}
      </form>
      {showForgot && (
        <ForgotPasswordModal
          client={client}
          hasRecoveryKey={hasRecoveryKey}
          onRecovered={(nextKey) => {
            setShowForgot(false);
            if (nextKey) onRecoveryKeyIssued(nextKey);
          }}
          onReset={() => {
            setShowForgot(false);
            onVaultReset();
          }}
          onClose={() => setShowForgot(false)}
        />
      )}
    </div>
  );
};
