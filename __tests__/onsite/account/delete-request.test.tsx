/**
 * @jest-environment node
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import React from 'react';
import { act } from 'react-test-renderer';
import { AppError } from '~/core/errors';
import { DeleteAccountSheet } from '../../../src/onsite/account/DeleteAccountSheet';
import { createDeleteRequestGateway } from '../../../src/onsite/account/delete-request-gateway';
import { deleteRequestStore } from '../../../src/onsite/account/delete-request-store';
import { longDay } from '../../../src/onsite/account/texts';
import { useDeleteRequest } from '../../../src/onsite/account/use-delete-request';
import type { DeleteRequestController } from '../../../src/onsite/account/use-delete-request';
import type { OnsiteApi } from '../../../src/onsite/net/api';
import {
  buttonLabels,
  flush,
  hasButton,
  press,
  render,
  textsOf,
} from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const AT = '2026-12-05T02:30:00.000Z'; // 4 de diciembre, 21:30 in Bogotá

function apiThat(answer: () => Promise<unknown>) {
  const request = jest.fn(answer);
  return { api: { request } as unknown as OnsiteApi, request };
}
const refusal = (
  status: number,
  code: AppError['code'] = 'FORBIDDEN',
  payload?: Record<string, unknown>,
) =>
  new AppError(code, undefined, {
    context: { method: 'POST', url: '/x', httpStatus: status, payload },
  });

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('the request on the wire', () => {
  it('is a POST with no body to /api/auth/native/delete-request, and gives back the instant', async () => {
    const { api, request } = apiThat(async () => ({ requestedAt: AT }));
    expect(await createDeleteRequestGateway(api).request()).toBe(AT);
    expect(request).toHaveBeenCalledWith(
      '/api/auth/native/delete-request',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(request.mock.calls[0][1]).not.toHaveProperty('body');
  });

  it('an answer that is not a date is a server fault, not a success', async () => {
    const { api } = apiThat(async () => ({ requestedAt: 'ayer' }));
    await expect(
      createDeleteRequestGateway(api).request(),
    ).rejects.toMatchObject({
      code: 'SERVER_ERROR',
    });
  });
});

function harness(
  gateway: { request: () => Promise<string> },
  ownerKey: string | null = 'persona-1',
  connectivity: () => Promise<boolean | null> = async () => false,
) {
  const seen: { current: DeleteRequestController | null } = { current: null };
  function Probe() {
    seen.current = useDeleteRequest({
      gateway,
      store: deleteRequestStore,
      ownerKey,
      connectivity,
    });
    return null;
  }
  render(<Probe />);
  return () => seen.current as DeleteRequestController;
}

describe('asking the office to erase the account', () => {
  it('sends, keeps only the Bogotá day by person, and the day is there at the next launch', async () => {
    const gateway = { request: jest.fn(async () => AT) };
    const ctl = harness(gateway);
    await flush();
    expect(ctl().requestedOn).toBeNull();
    await act(async () => ctl().request());
    expect(ctl().requestedOn).toBe('2026-12-04');
    expect(
      await AsyncStorage.getItem('klima-onsite:delete-requested:persona-1'),
    ).toBe('2026-12-04');
    // Nothing else was stored.
    expect(await AsyncStorage.getAllKeys()).toEqual([
      'klima-onsite:delete-requested:persona-1',
    ]);
    // A new launch: a new hook reads it.
    const relaunched = harness({ request: jest.fn() });
    await flush();
    expect(relaunched().requestedOn).toBe('2026-12-04');
  });

  it('is the person’s, not the phone’s: another person on this phone does not see it', async () => {
    await deleteRequestStore.write('persona-1', '2026-12-04');
    const other = harness({ request: jest.fn() }, 'persona-2');
    await flush();
    expect(other().requestedOn).toBeNull();
  });

  it('asked twice answers the first day (the server is idempotent) and sends one request at a time', async () => {
    let release: (value: string) => void = () => undefined;
    const gateway = {
      request: jest.fn(
        () => new Promise<string>(resolve => (release = resolve)),
      ),
    };
    const ctl = harness(gateway);
    await flush();
    await act(async () => {
      ctl()
        .request()
        .catch(() => undefined);
      ctl()
        .request()
        .catch(() => undefined);
    });
    expect(gateway.request).toHaveBeenCalledTimes(1);
    expect(ctl().busy).toBe(true);
    await act(async () => release(AT));
    expect(ctl().busy).toBe(false);
  });

  it.each([
    [
      new AppError('NETWORK'),
      'Sin señal. Para enviar la solicitud necesitas señal.',
    ],
    [
      refusal(403, 'FORBIDDEN', { reason: 'not_bound' }),
      'Esta cuenta todavía no está ligada a una persona. Entra con tu cédula y tu PIN, y vuelve a intentarlo.',
    ],
    [
      new AppError('NETWORK', undefined, {
        context: { method: 'POST', url: '/x', httpStatus: 503 },
      }),
      'El servicio no responde. Intenta en unos minutos.',
    ],
    [
      refusal(500, 'SERVER_ERROR'),
      'El servicio no responde. Intenta en unos minutos.',
    ],
  ])(
    'a refusal is said honestly and nothing is kept (%#)',
    async (error, line) => {
      const ctl = harness({
        request: jest.fn(async () => {
          throw error;
        }),
      });
      await flush();
      await act(async () => ctl().request());
      expect(ctl().message).toBe(line);
      expect(ctl().requestedOn).toBeNull();
      expect(await AsyncStorage.getAllKeys()).toEqual([]);
    },
  );

  it('only the server’s typed reason «not_bound» says the account is not bound: another 403 is «other»', async () => {
    for (const payload of [
      undefined,
      { reason: 'otra' },
      { reason: 'reset_required' },
    ]) {
      const ctl = harness({
        request: jest.fn(async () => {
          throw refusal(403, 'FORBIDDEN', payload);
        }),
      });
      await flush();
      await act(async () => ctl().request());
      expect(ctl().message).toBe(
        'No pudimos enviar la solicitud ahora. Intenta de nuevo en un momento.',
      );
    }
  });

  it('a call that never came back with an interface is «unreachable» (signal or service, not told apart); with none, no signal', async () => {
    for (const [connected, line] of [
      [
        true,
        'No pudimos conectar. Puede ser la señal o el servicio. Intenta de nuevo.',
      ],
      [false, 'Sin señal. Para enviar la solicitud necesitas señal.'],
    ] as const) {
      const ctl = harness(
        {
          request: jest.fn(async () => {
            throw new AppError('NETWORK');
          }),
        },
        'persona-1',
        async () => connected,
      );
      await flush();
      await act(async () => ctl().request());
      expect(ctl().message).toBe(line);
    }
  });

  it('an account that holds nobody cannot ask', async () => {
    const gateway = { request: jest.fn(async () => AT) };
    const ctl = harness(gateway, null);
    await flush();
    await act(async () => ctl().request());
    expect(gateway.request).not.toHaveBeenCalled();
  });
});

describe('the sheet', () => {
  const controller = (
    patch: Partial<DeleteRequestController> = {},
  ): DeleteRequestController => ({
    requestedOn: null,
    busy: false,
    message: null,
    request: jest.fn(async () => undefined),
    ...patch,
  });

  it('says in plain words what happens, asks to confirm, and only then sends', () => {
    const c = controller();
    const onClose = jest.fn();
    const r = render(
      <DeleteAccountSheet open onClose={onClose} controller={c} />,
    );
    const text = textsOf(r).join(' ');
    expect(text).toContain('borra tu nombre, tu cédula y tu PIN de esta app');
    expect(text).toContain(
      'Los reportes y las fotos que ya enviaste se quedan como registro del trabajo, con tu nombre',
    );
    expect(text).toContain(
      'Tu cuenta sigue funcionando hasta que la oficina atienda la solicitud',
    );
    expect(text).not.toContain('tus datos en esta app');
    expect(text).toContain('envíalo antes');
    expect(text).toContain('registro aparte, que maneja tu empresa');
    expect(c.request).not.toHaveBeenCalled();
    press(r, 'PEDIR QUE ELIMINEN MI CUENTA');
    expect(c.request).toHaveBeenCalledTimes(1);
    press(r, 'No pedirlo');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('once sent it says the day, and there is nothing to cancel or send again', () => {
    const r = render(
      <DeleteAccountSheet
        open
        onClose={jest.fn()}
        controller={controller({ requestedOn: '2026-12-04' })}
      />,
    );
    expect(textsOf(r)).toContain(
      'Solicitud enviada el 4 de diciembre de 2026.',
    );
    expect(hasButton(r, 'PEDIR')).toBe(false);
    expect(buttonLabels(r).join(' ').toLowerCase()).not.toContain('cancel');
    expect(hasButton(r, 'Cerrar')).toBe(true);
  });

  it('shows the failure above the button, which stays', () => {
    const r = render(
      <DeleteAccountSheet
        open
        onClose={jest.fn()}
        controller={controller({
          message: 'Sin señal. Para enviar la solicitud necesitas señal.',
        })}
      />,
    );
    expect(textsOf(r)).toContain(
      'Sin señal. Para enviar la solicitud necesitas señal.',
    );
    expect(hasButton(r, 'PEDIR QUE ELIMINEN MI CUENTA')).toBe(true);
  });
});

describe('the day in words', () => {
  it('is long and in Spanish', () => {
    expect(longDay('2026-12-04')).toBe('4 de diciembre de 2026');
    expect(longDay('2027-01-10')).toBe('10 de enero de 2027');
  });
});
