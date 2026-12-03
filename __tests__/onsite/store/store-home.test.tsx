/**
 * @jest-environment node
 *
 * The storekeeper's home and the store's report (H5, H6b): the report by
 * voice one tap away, with its four points; sending returns home; only what
 * has a real source is drawn — no material in or out, no visitors, no counts.
 */
import fs from 'fs';
import React from 'react';
import { BackHandler } from 'react-native';
import { act } from 'react-test-renderer';
import type TestRenderer from 'react-test-renderer';
import { StorePoint } from '~/features/reports/checklist';
import type { OutboxEntry } from '~/features/reports/outbox';
import { ReviewStatus } from '~/features/reports/review';
import { MediaKind, ReportMoment, ReportType } from '~/features/reports/types';
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import { PendingCapturesProvider } from '../../../src/onsite/home/pending-captures';
import {
  SignOutProvider,
  useSignOutState,
} from '../../../src/onsite/home/sign-out';
import type { ReportDeps } from '../../../src/onsite/home/use-report';
import { CaptureExtension } from '../../../src/onsite/outbox/files';
import { createCaptureKeeper } from '../../../src/onsite/report/capture-keeper';
import { HomeHold } from '../../../src/onsite/home/use-my-project';
import { SENT_CARD_HOLD_MS } from '../../../src/onsite/home/use-report-home';
import type { OutboxSnapshot } from '../../../src/onsite/outbox/outbox-controller';
import { StoreHome } from '../../../src/onsite/store/StoreHome';
import type { StoreHomeProps } from '../../../src/onsite/store/StoreHome';
import { OWNER } from '../../../test-support/outbox-rules';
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

// --- the outbox, as a store the test moves -----------------------------------
const QUIET: OutboxSnapshot = {
  pendingMine: 0,
  sendingNow: false,
  lastError: null,
  othersWaiting: 0,
  countsKnown: true,
};
let mockSnapshot: OutboxSnapshot = QUIET;
const mockOutboxListeners = new Set<() => void>();
const mockSendNow = jest.fn();
const mockAfterCapture = jest.fn();
function setSnapshot(next: OutboxSnapshot) {
  mockSnapshot = next;
  act(() => {
    mockOutboxListeners.forEach(listener => listener());
  });
}
jest.mock('../../../src/onsite/outbox/useOutbox', () => {
  const { useEffect: useEffectMock, useReducer } = jest.requireActual('react');
  return {
    useOutbox: () => {
      const [, force] = useReducer((n: number) => n + 1, 0);
      useEffectMock(() => {
        mockOutboxListeners.add(force);
        return () => {
          mockOutboxListeners.delete(force);
        };
      }, []);
      return {
        snapshot: mockSnapshot,
        sendNow: mockSendNow,
        afterCapture: mockAfterCapture,
      };
    },
  };
});

// --- the hold: what the home asks of the project provider --------------------
const mockHold = { held: [] as HomeHold[], now: jest.fn() };
jest.mock('../../../src/onsite/home/use-my-project', () => ({
  HomeHold: jest.requireActual('../../../src/onsite/home/use-my-project').HomeHold,
  useProjectHold: (level: HomeHold) => {
    mockHold.held.push(level);
    return mockHold.now;
  },
}));

const mockCamera: { props: Record<string, unknown> | null } = { props: null };
jest.mock('../../../src/onsite/report/PhotoCaptureScreen', () => {
  const { Text } = jest.requireActual('react-native');
  const ReactMock = jest.requireActual('react');
  return {
    PhotoCaptureScreen: (props: Record<string, unknown>) => {
      mockCamera.props = props;
      return ReactMock.createElement(Text, null, 'CAMERA');
    },
  };
});

interface SoundFake {
  __isRecording(): boolean;
  __reset(): void;
}
const sound: SoundFake = require('react-native-nitro-sound');

const PROJECT = { id: 'p1', code: '0054', name: 'Magangué Occidente' };
const STOREKEEPER: User = {
  id: OWNER,
  email: 'luis@example.com',
  name: 'Luis',
  role: UserRole.STOREKEEPER,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};
/** 5:20 p. m. in Bogotá: the store's report of the day. */
const AFTERNOON = Date.parse('2026-12-01T22:20:00.000Z');

let phone: Phone;
let ids: number;
let failOpen: boolean;
let backHandlers: Array<() => boolean | null | undefined>;

function deps(): ReportDeps {
  return {
    open: () => {
      if (failOpen) throw new Error('disk I/O error');
      return { store: phone.unbound, files: phone.files };
    },
    freeBytes: async () => 1_000_000_000,
    recorder: {
      files: phone.files,
      newId: () => {
        ids += 1;
        return `m${ids}`;
      },
      mayRecord: async () => true,
    },
  };
}

function storeHome(overrides: Partial<StoreHomeProps> = {}) {
  const callbacks = {
    onOpenJornada: jest.fn(),
    onOpenGuide: jest.fn(),
    onOpenAvisos: jest.fn(),
    onOpenRecord: jest.fn(),
  };
  const renderer = render(
    <PendingCapturesProvider>
      <StoreHome
        user={STOREKEEPER}
        project={PROJECT}
        attendance={null}
        signingOut={false}
        {...callbacks}
        deps={deps()}
        {...overrides}
      />
    </PendingCapturesProvider>,
  );
  return { renderer, ...callbacks };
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

function isDisabled(
  renderer: TestRenderer.ReactTestRenderer,
  label: string,
): boolean {
  return Boolean(
    findButton(renderer, label).props.accessibilityState?.disabled,
  );
}

function pressBack(): boolean | null | undefined {
  let handled: boolean | null | undefined = false;
  act(() => {
    handled = backHandlers[backHandlers.length - 1]();
  });
  return handled;
}

/** Opens the store's report and records a voice note of five seconds. */
async function recorded(renderer: TestRenderer.ReactTestRenderer) {
  press(renderer, 'REPORTE DE AUDIO');
  await settle();
  press(renderer, 'AUDIO');
  await settle();
  await wait(5_000);
  press(renderer, '0:05');
  await settle();
  await wait(1_500);
}

async function storedEntries(): Promise<OutboxEntry[]> {
  return phone.store.list();
}

beforeEach(() => {
  jest.useFakeTimers({
    now: AFTERNOON,
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });
  phone = newPhone();
  ids = 0;
  failOpen = false;
  mockSnapshot = QUIET;
  mockOutboxListeners.clear();
  mockCamera.props = null;
  mockHold.held = [];
  mockHold.now.mockClear();
  mockSendNow.mockReset().mockResolvedValue(undefined);
  mockAfterCapture.mockReset().mockResolvedValue(undefined);
  sound.__reset();
  backHandlers = [];
  jest
    .spyOn(BackHandler, 'addEventListener')
    .mockImplementation((_event, handler) => {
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

describe('the storekeeper’s home', () => {
  it('the store’s report is its one action, then Jornada, Avisos and Mi registro', async () => {
    const { renderer } = storeHome();
    await settle();
    expect(textsOf(renderer).slice(0, 4)).toEqual([
      'L',
      'Almacenista',
      '0054 · Magangué Occidente',
      'Reporte del almacén',
    ]);
    expect(buttonLabels(renderer)).toEqual([
      'REPORTE DE AUDIO. Cómo va el almacén',
      'Jornada. Marca tu entrada y tu salida',
      'Avisos. Todo enviado',
      'Mi registro. Lo que registra la app y tu cuenta',
      // After the cards, and before «Foto del día» where there is one: the spoken inventory's one action.
      'Dictar movimientos',
    ]);
  });

  it('draws nothing without a source: no material in or out, no visitors, no count of movements', async () => {
    const { renderer } = storeHome();
    await settle();
    const words = [...textsOf(renderer), ...buttonLabels(renderer)].join(' ');
    expect(words).not.toMatch(/ENTRA|SALE|VISITANTES|DESCONOCIDOS/);
    // «Inventario» only offers to dictate: it counts nothing it was not told.
    expect(words).not.toMatch(/registraste|entradas|salidas/i);
    expect(words.match(/movimiento/gi)).toHaveLength(2);
    expect(words.replace('0054', '')).not.toMatch(/\d/);
  });

  it('its cards open their screens', async () => {
    const { renderer, onOpenJornada, onOpenAvisos, onOpenRecord } =
      storeHome();
    await settle();
    press(renderer, 'Jornada');
    press(renderer, 'Avisos');
    press(renderer, 'Mi registro');
    expect(onOpenJornada).toHaveBeenCalledTimes(1);
    expect(onOpenAvisos).toHaveBeenCalledTimes(1);
    expect(onOpenRecord).toHaveBeenCalledTimes(1);
  });
});

describe('the store’s report', () => {
  it('opens in one tap: AUDIO, FOTO and ENVIAR, its four points in the shared words, and «Qué contar»', async () => {
    const { renderer, onOpenGuide } = storeHome();
    await settle();
    press(renderer, 'REPORTE DE AUDIO');
    await settle();
    // The back arrow's glyph (Feather, private use area) is not a word.
    const words = textsOf(renderer).filter(
      text => !/^[\uE000-\uF8FF]+$/.test(text),
    );
    expect(words.slice(0, 2)).toEqual([
      'Reporte del almacén',
      '0054 · Magangué Occidente',
    ]);
    expect(buttonLabels(renderer)).toEqual([
      'Volver',
      'AUDIO. Toca y habla',
      'FOTO',
      'ENVIAR',
      'Qué contar. Movimientos · Por agotarse · Lo que llega · Novedades',
    ]);
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Cuenta',
        'Qué entró y salió que no registraste',
        'Qué está por agotarse',
        'Qué se espera que llegue',
        'Faltantes, daños o algo que no cuadra',
      ]),
    );
    expect(isDisabled(renderer, 'ENVIAR')).toBe(true);
    press(renderer, 'Qué contar');
    expect(onOpenGuide).toHaveBeenCalledWith(
      ReportMoment.AFTERNOON,
      ReportType.STORE,
    );
  });

  it('sending returns home, which says how the report stands', async () => {
    const { renderer } = storeHome();
    await settle();
    await recorded(renderer);
    press(renderer, 'ENVIAR');
    await settle();

    const [stored] = await storedEntries();
    expect(stored.capturing).toBe(false);
    expect(stored.submission.projectId).toBe('p1');
    expect(mockSendNow).toHaveBeenCalledTimes(1);
    expect(hasButton(renderer, 'Volver')).toBe(false);
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Reporte del almacén',
        'Guardado. Se envía solo cuando haya señal.',
        'a 0054 · Magangué Occidente · 1 audio',
      ]),
    );
    expect(hasButton(renderer, 'REPORTE DE AUDIO. Cómo va el almacén')).toBe(
      true,
    );
  });

  it('after sending, «Entendí» and «Te faltó contar» read the store’s review with its own titles', async () => {
    const { renderer } = storeHome();
    await settle();
    await recorded(renderer);
    press(renderer, 'ENVIAR');
    await settle();
    const [stored] = await storedEntries();
    await phone.store.update(stored.submission.id, entry => {
      entry.needsReview = false;
      entry.review = {
        status: ReviewStatus.REVIEWED,
        covered: [
          StorePoint.MOVEMENTS,
          StorePoint.RUNNING_LOW,
          StorePoint.EXPECTED,
        ],
        missing: [StorePoint.ISSUES],
        inaudible: false,
        prompt: null,
        summary: [],
        plan: [],
        tomorrowPlan: [],
        unusablePhotoIds: [],
      };
    });
    setSnapshot({ ...QUIET, pendingMine: 1 });
    await settle();
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Entendí',
        '✓ Movimientos',
        '✓ Por agotarse',
        '✓ Lo que llega',
        'Te faltó contar',
        'Novedades',
      ]),
    );
  });

  it('back while recording stays and says why; back once it is kept goes home, and the report waits there', async () => {
    const { renderer } = storeHome();
    await settle();
    press(renderer, 'REPORTE DE AUDIO');
    await settle();
    press(renderer, 'AUDIO');
    await settle();
    await wait(2_000);

    expect(pressBack()).toBe(true);
    press(renderer, 'Volver');
    expect(textsOf(renderer)).toContain('Termina la grabación antes de salir.');
    expect(textsOf(renderer)).toContain('Reporte del almacén');
    expect(sound.__isRecording()).toBe(true);

    await wait(3_000);
    press(renderer, '0:05');
    await settle();
    await wait(1_500);
    expect(pressBack()).toBe(true);
    await settle();
    expect(
      hasButton(renderer, 'REPORTE DE AUDIO. Guardado: 1 audio (0:05)'),
    ).toBe(true);

    // The same report when it opens again: ENVIAR takes it.
    press(renderer, 'REPORTE DE AUDIO');
    await settle();
    expect(isDisabled(renderer, 'ENVIAR')).toBe(false);
    expect((await storedEntries()).map(entry => entry.media.length)).toEqual([
      1,
    ]);
  });

  it('what is captured holds the project and the home, as on the resident’s home', async () => {
    const { renderer } = storeHome();
    await settle();
    await recorded(renderer);
    expect(mockHold.held[mockHold.held.length - 1]).toBe(HomeHold.REPORT);
  });

  it('its screen open, even empty, holds the project and the home, as the camera does (M3)', async () => {
    const { renderer } = storeHome();
    await settle();
    expect(mockHold.held.at(-1)).toBe(HomeHold.NONE);
    press(renderer, 'REPORTE DE AUDIO');
    await settle();
    expect(mockHold.held.at(-1)).toBe(HomeHold.REPORT);
    press(renderer, 'Volver');
    await settle();
    expect(mockHold.held.at(-1)).toBe(HomeHold.NONE);
  });

  it('after ENVIAR the home still holds a moment, so «Enviado» is seen before a waiting change applies (M2)', async () => {
    const { renderer } = storeHome();
    await settle();
    await recorded(renderer);
    press(renderer, 'ENVIAR');
    await settle();
    expect(hasButton(renderer, 'Volver')).toBe(false);
    expect(mockHold.held.at(-1)).toBe(HomeHold.REPORT);
    await wait(SENT_CARD_HOLD_MS);
    expect(mockHold.held.at(-1)).toBe(HomeHold.NONE);
  });

  it('FOTO opens the camera over the report, and the photo goes in it', async () => {
    const { renderer } = storeHome();
    await settle();
    press(renderer, 'REPORTE DE AUDIO');
    await settle();
    press(renderer, 'FOTO');
    expect(textsOf(renderer)).toEqual(['CAMERA']);
    const tmpPath = phone.captureFile('ph1', 'jpeg bytes');
    const onPhoto = mockCamera.props?.onPhoto as (
      photo: unknown,
      openedAt: Date,
    ) => void;
    act(() => {
      onPhoto(
        { kind: MediaKind.PHOTO, mediaId: 'ph1', tmpPath, mime: 'image/jpeg' },
        new Date(AFTERNOON),
      );
    });
    await settle();
    expect(textsOf(renderer)).toContain('Reporte del almacén');
    expect(hasButton(renderer, 'FOTO · 1')).toBe(true);
  });

  it('a recording under way on the report is stopped and kept before a sign-out goes ahead', async () => {
    const order: string[] = [];
    const signOut = jest.fn(async () => {
      order.push(`signOut:${(await storedEntries()).length}`);
    });
    const runner: { run: () => Promise<void> } = { run: async () => undefined };
    function Trigger(): null {
      runner.run = useSignOutState(signOut).run;
      return null;
    }
    const renderer = render(
      <PendingCapturesProvider>
        <SignOutProvider signOut={signOut}>
          <Trigger />
          <StoreHome
            user={STOREKEEPER}
            project={PROJECT}
            attendance={null}
            signingOut={false}
            onOpenJornada={jest.fn()}
            onOpenGuide={jest.fn()}
            onOpenAvisos={jest.fn()}
            onOpenRecord={jest.fn()}
            deps={deps()}
          />
        </SignOutProvider>
      </PendingCapturesProvider>,
    );
    await settle();
    press(renderer, 'REPORTE DE AUDIO');
    await settle();
    press(renderer, 'AUDIO');
    await settle();
    await wait(4_000);
    expect(sound.__isRecording()).toBe(true);

    await act(async () => {
      const done = runner.run();
      await jest.advanceTimersByTimeAsync(100);
      await done;
    });
    await settle();
    expect(sound.__isRecording()).toBe(false);
    expect(order).toEqual(['signOut:1']);
  });
});

describe('a capture the phone could not keep, seen from the store’s home (M4)', () => {
  /** A voice note on the store's report that could not be kept; then back home. */
  async function failedThenHome() {
    const view = storeHome();
    await settle();
    press(view.renderer, 'REPORTE DE AUDIO');
    await settle();
    press(view.renderer, 'AUDIO');
    await settle();
    await wait(5_000);
    failOpen = true;
    press(view.renderer, '0:05');
    await settle();
    press(view.renderer, 'Volver');
    await settle();
    expect(textsOf(view.renderer)).toContain('Reporte del almacén');
    return view;
  }

  it('the home shows it with «Reintentar» and «Descartar audio», and «Reintentar» works from there', async () => {
    const { renderer } = await failedThenHome();
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'No se pudo guardar en el teléfono. Toca «Reintentar».',
        'Tu audio de 0:05 sigue aquí.',
      ]),
    );
    expect(hasButton(renderer, 'Reintentar')).toBe(true);
    expect(hasButton(renderer, 'Descartar audio')).toBe(true);

    failOpen = false;
    press(renderer, 'Reintentar');
    await settle();
    expect(hasButton(renderer, 'Reintentar')).toBe(false);
    expect(
      hasButton(renderer, 'REPORTE DE AUDIO. Guardado: 1 audio (0:05)'),
    ).toBe(true);
    expect((await storedEntries())[0].media).toHaveLength(1);
  });

  it('«Descartar» from the home lets it go there', async () => {
    const { renderer } = await failedThenHome();
    failOpen = false;
    const tmp = phone.files.tmpPathFor('m1', CaptureExtension.M4A);
    press(renderer, 'Descartar audio');
    await wait(1_500);
    press(renderer, 'Sí, descartar');
    await settle();
    expect(hasButton(renderer, 'Reintentar')).toBe(false);
    expect(hasButton(renderer, 'REPORTE DE AUDIO. Cómo va el almacén')).toBe(
      true,
    );
    expect(fs.existsSync(tmp)).toBe(false);
  });

  it('what a «Descartar» from the home ended in is said on the home: a capture a report already holds was kept', async () => {
    const { renderer } = await failedThenHome();
    failOpen = false;
    // Another try kept the same capture meanwhile.
    await act(async () => {
      await createCaptureKeeper({
        open: () => ({ store: phone.unbound, files: phone.files }),
        afterCapture: async () => undefined,
        freeBytes: async () => 1_000_000_000,
      }).keep(
        {
          kind: MediaKind.AUDIO,
          mediaId: 'm1',
          tmpPath: phone.files.tmpPathFor('m1', CaptureExtension.M4A),
          mime: 'audio/mp4',
          durationS: 5,
        },
        {
          ownerId: OWNER,
          projectId: 'p1',
          location: null,
          startedAt: new Date(AFTERNOON),
        },
      );
    });
    await settle();
    press(renderer, 'Descartar audio');
    await wait(1_500);
    press(renderer, 'Sí, descartar');
    await settle();
    expect(
      hasButton(renderer, 'REPORTE DE AUDIO. Ya estaba guardado en el reporte.'),
    ).toBe(true);
    expect(hasButton(renderer, 'Reintentar')).toBe(false);
  });
});
