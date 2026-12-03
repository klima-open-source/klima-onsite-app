/**
 * @jest-environment node
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import React from 'react';
import * as Keychain from 'react-native-keychain';
import { act } from 'react-test-renderer';
import { logger } from '~/core/logger';
import { AccountStatus } from '~/features/people/types';
import { UserRole } from '~/types/user';
import {
  FirstTimeScreen,
  LoginScreen,
} from '../../../src/onsite/account/EntryScreens';
import { SessionProvider } from '../../../src/onsite/auth/SessionProvider';
import { SESSION_KEYCHAIN_SERVICE } from '../../../src/onsite/auth/session-store';
import { flush, press, render, textsOf } from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));
// Legal's text is filled in for this test: the real one is not, so the real first-time screen offers nothing to accept yet.
jest.mock('../../../src/onsite/account/consent', () => ({
  ...jest.requireActual('../../../src/onsite/account/consent'),
  ACCOUNT_CONSENT: {
    version: '2026-12-03',
    text: 'Autorizo el uso de mis datos.',
  },
}));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: () => undefined,
}));

const CEDULA_TYPED = '1.098.765.432';
const CEDULA_DIGITS = '1098765432';
const KEY = '48291637';
const PIN = '7391';
const IDENTITY = {
  personaId: 4,
  name: 'Juan Pérez',
  cedula: CEDULA_TYPED,
  markedToday: true,
};
const SECRETS = [CEDULA_DIGITS, CEDULA_TYPED, '098765432', KEY, PIN];

function jwt(): string {
  const part = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'HS256' })}.${part({
    sub: 'u-1',
    exp: Math.floor(Date.now() / 1000) + 3600,
  })}.sig`;
}
function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

let deviceAnswer: (path: string) => Response;
const calls: Array<{ path: string; body: Record<string, unknown> | null }> = [];
let answer: (path: string) => Response;

beforeEach(async () => {
  calls.length = 0;
  (Keychain as unknown as { __reset(): void }).__reset();
  await AsyncStorage.clear();
  await AsyncStorage.setItem('klima-onsite:installed', '1');
  deviceAnswer = path => answer(path);
  answer = path => {
    const user = {
      id: 'u-1',
      email: '',
      name: 'Juan Pérez',
      role: path.endsWith('/device') ? '' : UserRole.STOREKEEPER,
      avatar: null,
      created_at: '2026-12-04T00:00:00Z',
      updated_at: '2026-12-04T00:00:00Z',
      nativeReport: true,
      personId: 'person-4',
    };
    const client = {
      reportScreen: true,
      minVersion: null,
      account: path.endsWith('/device')
        ? AccountStatus.UNCLAIMED
        : AccountStatus.ACTIVE,
      endReason: null,
    };
    // The phone's own account first, with its session; the entry answers who she is, with no session.
    return path.endsWith('/device')
      ? json(200, {
          user,
          session: { accessToken: jwt(), refreshToken: 'refresh-1' },
          client,
        })
      : json(200, { user, client });
  };
  global.fetch = jest.fn(async (input: unknown, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    calls.push({
      path,
      body: init?.body ? JSON.parse(String(init.body)) : null,
    });
    return answer(path);
  }) as unknown as typeof fetch;
});

function field(r: ReturnType<typeof render>, label: string) {
  return r.root.find(
    n =>
      n.props.accessibilityLabel === label &&
      typeof n.props.onChangeText === 'function',
  );
}

function links(onEntered = jest.fn()) {
  return {
    readIdentity: jest.fn(async () => IDENTITY),
    onBack: jest.fn(),
    onOpenAttendance: jest.fn(),
    onOffice: jest.fn(),
    onEntered,
  };
}

async function flushAll() {
  for (let i = 0; i < 6; i += 1) await flush();
}

async function everythingKept(): Promise<string> {
  const keys = await AsyncStorage.getAllKeys();
  const entries = await AsyncStorage.multiGet(keys);
  const slot = (Keychain as unknown as { __slot(s: string): unknown }).__slot(
    SESSION_KEYCHAIN_SERVICE,
  );
  return JSON.stringify({
    storage: entries,
    keychain: slot,
    // An Error's message, stack and cause are not enumerable: they are written out so that a secret in one would show.
    logged: (logger.error as jest.Mock).mock.calls.map(call =>
      call.map((arg: unknown) =>
        arg instanceof Error
          ? {
              ...Object.fromEntries(
                Object.getOwnPropertyNames(arg).map(name => [
                  name,
                  String((arg as unknown as Record<string, unknown>)[name]),
                ]),
              ),
              cause: String((arg as { cause?: unknown }).cause),
            }
          : arg,
      ),
    ),
  });
}

async function firstTime(onEntered = jest.fn()) {
  const r = render(
    <SessionProvider>
      <FirstTimeScreen {...links(onEntered)} />
    </SessionProvider>,
  );
  await flushAll();
  act(() => field(r, 'Clave temporal (8 números)').props.onChangeText(KEY));
  act(() => field(r, 'PIN').props.onChangeText(PIN));
  act(() => field(r, 'Repite tu PIN').props.onChangeText(PIN));
  act(() =>
    r.root
      .find(
        n =>
          n.props.accessibilityRole === 'checkbox' &&
          typeof n.props.onPress === 'function',
      )
      .props.onPress(),
  );
  press(r, 'ACTIVAR');
  await flushAll();
  return r;
}

async function login(onEntered = jest.fn()) {
  const r = render(
    <SessionProvider>
      <LoginScreen {...links(onEntered)} ended={null} onFirstTime={jest.fn()} />
    </SessionProvider>,
  );
  await flushAll();
  act(() => field(r, 'PIN').props.onChangeText(PIN));
  press(r, 'ENTRAR');
  await flushAll();
  return r;
}

describe('the whole entry, from the profile of attendance to a session', () => {
  it('opening the screens asks nothing of the server and creates nothing', async () => {
    const r = render(
      <SessionProvider>
        <LoginScreen {...links()} ended={null} onFirstTime={jest.fn()} />
      </SessionProvider>,
    );
    await flushAll();
    expect(textsOf(r)).toContain('Entrar a reportar');
    expect(calls).toEqual([]);
    expect(await AsyncStorage.getItem('klima-onsite:profile')).toBeNull();
    expect(
      (Keychain as unknown as { __slot(s: string): unknown }).__slot(
        SESSION_KEYCHAIN_SERVICE,
      ),
    ).toBeUndefined();
  });

  it('the first time activates with the cédula as digits, the key, the PIN and the consent version, and saves a session bound to the profile', async () => {
    const onEntered = jest.fn();
    await firstTime(onEntered);
    expect(calls).toEqual([
      { path: '/api/auth/native/device', body: {} },
      {
        path: '/api/auth/native/activate',
        body: {
          cedula: CEDULA_DIGITS,
          key: KEY,
          pin: PIN,
          consentVersion: '2026-12-03',
        },
      },
    ]);
    expect(onEntered).toHaveBeenCalledTimes(1);
    const profile = JSON.parse(
      (await AsyncStorage.getItem('klima-onsite:profile')) ?? 'null',
    );
    expect(profile.claimantPersonaId).toBe(4);
    expect(profile.user.role).toBe(UserRole.STOREKEEPER);
  });

  it('a later login sends only the cédula and the PIN', async () => {
    const onEntered = jest.fn();
    await login(onEntered);
    expect(calls).toEqual([
      { path: '/api/auth/native/device', body: {} },
      {
        path: '/api/auth/native/cedula-login',
        body: { cedula: CEDULA_DIGITS, pin: PIN },
      },
    ]);
    expect(onEntered).toHaveBeenCalledTimes(1);
  });

  it('after a full first entry the cédula, the key and the PIN are in no storage key, no Keychain item, no log and no console', async () => {
    const consoles = (['log', 'info', 'warn', 'error', 'debug'] as const).map(
      method => jest.spyOn(console, method).mockImplementation(() => undefined),
    );
    await firstTime();
    const spoken = JSON.stringify(consoles.map(spy => spy.mock.calls));
    consoles.forEach(spy => spy.mockRestore());
    const kept = await everythingKept();
    for (const secret of SECRETS) {
      expect([secret, spoken.includes(secret)]).toEqual([secret, false]);
      expect([secret, kept.includes(secret)]).toEqual([secret, false]);
    }
    // What does stay is what the session needs: the profile with its owner, and the tokens.
    expect(kept).toContain('klima-onsite:profile');
    expect(kept).toContain('claimantPersonaId');
  });

  it('nor after a login, nor after every kind of refusal', async () => {
    for (const make of [
      () =>
        json(403, {
          status: 'FORBIDDEN',
          message: 'Credenciales incorrectas.',
          payload: { reason: 'invalid_credentials' },
        }),
      () =>
        json(403, {
          status: 'FORBIDDEN',
          message: 'Acceso bloqueado.',
          payload: { reason: 'reset_required' },
        }),
      () =>
        json(429, {
          status: 'CONFLICT',
          message: 'Demasiados intentos.',
          payload: { retryAfterSeconds: 900 },
        }),
      () =>
        json(503, {
          status: 'SERVER_ERROR',
          message: 'Todavía no está disponible.',
        }),
      () =>
        json(400, {
          status: 'BAD_REQUEST',
          message: 'Elige un PIN menos fácil de adivinar.',
        }),
    ]) {
      answer = path => (path.endsWith('/device') ? deviceAnswer(path) : make());
      (logger.error as jest.Mock).mockClear();
      await AsyncStorage.clear();
      const r = await login();
      expect(textsOf(r).join(' ')).not.toContain(PIN);
      const kept = await everythingKept();
      for (const secret of SECRETS)
        expect([secret, kept.includes(secret)]).toEqual([secret, false]);
      act(() => r.unmount());
    }
  });

  it('a lockout is said and the phone does not try again by itself', async () => {
    const real = answer;
    answer = path =>
      path.endsWith('/device')
        ? real(path)
        : json(429, {
            status: 'CONFLICT',
            message: 'Demasiados intentos.',
            payload: { retryAfterSeconds: 900 },
          });
    const r = await login();
    expect(textsOf(r)).toContain(
      'Este teléfono se bloqueó un rato por demasiados intentos. Intenta de nuevo en 15 min.',
    );
    expect(calls.map(c => c.path)).toEqual([
      '/api/auth/native/device',
      '/api/auth/native/cedula-login',
    ]);
    await flushAll();
    expect(calls).toHaveLength(2);
  });

  it('a wrong PIN is exactly one request to the entry, keeps the phone’s account (no storage of the PIN), and the next try reuses it', async () => {
    const real = answer;
    let wrong = true;
    answer = path =>
      !path.endsWith('/device') && wrong
        ? json(403, {
            status: 'FORBIDDEN',
            message: 'Credenciales incorrectas.',
            payload: { reason: 'invalid_credentials' },
          })
        : real(path);
    const r = await login();
    expect(calls.map(c => c.path)).toEqual([
      '/api/auth/native/device',
      '/api/auth/native/cedula-login',
    ]);
    // The account that was made survives the failure, in the Keychain, idle.
    expect(
      (Keychain as unknown as { __slot(s: string): unknown }).__slot(
        SESSION_KEYCHAIN_SERVICE,
      ),
    ).toBeDefined();
    wrong = false;
    act(() => field(r, 'PIN').props.onChangeText(PIN));
    await flushAll();
    // The button ignores a second tap that comes at once: the person types again, which takes longer.
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_000);
    press(r, 'ENTRAR');
    await flushAll();
    expect(calls.map(c => c.path)).toEqual([
      '/api/auth/native/device',
      '/api/auth/native/cedula-login',
      '/api/auth/native/cedula-login',
    ]);
    const kept = await everythingKept();
    for (const secret of SECRETS)
      expect([secret, kept.includes(secret)]).toEqual([secret, false]);
    jest.restoreAllMocks();
  });

  it('a failure that is not about the PIN keeps it in the field (component state) and puts it in no storage, Keychain, log or console', async () => {
    const consoles = (['log', 'info', 'warn', 'error', 'debug'] as const).map(
      method => jest.spyOn(console, method).mockImplementation(() => undefined),
    );
    global.fetch = jest.fn(async () => {
      throw new TypeError('Network request failed');
    }) as unknown as typeof fetch;
    const r = await login();
    // The person's PIN is still what she typed: a bad signal does not make her type it again.
    expect(field(r, 'PIN').props.value).toBe(PIN);
    const spoken = JSON.stringify(consoles.map(spy => spy.mock.calls));
    consoles.forEach(spy => spy.mockRestore());
    const kept = await everythingKept();
    for (const secret of SECRETS) {
      expect([secret, kept.includes(secret)]).toEqual([secret, false]);
      expect([secret, spoken.includes(secret)]).toEqual([secret, false]);
    }
  });
});
