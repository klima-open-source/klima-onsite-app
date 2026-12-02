/**
 * @jest-environment node
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import React from 'react';
import { act } from 'react-test-renderer';
import * as Keychain from 'react-native-keychain';
import { logger } from '~/core/logger';
import { AccountStatus } from '~/features/people/types';
import { UserRole } from '~/types/user';
import { ClaimScreen } from '../../../src/onsite/account/ClaimScreen';
import { SessionProvider } from '../../../src/onsite/auth/SessionProvider';
import { SESSION_KEYCHAIN_SERVICE } from '../../../src/onsite/auth/session-store';
import { flush, press, render, textsOf } from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));
// Legal's text is filled in for this test: the real one is not, so the real screen offers nothing to accept yet.
jest.mock('../../../src/onsite/account/consent', () => ({
  ...jest.requireActual('../../../src/onsite/account/consent'),
  CLAIM_CONSENT: {
    version: '2026-12-03',
    text: 'Autorizo el uso de mis datos.',
  },
}));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: () => undefined,
}));

const CEDULA_TYPED = '1.098.765.432';
const CEDULA_DIGITS = '1098765432';
const IDENTITY = {
  personaId: 4,
  name: 'Juan Pérez',
  cedula: CEDULA_TYPED,
  markedToday: true,
};

function jwt(): string {
  const part = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'HS256' })}.${part({
    sub: 'device-1',
    exp: Math.floor(Date.now() / 1000) + 3600,
  })}.sig`;
}

const calls: Array<{ path: string; body: unknown; auth: string | null }> = [];
let claimAnswer: () => Response;

function json(status: number, body: unknown): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(async () => {
  calls.length = 0;
  (Keychain as unknown as { __reset(): void }).__reset();
  await AsyncStorage.clear();
  await AsyncStorage.setItem('klima-onsite:installed', '1');
  claimAnswer = () => json(204, null);
  global.fetch = jest.fn(async (input: unknown, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    calls.push({
      path,
      body: init?.body ? JSON.parse(String(init.body)) : null,
      auth: new Headers(init?.headers).get('authorization'),
    });
    if (path === '/api/auth/native/config') {
      return json(200, { claimsOpen: true, consentPublished: true });
    }
    if (path === '/api/auth/native/device') {
      return json(200, {
        user: {
          id: 'device-1',
          email: '',
          name: null,
          role: '',
          avatar: null,
          created_at: '2026-12-04T00:00:00Z',
          updated_at: '2026-12-04T00:00:00Z',
        },
        session: { accessToken: jwt(), refreshToken: 'refresh-1' },
        client: {
          reportScreen: false,
          minVersion: null,
          account: AccountStatus.UNCLAIMED,
        },
      });
    }
    if (path === '/api/auth/native/claim') return claimAnswer();
    throw new Error(`unexpected ${path}`);
  }) as unknown as typeof fetch;
});

function field(renderer: ReturnType<typeof render>, label: string) {
  return renderer.root.find(
    node =>
      node.props.accessibilityLabel === label &&
      typeof node.props.onChangeText === 'function',
  );
}

async function openForm(onSent = jest.fn()) {
  const readIdentity = jest.fn(async () => IDENTITY);
  const renderer = render(
    <SessionProvider>
      <ClaimScreen
        readIdentity={readIdentity}
        onBack={jest.fn()}
        onOpenAttendance={jest.fn()}
        onOffice={jest.fn()}
        onSent={onSent}
      />
    </SessionProvider>,
  );
  await flush();
  await flush();
  return { renderer, onSent };
}

async function fillAndSend(renderer: ReturnType<typeof render>) {
  act(() =>
    field(renderer, '¿En qué empresa trabajas?').props.onChangeText('Solé'),
  );
  act(() => {
    renderer.root
      .find(
        node =>
          node.props.accessibilityRole === 'radio' &&
          String(node.props.accessibilityLabel).startsWith('Almacenista'),
      )
      .props.onPress();
  });
  act(() => field(renderer, 'Código de la obra').props.onChangeText('k7p-2qx'));
  act(() => {
    renderer.root
      .find(node => node.props.accessibilityRole === 'checkbox')
      .props.onPress();
  });
  press(renderer, 'ENVIAR');
  for (let i = 0; i < 6; i += 1) await flush();
}

/** Everything the phone keeps: AsyncStorage (all keys), the Keychain item, and what was logged. */
async function everythingKept(): Promise<string> {
  const keys = await AsyncStorage.getAllKeys();
  const entries = await AsyncStorage.multiGet(keys);
  const slot = (Keychain as unknown as { __slot(s: string): unknown }).__slot(
    SESSION_KEYCHAIN_SERVICE,
  );
  return JSON.stringify({
    storage: entries,
    keychain: slot,
    logged: (logger.error as jest.Mock).mock.calls,
  });
}

describe('the whole link, from the profile of attendance to «Esperando aprobación»', () => {
  it('asks for nothing before ENVIAR: no account, no call, nothing stored', async () => {
    const { renderer } = await openForm();
    expect(textsOf(renderer)).toContain('Código de la obra');
    // Only the open question of whether claims can be made: no account, no claim, no token.
    expect(calls.map(call => call.path)).toEqual(['/api/auth/native/config']);
    expect(calls[0].auth).toBeNull();
    expect(await AsyncStorage.getItem('klima-onsite:profile')).toBeNull();
    expect(
      (Keychain as unknown as { __slot(s: string): unknown }).__slot(
        SESSION_KEYCHAIN_SERVICE,
      ),
    ).toBeUndefined();
  });

  it('creates the account once, sends the claim as that account, and moves on', async () => {
    const { renderer, onSent } = await openForm();
    await fillAndSend(renderer);

    expect(calls.map(call => call.path)).toEqual([
      '/api/auth/native/config',
      '/api/auth/native/device',
      '/api/auth/native/claim',
    ]);
    expect(calls[2].auth).toMatch(/^Bearer /);
    expect(calls[2].body).toEqual({
      cedula: CEDULA_DIGITS,
      name: 'Juan Pérez',
      company: 'Solé',
      role: UserRole.STOREKEEPER,
      code: 'k7p-2qx',
      consentVersion: '2026-12-03',
    });
    expect(onSent).toHaveBeenCalledTimes(1);
    const profile = JSON.parse(
      (await AsyncStorage.getItem('klima-onsite:profile')) ?? 'null',
    );
    expect(profile.client.account).toBe(AccountStatus.PENDING);
  });

  it('the cédula is nowhere the phone keeps things: not in any storage key, the Keychain, a log or a console', async () => {
    const consoles = (['log', 'info', 'warn', 'error', 'debug'] as const).map(
      method => jest.spyOn(console, method).mockImplementation(() => undefined),
    );
    const { renderer } = await openForm();
    await fillAndSend(renderer);
    expect(JSON.stringify(consoles.map(spy => spy.mock.calls))).not.toContain(
      '098765432',
    );
    consoles.forEach(spy => spy.mockRestore());
    const kept = await everythingKept();
    expect(kept).not.toContain(CEDULA_DIGITS);
    expect(kept).not.toContain(CEDULA_TYPED);
    expect(kept).not.toContain('098765432');
    // What does stay is what the session needs: the profile (no role, a pending account) and the tokens.
    expect(kept).toContain('klima-onsite:profile');
    expect(kept).toContain('pendiente');
  });

  it('nor in a log when the claim is refused, and a second try asks for no second account', async () => {
    claimAnswer = () =>
      json(400, {
        status: 'BAD_REQUEST',
        message:
          'Esa obra o ese código no existen. Revisa el código de la obra.',
      });
    const first = await openForm();
    await fillAndSend(first.renderer);
    expect(textsOf(first.renderer)).toContain(
      'Ese código no es de ninguna obra. Pídeselo a tu residente.',
    );
    expect(first.onSent).not.toHaveBeenCalled();
    expect(await everythingKept()).not.toContain(CEDULA_DIGITS);
    // The account of the phone was created once and is kept: a new try asks for no second one.
    // The button ignores a second press inside its double-tap guard.
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_000);
    press(first.renderer, 'ENVIAR');
    for (let i = 0; i < 6; i += 1) await flush();
    expect(
      calls.filter(call => call.path === '/api/auth/native/device'),
    ).toHaveLength(1);
    expect(
      calls.filter(call => call.path === '/api/auth/native/claim'),
    ).toHaveLength(2);
    expect(await everythingKept()).not.toContain(CEDULA_DIGITS);
  });
});
