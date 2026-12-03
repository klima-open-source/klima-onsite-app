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

const BASE = 'https://onsite.test';

function refusal(
  code: ConstructorParameters<typeof AppError>[0],
  httpStatus: number,
  message?: string,
  payload?: Record<string, unknown>,
  path = '/api/auth/native/cedula-login',
): AppError {
  return new AppError(code, message, {
    context: { method: 'POST', url: `${BASE}${path}`, httpStatus, payload },
  });
}
const device = (
  code: ConstructorParameters<typeof AppError>[0],
  status: number,
  payload?: Record<string, unknown>,
) => refusal(code, status, undefined, payload, '/api/auth/native/device');

describe('why entering with a cédula did not work', () => {
  it('a wrong cédula, PIN or key is one answer, a 403: «credentials», never which part', () => {
    for (const reason of ['invalid_credentials', undefined]) {
      expect(
        entryProblemOf(
          refusal(
            'FORBIDDEN',
            403,
            'Credenciales incorrectas.',
            reason ? { reason } : undefined,
          ),
        ).failure,
      ).toBe(EntryFailure.CREDENTIALS);
    }
    expect(
      entryProblemOf(refusal('BAD_REQUEST', 400, 'La cédula no es válida.'))
        .failure,
    ).toBe(EntryFailure.CREDENTIALS);
  });

  it('a 401 is «no valid session», never a wrong credential', () => {
    expect(entryProblemOf(refusal('UNAUTHORIZED', 401)).failure).toBe(
      EntryFailure.OTHER,
    );
  });

  it('a credential closed after ten failures (403 reset_required) is its own state, with no wait to count', () => {
    expect(
      entryProblemOf(
        refusal('FORBIDDEN', 403, 'Acceso bloqueado.', {
          reason: 'reset_required',
        }),
      ),
    ).toEqual({
      failure: EntryFailure.RESET_REQUIRED,
      retryAfterSeconds: null,
      requiredConsent: null,
    });
  });

  it('a 429 of an entry is THIS PHONE locked, with the wait the server named', () => {
    expect(
      entryProblemOf(
        refusal('CONFLICT', 429, undefined, { retryAfterSeconds: 3600 }),
      ),
    ).toEqual({
      failure: EntryFailure.LOCKED,
      retryAfterSeconds: 3600,
      requiredConsent: null,
    });
  });

  it('a 429 with no usable wait still waits the first lockout, never zero', () => {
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

  it('the phone’s account that cannot be made says why by its own call: a limit is a wait, a refusal is «not available»', () => {
    expect(
      entryProblemOf(device('CONFLICT', 429, { retryAfterSeconds: 60 })),
    ).toEqual({
      failure: EntryFailure.DEVICE_BUSY,
      retryAfterSeconds: 60,
      requiredConsent: null,
    });
    expect(entryProblemOf(device('SERVER_ERROR', 503)).failure).toBe(
      EntryFailure.DEVICE_UNAVAILABLE,
    );
    expect(entryProblemOf(device('BAD_REQUEST', 400)).failure).toBe(
      EntryFailure.DEVICE_UNAVAILABLE,
    );
  });

  it('a feature that is off (404, 503) is «not yet»', () => {
    expect(entryProblemOf(refusal('NOT_FOUND', 404)).failure).toBe(
      EntryFailure.UNAVAILABLE,
    );
    expect(
      entryProblemOf(
        refusal('SERVER_ERROR', 503, 'Todavía no está disponible.'),
      ).failure,
    ).toBe(EntryFailure.UNAVAILABLE);
  });

  it('no signal is «offline»; a server that could not reach its own is «the service is not answering», not the phone’s signal', () => {
    expect(entryProblemOf(new AppError('NETWORK')).failure).toBe(
      EntryFailure.OFFLINE,
    );
    expect(entryProblemOf(refusal('NETWORK', 503)).failure).toBe(
      EntryFailure.SERVER_DOWN,
    );
    expect(entryProblemOf(device('NETWORK', 503)).failure).toBe(
      EntryFailure.SERVER_DOWN,
    );
  });

  it('a PIN too easy to guess is its own refusal, by the server’s sentence', () => {
    expect(
      entryProblemOf(
        refusal('BAD_REQUEST', 400, 'Elige un PIN menos fácil de adivinar.'),
      ).failure,
    ).toBe(EntryFailure.WEAK_PIN);
  });

  it('a typed 409 carries the version of the authorization the server now asks for', () => {
    expect(
      entryProblemOf(
        refusal('CONFLICT', 409, undefined, { requiredConsent: '2026-12-10' }),
      ),
    ).toEqual({
      failure: EntryFailure.CONSENT_REQUIRED,
      retryAfterSeconds: null,
      requiredConsent: '2026-12-10',
    });
    expect(entryProblemOf(refusal('CONFLICT', 409)).failure).toBe(
      EntryFailure.OTHER,
    );
  });

  it('a server that answered with a 5xx is «the service does not respond»', () => {
    for (const status of [500, 502, 504]) {
      expect(entryProblemOf(refusal('SERVER_ERROR', status)).failure).toBe(
        EntryFailure.SERVER_DOWN,
      );
    }
  });

  it('anything else is «other», including what is not an AppError', () => {
    expect(entryProblemOf(refusal('BAD_REQUEST', 418)).failure).toBe(
      EntryFailure.OTHER,
    );
    expect(entryProblemOf(new Error('boom')).failure).toBe(EntryFailure.OTHER);
  });

  it('with an interface, a call that never answered is «unreachable» (signal or service: it does not say); without, no signal', () => {
    expect(entryProblemOf(new AppError('NETWORK'), true).failure).toBe(
      EntryFailure.UNREACHABLE,
    );
    expect(entryProblemOf(new AppError('NETWORK'), false).failure).toBe(
      EntryFailure.OFFLINE,
    );
    expect(entryProblemOf(new AppError('NETWORK')).failure).toBe(
      EntryFailure.OFFLINE,
    );
    // The same of the phone's own account call.
    expect(entryProblemOf(device('NETWORK', 0), true).failure).toBe(
      EntryFailure.UNREACHABLE,
    );
  });
});
