import { Fingerprint, Lock } from 'lucide-react';
import { API, passkeyListResponseSchema } from '@webfront/shared';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useAuth } from '@/auth';
import { passkeysSupported } from '@/auth/deps';
import { StepUpError, stepUpWithPassword, stepUpWithPasskey } from '@/auth/stepUp';
import { apiFetch } from '@/lib/api';
import { Button, Field, Input, Spinner, useOnline } from '@/ui';
import { useFinanceLock } from './useFinanceLock';

/**
 * The Finance screen lock. Renders `children` only while Finance is unlocked; otherwise an
 * unlock screen in the page area: "Unlock with passkey" (Face ID / Touch ID / Windows Hello via
 * /api/auth/step-up) and, unless `financeSettings.requirePasskey` is on, the account password
 * (checked by the server, or by this device's local verifier when offline).
 *
 * This hides Finance on screen; it is not encryption. The unlocked state is memory only.
 */
export function FinanceGate({ children }: { children: ReactNode }) {
  const lock = useFinanceLock();
  if (lock.unlocked) return <>{children}</>;
  return <UnlockScreen requirePasskey={lock.requirePasskey} unlock={lock.unlock} />;
}

function message(err: unknown, method: 'passkey' | 'password', passwordShown: boolean): string {
  const orPassword = passwordShown ? ' Try again, or use your password.' : ' Try again.';
  if (!(err instanceof StepUpError)) return 'Something went wrong. Try again.';
  switch (err.code) {
    case 'cancelled':
      return `The passkey check was cancelled.${orPassword}`;
    case 'no_passkeys':
      return 'This account has no passkeys. Add one in Settings > Account, or use your password.';
    case 'unsupported':
      return 'Passkeys are not available in this browser.';
    case 'wrong_password':
      return 'Wrong password.';
    case 'offline':
      return method === 'passkey'
        ? 'Unlocking with a passkey needs a connection to the server.'
        : 'Checking the password needs a connection to the server: this device has no saved check for offline use.';
    case 'rate_limited':
      return err.retryAfterSeconds
        ? `Too many attempts. Wait ${err.retryAfterSeconds} s, then try again.`
        : 'Too many attempts. Wait a minute, then try again.';
    case 'signed_out':
      return 'You are signed out. Sign in again to unlock.';
    default:
      return method === 'passkey' ? `The passkey was not accepted.${orPassword}` : err.message;
  }
}

function UnlockScreen({
  requirePasskey,
  unlock,
}: {
  requirePasskey: boolean;
  unlock: (now?: number) => void;
}) {
  const auth = useAuth();
  const online = useOnline();
  const offline = !online || !auth.serverReachable || auth.status === 'offline';
  const canPasskey = passkeysSupported();
  const [noPasskeys, setNoPasskeys] = useState(false);
  // "Require passkey" is on: ask up front whether the account still has a passkey, so an owner
  // who removed theirs is offered the password right away instead of a button that cannot work.
  useEffect(() => {
    if (!requirePasskey || offline) return;
    let live = true;
    apiFetch(API.auth.passkeys, { schema: passkeyListResponseSchema }).then(
      (r) => live && setNoPasskeys(r.passkeys.length === 0),
      // Could not ask: offer the password too rather than a passkey button that may not work.
      () => live && setNoPasskeys(true),
    );
    return () => {
      live = false;
    };
  }, [requirePasskey, offline]);
  // Never leave the owner without a way in: no passkeys, none usable here, or offline (a passkey
  // needs the server) => password.
  const showPassword = !requirePasskey || noPasskeys || !canPasskey || offline;
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'passkey' | 'password' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const withPasskey = async () => {
    setBusy('passkey');
    setError(null);
    try {
      await stepUpWithPasskey();
      unlock();
    } catch (err) {
      if (err instanceof StepUpError && err.code === 'no_passkeys') setNoPasskeys(true);
      setError(message(err, 'passkey', showPassword));
    } finally {
      setBusy(null);
    }
  };

  const withPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!password) return;
    setBusy('password');
    setError(null);
    try {
      await stepUpWithPassword(password, { offline });
      setPassword('');
      unlock();
    } catch (err) {
      setError(message(err, 'password', true));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section
      aria-labelledby="finance-lock-title"
      className="flex justify-center px-3 py-8 max-sm:py-6"
    >
      <div className="w-full max-w-[320px] rounded-lg border border-line bg-surface p-3.5 shadow-sm">
        <div className="mb-3 flex items-start gap-2.5">
          <span
            aria-hidden
            className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-2 text-fg-2"
          >
            <Lock className="size-4" />
          </span>
          <div>
            <h1 id="finance-lock-title" className="text-sm font-semibold text-fg">
              Finance is locked
            </h1>
            <p className="text-xs text-fg-3">
              {canPasskey
                ? 'Unlock with Face ID, Touch ID or Windows Hello.'
                : 'Unlock with your password.'}
            </p>
          </div>
        </div>

        {error && (
          <p
            role="alert"
            className="mb-2.5 rounded-md border border-bad/40 bg-bad-soft px-2 py-1.5 text-xs text-bad-text"
          >
            {error}
          </p>
        )}

        {canPasskey && (
          <Button
            variant="primary"
            className="w-full max-sm:h-[44px]"
            disabled={busy !== null || offline}
            onClick={() => void withPasskey()}
          >
            {busy === 'passkey' ? (
              <Spinner label="Checking passkey" />
            ) : (
              <Fingerprint aria-hidden className="size-4" />
            )}
            Unlock with passkey
          </Button>
        )}
        {canPasskey && offline && (
          <p className="mt-1 text-xs text-fg-3">Passkey unlock needs a connection.</p>
        )}

        {showPassword && (
          <>
            {canPasskey && (
              <div aria-hidden className="my-3 flex items-center gap-2 text-xs text-fg-3">
                <span className="h-px flex-1 bg-line" />
                or
                <span className="h-px flex-1 bg-line" />
              </div>
            )}
            <form
              onSubmit={(e) => void withPassword(e)}
              aria-label="Unlock with password"
              className="flex flex-col gap-2"
              noValidate
            >
              <Field label="Password">
                {(p) => (
                  <Input
                    {...p}
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="max-sm:h-[44px]"
                  />
                )}
              </Field>
              <Button
                type="submit"
                variant={canPasskey ? 'secondary' : 'primary'}
                className="w-full max-sm:h-[44px]"
                disabled={busy !== null || !password}
              >
                {busy === 'password' && <Spinner label="Checking password" />}
                Unlock
              </Button>
            </form>
          </>
        )}
        {!showPassword && (
          <p className="mt-2 text-xs text-fg-3">
            Password unlock is off in Settings &gt; Finance lock.
          </p>
        )}
      </div>
    </section>
  );
}
