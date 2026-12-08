import {
  STEP_UP_API,
  STEP_UP_ERRORS,
  stepUpOptionsResponseSchema,
  stepUpResponseSchema,
  type StepUpResponse,
} from '@webfront/shared';
import { startAuthentication } from '@simplewebauthn/browser';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import {
  ApiRequestError,
  apiFetch,
  isUnreachable,
  NetworkError,
  notifyUnauthorized,
} from '../lib/api';
import { passkeysSupported } from './deps';
import { localVerifier, type LocalVerifier } from './localVerifier';

/**
 * Step-up client: re-check the signed-in owner (Finance screen lock) with a passkey or the
 * account password. Creates no session. Errors are `StepUpError`s with a small set of codes
 * the UI turns into plain messages.
 */

export type StepUpErrorCode =
  /** The passkey prompt was cancelled, dismissed or timed out. */
  | 'cancelled'
  /** The account has no passkeys. */
  | 'no_passkeys'
  /** This browser cannot use passkeys (or not on this connection). */
  | 'unsupported'
  | 'wrong_password'
  /** The server is unreachable and no local check is possible. */
  | 'offline'
  | 'rate_limited'
  /** The session ended; the app will show the sign-in screen. */
  | 'signed_out'
  | 'failed';

export class StepUpError extends Error {
  constructor(
    readonly code: StepUpErrorCode,
    message: string,
    readonly retryAfterSeconds?: number,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'StepUpError';
  }
}

function fromApiError(err: unknown, fallback: string): StepUpError {
  if (err instanceof StepUpError) return err;
  if (err instanceof NetworkError || isUnreachable(err)) {
    return new StepUpError('offline', 'The server is unreachable.', undefined, { cause: err });
  }
  if (err instanceof ApiRequestError) {
    if (err.status === 429 || err.code === 'rate_limited') {
      const s = (err.details as { retryAfterSeconds?: unknown } | undefined)?.retryAfterSeconds;
      return new StepUpError(
        'rate_limited',
        'Too many attempts.',
        typeof s === 'number' ? s : undefined,
        { cause: err },
      );
    }
    if (err.code === STEP_UP_ERRORS.noPasskeys) {
      return new StepUpError('no_passkeys', 'This account has no passkeys.', undefined, {
        cause: err,
      });
    }
    if (err.code === STEP_UP_ERRORS.wrongPassword) {
      return new StepUpError('wrong_password', 'Wrong password.', undefined, { cause: err });
    }
    if (err.status === 401) {
      // The session ended (revoked or expired): let the app move to the sign-in screen.
      notifyUnauthorized('/api/auth/step-up');
      return new StepUpError('signed_out', 'You are signed out.', undefined, { cause: err });
    }
  }
  return new StepUpError('failed', fallback, undefined, { cause: err });
}

/** Unlock check with a passkey (Face ID / Touch ID / Windows Hello). Needs the server. */
export async function stepUpWithPasskey(): Promise<StepUpResponse> {
  if (!passkeysSupported()) {
    throw new StepUpError('unsupported', 'Passkeys are not available in this browser.');
  }
  let options;
  try {
    ({ options } = await apiFetch(STEP_UP_API.options, {
      method: 'POST',
      body: {},
      schema: stepUpOptionsResponseSchema,
    }));
  } catch (err) {
    throw fromApiError(err, 'Could not start the passkey check.');
  }
  let response;
  try {
    response = await startAuthentication({
      optionsJSON: options as unknown as PublicKeyCredentialRequestOptionsJSON,
    });
  } catch (err) {
    const name = (err as Error)?.name;
    if (name === 'NotAllowedError' || name === 'AbortError') {
      throw new StepUpError(
        'cancelled',
        'The passkey check was cancelled or timed out.',
        undefined,
        {
          cause: err,
        },
      );
    }
    throw new StepUpError('failed', 'The passkey check failed on this device.', undefined, {
      cause: err,
    });
  }
  try {
    return await apiFetch(STEP_UP_API.verify, {
      method: 'POST',
      body: { response },
      schema: stepUpResponseSchema,
    });
  } catch (err) {
    throw fromApiError(err, 'The passkey was not accepted.');
  }
}

export interface PasswordCheckResult {
  /** 'server' when the server checked it, 'local' when this device's offline verifier did. */
  via: 'server' | 'local';
}

/**
 * Unlock check with the account password. Online the server checks it (`/step-up/password`,
 * rate-limited); when the server is unreachable (or `offline` is set), this device's local
 * verifier does, if one is stored.
 */
export async function stepUpWithPassword(
  password: string,
  opts: { offline?: boolean; verifier?: Pick<LocalVerifier, 'check'> } = {},
): Promise<PasswordCheckResult> {
  const verifier = opts.verifier ?? localVerifier;
  const checkLocally = async (cause?: unknown): Promise<PasswordCheckResult> => {
    const ok = await verifier.check(password);
    if (ok === null) {
      throw new StepUpError(
        'offline',
        'Checking the password needs a connection to the server.',
        undefined,
        { cause },
      );
    }
    if (!ok) throw new StepUpError('wrong_password', 'Wrong password.');
    return { via: 'local' };
  };
  if (opts.offline) return checkLocally();
  try {
    await apiFetch(STEP_UP_API.password, {
      method: 'POST',
      body: { password },
      schema: stepUpResponseSchema,
    });
    return { via: 'server' };
  } catch (err) {
    const e = fromApiError(err, 'Could not check the password.');
    if (e.code === 'offline') return checkLocally(err);
    throw e;
  }
}
