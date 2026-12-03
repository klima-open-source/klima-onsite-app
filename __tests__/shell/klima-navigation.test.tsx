/**
 * @jest-environment node
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import React from 'react';
import { AppState, BackHandler } from 'react-native';
import { act } from 'react-test-renderer';
import type TestRenderer from 'react-test-renderer';
import { AppError } from '~/core/errors';
import { UserRole } from '~/types/user';
import { SessionStatus } from '../../src/onsite/auth/auth-service';
import type { AuthState } from '../../src/onsite/auth/auth-service';
import type { OutboxSnapshot } from '../../src/onsite/outbox/outbox-controller';
import { marksRange } from '../../src/day/month-overtime';
import { bogotaDay } from '../../src/onsite/version';
import { flush, press, render, textsOf } from '../../test-support/screen';
import { newPhone } from '../../test-support/sqlite-phone';
import type { Phone } from '../../test-support/sqlite-phone';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const PROJECT = { id: 'p1', code: '0054', name: 'Magangué Occidente' };

// --- the session: a resident with the native report on ------------------------
let mockAuth: AuthState;
const mockRequest = jest.fn();
const mockSignOut = jest.fn();
jest.mock('../../src/onsite/auth/SessionProvider', () => ({
  useSession: () => ({
    state: mockAuth,
    api: { request: (...args: unknown[]) => mockRequest(...args) },
    signIn: jest.fn(),
    signOut: () => mockSignOut(),
    retryRestore: jest.fn().mockResolvedValue(undefined),
  }),
}));

// --- the outbox: quiet, over a real onsite.db on a temporary disk ------------
const QUIET: OutboxSnapshot = {
  pendingMine: 0,
  sendingNow: false,
  lastError: null,
  othersWaiting: 0,
  countsKnown: true,
};
jest.mock('../../src/onsite/outbox/useOutbox', () => ({
  useOutbox: () => ({
    snapshot: QUIET,
    sendNow: jest.fn().mockResolvedValue(undefined),
    afterCapture: jest.fn().mockResolvedValue(undefined),
  }),
}));
let mockPhone: Phone;
jest.mock('../../src/onsite/outbox/outbox-db', () => ({
  openOutboxDb: () => ({ store: mockPhone.unbound, files: mockPhone.files }),
}));
// «Lo que pediste»: its copy on this test's own phone.
jest.mock('../../src/onsite/notices/requests-db', () => ({
  openRequestsStore: () => {
    const { createRequestsStore } = jest.requireActual(
      '../../src/onsite/notices/requests-store',
    );
    return createRequestsStore(mockPhone.db);
  },
}));
// The hours here are today's, the real one: no national holiday, so the estimate does not hang on the date
// the suite runs (a holiday has no estimate, as a Sunday: `use-jornada.test.tsx`).
jest.mock('~/utils/holidays', () => ({ isColombianHoliday: () => false }));
// «Reportes a tiempo»: its copy on this test's own phone too.
jest.mock('../../src/onsite/on-time/on-time-db', () => ({
  openOnTimeStore: () => {
    const { createOnTimeStore } = jest.requireActual(
      '../../src/onsite/on-time/on-time-store',
    );
    return createOnTimeStore(mockPhone.db);
  },
}));

// --- attendance: a stub module with a real nested stack ----------------------
jest.mock('../../src/facial/FacialGate', () => {
  const ReactMock = jest.requireActual('react');
  const { Text } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: (props: { children: React.ReactNode }) =>
      ReactMock.createElement(
        ReactMock.Fragment,
        null,
        ReactMock.createElement(Text, null, 'GATE'),
        props.children,
      ),
  };
});
jest.mock('../../src/facial/navigation/FacialNavigator', () => {
  const ReactMock = jest.requireActual('react');
  const { Text } = jest.requireActual('react-native');
  const { createNativeStackNavigator: create } = jest.requireActual(
    '@react-navigation/native-stack',
  );
  const Stack = create();
  const Login = () => ReactMock.createElement(Text, null, 'attendance:Login');
  return {
    __esModule: true,
    default: () =>
      ReactMock.createElement(
        Stack.Navigator,
        { initialRouteName: 'Login', screenOptions: { headerShown: false } },
        ReactMock.createElement(Stack.Screen, {
          name: 'Login',
          component: Login,
        }),
      ),
  };
});
const mockMarks = jest.fn();
/** The attendance profiles on this phone, and the current one. */
let mockProfiles: Array<{ personaId: number; name: string }> = [];
let mockCurrentPersona: number | null = null;
jest.mock('../../src/facial/bridge', () => ({
  ATTENDANCE_BRIDGE_TIMEOUT_MS: 1_500,
  createAttendanceBridge: () => ({
    snapshot: () =>
      Promise.resolve({
        profiles: mockProfiles,
        currentPersonaId: mockCurrentPersona,
        waiting: 0,
      }),
    marks: (...args: unknown[]) => mockMarks(...args),
  }),
}));
// --- the farm-entry record: no «Antes de empezar» due; the row of «Qué registra la app» ---
let mockPresenceChoice = 'none';
let mockIntro = { step: 'none', offered: false };
const mockTurnOn = jest.fn();
const mockTurnOff = jest.fn();
const mockOpenSettings = jest.fn();
const mockIntroDecline = jest.fn();
const mockIntroBackground = jest.fn();
/** What the shell told the record, render after render: a capture under way on a home, or not. */
const mockPresenceHeld: boolean[] = [];
jest.mock('../../src/onsite/presence/usePresence', () => ({
  usePresenceHold: (held: boolean) => {
    mockPresenceHeld.push(held);
  },
  usePresenceIntro: () => ({
    step: mockIntro.step,
    offered: mockIntro.offered,
    withAppClosed: true,
    accept: jest.fn(async () => undefined),
    decline: mockIntroDecline,
    answerBackground: mockIntroBackground,
  }),
  usePresenceChoice: () => ({
    choice: mockPresenceChoice,
    turnOn: mockTurnOn,
    turnOff: mockTurnOff,
    openSettings: mockOpenSettings,
  }),
}));
jest.mock('../../src/shell/DiagnosticsScreen', () => {
  const { Text } = jest.requireActual('react-native');
  const ReactMock = jest.requireActual('react');
  return {
    DiagnosticsScreen: () => ReactMock.createElement(Text, null, 'DIAGNOSTICO'),
  };
});

import RootNavigator from '../../src/shell/RootNavigator';
import { HOME_HEADER_TEST_ID, HomeHeader } from '../../src/ui/HomeHeader';
import { SCREEN_HEADER_TEST_ID, ScreenHeader } from '../../src/ui/ScreenHeader';
import { AttendanceProvider } from '../../src/shell/use-attendance-snapshot';

function resident(): AuthState {
  return {
    status: SessionStatus.SIGNED_IN,
    profile: {
      user: {
        id: 'ana',
        email: 'ana@example.com',
        name: 'Ana',
        role: UserRole.RESIDENT,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
      client: { reportScreen: true, minVersion: null },
      savedAt: '2026-12-01T12:00:00.000Z',
    },
  };
}

const backHandlers: Array<() => boolean | null | undefined> = [];

/** The Android back button: the last listener that answers `true` took it. */
function pressBack(): boolean {
  let handled = false;
  act(() => {
    for (const handler of [...backHandlers].reverse()) {
      if (handler()) {
        handled = true;
        return;
      }
    }
  });
  return handled;
}

async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 10; i += 1) {
      await new Promise(resolve => setImmediate(resolve));
    }
  });
}

async function openHome(): Promise<TestRenderer.ReactTestRenderer> {
  const renderer = render(
    <AttendanceProvider>
      <RootNavigator />
    </AttendanceProvider>,
  );
  await settle();
  await flush();
  expect(textsOf(renderer)).toContain('0054 · Magangué Occidente');
  return renderer;
}

/**
 * The screen in front. A stack keeps the screens under it mounted, so the
 * front one is the last navy header's screen.
 */
function front(
  renderer: TestRenderer.ReactTestRenderer,
): TestRenderer.ReactTestInstance {
  const headers = renderer.root.findAll(
    node =>
      typeof node.type === 'string' &&
      (node.props.testID === SCREEN_HEADER_TEST_ID ||
        node.props.testID === HOME_HEADER_TEST_ID),
  );
  // Up from the header's view to its component: the screen is what holds it
  // (a home's header sits inside `HomeTop`, which the screen holds).
  let at: TestRenderer.ReactTestInstance | null = headers[headers.length - 1];
  while (at && at.type !== ScreenHeader && at.type !== HomeHeader) {
    at = at.parent;
  }
  return (
    at?.type === HomeHeader ? at.parent?.parent : at?.parent
  ) as TestRenderer.ReactTestInstance;
}

function frontTexts(renderer: TestRenderer.ReactTestRenderer): string[] {
  return front(renderer)
    .findAll(node => typeof node.type === 'string' && node.type === 'Text')
    .map(node => node.props.children)
    .flat(Infinity)
    .filter((child): child is string => typeof child === 'string');
}

function frontButtons(renderer: TestRenderer.ReactTestRenderer) {
  return front(renderer).findAll(
    node =>
      node.props.accessibilityRole === 'button' &&
      typeof node.props.onPress === 'function',
  );
}

function frontLabels(renderer: TestRenderer.ReactTestRenderer): string[] {
  return frontButtons(renderer).map(node =>
    String(node.props.accessibilityLabel),
  );
}

/** Presses a button of the screen in front. */
function tap(renderer: TestRenderer.ReactTestRenderer, label: string): void {
  const button = frontButtons(renderer).find(node =>
    String(node.props.accessibilityLabel).startsWith(label),
  );
  if (!button) {
    throw new Error(`No «${label}» in front: ${frontLabels(renderer)}`);
  }
  act(() => {
    button.props.onPress();
  });
}

/** The reporter home is in front: its cards are the front screen's. */
function atHome(renderer: TestRenderer.ReactTestRenderer): boolean {
  const labels = frontLabels(renderer);
  return (
    labels.some(label => label.startsWith('Qué contar')) &&
    labels.some(label => label.startsWith('Mi registro'))
  );
}

/** The press slot's double-tap guard (back buttons, cards) needs the clock to move. */
function later() {
  const now = Date.now();
  jest.spyOn(Date, 'now').mockReturnValue(now + 5_000);
}

/** What the server answers for «Lo que pediste». */
let mockMine: unknown = { items: [], hasMore: false };
/** Nothing expected of her yet, unless a test says otherwise: no number on «Mi registro». */
const NOTHING_EXPECTED = { month: '2026-12', onTime: 0, expected: 0 };
let mockOnTime: unknown = NOTHING_EXPECTED;

beforeEach(async () => {
  jest.clearAllMocks();
  mockPresenceHeld.length = 0;
  mockPhone = newPhone();
  mockAuth = resident();
  mockMine = { items: [], hasMore: false };
  mockOnTime = NOTHING_EXPECTED;
  mockProfiles = [{ personaId: 1, name: 'Ana' }];
  mockCurrentPersona = 1;
  mockRequest.mockImplementation(async (path: string) => {
    if (path === '/api/blockers/mine') return mockMine;
    if (path === '/api/reports/on-time/mine') return mockOnTime;
    return [PROJECT];
  });
  mockMarks.mockResolvedValue([]);
  mockSignOut.mockResolvedValue(undefined);
  backHandlers.length = 0;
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
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation(() => ({ remove: () => undefined }));
  await AsyncStorage.clear();
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('Klima navigation: the reporter home and the screens it opens', () => {
  it('a pilot resident with a project opens on the reporter home, the project asked as them', async () => {
    const renderer = await openHome();
    expect(atHome(renderer)).toBe(true);
    expect(mockRequest).toHaveBeenCalledWith(
      '/api/projects',
      expect.objectContaining({ sentAs: 'ana' }),
    );
  });

  it('a cédula session asks its project, its month and its requests as the PERSON, never as the account', async () => {
    const base = resident().profile as NonNullable<AuthState['profile']>;
    mockAuth = {
      status: SessionStatus.SIGNED_IN,
      profile: {
        ...base,
        user: {
          ...base.user,
          id: 'cuenta-ana',
          email: '',
          personId: 'persona-ana',
        },
        claimantPersonaId: 1,
      },
    } as AuthState;
    mockOnTime = { month: '2026-12', onTime: 3, expected: 4 };
    await openHome();
    await settle();
    for (const path of [
      '/api/projects',
      '/api/reports/on-time/mine',
      '/api/blockers/mine',
    ]) {
      expect([
        path,
        mockRequest.mock.calls.some(
          ([called, init]) => called === path && init?.sentAs === 'persona-ana',
        ),
        mockRequest.mock.calls.some(
          ([called, init]) => called === path && init?.sentAs === 'cuenta-ana',
        ),
      ]).toEqual([path, true, false]);
    }
  });

  it.each([
    ['Jornada', 'Con las marcas de este teléfono.'],
    ['Qué contar', '1 · Qué se logró'],
    ['Avisos', 'Todo enviado'],
    ['Mi registro', 'Qué registra la app'],
  ])(
    '«%s» opens its screen; the header arrow comes back home',
    async (card, shown) => {
      const renderer = await openHome();
      tap(renderer, card);
      await flush();
      expect(frontTexts(renderer)).toContain(shown);
      expect(atHome(renderer)).toBe(false);
      tap(renderer, 'Volver');
      await flush();
      expect(atHome(renderer)).toBe(true);
    },
  );

  it.each(['Jornada', 'Qué contar', 'Avisos', 'Mi registro'])(
    "«%s»: Android's back comes back home too",
    async card => {
      const renderer = await openHome();
      tap(renderer, card);
      await flush();
      expect(atHome(renderer)).toBe(false);
      expect(pressBack()).toBe(true);
      await flush();
      expect(atHome(renderer)).toBe(true);
    },
  );

  it('«Qué contar» shows the five points of the report of the moment on the home', async () => {
    const renderer = await openHome();
    tap(renderer, 'Qué contar');
    await flush();
    expect(frontTexts(renderer)).toEqual(
      expect.arrayContaining([
        '1 · Qué se logró',
        '2 · Qué sigue',
        '3 · Personal',
        '4 · Materiales y equipos',
        '5 · Qué los frena',
      ]),
    );
  });

  it.each([
    ['Qué registra la app', 'Sí registra'],
    ['Mi cuenta', 'ana@example.com'],
  ])(
    'Mi registro → «%s» is the second level, and back walks home one level at a time',
    async (row, shown) => {
      const renderer = await openHome();
      tap(renderer, 'Mi registro');
      await flush();
      tap(renderer, row);
      await flush();
      expect(frontTexts(renderer)).toContain(shown);

      later();
      tap(renderer, 'Volver');
      await flush();
      expect(frontLabels(renderer)).toEqual(
        expect.arrayContaining(['Qué registra la app', 'Mi cuenta']),
      );
      expect(pressBack()).toBe(true);
      await flush();
      expect(atHome(renderer)).toBe(true);
    },
  );

  it('no screen is more than two levels deep: the second-level screens open no Klima screen', async () => {
    const renderer = await openHome();
    tap(renderer, 'Mi registro');
    await flush();
    tap(renderer, 'Qué registra la app');
    await flush();
    expect(frontLabels(renderer)).toEqual(['Volver']);

    pressBack();
    await flush();
    tap(renderer, 'Mi cuenta');
    await flush();
    // Its rows are the menu's: attendance, the browser, sign out — and the development diagnostics.
    expect(
      frontLabels(renderer).filter(
        label =>
          !/^(Volver|Mi asistencia|Asistencia de otra persona|Cerrar sesión|Diagnóstico)|Abrir en el navegador/.test(
            label,
          ),
      ),
    ).toEqual([]);
  });

  it.each([
    ['on', 'Activado. Toca para apagarlo.', mockTurnOff],
    ['off', 'Apagado. Toca para activarlo.', mockTurnOn],
  ])(
    '«Qué registra la app» carries the farm-entry row for a person it is for (%s), and its tap changes it',
    async (choice, detail, action) => {
      mockPresenceChoice = choice;
      mockTurnOn.mockClear();
      mockTurnOff.mockClear();
      try {
        const renderer = await openHome();
        tap(renderer, 'Mi registro');
        await flush();
        tap(renderer, 'Qué registra la app');
        await flush();
        expect(frontTexts(renderer)).toEqual(
          expect.arrayContaining([
            'Registro de ingreso a las minigranjas',
            detail,
          ]),
        );
        const toggle = front(renderer).find(
          node =>
            node.props.accessibilityRole === 'switch' &&
            typeof node.props.onPress === 'function',
        );
        act(() => {
          toggle.props.onPress();
        });
        expect(action).toHaveBeenCalledTimes(1);
      } finally {
        mockPresenceChoice = 'none';
      }
    },
  );

  it('«Antes de empezar» asked for from the row shows in place, over «Qué registra la app»: the gate leaves the Casa alone, and Android’s back is «Ahora no»', async () => {
    mockIntro = { step: 'intro', offered: true };
    mockIntroDecline.mockClear();
    try {
      const renderer = await openHome();
      tap(renderer, 'Mi registro');
      await flush();
      tap(renderer, 'Qué registra la app');
      await flush();
      expect(frontTexts(renderer)).toEqual(
        expect.arrayContaining(['Antes de empezar', 'ENTENDIDO, CONTINUAR']),
      );
      // The Klima stack is still there under it: «Mi registro» was not unmounted.
      expect(textsOf(renderer)).toContain('Qué registra la app');
      tap(renderer, 'Ahora no');
      expect(mockIntroDecline).toHaveBeenCalledTimes(1);
      expect(pressBack()).toBe(true);
      await flush();
      expect(mockIntroDecline).toHaveBeenCalledTimes(2);
      expect(frontTexts(renderer)).toContain('Antes de empezar');
    } finally {
      mockIntro = { step: 'none', offered: false };
    }
  });

  it('the camera open on the home holds the farm-entry record; closing it lets go (M6 / L1)', async () => {
    const renderer = await openHome();
    expect(mockPresenceHeld.at(-1)).toBe(false);
    tap(renderer, 'FOTO');
    await settle();
    expect(mockPresenceHeld.at(-1)).toBe(true);
    press(renderer, 'Cancelar');
    await settle();
    expect(mockPresenceHeld.at(-1)).toBe(false);
    expect(atHome(renderer)).toBe(true);
  });

  it('MARCAR opens attendance with origin MINE and comes back home', async () => {
    const renderer = await openHome();
    tap(renderer, 'Jornada');
    await flush();
    expect(frontTexts(renderer)).toContain('Con las marcas de este teléfono.');
    tap(renderer, 'MARCAR');
    await flush();
    expect(textsOf(renderer)).toContain('attendance:Login');
    const attendance = renderer.root.find(
      node => node.props.route?.name === 'Asistencia',
    );
    expect(attendance.props.route.params).toEqual({ origin: 'mine' });
    press(renderer, 'Volver al inicio');
    await flush();
    expect(atHome(renderer)).toBe(true);
  });

  it('back from attendance, what it holds is read again at once: a second face enrolled there takes «Mi registro»’s number away (M-R1-2 / L4)', async () => {
    const today = bogotaDay();
    mockMarks.mockResolvedValue([
      { kind: 'entrada', at: `${today}T07:00:00-05:00`, sent: true },
      { kind: 'salida', at: `${today}T17:30:00-05:00`, sent: true },
    ]);
    const renderer = await openHome();
    await settle();
    expect(frontLabels(renderer)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^Mi registro\. Tiempo extra estimado de Ana/),
      ]),
    );
    tap(renderer, 'Jornada');
    await flush();
    tap(renderer, 'MARCAR');
    await flush();
    expect(textsOf(renderer)).toContain('attendance:Login');

    // Someone else enrols their face meanwhile; the app never left the front.
    mockProfiles = [
      { personaId: 1, name: 'Ana' },
      { personaId: 2, name: 'Beto' },
    ];
    press(renderer, 'Volver al inicio');
    await settle();
    await flush();
    expect(atHome(renderer)).toBe(true);
    expect(frontLabels(renderer)).toContain(
      'Mi registro. Lo que registra la app y tu cuenta',
    );
  });

  it('back from attendance by the phone’s back, today’s marks are read again at once: the mark just made is on the card', async () => {
    const today = bogotaDay();
    mockMarks.mockResolvedValue([]);
    const renderer = await openHome();
    await settle();
    expect(frontLabels(renderer)).toContain('Jornada. Perfil: Ana');
    tap(renderer, 'Jornada');
    await flush();
    tap(renderer, 'MARCAR');
    await flush();
    expect(textsOf(renderer)).toContain('attendance:Login');

    // The entry was marked in attendance.
    mockMarks.mockResolvedValue([
      { kind: 'entrada', at: `${today}T07:00:00-05:00`, sent: false },
    ]);
    expect(pressBack()).toBe(true);
    await settle();
    await flush();
    expect(textsOf(renderer)).not.toContain('attendance:Login');
    expect(frontTexts(renderer)).toEqual(
      expect.arrayContaining(['Entrada', '7:00 a. m.']),
    );
  });

  it('the hours of this phone reach the home: the Jornada card and «Mi registro»', async () => {
    const today = bogotaDay();
    mockMarks.mockResolvedValue([
      { kind: 'entrada', at: `${today}T07:00:00-05:00`, sent: true },
      { kind: 'salida', at: `${today}T17:30:00-05:00`, sent: true },
    ]);
    const renderer = await openHome();
    await settle();
    const { from, to } = marksRange(today);
    expect(mockMarks).toHaveBeenCalledWith(1, from, to);
    expect(frontLabels(renderer)).toEqual(
      expect.arrayContaining([
        'Jornada de Ana. Entrada 7:00 a. m. · salida 5:30 p. m.',
        expect.stringMatching(
          /^Mi registro\. Tiempo extra estimado de Ana en [a-z]+: 2 h 30 min\.$/,
        ),
      ]),
    );
    // «Mi registro» shows the same number, with where it comes from and who approves it (M-R1-3).
    tap(renderer, 'Mi registro');
    await flush();
    expect(frontTexts(renderer)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(
          /^Tiempo extra estimado de Ana en [a-z]+: 2 h 30 min\.$/,
        ),
        'Con las marcas de este teléfono.',
        'Lo aprueba tu líder.',
      ]),
    );
  });

  it('her reports on time reach «Mi registro», on its card and its screen, asked as her', async () => {
    mockOnTime = { month: '2026-12', onTime: 38, expected: 40 };
    const renderer = await openHome();
    await settle();
    expect(mockRequest).toHaveBeenCalledWith(
      '/api/reports/on-time/mine',
      expect.objectContaining({ sentAs: 'ana' }),
    );
    expect(frontLabels(renderer)).toContain(
      'Mi registro. Reportes a tiempo en diciembre: 38 de 40.',
    );

    tap(renderer, 'Mi registro');
    await settle();
    expect(frontTexts(renderer)).toEqual(
      expect.arrayContaining([
        'Reportes a tiempo en diciembre: 38 de 40.',
        'Cuenta la hora en que grabaste, aunque se haya enviado después.',
      ]),
    );
  });

  it('«Lo que pediste»: the card counts what was resolved since she last looked, and «Avisos» shows it, after what waits', async () => {
    // She saw it open the last time she looked.
    const { createRequestsStore } = jest.requireActual(
      '../../src/onsite/notices/requests-store',
    );
    const kept = createRequestsStore(mockPhone.db).forOwner('ana');
    kept.saveCopy({
      items: [
        {
          id: 'b1',
          description: 'Falta cable de 35 mm',
          category: 'materiales',
          status: 'abierto',
          openedAt: '2026-12-01T12:10:00.123Z',
          closedAt: null,
          closedByName: null,
        },
      ],
      fetchedAt: '2026-12-01T13:00:00.000Z',
    });
    kept.saveSeen({ b1: 'abierto' });
    mockMine = {
      items: [
        {
          id: 'b1',
          description: 'Falta cable de 35 mm',
          category: 'materiales',
          status: 'cerrado',
          openedAt: '2026-12-01T12:10:00.123456+00:00',
          closedAt: '2026-12-02T15:20:00+00:00',
          closedByName: 'Ana',
        },
      ],
      hasMore: false,
    };
    const renderer = await openHome();
    await settle();
    expect(mockRequest).toHaveBeenCalledWith(
      '/api/blockers/mine',
      expect.objectContaining({ sentAs: 'ana', query: { page: 1 } }),
    );
    expect(frontLabels(renderer)).toContain(
      'Avisos. 1 nuevo. Resuelto: Falta cable de 35 mm',
    );

    tap(renderer, 'Avisos');
    await settle();
    expect(frontTexts(renderer)).toEqual(
      expect.arrayContaining([
        'Todo enviado',
        'Lo que pediste',
        'Falta cable de 35 mm',
        'Resuelto el 2 de diciembre por Ana',
      ]),
    );
    tap(renderer, 'Volver');
    await flush();
    expect(frontLabels(renderer)).toContain('Avisos. Todo enviado');
  });

  it('signing out from Mi cuenta: no way back while it runs, and the home under it is held too', async () => {
    let finish: () => void = () => undefined;
    mockSignOut.mockReturnValue(
      new Promise<void>(resolve => {
        finish = resolve;
      }),
    );
    const renderer = await openHome();
    tap(renderer, 'Mi registro');
    await flush();
    tap(renderer, 'Mi cuenta');
    await flush();
    tap(renderer, 'Cerrar sesión');
    await flush();
    expect(frontTexts(renderer)).toContain('Cerrando sesión…');
    expect(frontLabels(renderer)).not.toContain('Volver');
    // The phone's back is taken and goes nowhere.
    expect(pressBack()).toBe(true);
    await flush();
    expect(frontTexts(renderer)).toContain('Cerrando sesión…');
    expect(
      textsOf(renderer).filter(text => text === 'Cerrando sesión…').length,
    ).toBeGreaterThanOrEqual(2);
    // The sign-out ends: nothing is left waiting behind the test.
    await act(async () => {
      finish();
      await Promise.resolve();
    });
  });

  it('in a development build, Mi cuenta opens the diagnostics, and back returns to it', async () => {
    const renderer = await openHome();
    tap(renderer, 'Mi registro');
    await flush();
    tap(renderer, 'Mi cuenta');
    await flush();
    tap(renderer, 'Diagnóstico');
    await flush();
    expect(textsOf(renderer)).toContain('DIAGNOSTICO');
    expect(pressBack()).toBe(true);
    await flush();
    expect(frontTexts(renderer)).toContain('ana@example.com');
  });

  it('with no copy of the project and no signal: «Buscando tu obra…» with attendance at hand — never «Usa la web»', async () => {
    mockRequest.mockRejectedValue(new AppError('NETWORK'));
    const renderer = render(
      <AttendanceProvider>
        <RootNavigator />
      </AttendanceProvider>,
    );
    await settle();
    await flush();
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Buscando tu obra…',
        'Sin conexión. Se intenta de nuevo solo.',
      ]),
    );
    expect(textsOf(renderer)).not.toContain('Por ahora, reporta en la web');
    press(renderer, 'MARCAR ASISTENCIA');
    await flush();
    expect(textsOf(renderer)).toContain('attendance:Login');
  });

  it('«Buscando tu obra…» has its way out: «Cerrar sesión», with its progress', async () => {
    mockRequest.mockRejectedValue(new AppError('SERVER_ERROR'));
    let finish: () => void = () => undefined;
    mockSignOut.mockReturnValue(
      new Promise<void>(resolve => {
        finish = resolve;
      }),
    );
    const renderer = render(
      <AttendanceProvider>
        <RootNavigator />
      </AttendanceProvider>,
    );
    await settle();
    await flush();
    expect(textsOf(renderer)).toContain(
      'El servidor no respondió bien. Se intenta de nuevo solo.',
    );
    press(renderer, 'Cerrar sesión');
    await flush();
    expect(mockSignOut).toHaveBeenCalledTimes(1);
    expect(textsOf(renderer)).toContain('Cerrando sesión…');
    await act(async () => {
      finish();
      await Promise.resolve();
    });
  });

  it('without the pilot the same person opens on «Usa la web», and the project is never asked', async () => {
    mockAuth = {
      ...resident(),
      profile: {
        ...(resident().profile as NonNullable<AuthState['profile']>),
        client: { reportScreen: false, minVersion: null },
      },
    } as AuthState;
    const renderer = render(
      <AttendanceProvider>
        <RootNavigator />
      </AttendanceProvider>,
    );
    await settle();
    expect(textsOf(renderer)).toContain('Por ahora, reporta en la web');
    expect(mockRequest).not.toHaveBeenCalled();
    // No home shows hours here: the marks are not read.
    expect(mockMarks).not.toHaveBeenCalled();
  });

  it('a phone with no attendance profile: the bridge’s marks() is never asked (it would create zentrack.db)', async () => {
    mockProfiles = [];
    mockCurrentPersona = null;
    const renderer = await openHome();
    await settle();
    tap(renderer, 'Jornada');
    await settle();
    expect(frontLabels(renderer)).toContain(
      'INSCRIBIR MI CARA. Para marcar tu entrada y tu salida',
    );
    expect(mockMarks).not.toHaveBeenCalled();
  });
});

describe('Klima navigation: the SST’s and the storekeeper’s homes', () => {
  // The safety report is named for the moment of the day: the test says it at noon, whatever hour it runs.
  beforeEach(() => {
    jest.useFakeTimers({
      now: new Date('2026-12-02T12:30:00-05:00'),
      advanceTimers: true,
    });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  function signedInAs(role: UserRole): AuthState {
    const base = resident();
    const profile = base.profile as NonNullable<AuthState['profile']>;
    return {
      ...base,
      profile: { ...profile, user: { ...profile.user, role } },
    } as AuthState;
  }

  async function openAs(
    role: UserRole,
    header: string,
  ): Promise<TestRenderer.ReactTestRenderer> {
    mockAuth = signedInAs(role);
    const renderer = render(
      <AttendanceProvider>
        <RootNavigator />
      </AttendanceProvider>,
    );
    await settle();
    await flush();
    expect(textsOf(renderer)).toContain(header);
    return renderer;
  }

  it('an SST opens on the SST home, and «Qué contar» shows the five safety points', async () => {
    const renderer = await openAs(
      UserRole.SAFETY_OFFICER,
      'Reporte de seguridad del mediodía',
    );
    tap(renderer, 'Qué contar');
    await flush();
    expect(frontTexts(renderer)).toEqual(
      expect.arrayContaining([
        '1 · Charla',
        '2 · Protección y permisos',
        '3 · Riesgos',
        '4 · Incidentes',
        '5 · Pendientes',
      ]),
    );
    expect(pressBack()).toBe(true);
    await flush();
    expect(frontTexts(renderer)).toContain('0054 · Magangué Occidente');
  });

  it('the storekeeper: the report one tap away; its «Qué contar», and back walks to the report, then home', async () => {
    const renderer = await openAs(UserRole.STOREKEEPER, 'Reporte del almacén');
    tap(renderer, 'REPORTE DE AUDIO');
    await flush();
    expect(frontTexts(renderer)).toContain('Reporte del almacén');

    tap(renderer, 'Qué contar');
    await flush();
    expect(frontTexts(renderer)).toEqual(
      expect.arrayContaining(['1 · Movimientos', '4 · Novedades']),
    );

    // Android's back leaves the guide for the report it was opened from…
    expect(pressBack()).toBe(true);
    await flush();
    expect(frontTexts(renderer)).toContain('Reporte del almacén');
    expect(frontLabels(renderer)).toEqual(
      expect.arrayContaining(['AUDIO. Toca y habla', 'ENVIAR']),
    );

    // …and from the report, home.
    expect(pressBack()).toBe(true);
    await flush();
    expect(frontTexts(renderer)).toContain('0054 · Magangué Occidente');
    expect(frontLabels(renderer)).toContain(
      'REPORTE DE AUDIO. Cómo va el almacén',
    );
  });
});
