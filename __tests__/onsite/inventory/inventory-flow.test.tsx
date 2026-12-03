/**
 * @jest-environment node
 *
 * «Inventario hablado» on the phone, end to end over the real recorder (with its fake microphone), a real phone's
 * `onsite.db` and the outbox's folder: dictating keeps the recording for its person and asks the outbox; what the server
 * proposes is shown as «Esto fue lo que entendí»; a quantity nobody said is never filled in; saving sends what is shown,
 * as the person's key and nobody else's.
 */
import React from 'react';
import { BackHandler, TextInput } from 'react-native';
import { act } from 'react-test-renderer';
import type TestRenderer from 'react-test-renderer';
import { AppError } from '~/core/errors';
import {
  InventoryUnit,
  MovementKind,
  MovementStatus,
} from '~/features/inventory/types';
import type { InventoryMovement } from '~/features/inventory/types';
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import type { InventoryApi } from '../../../src/onsite/inventory/dictation-gateway';
import { createDictationQueue } from '../../../src/onsite/inventory/dictation-queue';
import { InventoryFlow } from '../../../src/onsite/inventory/InventoryFlow';
import { EDIT_QUANTITY_TEST_ID } from '../../../src/onsite/inventory/EditMovementView';
import type { OutboxSnapshot } from '../../../src/onsite/outbox/outbox-controller';
import {
  buttonLabels,
  findButton,
  hasButton,
  press,
  render,
  textsOf,
} from '../../../test-support/screen';
import { newPhone } from '../../../test-support/sqlite-phone';
import type { Phone } from '../../../test-support/sqlite-phone';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn(() => '') } }));
jest.mock('../../../src/platform/net-state', () => ({
  onConnectivityRegained: () => () => undefined,
  isConnected: async () => true,
}));
jest.mock('../../../src/onsite/auth/SessionProvider', () => ({
  useSession: () => ({ api: {} }),
}));

const QUIET: OutboxSnapshot = {
  pendingMine: 0,
  sendingNow: false,
  lastError: null,
  othersWaiting: 0,
  countsKnown: true,
};
const mockAfterCapture = jest.fn();
jest.mock('../../../src/onsite/outbox/useOutbox', () => ({
  useOutbox: () => ({
    snapshot: QUIET,
    sendNow: jest.fn(),
    afterCapture: mockAfterCapture,
  }),
}));

const sound: { __reset(): void } = require('react-native-nitro-sound');

const PROJECT = { id: 'p1', code: '0054', name: 'Magangué Occidente' };
/** An account of a phone: its person is `personId`, and that is whose everything is. */
const STOREKEEPER: User = {
  id: 'cuenta-del-telefono',
  personId: 'persona-luis',
  email: 'luis@example.com',
  name: 'Luis',
  role: UserRole.STOREKEEPER,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};
const PERSON = 'persona-luis';
const NOON = Date.parse('2026-12-03T17:00:00.000Z');

let phone: Phone;
let ids: number;
let backHandlers: Array<() => boolean | null | undefined>;
const exited = jest.fn();

function movement(id: string, changes: Partial<InventoryMovement> = {}): InventoryMovement {
  return {
    id,
    kind: MovementKind.OUT,
    adjustDirection: null,
    itemName: 'paneles',
    itemKey: 'panel',
    quantity: 12,
    unit: InventoryUnit.UNIT,
    unitOther: null,
    place: 'mesa 3',
    note: null,
    status: MovementStatus.PROPOSED,
    spokenAt: '2026-12-03T17:00:00.000Z',
    confirmedAt: null,
    ...changes,
  };
}

const PINTURA = '60000000-0000-4000-8000-0000000000a1';
const PANELES = '60000000-0000-4000-8000-0000000000a2';
const CABLE = '60000000-0000-4000-8000-0000000000a3';

const NO_NUMBER = movement(PINTURA, {
  itemName: 'pintura',
  itemKey: 'pintura',
  quantity: null,
  unit: InventoryUnit.OTHER,
  unitOther: 'cuñete',
  place: 'bloque 2',
});
const WITH_NUMBER = movement(PANELES);

function fakeApi(over: Partial<InventoryApi> = {}): jest.Mocked<InventoryApi> {
  return {
    fetchProposals: jest.fn(async () => ({ proposals: [], unreadDictations: 0, unreadableDictations: 0 })),
    confirm: jest.fn(async () => undefined),
    fetchToday: jest.fn(async () => ({ items: [], hasMore: false })),
    fetchBalances: jest.fn(async () => ({ items: [], hasMore: false })),
    ...over,
  } as jest.Mocked<InventoryApi>;
}

function flow(api: InventoryApi) {
  return render(
    <InventoryFlow
      user={STOREKEEPER}
      project={PROJECT}
      onDone={exited}
      deps={{
        api,
        open: () => ({ files: phone.files, dictations: createDictationQueue(phone.db) }),
        recorder: {
          files: phone.files,
          newId: () => {
            ids += 1;
            return `d${ids}`;
          },
          mayRecord: async () => true,
        },
      }}
    />,
  );
}

async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 20; i += 1) {
      await new Promise(resolve => setImmediate(resolve));
    }
  });
}

async function wait(ms: number): Promise<void> {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
  await settle();
}

const isDisabled = (renderer: TestRenderer.ReactTestRenderer, label: string) =>
  Boolean(findButton(renderer, label).props.accessibilityState?.disabled);

function pressBack(): boolean | null | undefined {
  let handled: boolean | null | undefined = false;
  act(() => {
    handled = backHandlers[backHandlers.length - 1]();
  });
  return handled;
}

const queued = () => createDictationQueue(phone.db).forOwner(PERSON).pending(10);

beforeEach(() => {
  jest.useFakeTimers({ now: NOON, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  phone = newPhone();
  ids = 0;
  backHandlers = [];
  exited.mockReset();
  mockAfterCapture.mockReset().mockResolvedValue(undefined);
  sound.__reset();
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
    backHandlers.push(handler);
    return {
      remove: () => {
        backHandlers.splice(backHandlers.indexOf(handler), 1);
      },
    };
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('dictating', () => {
  it('keeps the recording for the person, not the account, and asks the outbox to send it', async () => {
    const renderer = flow(fakeApi());
    await settle();

    press(renderer, 'Dictar movimientos');
    await settle();
    expect(hasButton(renderer, 'Terminar')).toBe(true);
    await wait(5_000);
    expect(textsOf(renderer).join(' ')).toContain('Grabando… 0:05');
    press(renderer, 'Terminar');
    await settle();
    await wait(1_500);

    expect(queued().map(item => [item.id, item.ownerId, item.mime])).toEqual([['d1', PERSON, 'audio/mp4']]);
    expect(createDictationQueue(phone.db).forOwner(STOREKEEPER.id).pending(10)).toEqual([]);
    expect(mockAfterCapture).toHaveBeenCalledTimes(1);
    expect(textsOf(renderer).join(' ')).toContain('Grabación guardada. Se envía sola cuando haya señal.');
  });

  it('asks the server for everything as the person, never as the account', async () => {
    const api = fakeApi();
    flow(api);
    await settle();

    expect(api.fetchProposals).toHaveBeenCalledWith(PERSON);
    expect(api.fetchToday).toHaveBeenCalledWith(PERSON, 0);
    expect(api.fetchBalances).toHaveBeenCalledWith(PERSON, 0);
  });

  it('does not leave while the microphone is open, and says why', async () => {
    const renderer = flow(fakeApi());
    await settle();
    press(renderer, 'Dictar movimientos');
    await settle();
    await wait(2_000);

    expect(pressBack()).toBe(true);

    expect(exited).not.toHaveBeenCalled();
    expect(textsOf(renderer)).toContain('Termina la grabación antes de salir.');
  });

  it('leaves when nothing is being recorded', async () => {
    flow(fakeApi());
    await settle();

    pressBack();

    expect(exited).toHaveBeenCalledTimes(1);
  });
});

describe('what the server understood', () => {
  it('shows the day, the stock and the way into «Esto fue lo que entendí» with how many wait', async () => {
    const api = fakeApi({
      fetchProposals: jest.fn(async () => ({ proposals: [WITH_NUMBER, NO_NUMBER], unreadDictations: 0, unreadableDictations: 0 })),
      fetchToday: jest.fn(async () => ({
        items: [movement('c1', { status: MovementStatus.CONFIRMED, confirmedAt: '2026-12-03T15:00:00.000Z' })],
        hasMore: false,
      })),
      fetchBalances: jest.fn(async () => ({
        items: [
          { itemKey: 'panel', itemName: 'paneles', unit: InventoryUnit.UNIT, unitOther: null, balance: 28, movedAt: '2026-12-03T15:00:00.000Z' },
        ],
        hasMore: false,
      })),
    });
    const renderer = flow(api);
    await settle();

    expect(hasButton(renderer, 'Ver los 2 movimientos que entendí')).toBe(true);
    const words = textsOf(renderer);
    expect(words).toContain('Salida · 12 unidades · paneles · mesa 3');
    expect(words).toContain('paneles · 28 unidades');
  });

  it('lists each proposal with its kind in words, quantity and unit, item and place; a missing number says so', async () => {
    const renderer = flow(
      fakeApi({
        fetchProposals: jest.fn(async () => ({ proposals: [NO_NUMBER, WITH_NUMBER], unreadDictations: 0, unreadableDictations: 0 })),
      }),
    );
    await settle();
    press(renderer, 'Ver los 2');

    const words = textsOf(renderer);
    expect(words).toContain('Esto fue lo que entendí');
    expect(words).toContain('Salida');
    expect(words).toContain('12 unidades');
    expect(words).toContain('paneles');
    expect(words).toContain('mesa 3');
    expect(words).toContain('Falta la cantidad');
    expect(words).toContain('Falta la cantidad en 1 movimiento. Toca Editar.');
    // Never a number the person did not say.
    expect(words.join(' ')).not.toMatch(/\b0\b/);
  });

  it('«Guardar todo» waits for the number she types, then sends exactly what is shown', async () => {
    const api = fakeApi({
      fetchProposals: jest.fn(async () => ({ proposals: [NO_NUMBER, WITH_NUMBER], unreadDictations: 0, unreadableDictations: 0 })),
    });
    const renderer = flow(api);
    await settle();
    press(renderer, 'Ver los 2');
    expect(isDisabled(renderer, 'Guardar todo')).toBe(true);

    press(renderer, 'Editar');
    const field = renderer.root.findByProps({ testID: EDIT_QUANTITY_TEST_ID });
    act(() => field.props.onChangeText('3'));
    press(renderer, 'Listo');

    expect(textsOf(renderer)).toContain('3 cuñete');
    expect(isDisabled(renderer, 'Guardar todo')).toBe(false);
    press(renderer, 'Guardar todo');
    await settle();

    expect(api.confirm).toHaveBeenCalledTimes(1);
    expect(api.confirm).toHaveBeenCalledWith(PERSON, {
      confirm: [
        expect.objectContaining({ id: PINTURA, quantity: 3, unit: InventoryUnit.OTHER, unitOther: 'cuñete', place: 'bloque 2' }),
        expect.objectContaining({ id: PANELES, quantity: 12, unit: InventoryUnit.UNIT }),
      ],
      discard: [],
    });
    expect(textsOf(renderer)).toContain('Guardado');
    expect(textsOf(renderer)).toContain('Guardaste 2 movimientos.');
  });

  it('an edit changes the quantity, the unit, the item, the kind and where; «Cancelar» changes nothing', async () => {
    const api = fakeApi({
      fetchProposals: jest.fn(async () => ({ proposals: [WITH_NUMBER], unreadDictations: 0, unreadableDictations: 0 })),
    });
    const renderer = flow(api);
    await settle();
    press(renderer, 'Ver el movimiento');

    press(renderer, 'Editar');
    act(() => renderer.root.findByProps({ testID: EDIT_QUANTITY_TEST_ID }).props.onChangeText('2,5'));
    act(() => renderer.root.findByProps({ accessibilityLabel: 'rollo' }).props.onPress());
    act(() => renderer.root.findByProps({ accessibilityLabel: 'Devolución' }).props.onPress());
    const [item, place] = renderer.root.findAllByType(TextInput).filter(input => input.props.accessibilityLabel !== 'Cantidad');
    act(() => item.props.onChangeText('Cables'));
    act(() => place.props.onChangeText('almacén'));
    press(renderer, 'Listo');

    expect(textsOf(renderer)).toEqual(expect.arrayContaining(['Devolución', '2,5 rollos', 'Cables', 'almacén']));

    press(renderer, 'Editar');
    act(() => renderer.root.findByProps({ testID: EDIT_QUANTITY_TEST_ID }).props.onChangeText('99'));
    press(renderer, 'Cancelar');
    expect(textsOf(renderer)).toContain('2,5 rollos');
  });

  it('«Listo» in the editor does not keep a row without its number: it says what is missing', async () => {
    const renderer = flow(
      fakeApi({ fetchProposals: jest.fn(async () => ({ proposals: [NO_NUMBER], unreadDictations: 0, unreadableDictations: 0 })) }),
    );
    await settle();
    press(renderer, 'Ver el movimiento');
    press(renderer, 'Editar');

    press(renderer, 'Listo');

    expect(textsOf(renderer)).toContain('Pon la cantidad: un número mayor que cero.');
    expect(textsOf(renderer)).toContain('Editar movimiento');
  });

  it('a discarded row is not shown, and goes to the server as a discard with what she keeps', async () => {
    const api = fakeApi({
      fetchProposals: jest.fn(async () => ({ proposals: [WITH_NUMBER, movement(CABLE, { itemName: 'cable', itemKey: 'cable', quantity: 2 })], unreadDictations: 0, unreadableDictations: 0 })),
    });
    const renderer = flow(api);
    await settle();
    press(renderer, 'Ver los 2');

    press(renderer, 'Descartar');
    expect(textsOf(renderer)).not.toContain('paneles');
    press(renderer, 'Guardar todo');
    await settle();

    expect(api.confirm).toHaveBeenCalledWith(PERSON, {
      confirm: [expect.objectContaining({ id: CABLE })],
      discard: [PANELES],
    });
    expect(textsOf(renderer)).toContain('Guardaste 1 movimiento. Descartaste 1.');
  });

  it('with no signal it says so, keeps what she did and does not pretend it saved', async () => {
    const api = fakeApi({
      fetchProposals: jest.fn(async () => ({ proposals: [WITH_NUMBER], unreadDictations: 0, unreadableDictations: 0 })),
      confirm: jest.fn(async () => {
        throw new AppError('NETWORK');
      }),
    });
    const renderer = flow(api);
    await settle();
    press(renderer, 'Ver el movimiento');

    press(renderer, 'Guardar todo');
    await settle();

    expect(textsOf(renderer)).toContain('Para guardar necesitas señal.');
    expect(textsOf(renderer)).toContain('Esto fue lo que entendí');
    expect(textsOf(renderer)).not.toContain('Guardado');
    expect(isDisabled(renderer, 'Guardar todo')).toBe(false);
  });

  it('a server that refused says it could not save, in plain words', async () => {
    const api = fakeApi({
      fetchProposals: jest.fn(async () => ({ proposals: [WITH_NUMBER], unreadDictations: 0, unreadableDictations: 0 })),
      confirm: jest.fn(async () => {
        throw new AppError('SERVER_ERROR');
      }),
    });
    const renderer = flow(api);
    await settle();
    press(renderer, 'Ver el movimiento');

    press(renderer, 'Guardar todo');
    await settle();

    expect(textsOf(renderer)).toContain('No se pudo guardar. Intenta de nuevo.');
  });

  it('the back arrow goes one step back: from the editor to the rows, from the rows to the screen, then out', async () => {
    const renderer = flow(
      fakeApi({ fetchProposals: jest.fn(async () => ({ proposals: [WITH_NUMBER], unreadDictations: 0, unreadableDictations: 0 })) }),
    );
    await settle();
    press(renderer, 'Ver el movimiento');
    press(renderer, 'Editar');

    pressBack();
    expect(textsOf(renderer)).toContain('Esto fue lo que entendí');
    pressBack();
    expect(textsOf(renderer)).toContain('Movimientos de hoy');
    pressBack();
    expect(exited).toHaveBeenCalledTimes(1);
  });

  it('saving asks the day and the stock again, and «Guardado» goes back to the screen', async () => {
    const api = fakeApi({
      fetchProposals: jest.fn(async () => ({ proposals: [WITH_NUMBER], unreadDictations: 0, unreadableDictations: 0 })),
    });
    const renderer = flow(api);
    await settle();
    press(renderer, 'Ver el movimiento');
    press(renderer, 'Guardar todo');
    await settle();

    expect(api.fetchToday).toHaveBeenCalledTimes(2);
    expect(api.fetchBalances).toHaveBeenCalledTimes(2);
    press(renderer, 'Listo');

    expect(textsOf(renderer)).toContain('Movimientos de hoy');
  });
});

describe('after the recording is sent', () => {
  async function sentWith(answer: { proposals: InventoryMovement[]; unreadDictations: number; unreadableDictations: number }) {
    createDictationQueue(phone.db).forOwner(PERSON).enqueue({
      id: 'd9',
      ownerId: PERSON,
      spokenAt: '2026-12-03T17:00:00.000Z',
      relPath: 'onsite/media/d9.m4a',
      mime: 'audio/mp4',
      size: 10,
    });
    const api = fakeApi();
    const renderer = flow(api);
    await settle();
    expect(textsOf(renderer).join(' ')).toContain('1 grabación esperando señal.');
    api.fetchProposals.mockResolvedValue(answer);
    // The outbox sent it: the queue is empty, and the screen looks again within a few seconds.
    createDictationQueue(phone.db).forOwner(PERSON).remove('d9');
    await wait(4_500);
    return { renderer, api };
  }

  it('asks what the server made of it and offers the movements it proposed', async () => {
    const { renderer, api } = await sentWith({ proposals: [WITH_NUMBER], unreadDictations: 0, unreadableDictations: 0 });

    expect(api.fetchProposals).toHaveBeenCalledTimes(2);
    expect(hasButton(renderer, 'Ver el movimiento que entendí')).toBe(true);
    expect(buttonLabels(renderer).join(' ')).not.toContain('Guardar todo');
  });

  it('says it understood nothing when the server proposed nothing', async () => {
    const { renderer } = await sentWith({ proposals: [], unreadDictations: 0, unreadableDictations: 0 });

    expect(textsOf(renderer)).toContain('No entendí ningún movimiento. Prueba otra vez, más cerca.');
  });

  it('says a recording could not be read yet, and tries again by itself', async () => {
    const { renderer } = await sentWith({ proposals: [], unreadDictations: 1, unreadableDictations: 0 });

    expect(textsOf(renderer)).toContain('Una grabación todavía no se pudo leer. Se intenta de nuevo sola.');
    expect(textsOf(renderer)).not.toContain('No entendí ningún movimiento. Prueba otra vez, más cerca.');
  });

  it('a recording the server gave up after three tries is said once, out of the queue, and not the «no entendí» line', async () => {
    const { renderer } = await sentWith({ proposals: [], unreadDictations: 0, unreadableDictations: 1 });

    expect(textsOf(renderer)).toContain('No pudimos entender esta grabación. Díctala de nuevo.');
    expect(textsOf(renderer)).not.toContain('No entendí ningún movimiento. Prueba otra vez, más cerca.');
    expect(queued()).toEqual([]);
  });

  it('dictating again clears that line', async () => {
    const api = fakeApi({
      fetchProposals: jest.fn(async () => ({ proposals: [], unreadDictations: 0, unreadableDictations: 1 })),
    });
    const renderer = flow(api);
    await settle();
    expect(textsOf(renderer)).toContain('No pudimos entender esta grabación. Díctala de nuevo.');

    press(renderer, 'Dictar movimientos');
    await settle();
    await wait(2_000);
    press(renderer, 'Terminar');
    await settle();
    await wait(1_500);

    expect(textsOf(renderer)).not.toContain('No pudimos entender esta grabación. Díctala de nuevo.');
  });

  it('a recording the server refused for good stays with its reason until she lets it go', async () => {
    createDictationQueue(phone.db).forOwner(PERSON).enqueue({
      id: 'd8',
      ownerId: PERSON,
      spokenAt: '2026-12-03T17:00:00.000Z',
      relPath: 'onsite/media/d8.m4a',
      mime: 'audio/mp4',
      size: 10,
    });
    createDictationQueue(phone.db).forOwner(PERSON).markRefused('d8', 'not_allowed' as never);
    const renderer = flow(fakeApi());
    await settle();

    expect(textsOf(renderer)).toContain('Una grabación no se pudo enviar. No tienes una obra asignada para dictar.');
    press(renderer, 'Descartar la grabación');
    await settle();

    expect(createDictationQueue(phone.db).forOwner(PERSON).refused()).toEqual([]);
    expect(textsOf(renderer).join(' ')).not.toContain('no se pudo enviar');
  });
});
