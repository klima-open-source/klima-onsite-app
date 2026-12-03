/**
 * @jest-environment node
 */
import { AppError } from '~/core/errors';
import {
  DEFAULT_LOCK_SECONDS,
  EntryFailure,
  entryProblemOf,
  minutesOf,
} from '../../../src/onsite/auth/entry-failure';

function refusal(
  code: ConstructorParameters<typeof AppError>[0],
  httpStatus: number,
  message?: string,
  payload?: Record<string, unknown>,
): AppError {
  return new AppError(code, message, {
    context: {
      method: 'POST',
      url: '/api/auth/native/cedula-login',
      httpStatus,
      payload,
    },
  });
}

describe('why entering with a cédula did not work', () => {
  it('a wrong cédula, PIN or key is the same answer: «credentials», never which part', () => {
    for (const status of [400, 401, 403]) {
      expect(
        entryProblemOf(
          refusal('UNAUTHORIZED', status, 'Credenciales incorrectas.'),
        ).failure,
      ).toBe(EntryFailure.CREDENTIALS);
    }
  });

  it('a 429 is the lockout and carries the wait the server named', () => {
    expect(
      entryProblemOf(
        refusal('CONFLICT', 429, undefined, { retryAfterSeconds: 3600 }),
      ),
    ).toEqual({ failure: EntryFailure.LOCKED, retryAfterSeconds: 3600 });
  });

  it('a lockout with no usable wait still waits the first lockout, never zero', () => {
    for (const payload of [
      undefined,
      {},
      { retryAfterSeconds: 0 },
      { retryAfterSeconds: 'pronto' },
    ]) {
      expect(
        entryProblemOf(refusal('CONFLICT', 429, undefined, payload))
          .retryAfterSeconds,
      ).toBe(DEFAULT_LOCK_SECONDS);
    }
  });

  it('minutes are whole and at least one', () => {
    expect(minutesOf(900)).toBe(15);
    expect(minutesOf(61)).toBe(2);
    expect(minutesOf(1)).toBe(1);
  });

  it('a feature that is off or a server that cannot (404, 503) is «not yet»', () => {
    expect(entryProblemOf(refusal('NOT_FOUND', 404)).failure).toBe(
      EntryFailure.UNAVAILABLE,
    );
    expect(
      entryProblemOf(
        refusal('SERVER_ERROR', 503, 'Todavía no está disponible.'),
      ).failure,
    ).toBe(EntryFailure.UNAVAILABLE);
  });

  it('no signal, and a server that could not reach its own, are «offline»', () => {
    expect(entryProblemOf(new AppError('NETWORK')).failure).toBe(
      EntryFailure.OFFLINE,
    );
    expect(entryProblemOf(refusal('NETWORK', 503)).failure).toBe(
      EntryFailure.OFFLINE,
    );
  });

  it('a PIN too easy to guess is its own refusal, by the server’s sentence', () => {
    expect(
      entryProblemOf(
        refusal('BAD_REQUEST', 400, 'Elige un PIN menos fácil de adivinar.'),
      ).failure,
    ).toBe(EntryFailure.WEAK_PIN);
  });

  it('a typed 409 with the version of the authorization asks to accept it again', () => {
    expect(
      entryProblemOf(
        refusal('CONFLICT', 409, undefined, { requiredConsent: '2026-12-10' }),
      ).failure,
    ).toBe(EntryFailure.CONSENT_REQUIRED);
    expect(entryProblemOf(refusal('CONFLICT', 409)).failure).toBe(
      EntryFailure.OTHER,
    );
  });

  it('anything else is «other», including what is not an AppError', () => {
    expect(entryProblemOf(refusal('SERVER_ERROR', 500)).failure).toBe(
      EntryFailure.OTHER,
    );
    expect(entryProblemOf(new Error('boom')).failure).toBe(EntryFailure.OTHER);
  });
});
