/**
 * @jest-environment node
 */
import React from 'react';
import { act } from 'react-test-renderer';
import { AppError } from '~/core/errors';
import { CedulaEntryKind } from '../../../src/onsite/auth/auth-service';
import { EntryFailure } from '../../../src/onsite/auth/entry-failure';
import { EntryMode, EntryStage } from '../../../src/onsite/account/entry-form';
import type { LinkIdentity } from '../../../src/onsite/account/link-identity';
import { useCedulaEntry } from '../../../src/onsite/account/use-cedula-entry';
import type {
  EntryController,
  EntryDeps,
} from '../../../src/onsite/account/use-cedula-entry';
import { flush, render } from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const IDENTITY: LinkIdentity = {
  personaId: 7,
  name: 'Juan Pérez',
  cedula: '1.098.765.432',
  markedToday: true,
};

function refusal(
  status: number,
  payload?: Record<string, unknown>,
  message?: string,
) {
  return new AppError('UNAUTHORIZED', message, {
    context: { method: 'POST', url: '/entry', httpStatus: status, payload },
  });
}

function setup(mode: EntryMode, overrides: Partial<EntryDeps> = {}) {
  let now = 1_000_000;
  const deps: EntryDeps = {
    readIdentity: jest.fn(async () => IDENTITY),
    today: () => '2026-12-04',
    consent: { version: '2026-12-03', text: 'Autorizo el uso de mis datos.' },
    enter: jest.fn(async () => undefined),
    now: () => now,
    isConnected: jest.fn(async () => null as boolean | null),
    onConnectivityRegained: jest.fn(() => () => undefined),
    ...overrides,
  };
  const onEntered = jest.fn();
  const seen: { current: EntryController | null } = { current: null };
  function Harness() {
    seen.current = useCedulaEntry(deps, mode, onEntered);
    return null;
  }
  render(<Harness />);
  return {
    deps,
    onEntered,
    ctl: () => seen.current as EntryController,
    tick: (ms: number) => {
      now += ms;
    },
  };
}

type T = ReturnType<typeof setup>;
async function typeLogin(t: T, pin = '7391') {
  await act(async () => t.ctl().setPin(pin));
}
async function typeFirst(
  t: T,
  patch: {
    key?: string;
    pin?: string;
    repeat?: string;
    consent?: boolean;
  } = {},
) {
  await act(async () => {
    t.ctl().setKey(patch.key ?? '48291637');
    t.ctl().setPin(patch.pin ?? '7391');
    t.ctl().setPinRepeat(patch.repeat ?? patch.pin ?? '7391');
    t.ctl().setConsent(patch.consent ?? true);
  });
}
async function send(t: T) {
  await act(async () => {
    await t.ctl().submit();
  });
}

describe('entering with a cédula and a PIN', () => {
  it('reads the profile when it opens and asks nothing of the server until the person presses ENTRAR', async () => {
    const t = setup(EntryMode.LOGIN);
    await flush();
    expect(t.deps.readIdentity).toHaveBeenCalledWith('2026-12-04');
    expect(t.ctl().stage).toBe(EntryStage.FORM);
    expect(t.ctl().profile).toEqual({
      personaId: 7,
      name: 'Juan Pérez',
      cedulaLast4: '5432',
      markedToday: true,
    });
    expect(t.ctl().cedulaEditable).toBe(false);
    expect(t.deps.enter).not.toHaveBeenCalled();
  });

  it('asks to mark first, or to enroll first, and enters nothing meanwhile', async () => {
    const unmarked = setup(EntryMode.LOGIN, {
      readIdentity: jest.fn(async () => ({ ...IDENTITY, markedToday: false })),
    });
    await flush();
    expect(unmarked.ctl().stage).toBe(EntryStage.NEEDS_MARK);
    const none = setup(EntryMode.LOGIN, {
      readIdentity: jest.fn(async () => null),
    });
    await flush();
    expect(none.ctl().stage).toBe(EntryStage.NO_PROFILE);
  });

  it('a login sends the cédula as digits and the PIN, bound to the profile that was read, and moves on', async () => {
    const t = setup(EntryMode.LOGIN);
    await flush();
    await typeLogin(t);
    await send(t);
    expect(t.deps.enter).toHaveBeenCalledWith({
      kind: CedulaEntryKind.LOGIN,
      cedula: '1098765432',
      pin: '7391',
      claimantPersonaId: 7,
    });
    expect(t.onEntered).toHaveBeenCalledTimes(1);
    expect(t.ctl().form.pin).toBe('');
  });

  it('the first time sends the key, the PIN chosen and the version of the authorization', async () => {
    const t = setup(EntryMode.FIRST_TIME);
    await flush();
    await typeFirst(t);
    await send(t);
    expect(t.deps.enter).toHaveBeenCalledWith({
      kind: CedulaEntryKind.ACTIVATE,
      cedula: '1098765432',
      key: '48291637',
      pin: '7391',
      consentVersion: '2026-12-03',
      claimantPersonaId: 7,
    });
    expect(t.onEntered).toHaveBeenCalled();
  });

  it('says what is missing and sends nothing: no PIN, a PIN that is too short, two that differ, no tick', async () => {
    const t = setup(EntryMode.LOGIN);
    await flush();
    await send(t);
    expect(t.ctl().problems.pin).toBeDefined();
    expect(t.deps.enter).not.toHaveBeenCalled();
    const first = setup(EntryMode.FIRST_TIME);
    await flush();
    await typeFirst(first, { pin: '12', repeat: '12' });
    await send(first);
    expect(first.ctl().problems.pin).toBeDefined();
    await typeFirst(first, { pin: '7391', repeat: '7392' });
    await send(first);
    expect(first.ctl().problems.pinRepeat).toBeDefined();
    await typeFirst(first, { consent: false });
    await send(first);
    expect(first.ctl().problems.consent).toBeDefined();
    expect(first.deps.enter).not.toHaveBeenCalled();
  });

  it('nothing is sent on an authorization that is not finished, whatever the view did', async () => {
    const t = setup(EntryMode.FIRST_TIME, {
      consent: { version: '2026-12-03', text: 'Escríbenos a {CORREO_DATOS}.' },
    });
    await flush();
    expect(t.ctl().stage).toBe(EntryStage.UNAVAILABLE);
    await typeFirst(t);
    await send(t);
    expect(t.deps.enter).not.toHaveBeenCalled();
  });

  it('a login is not held by an unfinished text: it needs none until the server asks', async () => {
    const t = setup(EntryMode.LOGIN, {
      consent: { version: '2026-12-03', text: 'Escríbenos a {CORREO_DATOS}.' },
    });
    await flush();
    expect(t.ctl().stage).toBe(EntryStage.FORM);
  });

  it('a profile whose cédula cannot be read lets the person type hers, and it is judged and normalized as the server does', async () => {
    const t = setup(EntryMode.LOGIN, {
      readIdentity: jest.fn(async () => ({ ...IDENTITY, cedula: 'sin dato' })),
    });
    await flush();
    expect(t.ctl().cedulaEditable).toBe(true);
    await typeLogin(t);
    await send(t);
    expect(t.ctl().problems.cedula).toBeDefined();
    await act(async () => t.ctl().setCedula('1.098.765.432'));
    expect(t.ctl().form.cedula).toBe('1098765432');
    await send(t);
    expect(t.deps.enter).toHaveBeenCalledWith(
      expect.objectContaining({ cedula: '1098765432' }),
    );
  });

  it('wrong credentials say one neutral thing, empty the secret fields and keep the cédula', async () => {
    const t = setup(EntryMode.FIRST_TIME, {
      enter: jest.fn(async () => {
        throw refusal(403, { reason: 'invalid_credentials' });
      }),
    });
    await flush();
    await typeFirst(t);
    await send(t);
    expect(t.ctl().notice).toEqual({
      failure: EntryFailure.CREDENTIALS,
      minutes: null,
    });
    expect(t.ctl().form).toMatchObject({ key: '', pin: '', pinRepeat: '' });
    expect(t.onEntered).not.toHaveBeenCalled();
  });

  describe('a wait on this phone', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());
    /** Time passes for the clock the hook reads and for its timers. */
    async function pass(t: T, ms: number) {
      await act(async () => {
        t.tick(ms);
        jest.advanceTimersByTime(ms);
      });
    }

    it('says the minutes, keeps the button waiting while it runs (typing does not lift it), counts down by itself, and frees it at the end', async () => {
      const enter = jest.fn(async () => {
        throw refusal(429, { retryAfterSeconds: 900 });
      });
      const t = setup(EntryMode.LOGIN, { enter });
      await flush();
      await typeLogin(t);
      await send(t);
      expect(t.ctl().waiting).toBe(true);
      expect(t.ctl().resetRequired).toBe(false);
      expect(t.ctl().notice).toEqual({
        failure: EntryFailure.LOCKED,
        minutes: 15,
      });
      // The person types again: the lock is still there.
      await typeLogin(t);
      expect(t.ctl().waiting).toBe(true);
      await pass(t, 5 * 60_000);
      expect(t.ctl().notice).toEqual({
        failure: EntryFailure.LOCKED,
        minutes: 10,
      });
      await send(t);
      expect(enter).toHaveBeenCalledTimes(1);
      await pass(t, 10 * 60_000);
      expect(t.ctl().waiting).toBe(false);
      expect(t.ctl().notice).toBeNull();
      await typeLogin(t);
      await send(t);
      expect(enter).toHaveBeenCalledTimes(2);
    });

    it('redraws at a sensible cadence: one interval of 15 s while it runs, cleared after, and not a tick a second', async () => {
      const set = jest.spyOn(global, 'setInterval');
      const clear = jest.spyOn(global, 'clearInterval');
      const enter = jest.fn(async () => {
        throw refusal(429, { retryAfterSeconds: 120 });
      });
      const t = setup(EntryMode.LOGIN, { enter });
      await flush();
      await typeLogin(t);
      await send(t);
      const mine = set.mock.calls.filter(call => call[1] === 15_000);
      expect(mine).toHaveLength(1);
      await pass(t, 2 * 60_000);
      expect(t.ctl().waiting).toBe(false);
      expect(clear).toHaveBeenCalled();
      expect(set.mock.calls.filter(call => call[1] === 15_000)).toHaveLength(1);
      set.mockRestore();
      clear.mockRestore();
    });
  });

  it('no signal and a feature that is not there yet are said once, with nothing retried by itself', async () => {
    for (const [error, failure] of [
      [new AppError('NETWORK'), EntryFailure.OFFLINE],
      [
        refusal(503, undefined, 'Todavía no está disponible.'),
        EntryFailure.UNAVAILABLE,
      ],
    ] as const) {
      const enter = jest.fn(async () => {
        throw error;
      });
      const t = setup(EntryMode.LOGIN, { enter });
      await flush();
      await typeLogin(t);
      await send(t);
      expect(t.ctl().notice?.failure).toBe(failure);
      expect(enter).toHaveBeenCalledTimes(1);
    }
  });

  it('a PIN everyone reaches for, or the ends of her own cédula, is refused before anything is asked of the server', async () => {
    const t = setup(EntryMode.FIRST_TIME);
    await flush();
    for (const easy of ['1234', '0000', '2468', '5432']) {
      await typeFirst(t, { pin: easy });
      await send(t);
      expect([easy, t.ctl().problems.pin]).toEqual([
        easy,
        'Elige un PIN menos fácil de adivinar',
      ]);
    }
    expect(t.deps.enter).not.toHaveBeenCalled();
  });

  it('a PIN the server still finds too easy is said in its words, and the person chooses another', async () => {
    const enter = jest.fn(async () => {
      throw refusal(400, undefined, 'Elige un PIN menos fácil de adivinar.');
    });
    const t = setup(EntryMode.FIRST_TIME, { enter });
    await flush();
    await typeFirst(t, { pin: '7391' });
    await send(t);
    expect(t.ctl().notice?.failure).toBe(EntryFailure.WEAK_PIN);
  });

  it('a login the server answers with a changed authorization asks to accept it, and then sends the version', async () => {
    const enter = jest
      .fn()
      .mockRejectedValueOnce(refusal(409, { requiredConsent: '2026-12-03' }))
      .mockResolvedValue(undefined);
    const t = setup(EntryMode.LOGIN, { enter });
    await flush();
    await typeLogin(t);
    await send(t);
    expect(t.ctl().notice?.failure).toBe(EntryFailure.CONSENT_REQUIRED);
    expect(t.ctl().consentNeeded).toBe(true);
    await typeLogin(t);
    await send(t);
    expect(enter).toHaveBeenCalledTimes(1);
    expect(t.ctl().problems.consent).toBeDefined();
    await act(async () => t.ctl().setConsent(true));
    await send(t);
    expect(enter).toHaveBeenLastCalledWith(
      expect.objectContaining({ consentVersion: '2026-12-03' }),
    );
  });

  it('if the profile changed since the screen drew, nothing is sent and the screen reads again', async () => {
    const read = jest
      .fn<Promise<LinkIdentity | null>, []>()
      .mockResolvedValue(IDENTITY);
    const t = setup(EntryMode.LOGIN, { readIdentity: read });
    await flush();
    await typeLogin(t);
    read.mockResolvedValue({ ...IDENTITY, personaId: 8, name: 'Otra Persona' });
    await send(t);
    expect(t.deps.enter).not.toHaveBeenCalled();
    await flush();
    expect(t.ctl().profile?.name).toBe('Otra Persona');
  });

  it('one try at a time: a second press while it is going does nothing', async () => {
    let release: () => void = () => undefined;
    const enter = jest.fn(
      () =>
        new Promise<void>(resolve => {
          release = resolve;
        }),
    );
    const t = setup(EntryMode.LOGIN, { enter });
    await flush();
    await typeLogin(t);
    let first!: Promise<void>;
    await act(async () => {
      first = t.ctl().submit();
      await Promise.resolve();
      await Promise.resolve();
    });
    await send(t);
    expect(enter).toHaveBeenCalledTimes(1);
    await act(async () => {
      release();
      await first;
    });
  });

  it('keeps no cédula and no secret: the controller holds the name, four digits and what is typed now', async () => {
    const t = setup(EntryMode.FIRST_TIME);
    await flush();
    await typeFirst(t);
    await send(t);
    const held = JSON.stringify({ ...t.ctl(), consent: undefined });
    for (const secret of ['1098765432', '1.098.765.432', '48291637', '7391']) {
      expect(held).not.toContain(secret);
    }
  });

  it('the fields take only digits, no more than they may', async () => {
    const t = setup(EntryMode.FIRST_TIME);
    await flush();
    await act(async () => {
      t.ctl().setPin('12ab34-5678 9');
      t.ctl().setKey('48 29-16x37 99');
    });
    expect(t.ctl().form.pin).toBe('12345678');
    expect(t.ctl().form.key).toBe('48291637');
  });

  it('a credential closed after ten failures says to ask for a reset, with no timer, and nothing to press', async () => {
    const enter = jest.fn(async () => {
      throw refusal(403, { reason: 'reset_required' });
    });
    const t = setup(EntryMode.LOGIN, { enter });
    await flush();
    await typeLogin(t);
    await send(t);
    expect(t.ctl().notice).toEqual({
      failure: EntryFailure.RESET_REQUIRED,
      minutes: null,
    });
    expect(t.ctl().resetRequired).toBe(true);
    expect(t.ctl().waiting).toBe(false);
    // There is nothing to press: typing keeps the notice, and a press asks nothing.
    await typeLogin(t);
    await send(t);
    expect(enter).toHaveBeenCalledTimes(1);
    expect(t.ctl().notice?.failure).toBe(EntryFailure.RESET_REQUIRED);
    // Coming back to the screen (after the restore) lifts it.
    await act(async () => t.ctl().reload());
    await flush();
    expect(t.ctl().resetRequired).toBe(false);
  });

  it('a limit on new phones’ accounts is a wait too: no storm, and the person is told it is the phones, not her', async () => {
    const enter = jest.fn(async () => {
      throw new AppError('CONFLICT', undefined, {
        context: {
          method: 'POST',
          url: 'https://x.test/api/auth/native/device',
          httpStatus: 429,
          payload: { retryAfterSeconds: 120 },
        },
      });
    });
    const t = setup(EntryMode.LOGIN, { enter });
    await flush();
    await typeLogin(t);
    await send(t);
    expect(t.ctl().notice).toEqual({
      failure: EntryFailure.DEVICE_BUSY,
      minutes: 2,
    });
    await typeLogin(t);
    await send(t);
    expect(enter).toHaveBeenCalledTimes(1);
  });

  it('the service not answering is said as that, once, and a signal is never blamed', async () => {
    const enter = jest.fn(async () => {
      throw new AppError('NETWORK', undefined, {
        context: {
          method: 'POST',
          url: 'https://x.test/api/auth/native/cedula-login',
          httpStatus: 503,
        },
      });
    });
    const t = setup(EntryMode.LOGIN, { enter });
    await flush();
    await typeLogin(t);
    await send(t);
    expect(t.ctl().notice?.failure).toBe(EntryFailure.SERVER_DOWN);
  });

  it('an authorization the server asks for that this app does not hold is «Actualiza la app»: no loop, no request after the first', async () => {
    const enter = jest.fn(async () => {
      throw refusal(409, { requiredConsent: '2027-01-15' });
    });
    const t = setup(EntryMode.LOGIN, { enter });
    await flush();
    await typeLogin(t);
    await send(t);
    expect(t.ctl().notice?.failure).toBe(EntryFailure.UPDATE_REQUIRED);
    expect(t.ctl().consentNeeded).toBe(false);
    for (let i = 0; i < 5; i += 1) {
      await typeLogin(t);
      await send(t);
    }
    expect(enter).toHaveBeenCalledTimes(1);
    expect(t.ctl().notice?.failure).toBe(EntryFailure.UPDATE_REQUIRED);
  });

  it('the temporary key is checked as eight digits before anything is asked', async () => {
    const t = setup(EntryMode.FIRST_TIME);
    await flush();
    await typeFirst(t, { key: '4829' });
    await send(t);
    expect(t.ctl().problems.key).toBe('La clave temporal son 8 números.');
    expect(t.deps.enter).not.toHaveBeenCalled();
  });

  describe('what was typed survives a failure that is not about it', () => {
    const failures: Array<[string, () => unknown]> = [
      ['no signal', () => new AppError('NETWORK')],
      [
        'a service that does not answer',
        () =>
          new AppError('NETWORK', undefined, {
            context: { method: 'POST', url: '/x', httpStatus: 503 },
          }),
      ],
      [
        'a 5xx',
        () =>
          new AppError('SERVER_ERROR', undefined, {
            context: { method: 'POST', url: '/x', httpStatus: 500 },
          }),
      ],
      ['a wait on this phone', () => refusal(429, { retryAfterSeconds: 60 })],
    ];

    it.each(failures)('the PIN stays after %s (login)', async (_name, make) => {
      const t = setup(EntryMode.LOGIN, {
        enter: jest.fn(async () => {
          throw make();
        }),
      });
      await flush();
      await typeLogin(t);
      await send(t);
      expect(t.ctl().notice).not.toBeNull();
      expect(t.ctl().form.pin).toBe('7391');
    });

    it.each(failures)(
      'the key and both PINs stay after %s (first time)',
      async (_name, make) => {
        const t = setup(EntryMode.FIRST_TIME, {
          enter: jest.fn(async () => {
            throw make();
          }),
        });
        await flush();
        await typeFirst(t);
        await send(t);
        expect(t.ctl().notice).not.toBeNull();
        expect(t.ctl().form).toMatchObject({
          key: '48291637',
          pin: '7391',
          pinRepeat: '7391',
        });
      },
    );

    it('they are emptied after a credential refusal, and after a success', async () => {
      const enter = jest
        .fn()
        .mockRejectedValueOnce(refusal(403, { reason: 'invalid_credentials' }))
        .mockResolvedValueOnce(undefined);
      const t = setup(EntryMode.FIRST_TIME, { enter });
      await flush();
      await typeFirst(t);
      await send(t);
      expect(t.ctl().form).toMatchObject({ key: '', pin: '', pinRepeat: '' });
      await typeFirst(t);
      await send(t);
      expect(t.ctl().form).toMatchObject({ key: '', pin: '', pinRepeat: '' });
      expect(t.onEntered).toHaveBeenCalled();
    });
  });

  describe('no signal is told apart from a service that does not answer', () => {
    it.each([
      [false, EntryFailure.OFFLINE],
      [null, EntryFailure.OFFLINE],
      [true, EntryFailure.UNREACHABLE],
    ])(
      'a call that never came back with connectivity %s is %s',
      async (connected, failure) => {
        const t = setup(EntryMode.LOGIN, {
          enter: jest.fn(async () => {
            throw new AppError('NETWORK');
          }),
          isConnected: jest.fn(async () => connected),
        });
        await flush();
        await typeLogin(t);
        await send(t);
        expect(t.ctl().notice?.failure).toBe(failure);
      },
    );
  });
});
