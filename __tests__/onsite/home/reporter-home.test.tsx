/**
 * @jest-environment node
 */
import fs from 'fs';
import React from 'react';
import { BackHandler, ScrollView, StyleSheet } from 'react-native';
import { act } from 'react-test-renderer';
import type TestRenderer from 'react-test-renderer';
import { SyncStage } from '~/features/reports/outbox';
import type { OutboxEntry } from '~/features/reports/outbox';
import { ChecklistItem, SafetyPoint } from '~/features/reports/checklist';
import { ReviewStatus } from '~/features/reports/review';
import { MediaKind, ReportMoment, ReportType } from '~/features/reports/types';
import { JORNADA_COLORS } from '../../../src/ui/tokens';
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import { ReporterHome } from '../../../src/onsite/home/ReporterHome';
import {
  CARDS_GAP_DP,
  CASA_CARDS_TEST_ID,
} from '../../../src/onsite/home/HomeCards';
import type { ReporterHomeProps } from '../../../src/onsite/home/ReporterHome';
import {
  PendingCapturesProvider,
  usePendingCaptures,
} from '../../../src/onsite/home/pending-captures';
import type { PendingCaptures } from '../../../src/onsite/home/pending-captures';
import {
  SignOutProvider,
  useSignOutState,
} from '../../../src/onsite/home/sign-out';
import type { ReportDeps } from '../../../src/onsite/home/use-report';
import { HomeHold } from '../../../src/onsite/home/use-my-project';
import {
  KEEP_HOLD_MAX_MS,
  SENT_CARD_HOLD_MS,
} from '../../../src/onsite/home/use-report-home';
import { CaptureExtension } from '../../../src/onsite/outbox/files';
import {
  createCaptureKeeper,
  DiscardOutcome,
  KeepStatus,
  PendingReason,
} from '../../../src/onsite/report/capture-keeper';
import type { PendingCapture } from '../../../src/onsite/report/capture-keeper';
import { CaptureFailure } from '~/features/reports/report-screen';
import { CAPTURE_TEXTS } from '../../../src/onsite/report/texts';
import { OutboxProblemKind } from '../../../src/onsite/outbox/outbox-controller';
import type { OutboxSnapshot } from '../../../src/onsite/outbox/outbox-controller';
import { OWNER, submission } from '../../../test-support/outbox-rules';
import {
  buttonLabels,
  findButton,
  hasButton,
  PHONE,
  press,
  render,
  rerender,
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

// --- the project hold: what the home asks of the project provider -----------
const mockHold = { held: [] as HomeHold[], now: jest.fn() };
jest.mock('../../../src/onsite/home/use-my-project', () => ({
  HomeHold: jest.requireActual('../../../src/onsite/home/use-my-project').HomeHold,
  useProjectHold: (level: HomeHold) => {
    mockHold.held.push(level);
    return mockHold.now;
  },
}));

// --- the camera: the real one is the photo task's; here, its props ---------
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
  __stopLate(value: boolean): void;
  __finishStop(tail?: string): void;
}
const sound: SoundFake = require('react-native-nitro-sound');

const PROJECT = { id: 'p1', code: '0054', name: 'Magangué Occidente' };
const USER: User = {
  id: OWNER,
  email: 'ana@example.com',
  name: 'Ana',
  role: UserRole.RESIDENT,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};
/** 12:20 p. m. in Bogotá: the midday report. */
const MIDDAY = Date.parse('2026-12-01T17:20:00.000Z');

let phone: Phone;
let failOpen: boolean;
let allowMicrophone: boolean;
let ids: number;
let backHandlers: Array<() => boolean | null | undefined>;

function deps(overrides: Partial<ReportDeps> = {}): ReportDeps {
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
      mayRecord: async () => allowMicrophone,
    },
    ...overrides,
  };
}

function home(props: Partial<ReporterHomeProps> = {}) {
  const callbacks = {
    onOpenJornada: jest.fn(),
    onOpenGuide: jest.fn(),
    onOpenAvisos: jest.fn(),
    onOpenRecord: jest.fn(),
  };
  const given = deps();
  const tree = (shown: boolean, user: User = USER) => (
    <PendingCapturesProvider>
      {shown ? (
        <ReporterHome
          type={ReportType.SITE}
          user={user}
          project={PROJECT}
          attendance={null}
          signingOut={false}
          {...callbacks}
          deps={given}
          {...props}
        />
      ) : null}
    </PendingCapturesProvider>
  );
  const renderer = render(tree(true));
  return {
    renderer,
    ...callbacks,
    /** The home goes away, or comes back (for `user`), under the same app. */
    show: (shown: boolean, user?: User) =>
      rerender(renderer, tree(shown, user)),
  };
}

/** Lets the file system, SQLite and the promises between them finish. */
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

function flat(node: TestRenderer.ReactTestInstance): Record<string, unknown> {
  const { style } = node.props;
  return (StyleSheet.flatten(
    typeof style === 'function' ? style({ pressed: false }) : style,
  ) ?? {}) as Record<string, unknown>;
}

function isDisabled(
  renderer: TestRenderer.ReactTestRenderer,
  label: string,
): boolean {
  return Boolean(
    findButton(renderer, label).props.accessibilityState?.disabled,
  );
}

async function storedEntries(): Promise<OutboxEntry[]> {
  return phone.store.list();
}

beforeEach(() => {
  jest.useFakeTimers({
    now: MIDDAY,
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });
  phone = newPhone();
  failOpen = false;
  allowMicrophone = true;
  ids = 0;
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

describe('ReporterHome: what it shows before anything is said', () => {
  it('the avatar, role, project and report of the moment on top; AUDIO, FOTO and ENVIAR; then the soft cards and the floating bar', async () => {
    const { renderer } = home();
    await settle();

    expect(textsOf(renderer).slice(0, 4)).toEqual([
      'A',
      'Residente',
      '0054 · Magangué Occidente',
      'Reporte del mediodía',
    ]);
    expect(buttonLabels(renderer)).toEqual([
      'AUDIO. Toca y habla',
      'FOTO',
      'ENVIAR',
      'Qué contar. Logrado · Sigue · Personal · Materiales · Frenos',
      'Jornada. Marca tu entrada y tu salida',
      'Avisos',
      'Mi registro',
    ]);
    // Nothing said yet: ENVIAR waits for something to send, never for a review or the signal.
    expect(isDisabled(renderer, 'ENVIAR')).toBe(true);
    expect(isDisabled(renderer, 'FOTO')).toBe(false);
  });

  it('keeps at least 16 dp between ENVIAR and the first card', async () => {
    const { renderer } = home();
    await settle();
    const cards = renderer.root.find(
      node =>
        typeof node.type === 'string' &&
        node.props.testID === CASA_CARDS_TEST_ID,
    );
    expect(flat(cards).marginTop).toBe(CARDS_GAP_DP);
    expect(CARDS_GAP_DP).toBeGreaterThanOrEqual(16);
  });

  it('shows no number without a source: «Mi registro» carries no streak and no overtime', async () => {
    const { renderer } = home();
    await settle();
    const label = buttonLabels(renderer).find(text =>
      text.startsWith('Mi registro'),
    );
    expect(label).not.toMatch(/\d/);
  });

  it('the Jornada card says what the attendance snapshot holds, and opens attendance', async () => {
    const { renderer, onOpenJornada } = home({
      attendance: { profiles: 1, ownerPersonaId: 1, ownerName: 'Ana', waiting: 2 },
    });
    await settle();
    // Named, as the attendance's pair of registry cards: nothing marked yet, the marks waiting said under them.
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining(['Jornada de Ana', '2 marcas por enviar']),
    );
    expect(hasButton(renderer, 'Entrada. Marcar')).toBe(true);
    expect(hasButton(renderer, 'Salida. Marcar')).toBe(true);
    press(renderer, 'Entrada');
    press(renderer, 'Salida');
    expect(onOpenJornada).toHaveBeenCalledTimes(2);
  });

  it('what waits on the phone is the attendance’s pending banner, not a card', async () => {
    const { renderer } = home();
    await settle();
    expect(textsOf(renderer)).not.toContain('Por enviar');
    setSnapshot({ ...QUIET, pendingMine: 1 });
    await settle();
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Por enviar',
        '1 reporte guardado. Sale solo cuando haya señal.',
      ]),
    );
    setSnapshot({ ...QUIET, pendingMine: 1, sendingNow: true });
    await settle();
    expect(textsOf(renderer)).toContain('Enviando…');
  });

  it('the floating bar never covers the content: the scroll leaves room under it, above the gesture inset, at least 16 dp from the last card', async () => {
    const { renderer } = home();
    await settle();
    const bar = renderer.root.find(
      node =>
        typeof node.type === 'string' && node.props.testID === 'floating-bar',
    );
    const scroll = renderer.root.findByType(ScrollView);
    const barStyle = flat(bar);
    expect(barStyle.position).toBe('absolute');
    expect(barStyle.bottom).toBeGreaterThanOrEqual(PHONE.insets.bottom + 16);
    const padding = flat({
      props: { style: scroll.props.contentContainerStyle },
    } as TestRenderer.ReactTestInstance).paddingBottom as number;
    expect(padding).toBeGreaterThanOrEqual(
      (barStyle.bottom as number) + (barStyle.minHeight as number) + 16,
    );
  });

  it('the bar’s buttons are 56 dp targets with their word visible', async () => {
    const { renderer } = home();
    await settle();
    for (const label of ['Avisos', 'Mi registro']) {
      expect(flat(findButton(renderer, label)).minHeight).toBeGreaterThanOrEqual(
        56,
      );
      expect(textsOf(renderer)).toContain(label);
    }
  });

  it('the cards open their screens; the guide with the moment of the report', async () => {
    const { renderer, onOpenGuide, onOpenAvisos, onOpenRecord } = home();
    await settle();
    press(renderer, 'Qué contar');
    press(renderer, 'Avisos');
    press(renderer, 'Mi registro');
    expect(onOpenGuide).toHaveBeenCalledWith(
      ReportMoment.MIDDAY,
      ReportType.SITE,
    );
    expect(onOpenAvisos).toHaveBeenCalledTimes(1);
    expect(onOpenRecord).toHaveBeenCalledTimes(1);
  });
});

describe('ReporterHome: recording', () => {
  it('AUDIO records in place: the clock, the five points and «Toca para parar», and the cards step aside', async () => {
    const { renderer } = home();
    await settle();
    press(renderer, 'AUDIO');
    await settle();
    await wait(72_000);

    expect(sound.__isRecording()).toBe(true);
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Grabando',
        '1:12',
        'Toca para parar',
        'Se guarda en el teléfono mientras hablas.',
        'Cuenta',
        'Qué se logró',
        'Qué sigue',
        'Personal',
        'Materiales y equipos',
        'Qué los frena',
      ]),
    );
    expect(hasButton(renderer, 'Qué contar')).toBe(false);
    expect(hasButton(renderer, 'ENVIAR')).toBe(false);
    // Nothing sits next to the stop action: the floating bar steps aside too.
    expect(hasButton(renderer, 'Avisos')).toBe(false);
    expect(hasButton(renderer, 'Mi registro')).toBe(false);
  });

  it('a second tap inside the guard is not a stop; after it the voice note is kept and ENVIAR turns on', async () => {
    const { renderer } = home();
    await settle();
    press(renderer, 'AUDIO');
    await settle();
    await wait(1_000);
    press(renderer, '0:01');
    await settle();
    expect(sound.__isRecording()).toBe(true);

    await wait(4_000);
    press(renderer, '0:05');
    await settle();

    expect(sound.__isRecording()).toBe(false);
    expect(textsOf(renderer)).toContain('Guardado: 1 audio (0:05)');
    const [stored] = await storedEntries();
    expect(stored.capturing).toBe(true);
    expect(stored.submission.projectId).toBe('p1');
    expect(stored.media.map(item => item.kind)).toEqual([MediaKind.AUDIO]);
    expect(mockAfterCapture).toHaveBeenCalled();
    expect(isDisabled(renderer, 'ENVIAR')).toBe(false);
    expect(hasButton(renderer, 'AUDIO. Grabar segundo audio')).toBe(true);
  });

  it('AUDIO takes no tap while the microphone is opening', async () => {
    let allow: (yes: boolean) => void = () => undefined;
    const { renderer } = home({
      deps: deps({
        recorder: {
          files: phone.files,
          newId: () => 'm1',
          mayRecord: () =>
            new Promise<boolean>(resolve => {
              allow = resolve;
            }),
        },
      }),
    });
    await settle();
    press(renderer, 'AUDIO');
    await settle();
    expect(isDisabled(renderer, 'AUDIO')).toBe(true);
    allow(true);
    await settle();
    expect(sound.__isRecording()).toBe(true);
  });

  it('a microphone that is refused says where to turn it on', async () => {
    const { renderer } = home({
      deps: deps({
        recorder: {
          files: phone.files,
          newId: () => 'm1',
          mayRecord: async () => false,
        },
      }),
    });
    await settle();
    press(renderer, 'AUDIO');
    await settle();
    expect(textsOf(renderer)).toContain(
      'Sin permiso para el micrófono: abre Ajustes → Klima Onsite → Micrófono y actívalo.',
    );
    expect(sound.__isRecording()).toBe(false);
  });

  it("Android's back while recording keeps the person on the home and says why", async () => {
    const { renderer } = home();
    await settle();
    press(renderer, 'AUDIO');
    await settle();
    let handled: boolean | null | undefined = false;
    act(() => {
      handled = backHandlers[backHandlers.length - 1]();
    });
    expect(handled).toBe(true);
    expect(textsOf(renderer)).toContain('Termina la grabación antes de salir.');
    expect(sound.__isRecording()).toBe(true);
  });

  it('the home going away while recording keeps what was said', async () => {
    const { renderer } = home();
    await settle();
    press(renderer, 'AUDIO');
    await settle();
    await wait(3_000);
    act(() => renderer.unmount());
    await settle();
    const [stored] = await storedEntries();
    expect(stored.media).toHaveLength(1);
  });
});

describe('ReporterHome: a capture the phone could not keep', () => {
  async function failedVoiceNote() {
    const view = home();
    await settle();
    press(view.renderer, 'AUDIO');
    await settle();
    await wait(5_000);
    failOpen = true;
    press(view.renderer, '0:05');
    await settle();
    return view;
  }

  it('stays on the home with «Reintentar»; AUDIO and ENVIAR wait for it', async () => {
    const { renderer } = await failedVoiceNote();
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'No se pudo guardar en el teléfono. Toca «Reintentar».',
        'Tu audio de 0:05 sigue aquí.',
      ]),
    );
    expect(isDisabled(renderer, 'AUDIO')).toBe(true);
    expect(isDisabled(renderer, 'ENVIAR')).toBe(true);

    failOpen = false;
    press(renderer, 'Reintentar');
    await settle();
    expect(textsOf(renderer)).toContain('Guardado: 1 audio (0:05)');
    expect((await storedEntries())[0].media).toHaveLength(1);
  });

  it('«Descartar audio» asks first, and only «Sí, descartar» deletes it', async () => {
    const { renderer } = await failedVoiceNote();
    const tmp = phone.files.tmpPathFor('m1', CaptureExtension.M4A);
    expect(fs.existsSync(tmp)).toBe(true);

    press(renderer, 'Descartar audio');
    expect(textsOf(renderer)).toContain(
      '¿Descartar el audio de 0:05? No se puede recuperar.',
    );
    // The confirmation takes no tap for a moment: a double tap cannot answer it.
    await wait(1_500);
    press(renderer, 'No, quedármelo');
    expect(hasButton(renderer, 'Reintentar')).toBe(true);

    await wait(1_500);
    press(renderer, 'Descartar audio');
    failOpen = false;
    await wait(1_500);
    press(renderer, 'Sí, descartar');
    await settle();
    expect(hasButton(renderer, 'Reintentar')).toBe(false);
    expect(fs.existsSync(tmp)).toBe(false);
  });
});

describe('ReporterHome: FOTO', () => {
  it('opens the camera full screen, and the photo is kept in the report', async () => {
    const { renderer } = home();
    await settle();
    press(renderer, 'FOTO');
    expect(textsOf(renderer)).toEqual(['CAMERA']);
    expect(mockCamera.props?.photosSoFar).toBe(0);

    const tmpPath = phone.captureFile('ph1', 'jpeg bytes');
    const onPhoto = mockCamera.props?.onPhoto as (
      photo: unknown,
      openedAt: Date,
    ) => void;
    act(() => {
      onPhoto(
        { kind: MediaKind.PHOTO, mediaId: 'ph1', tmpPath, mime: 'image/jpeg' },
        new Date(MIDDAY),
      );
    });
    await settle();
    // On one line with its count; the count read out in words.
    expect(findButton(renderer, 'FOTO · 1').props.accessibilityHint).toBe(
      '1 foto guardada',
    );
    // A photo alone is not something said: ENVIAR still waits.
    expect(isDisabled(renderer, 'ENVIAR')).toBe(true);
  });

  it('closing the camera comes back to the home with nothing added', async () => {
    const { renderer } = home();
    await settle();
    press(renderer, 'FOTO');
    act(() => {
      (mockCamera.props?.onClose as () => void)();
    });
    expect(hasButton(renderer, 'FOTO')).toBe(true);
    expect(await storedEntries()).toEqual([]);
  });
});

describe('ReporterHome: ENVIAR', () => {
  async function saidSomething() {
    const view = home();
    await settle();
    press(view.renderer, 'AUDIO');
    await settle();
    await wait(5_000);
    press(view.renderer, '0:05');
    await settle();
    await wait(1_500);
    return view;
  }

  it('finishes the report on the phone and asks the outbox to send, never waiting for it', async () => {
    mockSendNow.mockReturnValue(new Promise(() => undefined));
    const { renderer } = await saidSomething();
    press(renderer, 'ENVIAR');
    await settle();

    const [stored] = await storedEntries();
    expect(stored.capturing).toBe(false);
    expect(mockSendNow).toHaveBeenCalledTimes(1);
    // Still on the phone, nothing sending: saved, and it goes by itself.
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Guardado. Se envía solo cuando haya señal.',
        'a 0054 · Magangué Occidente · 1 audio',
      ]),
    );
    expect(hasButton(renderer, 'AUDIO. Nuevo reporte')).toBe(true);
    expect(isDisabled(renderer, 'ENVIAR')).toBe(true);
  });

  it('says «Enviando…» while the outbox sends it and «Enviado» once it went out', async () => {
    const { renderer } = await saidSomething();
    press(renderer, 'ENVIAR');
    await settle();
    setSnapshot({ ...QUIET, pendingMine: 1, sendingNow: true });
    await settle();
    expect(textsOf(renderer)).toContain('Enviando…');

    const [stored] = await storedEntries();
    await phone.store.update(stored.submission.id, entry => {
      entry.stage = SyncStage.DONE;
    });
    setSnapshot(QUIET);
    await settle();
    expect(textsOf(renderer)).toContain('Enviado');
  });

  it('a report the server refused is never «Enviado»: the band and the card say so', async () => {
    const { renderer } = await saidSomething();
    press(renderer, 'ENVIAR');
    await settle();
    const [stored] = await storedEntries();
    await phone.store.update(stored.submission.id, entry => {
      entry.stage = SyncStage.REJECTED;
    });
    setSnapshot({
      ...QUIET,
      lastError: {
        kind: OutboxProblemKind.NEEDS_ATTENTION,
        message: 'El reporte no es válido.',
      },
    });
    await settle();
    expect(textsOf(renderer)).not.toContain('Enviado');
    // The band and the card of the report just sent; «Avisos» is reached through the bar.
    expect(
      textsOf(renderer).filter(
        text => text === 'Un reporte no se pudo enviar.',
      ),
    ).toHaveLength(2);
    expect(hasButton(renderer, 'Avisos')).toBe(true);
  });

  it('the home still holds a moment after ENVIAR, so «Enviado» is seen before a waiting change of project or role (M2)', async () => {
    const { renderer } = await saidSomething();
    press(renderer, 'ENVIAR');
    await settle();
    expect(textsOf(renderer)).toContain('a 0054 · Magangué Occidente · 1 audio');
    expect(mockHold.held.at(-1)).toBe(HomeHold.REPORT);
    await wait(SENT_CARD_HOLD_MS - 1_000);
    expect(mockHold.held.at(-1)).toBe(HomeHold.REPORT);
    await wait(1_000);
    expect(mockHold.held.at(-1)).toBe(HomeHold.NONE);
  });

  it('the next AUDIO starts a new report', async () => {
    const { renderer } = await saidSomething();
    press(renderer, 'ENVIAR');
    await settle();
    await wait(1_500);
    press(renderer, 'AUDIO');
    await settle();
    await wait(5_000);
    press(renderer, '0:05');
    await settle();
    const stored = await storedEntries();
    expect(stored).toHaveLength(2);
    expect(stored.filter(entry => entry.capturing)).toHaveLength(1);
  });
});

describe('ReporterHome: the band', () => {
  it('reports stuck with signal offer «Enviar ahora»', async () => {
    const { renderer } = home();
    await settle();
    setSnapshot({
      ...QUIET,
      pendingMine: 2,
      lastError: {
        kind: OutboxProblemKind.RETRY_LATER,
        message: 'No se pudo enviar todavía. Se intenta de nuevo solo.',
      },
    });
    await settle();
    expect(textsOf(renderer)).toContain('2 reportes por enviar.');
    press(renderer, 'Enviar ahora');
    expect(mockSendNow).toHaveBeenCalledTimes(1);
  });
});

describe('ReporterHome: with the recorder and keeper of fix rounds 1 and 2', () => {
  it('a voice note is kept without waiting for the outbox: AUDIO, FOTO and ENVIAR come back while the send never ends', async () => {
    mockAfterCapture.mockReturnValue(new Promise(() => undefined));
    const { renderer } = home();
    await settle();
    press(renderer, 'AUDIO');
    await settle();
    await wait(5_000);
    press(renderer, '0:05');
    await settle();
    expect(textsOf(renderer)).toContain('Guardado: 1 audio (0:05)');
    expect(isDisabled(renderer, 'ENVIAR')).toBe(false);
    expect(isDisabled(renderer, 'FOTO')).toBe(false);
    expect(isDisabled(renderer, 'AUDIO')).toBe(false);
  });

  it('a slow stop says «Guardando el audio…»; an audio whose stop never answered is not attached while it grows', async () => {
    const { renderer } = home();
    await settle();
    press(renderer, 'AUDIO');
    await settle();
    await wait(5_000);
    sound.__stopLate(true);
    press(renderer, '0:05');
    await settle();

    expect(
      textsOf(renderer).filter(text => text === 'Guardando el audio…'),
    ).toHaveLength(2);
    expect(isDisabled(renderer, 'AUDIO')).toBe(true);
    let handled: boolean | null | undefined = false;
    act(() => {
      handled = backHandlers[backHandlers.length - 1]();
    });
    expect(handled).toBe(true);
    expect(textsOf(renderer)).toContain(
      'Espera a que se guarde el audio antes de salir.',
    );

    // The recorder waits for its native stop, then hands the audio over as unsettled.
    await wait(64_000);
    for (
      let step = 0;
      step < 10 && textsOf(renderer).includes('Guardando el audio…');
      step += 1
    ) {
      await wait(500);
    }
    expect(textsOf(renderer)).not.toContain('Guardando el audio…');
    // The file grows between the keeper's two reads: it stays pending, «Reintentar» in a moment.
    sound.__finishStop('+moov');
    await wait(1_000);

    expect(textsOf(renderer)).toContain(CAPTURE_TEXTS.stillWriting);
    expect(hasButton(renderer, 'Reintentar')).toBe(true);
    expect(hasButton(renderer, 'Descartar audio')).toBe(false);
    expect(await storedEntries()).toEqual([]);
  });

  it('«Descartar» of a capture a report already holds says it was kept, and deletes nothing', async () => {
    const view = home();
    await settle();
    press(view.renderer, 'AUDIO');
    await settle();
    await wait(5_000);
    failOpen = true;
    press(view.renderer, '0:05');
    await settle();
    failOpen = false;

    // Another try kept the same capture meanwhile.
    const tmpPath = phone.files.tmpPathFor('m1', CaptureExtension.M4A);
    await act(async () => {
      await createCaptureKeeper({
        open: () => ({ store: phone.unbound, files: phone.files }),
        afterCapture: async () => undefined,
        freeBytes: async () => 1_000_000_000,
      }).keep(
        {
          kind: MediaKind.AUDIO,
          mediaId: 'm1',
          tmpPath,
          mime: 'audio/mp4',
          durationS: 5,
        },
        {
          ownerId: OWNER,
          projectId: 'p1',
          location: null,
          startedAt: new Date(MIDDAY),
        },
      );
    });
    await settle();

    press(view.renderer, 'Descartar audio');
    await wait(1_500);
    press(view.renderer, 'Sí, descartar');
    await settle();
    expect(textsOf(view.renderer)).toContain(
      'Ya estaba guardado en el reporte.',
    );
    expect(hasButton(view.renderer, 'Reintentar')).toBe(false);
    expect((await storedEntries())[0].media.map(item => item.id)).toEqual([
      'm1',
    ]);
  });

  it('a capture whose file is gone offers only «Descartar», and does not say it is still here', async () => {
    const { renderer } = home();
    await settle();
    press(renderer, 'FOTO');
    act(() => {
      (mockCamera.props?.onPhoto as (photo: unknown, at: Date) => void)(
        {
          kind: MediaKind.PHOTO,
          mediaId: 'ph9',
          tmpPath: phone.files.tmpPathFor('ph9'),
          mime: 'image/jpeg',
        },
        new Date(MIDDAY),
      );
    });
    await settle();
    expect(textsOf(renderer)).toContain(CAPTURE_TEXTS.captureGone);
    expect(textsOf(renderer)).not.toContain('Tu foto sigue aquí.');
    expect(hasButton(renderer, 'Descartar foto')).toBe(true);
    expect(hasButton(renderer, 'Reintentar')).toBe(false);
  });

  it('a start that does not happen leaves the report just sent on screen', async () => {
    const { renderer } = home();
    await settle();
    press(renderer, 'AUDIO');
    await settle();
    await wait(5_000);
    press(renderer, '0:05');
    await settle();
    await wait(1_500);
    press(renderer, 'ENVIAR');
    await settle();
    expect(textsOf(renderer)).toContain(
      'Guardado. Se envía solo cuando haya señal.',
    );

    allowMicrophone = false;
    await wait(1_500);
    press(renderer, 'AUDIO');
    await settle();
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Guardado. Se envía solo cuando haya señal.',
        'Sin permiso para el micrófono: abre Ajustes → Klima Onsite → Micrófono y actívalo.',
      ]),
    );
  });

  it('the line about leaving goes once the recording is stopped and kept', async () => {
    const { renderer } = home();
    await settle();
    press(renderer, 'AUDIO');
    await settle();
    act(() => {
      backHandlers[backHandlers.length - 1]();
    });
    expect(textsOf(renderer)).toContain('Termina la grabación antes de salir.');
    await wait(5_000);
    press(renderer, '0:05');
    await settle();
    expect(textsOf(renderer)).not.toContain(
      'Termina la grabación antes de salir.',
    );
    expect(textsOf(renderer)).toContain('Guardado: 1 audio (0:05)');
  });
});

describe('ReporterHome: a capture the phone could not keep outlives the home', () => {
  it('the home going away and coming back finds it again, with «Reintentar» that still works', async () => {
    const view = home();
    await settle();
    press(view.renderer, 'AUDIO');
    await settle();
    await wait(5_000);
    failOpen = true;
    press(view.renderer, '0:05');
    await settle();
    expect(hasButton(view.renderer, 'Reintentar')).toBe(true);

    view.show(false);
    await settle();
    view.show(true);
    await settle();
    expect(textsOf(view.renderer)).toContain('Tu audio de 0:05 sigue aquí.');

    failOpen = false;
    press(view.renderer, 'Reintentar');
    await settle();
    expect(textsOf(view.renderer)).toContain('Guardado: 1 audio (0:05)');
  });

  it('a recording kept after the home went away, and not kept, is waiting when it comes back', async () => {
    const view = home();
    await settle();
    press(view.renderer, 'AUDIO');
    await settle();
    await wait(3_000);
    failOpen = true;
    view.show(false);
    await settle();
    failOpen = false;
    view.show(true);
    await settle();
    expect(hasButton(view.renderer, 'Reintentar')).toBe(true);
    expect(textsOf(view.renderer)).toContain('Tu audio de 0:03 sigue aquí.');
  });

  it('it stays its author’s: the next person signed in on the phone never sees it', async () => {
    const view = home();
    await settle();
    press(view.renderer, 'AUDIO');
    await settle();
    await wait(5_000);
    failOpen = true;
    press(view.renderer, '0:05');
    await settle();
    failOpen = false;

    view.show(false);
    await settle();
    view.show(true, { ...USER, id: 'otra', email: 'otra@example.com' });
    await settle();
    expect(hasButton(view.renderer, 'Reintentar')).toBe(false);

    view.show(false);
    await settle();
    view.show(true);
    await settle();
    expect(hasButton(view.renderer, 'Reintentar')).toBe(true);
  });
});

describe('ReporterHome: one filled action at a time', () => {
  function background(renderer: TestRenderer.ReactTestRenderer, label: string) {
    return flat(findButton(renderer, label)).backgroundColor;
  }

  it('AUDIO is the filled one until something is said; then ENVIAR is, and AUDIO steps back', async () => {
    const { renderer } = home();
    await settle();
    expect(background(renderer, 'AUDIO')).toBe(JORNADA_COLORS.marca);
    expect(background(renderer, 'ENVIAR')).toBe(JORNADA_COLORS.fondo);

    press(renderer, 'AUDIO');
    await settle();
    await wait(5_000);
    press(renderer, '0:05');
    await settle();
    expect(background(renderer, 'AUDIO')).toBe(JORNADA_COLORS.fondo);
    expect(background(renderer, 'ENVIAR')).toBe(JORNADA_COLORS.marca);
  });
});

describe('ReporterHome: what the review heard, after sending', () => {
  it('says «Entendí» and what was missing only once the outbox holds a review of everything sent', async () => {
    const { renderer } = home();
    await settle();
    press(renderer, 'AUDIO');
    await settle();
    await wait(5_000);
    press(renderer, '0:05');
    await settle();
    await wait(1_500);
    press(renderer, 'ENVIAR');
    await settle();
    expect(textsOf(renderer)).not.toContain('Entendí');

    const [stored] = await storedEntries();
    await phone.store.update(stored.submission.id, entry => {
      entry.needsReview = false;
      entry.review = {
        status: ReviewStatus.REVIEWED,
        covered: [ChecklistItem.DONE, ChecklistItem.PEOPLE],
        missing: [ChecklistItem.SUPPLIES],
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
        '✓ Qué se logró',
        '✓ Personal',
        'Te faltó contar',
        'Materiales y equipos',
      ]),
    );
    // After sending, nothing invites recording again: that would be a second report.
    expect(textsOf(renderer).join(' ')).not.toMatch(/Graba otro audio/);
  });
});

describe('ReporterHome for the SST', () => {
  const SST: User = { ...USER, role: UserRole.SAFETY_OFFICER };

  async function sentByTheSst() {
    const view = home({ type: ReportType.SAFETY, user: SST });
    await settle();
    press(view.renderer, 'AUDIO');
    await settle();
    await wait(5_000);
    press(view.renderer, '0:05');
    await settle();
    await wait(1_500);
    press(view.renderer, 'ENVIAR');
    await settle();
    return view;
  }

  async function reviewed(covered: SafetyPoint[], missing: SafetyPoint[]) {
    const [stored] = await storedEntries();
    await phone.store.update(stored.submission.id, entry => {
      entry.needsReview = false;
      entry.review = {
        status: ReviewStatus.REVIEWED,
        covered,
        missing,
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
  }

  it('an SST home says whose report it is, and its guide card names the five safety points', async () => {
    const { renderer, onOpenGuide } = home({
      type: ReportType.SAFETY,
      user: SST,
    });
    await settle();
    expect(textsOf(renderer).slice(0, 4)).toEqual([
      'A',
      'SST',
      '0054 · Magangué Occidente',
      'Reporte de seguridad del mediodía',
    ]);
    expect(buttonLabels(renderer)).toEqual([
      'AUDIO. Toca y habla',
      'FOTO',
      'ENVIAR',
      'Qué contar. Charla · Protección y permisos · Riesgos · Incidentes · Pendientes',
      'Jornada. Marca tu entrada y tu salida',
      'Avisos',
      'Mi registro',
    ]);
    press(renderer, 'Qué contar');
    expect(onOpenGuide).toHaveBeenCalledWith(
      ReportMoment.MIDDAY,
      ReportType.SAFETY,
    );
    // Visitors are not the SST's yet (TV.1): no button for them.
    expect(textsOf(renderer).join(' ')).not.toMatch(/VISITANTES/i);
  });

  it('while recording, the five safety points stay in sight', async () => {
    const { renderer } = home({ type: ReportType.SAFETY, user: SST });
    await settle();
    press(renderer, 'AUDIO');
    await settle();
    await wait(2_000);
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Cuenta',
        'Charla',
        'Protección y permisos',
        'Riesgos',
        'Incidentes',
        'Pendientes',
      ]),
    );
    expect(textsOf(renderer)).not.toContain('Qué se logró');
  });

  it('the report goes as the resident’s does: nothing says its type, the server stamps it from the role', async () => {
    await sentByTheSst();
    const [stored] = await storedEntries();
    expect(Object.keys(stored.submission).sort()).toEqual(
      Object.keys(submission('x', '2026-12-01T17:20:00.000Z')).sort(),
    );
    expect(JSON.stringify(stored)).not.toMatch(/sst|report_?type/i);
  });

  it('after sending, «Entendí» and «Te faltó contar» read the SST’s review with its own titles', async () => {
    const { renderer } = await sentByTheSst();
    await reviewed(
      [SafetyPoint.TALK, SafetyPoint.PROTECTION],
      [SafetyPoint.HAZARDS, SafetyPoint.INCIDENTS, SafetyPoint.PENDING],
    );
    const texts = textsOf(renderer);
    expect(texts).toEqual(
      expect.arrayContaining([
        'Entendí',
        '✓ Charla',
        '✓ Protección y permisos',
        'Te faltó contar',
        'Riesgos',
        'Incidentes',
        'Pendientes',
      ]),
    );
    expect(texts).not.toContain('Qué se logró');
  });

  it('every safety point told: it says the five were told', async () => {
    const { renderer } = await sentByTheSst();
    await reviewed(
      [
        SafetyPoint.TALK,
        SafetyPoint.PROTECTION,
        SafetyPoint.HAZARDS,
        SafetyPoint.INCIDENTS,
        SafetyPoint.PENDING,
      ],
      [],
    );
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining(['Entendí', 'Contaste los cinco puntos.']),
    );
    expect(textsOf(renderer)).not.toContain('Te faltó contar');
  });
});

describe('ReporterHome: signing out', () => {
  it('while it runs: «Cerrando sesión…» and nothing on the home takes a tap', async () => {
    const { renderer } = home({ signingOut: true });
    await settle();
    expect(textsOf(renderer)).toContain('Cerrando sesión…');
    for (const label of [
      'AUDIO',
      'FOTO',
      'ENVIAR',
      'Qué contar',
      'Jornada',
      'Avisos',
      'Mi registro',
    ]) {
      expect([label, isDisabled(renderer, label)]).toEqual([label, true]);
    }
  });

  it('a recording under way is stopped and kept before the sign-out goes ahead', async () => {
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
          <ReporterHome
            type={ReportType.SITE}
            user={USER}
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

describe('ReporterHome: fix round 2', () => {
  it('a capture from an earlier home landing pending mid-recording never blocks stopping the recording', async () => {
    let holder: PendingCaptures | null = null;
    function Inject(): null {
      holder = usePendingCaptures(OWNER).holder;
      return null;
    }
    const renderer = render(
      <PendingCapturesProvider>
        <Inject />
        <ReporterHome
          type={ReportType.SITE}
          user={USER}
          project={PROJECT}
          attendance={null}
          signingOut={false}
          onOpenJornada={jest.fn()}
          onOpenGuide={jest.fn()}
          onOpenAvisos={jest.fn()}
          onOpenRecord={jest.fn()}
          deps={deps()}
        />
      </PendingCapturesProvider>,
    );
    await settle();
    press(renderer, 'AUDIO');
    await settle();
    await wait(4_000);
    const earlier: PendingCapture = {
      status: KeepStatus.PENDING,
      failure: CaptureFailure.STORAGE,
      reason: PendingReason.NOT_KEPT,
      message: 'No se pudo guardar en el teléfono. Toca «Reintentar».',
      capture: {
        kind: MediaKind.AUDIO,
        mediaId: 'anterior',
        tmpPath: phone.files.tmpPathFor('anterior', CaptureExtension.M4A),
        mime: 'audio/mp4',
        durationS: 3,
      },
      retry: async () => earlier,
      discard: async () => DiscardOutcome.DISCARDED,
    };
    act(() => {
      holder?.hold(OWNER, earlier);
    });
    expect(isDisabled(renderer, '0:04')).toBe(false);
    press(renderer, '0:04');
    await settle();
    expect(sound.__isRecording()).toBe(false);
    expect((await storedEntries())[0].media).toHaveLength(1);
    // Starting another one now waits for the pending capture.
    expect(isDisabled(renderer, 'AUDIO')).toBe(true);
  });

  it('the camera open holds the project, and the tap that opens it holds at once', async () => {
    const { renderer } = home();
    await settle();
    expect(mockHold.held.at(-1)).toBe(HomeHold.NONE);
    press(renderer, 'FOTO');
    expect(mockHold.now).toHaveBeenCalledTimes(1);
    expect(mockHold.held.at(-1)).toBe(HomeHold.CAPTURE);
    act(() => {
      (mockCamera.props?.onClose as () => void)();
    });
    expect(mockHold.held.at(-1)).toBe(HomeHold.NONE);
  });

  it('the tap on AUDIO holds the project at once, before the recording says so', async () => {
    const { renderer } = home();
    await settle();
    press(renderer, 'AUDIO');
    expect(mockHold.now).toHaveBeenCalledTimes(1);
    await settle();
    expect(mockHold.held.at(-1)).toBe(HomeHold.CAPTURE);
  });

  it('a recording is a capture under way from the tap until its audio is kept; then only the report holds (M6 / L1)', async () => {
    const { renderer } = home();
    await settle();
    press(renderer, 'AUDIO');
    await settle();
    await wait(5_000);
    expect(sound.__isRecording()).toBe(true);
    expect(mockHold.held.at(-1)).toBe(HomeHold.CAPTURE);

    press(renderer, '0:05');
    await settle();
    expect((await storedEntries())[0].media).toHaveLength(1);
    expect(mockHold.held.at(-1)).toBe(HomeHold.REPORT);
    // Never let go between the stop and the keep: the audio being saved is still the capture.
    const sinceStop = mockHold.held.slice(mockHold.held.lastIndexOf(HomeHold.CAPTURE));
    expect(sinceStop.every(level => level !== HomeHold.NONE)).toBe(true);
  });

  it('a keep that hangs holds the farm-entry record at most KEEP_HOLD_MAX_MS once nothing records, and the project for as long as it runs (P-4)', async () => {
    // The keep fails to open the store and then waits for the free space for ever: a native step with no deadline.
    // Its own media id: the keeper's turns are per media for the whole process, and this one never ends.
    const { renderer } = home({
      deps: deps({
        freeBytes: () => new Promise<number | null>(() => undefined),
        recorder: {
          files: phone.files,
          newId: () => 'colgado-1',
          mayRecord: async () => true,
        },
      }),
    });
    await settle();
    press(renderer, 'AUDIO');
    await settle();
    await wait(5_000);
    failOpen = true;
    press(renderer, '0:05');
    await settle();
    expect(sound.__isRecording()).toBe(false);
    expect(mockHold.held.at(-1)).toBe(HomeHold.CAPTURE);

    await wait(KEEP_HOLD_MAX_MS - 1_000);
    expect(mockHold.held.at(-1)).toBe(HomeHold.CAPTURE);
    await wait(1_000);
    // Nothing records and AUDIO and FOTO wait for the keep: the record may check again; the project still waits.
    expect(mockHold.held.at(-1)).toBe(HomeHold.REPORT);
    expect(isDisabled(renderer, 'AUDIO')).toBe(true);
  });

  it('a sign-out past the 10 s wait still keeps the recording under its author, and the next person never sees it', async () => {
    const signOut = jest.fn(async () => undefined);
    const runner: { run: () => Promise<void> } = { run: async () => undefined };
    function Trigger(): null {
      runner.run = useSignOutState(signOut).run;
      return null;
    }
    const casa = (shown: boolean, user: User) => (
      <PendingCapturesProvider>
        <SignOutProvider signOut={signOut}>
          <Trigger />
          {shown ? (
            <ReporterHome
              type={ReportType.SITE}
              user={user}
              project={PROJECT}
              attendance={null}
              signingOut={false}
              onOpenJornada={jest.fn()}
              onOpenGuide={jest.fn()}
              onOpenAvisos={jest.fn()}
              onOpenRecord={jest.fn()}
              deps={deps()}
            />
          ) : null}
        </SignOutProvider>
      </PendingCapturesProvider>
    );
    const renderer = render(casa(true, USER));
    await settle();
    press(renderer, 'AUDIO');
    await settle();
    await wait(5_000);
    // The native stop will not answer for a long while.
    sound.__stopLate(true);

    await act(async () => {
      const done = runner.run();
      await jest.advanceTimersByTimeAsync(10_500);
      await done;
    });
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(await storedEntries()).toEqual([]);

    // Signed out: the home goes, and someone else signs in on the phone.
    rerender(renderer, casa(false, USER));
    rerender(renderer, casa(true, { ...USER, id: 'otra' }));
    await settle();
    await wait(60_000);
    await wait(2_000);

    const kept = await storedEntries();
    expect(kept).toHaveLength(1);
    expect(kept[0].ownerId).toBe(OWNER);
    expect(await phone.as('otra').list()).toEqual([]);
    expect(hasButton(renderer, 'Reintentar')).toBe(false);
  });
});

describe('ReporterHome: what fits on a small phone (emulator run 6)', () => {
  /** The props of the host Text that draws `text`. */
  function textNode(renderer: TestRenderer.ReactTestRenderer, text: string) {
    return renderer.root.find(
      node =>
        typeof node.type === 'string' &&
        node.type === 'Text' &&
        node.props.children === text,
    ).props;
  }

  it('the last card can be scrolled clear of the gesture bar', async () => {
    const { renderer } = home();
    await settle();
    const scroll = renderer.root.findByType(ScrollView);
    const style = Object.assign(
      {},
      ...[scroll.props.contentContainerStyle].flat(Infinity).filter(Boolean),
    );
    expect(style.paddingBottom).toBeGreaterThanOrEqual(
      PHONE.insets.bottom + 16,
    );
  });

  it('FOTO and ENVIAR keep to one line each, shrinking rather than breaking a word, and carry no second line', async () => {
    const { renderer } = home();
    await settle();
    for (const verb of ['FOTO', 'ENVIAR']) {
      expect(textNode(renderer, verb)).toMatchObject({
        numberOfLines: 1,
        adjustsFontSizeToFit: true,
      });
    }
    expect(buttonLabels(renderer)).toEqual(
      expect.arrayContaining(['FOTO', 'ENVIAR']),
    );
  });
});
