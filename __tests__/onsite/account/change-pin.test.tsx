/**
 * @jest-environment node
 */
import React from 'react';
import { TextInput } from 'react-native';
import { act } from 'react-test-renderer';
import { AppError } from '~/core/errors';
import { ChangePinSheet } from '../../../src/onsite/account/ChangePinSheet';
import { createPinGateway } from '../../../src/onsite/account/pin-gateway';
import type { PinGateway } from '../../../src/onsite/account/pin-gateway';
import { useChangePin } from '../../../src/onsite/account/use-change-pin';
import type { ChangePinController } from '../../../src/onsite/account/use-change-pin';
import { createOnsiteApi } from '../../../src/onsite/net/api';
import { flush, press, render, textsOf } from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

function refusal(
  status: number,
  payload?: Record<string, unknown>,
  message?: string,
) {
  return new AppError('FORBIDDEN', message, {
    context: {
      method: 'POST',
      url: '/api/auth/native/pin',
      httpStatus: status,
      payload,
    },
  });
}

function harness(
  change: PinGateway['change'],
  connectivity: () => Promise<boolean | null> = async () => false,
) {
  const seen: { current: ChangePinController | null } = { current: null };
  function Harness() {
    seen.current = useChangePin({ change }, connectivity);
    return null;
  }
  render(<Harness />);
  return () => seen.current as ChangePinController;
}
async function fill(
  ctl: () => ChangePinController,
  current = '1357',
  next = '7391',
  repeat = next,
) {
  await act(async () => {
    ctl().set('current', current);
    ctl().set('next', next);
    ctl().set('repeat', repeat);
  });
}

describe('«Cambiar mi PIN»', () => {
  it('sends the PIN of now and the new one as the signed-in person, to the pin route, with a JSON body', async () => {
    const seen: Array<{ url: string; init: RequestInit }> = [];
    const api = createOnsiteApi({
      baseUrl: 'https://onsite.test',
      fetchImpl: (async (input: unknown, init?: RequestInit) => {
        seen.push({ url: String(input), init: init ?? {} });
        return new Response(null, { status: 204 });
      }) as unknown as typeof fetch,
      tokens: {
        accessToken: async () => 'token',
        refresh: async () => null,
        epoch: () => 1,
      },
    });
    await createPinGateway(api).change('1357', '7391');
    expect(seen[0].url).toBe('https://onsite.test/api/auth/native/pin');
    expect(seen[0].init.method).toBe('POST');
    expect(new Headers(seen[0].init.headers).get('authorization')).toBe(
      'Bearer token',
    );
    expect(JSON.parse(String(seen[0].init.body))).toEqual({
      currentPin: '1357',
      newPin: '7391',
    });
  });

  it('checks the shape first: the PIN of now is there, the new one is 4 to 8 digits and written twice', async () => {
    const change = jest.fn(async () => undefined);
    const ctl = harness(change);
    await act(async () => ctl().submit());
    expect(ctl().problems.current).toBeDefined();
    expect(ctl().problems.next).toBeDefined();
    await fill(ctl, '1357', '12');
    await act(async () => ctl().submit());
    expect(ctl().problems.next).toBeDefined();
    // An easy one is refused here too, with the server's words.
    await fill(ctl, '1357', '1234');
    await act(async () => ctl().submit());
    expect(ctl().problems.next).toBe('Elige un PIN menos fácil de adivinar');
    await fill(ctl, '1357', '7391', '7392');
    await act(async () => ctl().submit());
    expect(ctl().problems.repeat).toBeDefined();
    expect(change).not.toHaveBeenCalled();
  });

  it('a good one is saved, says so, and leaves no PIN in the fields', async () => {
    const change = jest.fn(async () => undefined);
    const ctl = harness(change);
    await fill(ctl);
    await act(async () => ctl().submit());
    expect(change).toHaveBeenCalledWith('1357', '7391');
    expect(ctl().done).toBe(true);
    expect(ctl().form).toEqual({ current: '', next: '', repeat: '' });
  });

  it.each([
    [
      refusal(403, { reason: 'invalid_credentials' }),
      'El PIN de ahora no es correcto.',
    ],
    [
      refusal(403, { reason: 'reset_required' }),
      'Tu PIN está bloqueado. Pídele a tu residente o a la oficina que restablezca tu acceso.',
    ],
    [
      new AppError('NETWORK', undefined, {
        context: {
          method: 'POST',
          url: '/api/auth/native/pin',
          httpStatus: 503,
        },
      }),
      'El servicio no responde. Intenta en unos minutos.',
    ],
    [
      refusal(429, { retryAfterSeconds: 900 }),
      'Este teléfono se bloqueó un rato por demasiados intentos. Intenta de nuevo en 15 min.',
    ],
    [
      refusal(400, undefined, 'Elige un PIN menos fácil de adivinar.'),
      'Elige un PIN menos fácil de adivinar',
    ],
    [
      new AppError('NETWORK'),
      'Sin señal. Para cambiar tu PIN necesitas señal.',
    ],
    [
      refusal(503),
      'Cambiar el PIN todavía no está disponible. Intenta más tarde.',
    ],
  ])('a refusal is said in its own words (%#)', async (error, line) => {
    const ctl = harness(
      jest.fn(async () => {
        throw error;
      }),
    );
    await fill(ctl);
    await act(async () => ctl().submit());
    expect(ctl().message).toBe(line);
    expect(ctl().done).toBe(false);
  });

  it('what was typed is emptied after a wrong PIN, and kept after any failure that is not about it', async () => {
    const typed = { current: '1357', next: '7391', repeat: '7391' };
    for (const [error, emptied] of [
      [refusal(403, { reason: 'invalid_credentials' }), true],
      [new AppError('NETWORK'), false],
      [
        new AppError('NETWORK', undefined, {
          context: { method: 'POST', url: '/x', httpStatus: 503 },
        }),
        false,
      ],
      [refusal(429, { retryAfterSeconds: 60 }), false],
      [refusal(503), false],
    ] as const) {
      const ctl = harness(
        jest.fn(async () => {
          throw error;
        }),
      );
      await fill(ctl);
      await act(async () => ctl().submit());
      expect(ctl().form).toEqual(
        emptied ? { current: '', next: '', repeat: '' } : typed,
      );
    }
  });

  it('a call that never came back with an interface is «unreachable» (signal or service, not told apart); with none, no signal', async () => {
    for (const [connected, line] of [
      [
        true,
        'No pudimos conectar. Puede ser la señal o el servicio. Intenta de nuevo.',
      ],
      [false, 'Sin señal. Para cambiar tu PIN necesitas señal.'],
    ] as const) {
      const ctl = harness(
        jest.fn(async () => {
          throw new AppError('NETWORK');
        }),
        async () => connected,
      );
      await fill(ctl);
      await act(async () => ctl().submit());
      expect(ctl().message).toBe(line);
    }
  });

  it('the sheet shows three masked numeric fields, saves, and cancels', async () => {
    const change = jest.fn(async () => undefined);
    const seen: { current: ChangePinController | null } = { current: null };
    const onClose = jest.fn();
    function Sheeted() {
      const controller = useChangePin({ change }, async () => false);
      seen.current = controller;
      return <ChangePinSheet open onClose={onClose} controller={controller} />;
    }
    const r = render(<Sheeted />);
    await flush();
    const inputs = r.root.findAllByType(TextInput);
    expect(inputs.map(input => input.props.accessibilityLabel)).toEqual([
      'PIN de ahora',
      'PIN nuevo',
      'Repite el PIN nuevo',
    ]);
    for (const input of inputs) {
      expect(input.props).toMatchObject({
        keyboardType: 'number-pad',
        secureTextEntry: true,
      });
    }
    await fill(() => seen.current as ChangePinController);
    press(r, 'GUARDAR');
    await flush();
    expect(change).toHaveBeenCalledWith('1357', '7391');
    expect(textsOf(r)).toContain('Listo: tu PIN nuevo ya sirve.');
    press(r, 'Cancelar');
    expect(onClose).toHaveBeenCalled();
  });
});
