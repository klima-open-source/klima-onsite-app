/**
 * @jest-environment node
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import React from 'react';
import {
  Appearance,
  AppState,
  BackHandler,
  DeviceEventEmitter,
  Platform,
  StatusBar,
} from 'react-native';
import type TestRenderer from 'react-test-renderer';
import { act } from 'react-test-renderer';
import { AccountStatus } from '~/features/people/types';
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import {
  RESTORE_AUTO_RETRY_MS,
  SessionStatus,
} from '../../src/onsite/auth/auth-service';
import type { AuthState } from '../../src/onsite/auth/auth-service';
import { OnsiteScreen } from '../../src/onsite/navigation/screens';
import { webUrlFor } from '../../src/onsite/web-fallback';
import {
  buttonLabels,
  flush,
  hasButton,
  press,
  render,
  textsOf,
} from '../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

// --- the session, as a store the test can move -------------------------------
let mockAuth: AuthState = { status: SessionStatus.SIGNED_OUT, profile: null };
const mockListeners = new Set<() => void>();
const mockSignIn = jest.fn();
const mockSignOut = jest.fn();
const mockRetryRestore = jest.fn();
const mockActivateDevice = jest.fn();
const mockNoteAccount = jest.fn();
const mockRenewSession = jest.fn();
const mockRequest = jest.fn();
function setAuth(next: AuthState) {
  mockAuth = next;
  act(() => {
    mockListeners.forEach(listener => listener());
  });
}
jest.mock('../../src/onsite/auth/SessionProvider', () => {
  const { useEffect: useEffectMock, useReducer } = jest.requireActual('react');
  return {
    useSession: () => {
      const [, force] = useReducer((n: number) => n + 1, 0);
      useEffectMock(() => {
        mockListeners.add(force);
        return () => {
          mockListeners.delete(force);
        };
      }, []);
      return {
        state: mockAuth,
        signIn: mockSignIn,
        activateDevice: mockActivateDevice,
        noteAccount: mockNoteAccount,
        renewSession: mockRenewSession,
        api: { request: mockRequest, requestRaw: jest.fn() },
        signOut: mockSignOut,
        // A new function on every render, as a provider that does not memoize would give.
        retryRestore: () => mockRetryRestore(),
      };
    },
  };
});

// --- attendance: the module is a stub with a real nested stack ---------------
const mockGate = {
  mounts: 0,
  unmounts: 0,
  props: {} as Record<string, unknown>,
  /** Called from the gate's first effect: what was already true once its first frame was committed. */
  onMount: null as (() => void) | null,
};
let mockFacialNav: { navigate(name: string): void } | null = null;
jest.mock('../../src/facial/FacialGate', () => {
  const ReactMock = jest.requireActual('react');
  const { Text } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: function MockGate(props: { children: React.ReactNode }) {
      ReactMock.useEffect(() => {
        mockGate.mounts += 1;
        mockGate.onMount?.();
        return () => {
          mockGate.unmounts += 1;
        };
      }, []);
      mockGate.props = props as unknown as Record<string, unknown>;
      return ReactMock.createElement(
        ReactMock.Fragment,
        null,
        ReactMock.createElement(Text, null, 'GATE'),
        props.children,
      );
    },
  };
});
jest.mock('../../src/facial/navigation/FacialNavigator', () => {
  const ReactMock = jest.requireActual('react');
  const { Text } = jest.requireActual('react-native');
  const { createNativeStackNavigator: create } = jest.requireActual(
    '@react-navigation/native-stack',
  );
  const Stack = create();
  const screen = (name: string) => {
    const Screen = ({
      navigation,
    }: {
      navigation: { navigate(n: string): void };
    }) => {
      mockFacialNav = navigation;
      return ReactMock.createElement(Text, null, `attendance:${name}`);
    };
    return Screen;
  };
  return {
    __esModule: true,
    default: () =>
      ReactMock.createElement(
        Stack.Navigator,
        { initialRouteName: 'Login', screenOptions: { headerShown: false } },
        ReactMock.createElement(Stack.Screen, {
          name: 'Login',
          component: screen('Login'),
        }),
        ReactMock.createElement(Stack.Screen, {
          name: 'Dashboard',
          component: screen('Dashboard'),
        }),
        ReactMock.createElement(Stack.Screen, {
          name: 'ReconocimientoFacial',
          component: screen('ReconocimientoFacial'),
        }),
      ),
  };
});
// --- the farm-entry record: whether «Antes de empezar» is due, and its answers ---
let mockPresenceStep = 'none';
let mockPresenceOffered = false;
const mockPresenceAccept = jest.fn(async () => undefined);
const mockPresenceDecline = jest.fn();
const mockPresenceBackground = jest.fn();
jest.mock('../../src/onsite/presence/usePresence', () => ({
  usePresenceHold: () => undefined,
  usePresenceIntro: () => ({
    step: mockPresenceStep,
    offered: mockPresenceOffered,
    withAppClosed: true,
    accept: mockPresenceAccept,
    decline: mockPresenceDecline,
    answerBackground: mockPresenceBackground,
  }),
  usePresenceChoice: () => ({
    choice: 'none',
    turnOn: jest.fn(),
    turnOff: jest.fn(),
  }),
}));
// The outbox, as a store the test can set: the sheet that asks before leaving an account counts it.
const mockOutbox = {
  snapshot: {
    pendingMine: 0,
    sendingNow: false,
    lastError: null,
    othersWaiting: 0,
    countsKnown: true,
  },
  sendNow: jest.fn(async () => undefined),
};
jest.mock('../../src/onsite/outbox/useOutbox', () => ({
  useOutbox: () => ({
    snapshot: mockOutbox.snapshot,
    sendNow: mockOutbox.sendNow,
    afterCapture: jest.fn(),
  }),
}));
const mockSnapshot = jest.fn();
jest.mock('../../src/facial/bridge', () => ({
  ATTENDANCE_BRIDGE_TIMEOUT_MS: 1_500,
  createAttendanceBridge: () => ({ snapshot: mockSnapshot }),
}));
// How many times Inicio was drawn: for a phone with face profiles it must be never.
const mockInicio = { renders: 0 };
jest.mock('../../src/shell/EntryScreen', () => {
  const ReactMock = jest.requireActual('react');
  const actual = jest.requireActual('../../src/shell/EntryScreen');
  return {
    ...actual,
    EntryScreen: (props: Record<string, unknown>) => {
      mockInicio.renders += 1;
      return ReactMock.createElement(actual.EntryScreen, props);
    },
  };
});
// onsite.db, counted: a phone without a session must never open (and so create) it.
const mockOpenOutboxDb = jest.fn(() => {
  throw new Error('onsite.db opened');
});
jest.mock('../../src/onsite/outbox/outbox-db', () => ({
  openOutboxDb: () => mockOpenOutboxDb(),
}));
jest.mock('../../src/shell/DiagnosticsScreen', () => {
  const { Text } = jest.requireActual('react-native');
  const ReactMock = jest.requireActual('react');
  return {
    DiagnosticsScreen: () => ReactMock.createElement(Text, null, 'DIAGNOSTICO'),
  };
});

import { ButtonSize, ButtonVariant } from '../../src/ui/BigActionButton';
import { SCREEN_HEADER_TEST_ID } from '../../src/ui/ScreenHeader';
import RootNavigator, {
  ATTENDANCE_STATUS_BAR,
  KLIMA_STATUS_BAR,
  RESTORE_AUTO_RETRY_MAX_TRIES,
} from '../../src/shell/RootNavigator';
import { LOGO_TEST_ID } from '../../src/shell/EntryScreen';
import { RENAME_NOTICE_SEEN_KEY } from '../../src/shell/rename-notice';
import { RENAME_TEXTS } from '../../src/shell/texts';
import {
  ATTENDANCE_RETRY_MS,
  AttendanceProvider,
} from '../../src/shell/use-attendance-snapshot';

/** The app as App.tsx composes it: attendance read above, the session (mocked) and the navigator. */
function app() {
  return (
    <AttendanceProvider>
      <RootNavigator />
    </AttendanceProvider>
  );
}

// ------------------------------------------------------------------------------
const backHandlers: Array<() => boolean | null | undefined> = [];
const appStateHandlers: Array<(state: string) => void> = [];
/** Every AppState listener (the attendance read's and the root's) hears the change. */
function appStateHandler(state: string) {
  act(() => {
    appStateHandlers.forEach(handler => handler(state));
  });
}

/** The Android back button: the last listener that answers `true` took it; otherwise the app would close. */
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

function userWith(role: UserRole | string, email = 'ana@example.com'): User {
  return {
    id: 'u1',
    email,
    name: 'Ana',
    role: role as UserRole,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

function signedIn(
  role: UserRole | string,
  minVersion: string | null = null,
): AuthState {
  return {
    status: SessionStatus.SIGNED_IN,
    profile: {
      user: userWith(role),
      client: { reportScreen: false, minVersion },
      savedAt: '2026-12-01T12:00:00.000Z',
    },
  };
}

const SIGNED_OUT: AuthState = {
  status: SessionStatus.SIGNED_OUT,
  profile: null,
};
const RESTORING: AuthState = { status: SessionStatus.RESTORING, profile: null };
const EXPIRED_NO_PROFILE: AuthState = {
  status: SessionStatus.EXPIRED,
  profile: null,
};

function snapshotWith(profiles: number, owner: string | null = null) {
  return {
    profiles: Array.from({ length: profiles }, (_, i) => ({
      personaId: i + 1,
      name: i === 0 && owner ? owner : `Persona ${i + 1}`,
    })),
    currentPersonaId: owner ? 1 : null,
    waiting: 0,
  };
}

async function open(
  auth: AuthState,
  snapshot: ReturnType<typeof snapshotWith> | null = null,
) {
  mockAuth = auth;
  mockSnapshot.mockResolvedValue(snapshot);
  const renderer = render(app());
  await flush();
  return renderer;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useRealTimers();
  mockPresenceStep = 'none';
  mockPresenceOffered = false;
  mockGate.mounts = 0;
  mockGate.unmounts = 0;
  mockGate.onMount = null;
  mockInicio.renders = 0;
  mockFacialNav = null;
  mockListeners.clear();
  backHandlers.length = 0;
  appStateHandlers.length = 0;
  mockOutbox.snapshot = {
    ...mockOutbox.snapshot,
    pendingMine: 0,
    countsKnown: true,
  };
  mockSignIn.mockResolvedValue(undefined);
  mockActivateDevice.mockResolvedValue(undefined);
  mockNoteAccount.mockResolvedValue(undefined);
  mockRenewSession.mockResolvedValue(undefined);
  mockRequest.mockResolvedValue({ account: 'pendiente' });
  mockSignOut.mockResolvedValue(undefined);
  mockRetryRestore.mockResolvedValue(undefined);
  mockAuth = SIGNED_OUT;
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
    .mockImplementation((_type, handler) => {
      const listener = handler as (state: string) => void;
      appStateHandlers.push(listener);
      // Really removed, so a listener left behind by an effect that restarted is caught.
      return {
        remove: () => {
          const at = appStateHandlers.indexOf(listener);
          if (at >= 0) appStateHandlers.splice(at, 1);
        },
      };
    });
  return AsyncStorage.clear();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** Presses of the same button slot inside the double-tap guard need the clock to move. */
function skipGuard() {
  jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_000);
}

describe('RootNavigator: the first screen of every state', () => {
  it('without a session the app opens on Inicio, with MARCAR ASISTENCIA first', async () => {
    const renderer = await open(SIGNED_OUT);

    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Klima Onsite',
        'Asistencia y reportes de obra, con o sin señal.',
        'Una app de Solé',
      ]),
    );
    expect(buttonLabels(renderer).slice(0, 2)).toEqual([
      expect.stringMatching(/^MARCAR ASISTENCIA/),
      expect.stringMatching(/^Soy residente, almacenista o SST/),
    ]);
  });

  it('the attendance module does not start until it is opened', async () => {
    await open(SIGNED_OUT);
    expect(mockGate.mounts).toBe(0);
  });

  it('MARCAR ASISTENCIA opens the attendance module at its Login', async () => {
    const renderer = await open(SIGNED_OUT);
    press(renderer, 'MARCAR ASISTENCIA');
    await flush();

    expect(mockGate.mounts).toBe(1);
    expect(textsOf(renderer)).toContain('attendance:Login');
  });

  it('a phone with face profiles and no session opens straight into attendance, with the strip', async () => {
    const renderer = await open(SIGNED_OUT, snapshotWith(2, 'Juan'));

    expect(textsOf(renderer)).toContain('attendance:Login');
    expect(hasButton(renderer, '¿Reportas en obra? Activa tu cuenta')).toBe(
      true,
    );
    expect(mockGate.mounts).toBe(1);
  });

  it('an unreadable bridge opens Inicio and the app still renders', async () => {
    mockAuth = SIGNED_OUT;
    mockSnapshot.mockRejectedValue(new Error('disco'));
    const renderer = render(app());
    await flush();
    expect(hasButton(renderer, 'MARCAR ASISTENCIA')).toBe(true);
    expect(hasButton(renderer, 'Soy residente, almacenista o SST')).toBe(true);
    expect(mockGate.mounts).toBe(0);
  });

  it('a phone with face profiles and no session: the first screen drawn is attendance, Inicio never', async () => {
    const renderer = await open(SIGNED_OUT, snapshotWith(2, 'Juan'));
    expect(textsOf(renderer)).toContain('attendance:Login');
    expect(mockInicio.renders).toBe(0);
  });

  it('a slow bridge: a neutral screen first, then the right one', async () => {
    let answer: (value: ReturnType<typeof snapshotWith>) => void = () =>
      undefined;
    mockSnapshot.mockReturnValue(
      new Promise(resolve => {
        answer = resolve;
      }),
    );
    mockAuth = SIGNED_OUT;
    const renderer = render(app());
    await flush();
    expect(textsOf(renderer)).toEqual([]);
    expect(buttonLabels(renderer)).toEqual([]);
    expect(mockInicio.renders).toBe(0);

    answer(snapshotWith(1, 'Juan'));
    await flush();
    expect(textsOf(renderer)).toContain('attendance:Login');
    expect(mockInicio.renders).toBe(0);
  });

  it('a slow bridge that says «no profiles» ends on Inicio', async () => {
    let answer: (value: ReturnType<typeof snapshotWith>) => void = () =>
      undefined;
    mockSnapshot.mockReturnValue(
      new Promise(resolve => {
        answer = resolve;
      }),
    );
    mockAuth = SIGNED_OUT;
    const renderer = render(app());
    await flush();
    expect(buttonLabels(renderer)).toEqual([]);
    answer(snapshotWith(0));
    await flush();
    expect(hasButton(renderer, 'MARCAR ASISTENCIA')).toBe(true);
  });

  it('a bridge that never answers holds the first screen only for its bounded time', async () => {
    jest.useFakeTimers();
    mockSnapshot.mockReturnValue(new Promise(() => undefined));
    mockAuth = SIGNED_OUT;
    const renderer = render(app());
    await flush();
    expect(buttonLabels(renderer)).toEqual([]);

    act(() => {
      jest.advanceTimersByTime(1_600);
    });
    await flush();
    expect(buttonLabels(renderer)).toEqual([]); // still inside the net (1.5 s + 250 ms)
    act(() => {
      jest.advanceTimersByTime(300);
    });
    await flush();
    expect(hasButton(renderer, 'MARCAR ASISTENCIA')).toBe(true);
    expect(mockGate.mounts).toBe(0);
  });

  it('a session never waits for the bridge: Klima is drawn at once', async () => {
    mockAuth = signedIn(UserRole.RESIDENT);
    mockSnapshot.mockReturnValue(new Promise(() => undefined));
    const renderer = render(app());
    expect(textsOf(renderer)).toContain('Por ahora, reporta en la web');
    // What the shell reads from the phone at start (the notice's mark) settles inside the test.
    await flush();
  });

  it('a later change in the profile count never moves an untouched Inicio when the first read was known', async () => {
    jest.useFakeTimers();
    mockSnapshot
      .mockResolvedValueOnce(snapshotWith(0))
      .mockResolvedValue(snapshotWith(2, 'Juan'));
    mockAuth = SIGNED_OUT;
    const renderer = render(app());
    await flush();
    expect(hasButton(renderer, 'MARCAR ASISTENCIA')).toBe(true);

    appStateHandler('active');
    await flush();
    act(() => {
      jest.advanceTimersByTime(ATTENDANCE_RETRY_MS + 10);
    });
    await flush();
    expect(hasButton(renderer, 'MARCAR ASISTENCIA')).toBe(true);
    expect(mockGate.mounts).toBe(0);
  });

  describe('when the first read was unknown and a later one finds face profiles', () => {
    async function unknownThenProfiles() {
      jest.useFakeTimers();
      mockSnapshot
        .mockResolvedValueOnce(null)
        .mockResolvedValue(snapshotWith(1, 'Juan'));
      mockAuth = SIGNED_OUT;
      const renderer = render(app());
      await flush();
      expect(hasButton(renderer, 'MARCAR ASISTENCIA')).toBe(true); // Inicio, for now
      return renderer;
    }

    it('an untouched Inicio goes to attendance on the retry', async () => {
      const renderer = await unknownThenProfiles();
      act(() => {
        jest.advanceTimersByTime(ATTENDANCE_RETRY_MS + 10);
      });
      await flush();
      expect(textsOf(renderer)).toContain('attendance:Login');
      expect(mockGate.mounts).toBe(1);
    });

    it('so does a return to the foreground', async () => {
      const renderer = await unknownThenProfiles();
      appStateHandler('active');
      await flush();
      expect(textsOf(renderer)).toContain('attendance:Login');
    });

    it('a touch before the answer keeps the person where they are', async () => {
      const renderer = await unknownThenProfiles();
      const watcher = renderer.root.find(
        node =>
          typeof node.props.onStartShouldSetResponderCapture === 'function',
      );
      let claimed: unknown;
      act(() => {
        claimed = watcher.props.onStartShouldSetResponderCapture();
      });
      expect(claimed).toBe(false); // it only watches
      act(() => {
        jest.advanceTimersByTime(ATTENDANCE_RETRY_MS + 10);
      });
      await flush();
      expect(hasButton(renderer, 'MARCAR ASISTENCIA')).toBe(true);
      expect(mockGate.mounts).toBe(0);
    });

    it('having opened something keeps the person where they are', async () => {
      const renderer = await unknownThenProfiles();
      press(renderer, 'Soy de la oficina');
      await flush();
      act(() => {
        jest.advanceTimersByTime(ATTENDANCE_RETRY_MS + 10);
      });
      await flush();
      expect(textsOf(renderer)).toContain('Correo');
      expect(mockGate.mounts).toBe(0);
    });
  });

  it.each([
    ['a live session', signedIn(UserRole.RESIDENT)],
    [
      'an expired one',
      {
        status: SessionStatus.EXPIRED,
        profile: signedIn(UserRole.RESIDENT).profile,
      } as AuthState,
    ],
    ['an expired one without profile', EXPIRED_NO_PROFILE],
    ['a restoring one', RESTORING],
  ])(
    'with %s, even with face profiles, it opens on Klima',
    async (_name, auth) => {
      const renderer = await open(auth, snapshotWith(2, 'Juan'));
      expect(textsOf(renderer)).toContain('Klima Onsite');
      expect(mockGate.mounts).toBe(0);
      expect(hasButton(renderer, 'MARCAR ASISTENCIA')).toBe(true);
    },
  );

  it('a resident lands on «Por ahora, reporta en la web»', async () => {
    const renderer = await open(signedIn(UserRole.RESIDENT));
    expect(textsOf(renderer)).toContain('Por ahora, reporta en la web');
  });

  it('an outdated app opens on its home with the update band', async () => {
    const renderer = await open(signedIn(UserRole.RESIDENT, '99.0.0'));
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Por ahora, reporta en la web',
        'Hay una versión nueva de Klima Onsite.',
      ]),
    );
  });

  it('the admin lands on the menu with the board and the rest in the browser', async () => {
    const renderer = await open(signedIn(UserRole.ADMIN));
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining(['Tablero', 'Enviar avisos', 'Cerrar sesión']),
    );
    expect(textsOf(renderer)).toContain('Abrir en el navegador');
  });

  it('a role with no native home says «No tienes acceso.»', async () => {
    const renderer = await open(signedIn(UserRole.OM_TECHNICIAN));
    expect(textsOf(renderer)).toContain('No tienes acceso.');
  });

  it('a person due «Antes de empezar» sees it before Klima, and both answers reach the record', async () => {
    mockPresenceStep = 'intro';
    const renderer = await open(signedIn(UserRole.OM_TECHNICIAN));
    expect(textsOf(renderer)).toContain('Antes de empezar');
    expect(textsOf(renderer)).not.toContain('No tienes acceso.');
    expect(hasButton(renderer, 'ENTENDIDO, CONTINUAR')).toBe(true);
    press(renderer, 'Ahora no');
    expect(mockPresenceDecline).toHaveBeenCalledTimes(1);
    press(renderer, 'ENTENDIDO, CONTINUAR');
    await flush();
    expect(mockPresenceAccept).toHaveBeenCalledTimes(1);
  });

  it('Android 11+: the line before the settings page, and its answer reaches the record', async () => {
    mockPresenceStep = 'background';
    const renderer = await open(signedIn(UserRole.OM_TECHNICIAN));
    press(renderer, 'CONTINUAR');
    expect(mockPresenceBackground).toHaveBeenCalledWith(true);
  });

  it('an intro asked for from «Qué registra la app» is not the gate’s: Klima stays in front', async () => {
    mockPresenceStep = 'intro';
    mockPresenceOffered = true;
    const renderer = await open(signedIn(UserRole.OM_TECHNICIAN));
    expect(textsOf(renderer)).not.toContain('Antes de empezar');
    expect(textsOf(renderer)).toContain('No tienes acceso.');
  });

  it('signed out, «Antes de empezar» is never drawn', async () => {
    mockPresenceStep = 'intro';
    const renderer = await open(SIGNED_OUT);
    expect(textsOf(renderer)).not.toContain('Antes de empezar');
  });

  it('development: a long press on the logo opens the diagnostics', async () => {
    const renderer = await open(SIGNED_OUT);
    const logo = renderer.root.find(
      node =>
        node.props.testID === LOGO_TEST_ID &&
        typeof node.props.onLongPress === 'function',
    );
    expect(logo).toBeDefined();
    act(() => logo?.props.onLongPress());
    await flush();
    expect(textsOf(renderer)).toContain('DIAGNOSTICO');
  });
});

describe('RootNavigator: from every state attendance and signing in or out are visible', () => {
  const states: Array<{
    name: string;
    auth: AuthState;
    snapshot: ReturnType<typeof snapshotWith> | null;
    attendance: string;
    account: string;
    afterTap?: string;
  }> = [
    {
      name: 'empty phone, signed out',
      auth: SIGNED_OUT,
      snapshot: null,
      attendance: 'MARCAR ASISTENCIA',
      account: 'Soy residente, almacenista o SST',
    },
    {
      name: 'face profiles, signed out',
      auth: SIGNED_OUT,
      snapshot: snapshotWith(1, 'Juan'),
      attendance: 'attendance:Login',
      account: '¿Reportas en obra? Activa tu cuenta',
    },
    {
      name: 'restoring',
      auth: RESTORING,
      snapshot: null,
      attendance: 'MARCAR ASISTENCIA',
      account: '¿Tarda mucho?',
      afterTap: 'Entrar con otra cuenta',
    },
    {
      name: 'expired, no profile',
      auth: EXPIRED_NO_PROFILE,
      snapshot: null,
      attendance: 'MARCAR ASISTENCIA',
      account: 'ENTRAR',
    },
    {
      name: 'expired, with profile',
      auth: {
        status: SessionStatus.EXPIRED,
        profile: signedIn(UserRole.RESIDENT).profile,
      } as AuthState,
      snapshot: null,
      attendance: 'MARCAR ASISTENCIA',
      account: 'ENTRAR',
    },
    {
      name: 'resident',
      auth: signedIn(UserRole.RESIDENT),
      snapshot: null,
      attendance: 'MARCAR ASISTENCIA',
      account: 'Menú',
      afterTap: 'Cerrar sesión',
    },
    {
      name: 'resident, outdated',
      auth: signedIn(UserRole.RESIDENT, '99.0.0'),
      snapshot: null,
      attendance: 'MARCAR ASISTENCIA',
      account: 'Menú',
      afterTap: 'Cerrar sesión',
    },
    {
      name: 'admin, attendance unreadable',
      auth: signedIn(UserRole.ADMIN),
      snapshot: null,
      attendance: 'MARCAR ASISTENCIA',
      account: 'Cerrar sesión',
    },
    {
      name: 'admin, attendance readable',
      auth: signedIn(UserRole.ADMIN),
      snapshot: snapshotWith(1, 'Juan'),
      attendance: 'Mi asistencia',
      account: 'Cerrar sesión',
    },
    {
      name: 'O&M technician',
      auth: signedIn(UserRole.OM_TECHNICIAN),
      snapshot: null,
      attendance: 'MARCAR ASISTENCIA',
      account: 'Cerrar sesión',
    },
    {
      name: 'unknown role',
      auth: signedIn('inventado'),
      snapshot: null,
      attendance: 'MARCAR ASISTENCIA',
      account: 'Cerrar sesión',
    },
  ];

  it.each(states)(
    '$name',
    async ({ auth, snapshot, attendance, account, afterTap }) => {
      const renderer = await open(auth, snapshot);
      const visible = () => [...buttonLabels(renderer), ...textsOf(renderer)];
      expect(visible().some(text => text.startsWith(attendance))).toBe(true);
      expect(visible().some(text => text.startsWith(account))).toBe(true);
      if (afterTap) {
        press(renderer, account);
        await flush();
        expect(visible().some(text => text.startsWith(afterTap))).toBe(true);
      }
    },
  );
});

describe('RootNavigator: the strip and the way in and out of attendance', () => {
  it('the strip opens «Activar mi cuenta», and Android back from it returns to attendance', async () => {
    const renderer = await open(SIGNED_OUT, snapshotWith(1, 'Juan'));
    press(renderer, '¿Reportas en obra?');
    await flush();
    expect(textsOf(renderer)).toContain('Se abre pronto');

    expect(pressBack()).toBe(true);
    await flush();
    expect(textsOf(renderer)).toContain('attendance:Login');
  });

  it('the office link «Soy de la oficina» on «Activar mi cuenta» opens the email sign-in', async () => {
    const renderer = await open(SIGNED_OUT, snapshotWith(1, 'Juan'));
    press(renderer, '¿Reportas en obra?');
    await flush();
    press(renderer, 'Soy de la oficina');
    await flush();
    expect(textsOf(renderer)).toContain('Correo');
  });

  it('the strip is not drawn over the camera, and comes back with the Dashboard rules', async () => {
    const renderer = await open(SIGNED_OUT, snapshotWith(1, 'Juan'));
    expect(hasButton(renderer, '¿Reportas en obra?')).toBe(true);

    act(() => mockFacialNav?.navigate('ReconocimientoFacial'));
    await flush();
    expect(textsOf(renderer)).toContain('attendance:ReconocimientoFacial');
    expect(hasButton(renderer, '¿Reportas en obra?')).toBe(false);

    act(() => mockFacialNav?.navigate('Dashboard'));
    await flush();
    // Signed out: the Dashboard shows no strip (the person is marking).
    expect(hasButton(renderer, '¿Reportas en obra?')).toBe(false);
  });

  it('with a session the strip offers the way back, which returns to Klima without touching the attendance stack', async () => {
    const renderer = await open(signedIn(UserRole.RESIDENT));
    press(renderer, 'MARCAR ASISTENCIA');
    await flush();
    expect(hasButton(renderer, 'Volver al inicio')).toBe(true);

    const emitted = jest.spyOn(DeviceEventEmitter, 'emit');
    press(renderer, 'Volver al inicio');
    await flush();

    expect(textsOf(renderer)).toContain('Por ahora, reporta en la web');
    expect(mockGate.unmounts).toBe(1); // leaving attendance unmounts it: its GPS watch stops
    expect(emitted).not.toHaveBeenCalled(); // no authLogout / authSuccess reset of its stack
  });

  it('the office gets «Volver al tablero»', async () => {
    const renderer = await open(
      signedIn(UserRole.ADMIN),
      snapshotWith(1, 'Juan'),
    );
    press(renderer, 'Mi asistencia');
    await flush();
    expect(hasButton(renderer, 'Volver al tablero')).toBe(true);
  });

  it('with a session the gate also offers the way out, and a resident is told the reports are safe', async () => {
    const renderer = await open(signedIn(UserRole.RESIDENT));
    press(renderer, 'MARCAR ASISTENCIA');
    await flush();
    expect(mockGate.props).toMatchObject({ leaveLabel: 'Volver al inicio' });
    expect(typeof mockGate.props.onLeave).toBe('function');
  });

  it('without a session the gate offers no way out of its own', async () => {
    const renderer = await open(SIGNED_OUT);
    press(renderer, 'MARCAR ASISTENCIA');
    await flush();
    expect(mockGate.props.onLeave).toBeUndefined();
  });

  it('leaving and re-entering attendance mounts the gate again, once each', async () => {
    const renderer = await open(signedIn(UserRole.RESIDENT));
    press(renderer, 'MARCAR ASISTENCIA');
    await flush();
    press(renderer, 'Volver al inicio');
    await flush();
    skipGuard();
    press(renderer, 'MARCAR ASISTENCIA');
    await flush();
    expect(mockGate.mounts).toBe(2);
    expect(mockGate.unmounts).toBe(1);
  });
});

describe('RootNavigator: Android back', () => {
  it('from Inicio it leaves the app', async () => {
    await open(SIGNED_OUT);
    expect(pressBack()).toBe(false);
  });

  it('from attendance opened over Inicio it returns to Inicio', async () => {
    const renderer = await open(SIGNED_OUT);
    press(renderer, 'MARCAR ASISTENCIA');
    await flush();
    expect(pressBack()).toBe(true);
    await flush();
    expect(hasButton(renderer, 'Soy residente, almacenista o SST')).toBe(true);
    expect(mockGate.unmounts).toBe(1);
  });

  it('from attendance that opened first it leaves the app, as 1.3.3 did', async () => {
    await open(SIGNED_OUT, snapshotWith(1, 'Juan'));
    expect(pressBack()).toBe(false);
  });

  it('inside attendance it goes back through attendance first', async () => {
    const renderer = await open(SIGNED_OUT, snapshotWith(1, 'Juan'));
    act(() => mockFacialNav?.navigate('ReconocimientoFacial'));
    await flush();
    expect(pressBack()).toBe(true);
    await flush();
    expect(textsOf(renderer)).toContain('attendance:Login');
    expect(mockGate.unmounts).toBe(0);
  });

  it('from Entrar opened over Inicio it returns to Inicio', async () => {
    const renderer = await open(SIGNED_OUT);
    press(renderer, 'Soy de la oficina');
    await flush();
    expect(pressBack()).toBe(true);
    await flush();
    expect(hasButton(renderer, 'MARCAR ASISTENCIA')).toBe(true);
  });

  it('from Klima it leaves the app', async () => {
    await open(signedIn(UserRole.RESIDENT));
    expect(pressBack()).toBe(false);
  });

  it('after a sign-in Entrar is gone from the history: back leaves the app', async () => {
    const renderer = await open(SIGNED_OUT);
    press(renderer, 'Soy de la oficina');
    await flush();
    setAuth(signedIn(UserRole.RESIDENT));
    await flush();
    expect(textsOf(renderer)).toContain('Por ahora, reporta en la web');
    expect(pressBack()).toBe(false);
  });
});

describe('RootNavigator: the session changes after the first frame', () => {
  it('signing in on Entrar opens Klima', async () => {
    const renderer = await open(SIGNED_OUT);
    press(renderer, 'Soy de la oficina');
    await flush();
    setAuth(signedIn(UserRole.ADMIN));
    await flush();
    expect(textsOf(renderer)).toContain('Tablero');
  });

  it('a restore that finishes changes the room without moving the person out of attendance', async () => {
    const renderer = await open(RESTORING);
    expect(textsOf(renderer)).toContain('Abriendo tu sesión…');
    press(renderer, 'MARCAR ASISTENCIA');
    await flush();
    expect(textsOf(renderer)).toContain('attendance:Login');

    setAuth(signedIn(UserRole.RESIDENT));
    await flush();
    expect(textsOf(renderer)).toContain('attendance:Login');
    expect(hasButton(renderer, 'Volver al inicio')).toBe(true);
  });

  it('a restore that finishes on Klima shows the home', async () => {
    const renderer = await open(RESTORING);
    setAuth(signedIn(UserRole.RESIDENT));
    await flush();
    expect(textsOf(renderer)).toContain('Por ahora, reporta en la web');
  });

  it('signing out leaves Klima for Inicio, or for attendance when the phone has face profiles', async () => {
    const empty = await open(signedIn(UserRole.OM_TECHNICIAN));
    press(empty, 'Cerrar sesión');
    await flush();
    setAuth(SIGNED_OUT);
    await flush();
    expect(hasButton(empty, 'Soy residente, almacenista o SST')).toBe(true);
    expect(mockSignOut).toHaveBeenCalledTimes(1);
    act(() => empty.unmount());

    mockListeners.clear();
    const withFaces = await open(
      signedIn(UserRole.OM_TECHNICIAN),
      snapshotWith(1, 'Juan'),
    );
    skipGuard();
    press(withFaces, 'Cerrar sesión');
    await flush();
    setAuth(SIGNED_OUT);
    await flush();
    expect(textsOf(withFaces)).toContain('attendance:Login');
  });

  it('while signing out the screen shows progress and offers no sign-in', async () => {
    let finish: () => void = () => undefined;
    mockSignOut.mockReturnValue(
      new Promise<void>(resolve => {
        finish = resolve;
      }),
    );
    const renderer = await open(signedIn(UserRole.OM_TECHNICIAN));
    press(renderer, 'Cerrar sesión');
    await flush();
    expect(textsOf(renderer)).toContain('Cerrando sesión…');
    expect(hasButton(renderer, 'ENTRAR')).toBe(false);
    finish();
    await flush();
  });

  it('an expired session offers Entrar with the email that ended', async () => {
    const expired: AuthState = {
      status: SessionStatus.EXPIRED,
      profile: signedIn(UserRole.RESIDENT).profile,
    } as AuthState;
    const renderer = await open(expired);
    press(renderer, 'ENTRAR');
    await flush();
    const inputs = renderer.root.findAll(
      node =>
        node.props.accessibilityLabel === 'Correo' &&
        node.props.value !== undefined,
    );
    expect(inputs[0].props.value).toBe('ana@example.com');
  });

  it('while RESTORING it tries again on foreground and every few seconds, and stops when it is over', async () => {
    jest.useFakeTimers();
    const renderer = await open(RESTORING);
    appStateHandler('active');
    expect(mockRetryRestore).toHaveBeenCalledTimes(1);

    act(() => {
      jest.advanceTimersByTime(10_500);
    });
    expect(mockRetryRestore).toHaveBeenCalledTimes(2);

    setAuth(signedIn(UserRole.RESIDENT));
    mockRetryRestore.mockClear();
    act(() => {
      jest.advanceTimersByTime(30_000);
    });
    expect(mockRetryRestore).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });
});

describe('RootNavigator: the session ends while attendance is open over Klima', () => {
  it('back from attendance lands on the signed-out first screen, never on a blank one', async () => {
    const renderer = await open(signedIn(UserRole.RESIDENT));
    press(renderer, 'MARCAR ASISTENCIA');
    await flush();
    expect(textsOf(renderer)).toContain('attendance:Login');

    setAuth(SIGNED_OUT); // the sign-out that started offline finished meanwhile
    await flush();
    expect(textsOf(renderer)).toContain('attendance:Login'); // nobody is pulled out of attendance

    expect(pressBack()).toBe(true);
    await flush();
    expect(hasButton(renderer, 'MARCAR ASISTENCIA')).toBe(true);
    expect(hasButton(renderer, 'Soy residente, almacenista o SST')).toBe(true);
  });

  it('with face profiles on the phone it lands on attendance again, once', async () => {
    const renderer = await open(
      signedIn(UserRole.RESIDENT),
      snapshotWith(1, 'Juan'),
    );
    press(renderer, 'MARCAR ASISTENCIA');
    await flush();
    const mountsBefore = mockGate.mounts;
    setAuth(SIGNED_OUT);
    await flush();
    expect(pressBack()).toBe(true);
    await flush();
    expect(textsOf(renderer)).toContain('attendance:Login');
    expect(mockGate.mounts).toBe(mountsBefore + 1);
  });

  it('when the sign-out finishes on Klima itself the stack is reset once, not twice', async () => {
    const renderer = await open(
      signedIn(UserRole.OM_TECHNICIAN),
      snapshotWith(1, 'Juan'),
    );
    setAuth(SIGNED_OUT);
    await flush();
    expect(textsOf(renderer)).toContain('attendance:Login');
    expect(mockGate.mounts).toBe(1);
  });
});

describe('RootNavigator: a restore that finishes while the sign-in form is in use', () => {
  async function openFormFromRestoring() {
    const renderer = await open(RESTORING);
    press(renderer, '¿Tarda mucho?');
    skipGuard();
    press(renderer, 'Entrar con otra cuenta');
    await flush();
    expect(textsOf(renderer)).toContain('Correo');
    return renderer;
  }
  const emailInput = (renderer: Awaited<ReturnType<typeof open>>) =>
    renderer.root.findAll(
      node =>
        node.props.accessibilityLabel === 'Correo' &&
        typeof node.props.onChangeText === 'function',
    )[0];

  it('does not take the form from someone who is typing', async () => {
    const renderer = await openFormFromRestoring();
    act(() => emailInput(renderer).props.onChangeText('otra@example.com'));
    setAuth(signedIn(UserRole.RESIDENT));
    await flush();
    expect(textsOf(renderer)).toContain('Correo');
    expect(emailInput(renderer).props.value).toBe('otra@example.com');
  });

  it('a sign-in that then works opens Klima by itself, explicitly', async () => {
    const renderer = await openFormFromRestoring();
    act(() => emailInput(renderer).props.onChangeText('otra@example.com'));
    setAuth(signedIn(UserRole.RESIDENT));
    await flush();
    const password = renderer.root.findAll(
      node =>
        node.props.accessibilityLabel === 'Contraseña' &&
        typeof node.props.onChangeText === 'function',
    )[0];
    act(() => password.props.onChangeText('secreto'));
    skipGuard();
    press(renderer, 'ENTRAR');
    await flush();
    expect(mockSignIn).toHaveBeenCalledWith('otra@example.com', 'secreto');
    expect(textsOf(renderer)).toContain('Por ahora, reporta en la web');
  });

  it('an untouched form is left for Klima as before', async () => {
    const renderer = await openFormFromRestoring();
    setAuth(signedIn(UserRole.RESIDENT));
    await flush();
    expect(textsOf(renderer)).toContain('Por ahora, reporta en la web');
  });
});

describe('RootNavigator: the restore is retried a bounded number of times', () => {
  it('stops its own interval after the cap, however long the profile keeps failing', async () => {
    jest.useFakeTimers();
    const renderer = await open(RESTORING);
    const baseline = appStateHandlers.length;
    mockRetryRestore.mockClear();
    // Each try emits a brand-new RESTORING object, like the real service does.
    mockRetryRestore.mockImplementation(async () => {
      setAuth({ status: SessionStatus.RESTORING, profile: null });
    });
    // One interval per act(): each emission re-renders the shell before the next tick, as on
    // the phone. Advancing the whole span in one act() would batch every render to the end and
    // hide an effect that restarts (and resets its count) on each render.
    for (let tick = 0; tick < RESTORE_AUTO_RETRY_MAX_TRIES + 20; tick += 1) {
      act(() => {
        jest.advanceTimersByTime(RESTORE_AUTO_RETRY_MS * 2);
      });
    }
    expect(mockRetryRestore).toHaveBeenCalledTimes(
      RESTORE_AUTO_RETRY_MAX_TRIES,
    );
    // Exactly one foreground listener is left: none from an earlier run of the effect.
    expect(appStateHandlers).toHaveLength(baseline);
    // The foreground still asks: that is the person, not the clock.
    appStateHandler('active');
    expect(mockRetryRestore).toHaveBeenCalledTimes(
      RESTORE_AUTO_RETRY_MAX_TRIES + 1,
    );
    act(() => renderer.unmount());
  });
});

describe('RootNavigator: the strip under the gate on a short screen', () => {
  it('is a sibling below the gate, which takes the rest: it cannot cover REINTENTAR or VOLVER', async () => {
    // The notice of the new name already seen: its sheet (a Modal, outside the column) is not drawn.
    await AsyncStorage.setItem(RENAME_NOTICE_SEEN_KEY, '1');
    const renderer = await open(SIGNED_OUT, snapshotWith(1, 'Juan'));
    // The column that holds the gate wrapper and the strip: the first child takes what is left.
    const columns = renderer.root.findAll(
      node =>
        typeof node.type === 'string' &&
        node.type === 'View' &&
        flatStyle(node.props.style).flex === 1 &&
        node.children.length === 2,
    );
    const column = columns[columns.length - 1];
    const [gate, strip] = column.children as TestRenderer.ReactTestInstance[];
    expect(flatStyle(gate.props.style).flex).toBe(1);
    expect(
      strip.findAll(
        node =>
          node.props.accessibilityRole === 'button' &&
          String(node.props.accessibilityLabel).startsWith(
            '¿Reportas en obra?',
          ),
      ).length,
    ).toBeGreaterThan(0);
  });
});

function flatStyle(style: unknown): Record<string, unknown> {
  return Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
}

describe('RootNavigator: the status bar', () => {
  function watchBar() {
    const stack: unknown[] = [];
    jest.spyOn(StatusBar, 'pushStackEntry').mockImplementation(props => {
      stack.push(props);
      return props;
    });
    jest.spyOn(StatusBar, 'popStackEntry').mockImplementation(entry => {
      stack.splice(stack.indexOf(entry), 1);
    });
    return stack;
  }

  it('white with dark icons while a light-header route is in front; over attendance, on iOS, the system bar, untouched', async () => {
    const stack = watchBar();
    const renderer = await open(SIGNED_OUT);
    expect(stack).toEqual([KLIMA_STATUS_BAR]);

    press(renderer, 'MARCAR ASISTENCIA');
    await flush();
    expect(stack).toEqual([]);
    // Nothing of the app paints the bar over the frozen screens.
    expect(renderer.root.findAllByType(StatusBar)).toEqual([]);

    expect(pressBack()).toBe(true);
    await flush();
    expect(stack).toEqual([KLIMA_STATUS_BAR]);
  });

  it('«Antes de empezar» wears the light header, so the bar over it is white too', async () => {
    const stack = watchBar();
    mockPresenceStep = 'intro';
    const renderer = await open(signedIn(UserRole.OM_TECHNICIAN));
    expect(textsOf(renderer)).toContain('Antes de empezar');
    expect(
      renderer.root.findAll(
        node =>
          typeof node.type === 'string' &&
          node.props.testID === SCREEN_HEADER_TEST_ID,
      ),
    ).toHaveLength(1);
    expect(stack).toEqual([KLIMA_STATUS_BAR]);
  });

  it('on iOS a phone with face profiles and no session opens on attendance and sees nothing new in the bar', async () => {
    const stack = watchBar();
    const renderer = await open(SIGNED_OUT, snapshotWith(2, 'Juan'));
    expect(textsOf(renderer)).toContain('attendance:Login');
    expect(StatusBar.pushStackEntry).not.toHaveBeenCalled();
    expect(stack).toEqual([]);
  });

  it('the neutral first moment paints nothing either', () => {
    watchBar();
    mockAuth = SIGNED_OUT;
    mockSnapshot.mockReturnValue(new Promise(() => undefined));
    const renderer = render(app());
    expect(renderer.root.findAllByType(StatusBar)).toEqual([]);
    expect(StatusBar.pushStackEntry).not.toHaveBeenCalled();
  });

  describe('on Android, where the launch bar is the window’s white', () => {
    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'android');
    });

    it('attendance gets back the grey bar it always had, and leaving it brings the white back', async () => {
      const stack = watchBar();
      const renderer = await open(SIGNED_OUT);
      expect(stack).toEqual([KLIMA_STATUS_BAR]);

      press(renderer, 'MARCAR ASISTENCIA');
      await flush();
      expect(stack).toEqual([ATTENDANCE_STATUS_BAR.day]);
      expect(ATTENDANCE_STATUS_BAR.day).toEqual({
        barStyle: 'light-content',
        backgroundColor: '#757575',
      });
      // Still nothing of the app inside the frozen screens: the shell paints it from outside.
      expect(renderer.root.findAllByType(StatusBar)).toEqual([]);

      expect(pressBack()).toBe(true);
      await flush();
      expect(stack).toEqual([KLIMA_STATUS_BAR]);
    });

    it('a phone with face profiles and no session opens on attendance with that same bar, black at night as before', async () => {
      const stack = watchBar();
      jest.spyOn(Appearance, 'getColorScheme').mockReturnValue('dark');
      const renderer = await open(SIGNED_OUT, snapshotWith(2, 'Juan'));
      expect(textsOf(renderer)).toContain('attendance:Login');
      expect(stack).toEqual([ATTENDANCE_STATUS_BAR.night]);
      expect(ATTENDANCE_STATUS_BAR.night).toEqual({
        barStyle: 'light-content',
        backgroundColor: '#000000',
      });
    });

    it('when attendance is the first screen its bar is on before its first frame: the launch white never shows over it', async () => {
      const stack = watchBar();
      const barWhenAttendanceDrew: unknown[][] = [];
      mockGate.onMount = () => barWhenAttendanceDrew.push([...stack]);
      await open(SIGNED_OUT, snapshotWith(1, 'Juan'));
      // Pushed once, in the commit that first draws attendance — not when the container reports ready.
      expect(barWhenAttendanceDrew).toEqual([[ATTENDANCE_STATUS_BAR.day]]);
      expect(StatusBar.pushStackEntry).toHaveBeenCalledTimes(1);
      expect(stack).toEqual([ATTENDANCE_STATUS_BAR.day]);
    });

    it.each([
      ['Inicio', SIGNED_OUT, 'Marca tu entrada y tu salida'],
      ['Klima', signedIn(UserRole.RESIDENT), 'Por ahora, reporta en la web'],
    ])(
      'a first screen of the app’s own (%s) is painted white once, as before',
      async (_name, auth, shown) => {
        const stack = watchBar();
        const renderer = await open(auth);
        expect(textsOf(renderer)).toContain(shown);
        expect(StatusBar.pushStackEntry).toHaveBeenCalledTimes(1);
        expect(stack).toEqual([KLIMA_STATUS_BAR]);
      },
    );
  });
});

describe('RootNavigator: the notice of the new name', () => {
  const seenMark = () => AsyncStorage.getItem(RENAME_NOTICE_SEEN_KEY);

  it('a phone that had face profiles sees it over the attendance Login; ENTENDIDO puts it away for good, without signal', async () => {
    const network = jest.fn(() => Promise.reject(new Error('sin señal')));
    global.fetch = network;
    const renderer = await open(SIGNED_OUT, snapshotWith(2, 'Juan'));
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'attendance:Login',
        RENAME_TEXTS.title,
        RENAME_TEXTS.body,
        RENAME_TEXTS.data,
      ]),
    );
    // Its one action, filled and 64 dp (UX §4.1).
    expect(
      renderer.root.findByProps({ label: RENAME_TEXTS.ok }).props,
    ).toMatchObject({ variant: ButtonVariant.FILLED, size: ButtonSize.XL });

    press(renderer, RENAME_TEXTS.ok);
    await flush();
    expect(textsOf(renderer)).not.toContain(RENAME_TEXTS.title);
    expect(textsOf(renderer)).toContain('attendance:Login');
    expect(await seenMark()).not.toBeNull();
    expect(network).not.toHaveBeenCalled();

    // The next time the app opens: never again.
    act(() => renderer.unmount());
    const again = await open(SIGNED_OUT, snapshotWith(2, 'Juan'));
    expect(textsOf(again)).toContain('attendance:Login');
    expect(textsOf(again)).not.toContain(RENAME_TEXTS.title);
  });

  it('a phone without face profiles never sees it, not even once a face is enrolled later', async () => {
    const renderer = await open(SIGNED_OUT, snapshotWith(0));
    expect(await seenMark()).not.toBeNull();
    expect(textsOf(renderer)).not.toContain(RENAME_TEXTS.title);

    mockSnapshot.mockResolvedValue(snapshotWith(1, 'Juan'));
    appStateHandler('active');
    await flush();
    press(renderer, 'MARCAR ASISTENCIA');
    await flush();
    expect(textsOf(renderer)).toContain('attendance:Login');
    expect(textsOf(renderer)).not.toContain(RENAME_TEXTS.title);
  });

  it('an attendance read that did not answer decides nothing; the first one that answers does', async () => {
    const renderer = await open(SIGNED_OUT, null);
    expect(await seenMark()).toBeNull();
    expect(textsOf(renderer)).not.toContain(RENAME_TEXTS.title);

    mockSnapshot.mockResolvedValue(snapshotWith(2, 'Juan'));
    appStateHandler('active');
    await flush();
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining(['attendance:Login', RENAME_TEXTS.title]),
    );
    expect(await seenMark()).toBeNull();
  });

  it('only over the attendance Login: not over another of its screens, nor over Entrar, and back on the Login until closed', async () => {
    const renderer = await open(SIGNED_OUT, snapshotWith(1, 'Juan'));
    expect(textsOf(renderer)).toContain(RENAME_TEXTS.title);

    act(() => mockFacialNav?.navigate('Dashboard'));
    await flush();
    expect(textsOf(renderer)).toContain('attendance:Dashboard');
    expect(textsOf(renderer)).not.toContain(RENAME_TEXTS.title);

    expect(pressBack()).toBe(true);
    await flush();
    expect(textsOf(renderer)).toContain(RENAME_TEXTS.title);

    press(renderer, '¿Reportas en obra?');
    await flush();
    expect(textsOf(renderer)).toContain('Se abre pronto');
    expect(textsOf(renderer)).not.toContain(RENAME_TEXTS.title);
    expect(await seenMark()).toBeNull();
  });
});

describe('RootNavigator: Inicio, the home of a phone that only marks attendance', () => {
  it('without a session neither onsite.db nor the project is touched, whatever is opened', async () => {
    const renderer = await open(SIGNED_OUT);
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Marca tu entrada y tu salida',
        'Dos segundos, con tu cara. Funciona sin internet.',
      ]),
    );
    press(renderer, 'MARCAR ASISTENCIA');
    await flush();
    expect(mockOpenOutboxDb).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem('klima-onsite:my-project')).toBeNull();
  });

  it('the way to report opens the sign-in form, and back returns to Inicio', async () => {
    const renderer = await open(SIGNED_OUT);
    press(renderer, 'Soy de la oficina');
    await flush();
    expect(textsOf(renderer)).toContain('Correo');
    expect(pressBack()).toBe(true);
    await flush();
    expect(hasButton(renderer, 'MARCAR ASISTENCIA')).toBe(true);
  });
});

describe('RootNavigator: Usa la web', () => {
  it('opens the system browser at the web page', async () => {
    const openURL = jest
      .spyOn(jest.requireActual('react-native').Linking, 'openURL')
      .mockResolvedValue(true);
    const renderer = await open(signedIn(UserRole.RESIDENT));
    press(renderer, 'ABRIR EN EL NAVEGADOR');
    await flush();
    expect(openURL).toHaveBeenCalledWith(webUrlFor(OnsiteScreen.USA_LA_WEB));
  });
});

describe('RootNavigator: a field person’s own account', () => {
  const OWNER = snapshotWith(1, 'Juan');
  const DEVICE_USER = (role: string): User => ({
    ...userWith(role, ''),
    name: null,
  });
  function device(
    account: AccountStatus | null,
    role: UserRole | '' = '',
    claimantPersonaId: number | undefined = 1,
  ): AuthState {
    return {
      status: SessionStatus.SIGNED_IN,
      profile: {
        user: DEVICE_USER(role),
        client: { reportScreen: false, minVersion: null, account },
        savedAt: '2026-12-04T12:00:00.000Z',
        ...(claimantPersonaId === undefined ? {} : { claimantPersonaId }),
      },
    };
  }

  it('a pending account opens «Esperando aprobación», and attendance is one tap away', async () => {
    const renderer = await open(device(AccountStatus.PENDING), OWNER);
    expect(textsOf(renderer)).toContain('Esperando aprobación');
    expect(buttonLabels(renderer)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^MARCAR ASISTENCIA/),
        'PREGUNTAR OTRA VEZ',
        'Cancelar mi solicitud',
      ]),
    );
    expect(mockGate.mounts).toBe(0);
    press(renderer, 'MARCAR ASISTENCIA');
    await flush();
    expect(textsOf(renderer)).toContain('attendance:Login');
    // The way back leads to the account's own screen.
    expect(hasButton(renderer, 'Volver a tu cuenta')).toBe(true);
    press(renderer, 'Volver a tu cuenta');
    await flush();
    expect(textsOf(renderer)).toContain('Esperando aprobación');
  });

  it('asks the server by itself for the status when it opens, without renewing the session', async () => {
    await open(device(AccountStatus.PENDING), OWNER);
    expect(mockRequest).toHaveBeenCalledWith(
      '/api/auth/native/claim-status',
      expect.anything(),
    );
    expect(mockRenewSession).not.toHaveBeenCalled();
  });

  it('«Preguntar otra vez» says «Todavía no la aprueban.» while it waits', async () => {
    const renderer = await open(device(AccountStatus.PENDING), OWNER);
    press(renderer, 'PREGUNTAR OTRA VEZ');
    await flush();
    expect(textsOf(renderer)).toContain('Todavía no la aprueban.');
  });

  it('an account that has claimed no one is, for the shell, a phone with no session: Inicio', async () => {
    const renderer = await open(device(AccountStatus.UNCLAIMED), null);
    expect(hasButton(renderer, 'MARCAR ASISTENCIA')).toBe(true);
    expect(textsOf(renderer)).not.toContain('Esperando aprobación');
  });

  it('...and with attendance profiles it opens attendance, with the strip to activate', async () => {
    const renderer = await open(
      device(AccountStatus.UNCLAIMED),
      snapshotWith(1, 'Juan'),
    );
    expect(textsOf(renderer)).toContain('attendance:Login');
    expect(hasButton(renderer, '¿Reportas en obra? Activa tu cuenta')).toBe(
      true,
    );
    expect(mockGate.props.onLeave).toBeUndefined();
  });

  it('an approved account with a role opens the home of its role', async () => {
    const renderer = await open(
      device(AccountStatus.ACTIVE, UserRole.RESIDENT),
      OWNER,
    );
    expect(textsOf(renderer)).toContain('Por ahora, reporta en la web');
    expect(textsOf(renderer)).not.toContain('Esperando aprobación');
  });

  it('the approval arrives while waiting: the home opens by itself', async () => {
    const renderer = await open(device(AccountStatus.PENDING), OWNER);
    setAuth(device(AccountStatus.ACTIVE, UserRole.STOREKEEPER));
    await flush();
    expect(textsOf(renderer)).not.toContain('Esperando aprobación');
    expect(textsOf(renderer)).toContain('Por ahora, reporta en la web');
  });

  it('an approved answer without its role yet says so and offers to open it', async () => {
    const renderer = await open(device(AccountStatus.ACTIVE), OWNER);
    expect(textsOf(renderer)).toContain('Tu cuenta fue aprobada');
    expect(hasButton(renderer, 'ABRIR MI CUENTA')).toBe(true);
  });

  it('withdrawing the claim leaves the waiting screen for where a phone with no session opens', async () => {
    const renderer = await open(device(AccountStatus.PENDING), OWNER);
    setAuth(device(AccountStatus.UNCLAIMED));
    await flush();
    expect(textsOf(renderer)).not.toContain('Esperando aprobación');
    expect(textsOf(renderer)).toContain('attendance:Login');
  });

  it('a refused claim says so, without any word of a cédula, and can be sent again', async () => {
    const renderer = await open(device(AccountStatus.REJECTED), OWNER);
    expect(textsOf(renderer)).toContain('No aprobaron tu cuenta');
    expect(mockRequest).not.toHaveBeenCalled();
    press(renderer, 'ENVIAR DE NUEVO');
    await flush();
    // The form stays in front: the refused account is not pulled back to the waiting screen.
    expect(textsOf(renderer)).toContain('Se abre pronto');
    expect(pressBack()).toBe(true);
    await flush();
    expect(textsOf(renderer)).toContain('No aprobaron tu cuenta');
  });

  it('a deactivated account, or a device session the server ended, says so and can leave the account', async () => {
    const renderer = await open(device(AccountStatus.DEACTIVATED), OWNER);
    expect(textsOf(renderer)).toContain('Tu cuenta está desactivada');
    press(renderer, 'Salir de esta cuenta');
    await flush();
    // Never one tap: the sheet asks first.
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(textsOf(renderer)).toContain('No tienes reportes sin enviar.');
    press(renderer, 'SALIR DE ESTA CUENTA');
    await flush();
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it('a device session the server ended says the account is not active here', async () => {
    const pending = device(AccountStatus.PENDING);
    const expired = await open(
      {
        status: SessionStatus.EXPIRED,
        profile: pending.profile,
      } as AuthState,
      OWNER,
    );
    expect(textsOf(expired)).toContain('Tu cuenta está desactivada');
  });

  it('the person who activates is asked for nothing until she presses ENVIAR: opening the form creates no account', async () => {
    const renderer = await open(SIGNED_OUT);
    press(renderer, 'Soy residente, almacenista o SST');
    await flush();
    expect(mockActivateDevice).not.toHaveBeenCalled();
    expect(mockRequest).not.toHaveBeenCalled();
    expect(renderer).toBeDefined();
  });
});

describe('RootNavigator: the invitation to activate an account', () => {
  async function inicioThenProfiles() {
    jest.useFakeTimers();
    mockAuth = SIGNED_OUT;
    mockSnapshot
      .mockResolvedValueOnce(null)
      .mockResolvedValue(snapshotWith(1, 'Juan'));
    const renderer = render(app());
    await flush();
    return renderer;
  }

  it('is not on Inicio for a phone with no attendance profile', async () => {
    const renderer = await open(SIGNED_OUT);
    expect(textsOf(renderer)).not.toContain('¿Reportas en tu obra?');
  });

  it('shows only once there is an attendance profile, and «Ahora no» closes it for good', async () => {
    const renderer = await inicioThenProfiles();
    // Inicio, drawn while the first read was unknown, learns of the profile from the second.
    const watcher = renderer.root.find(
      node => typeof node.props.onStartShouldSetResponderCapture === 'function',
    );
    act(() => {
      watcher.props.onStartShouldSetResponderCapture();
    });
    act(() => {
      jest.advanceTimersByTime(ATTENDANCE_RETRY_MS + 10);
    });
    await flush();
    expect(textsOf(renderer)).toContain('¿Reportas en tu obra?');
    skipGuard();
    press(renderer, 'Ahora no');
    await flush();
    expect(textsOf(renderer)).not.toContain('¿Reportas en tu obra?');
    expect(
      await AsyncStorage.getItem('klima-onsite:account-invite-dismissed'),
    ).toBe('1');
  });
});

describe('RootNavigator: a phone shared by two people', () => {
  const ANA = { personaId: 1, name: 'Ana Gómez' };
  const LUIS = { personaId: 2, name: 'Luis Rojas' };
  const bridge = (current: number | null, ...people: (typeof ANA)[]) => ({
    profiles: people,
    currentPersonaId: current,
    waiting: 0,
  });
  const device = (
    account: AccountStatus,
    role: UserRole | '' = '',
    claimant = 1,
  ): AuthState => ({
    status: SessionStatus.SIGNED_IN,
    profile: {
      user: { ...userWith(role, ''), name: null },
      client: { reportScreen: false, minVersion: null, account },
      savedAt: '2026-12-04T12:00:00.000Z',
      claimantPersonaId: claimant,
    },
  });
  const OTHER_LINE =
    'Esta cuenta es de Ana Gómez. Para abrirla, esa persona debe marcar con su cara.';

  it('the owner’s own profile opens her account as always', async () => {
    const pending = await open(
      device(AccountStatus.PENDING),
      bridge(1, ANA, LUIS),
    );
    expect(textsOf(pending)).toContain('Esperando aprobación');
  });

  it('another profile does not see her home, nor her waiting, nor the way to cancel her claim', async () => {
    const home = await open(
      device(AccountStatus.ACTIVE, UserRole.RESIDENT),
      bridge(2, ANA, LUIS),
    );
    expect(textsOf(home)).toContain(OTHER_LINE);
    expect(textsOf(home)).not.toContain('Por ahora, reporta en la web');
  });

  it('...a pending claim of another is not asked about, cancelled, or shown', async () => {
    const renderer = await open(
      device(AccountStatus.PENDING),
      bridge(2, ANA, LUIS),
    );
    expect(textsOf(renderer)).toContain(OTHER_LINE);
    expect(textsOf(renderer)).not.toContain('Esperando aprobación');
    expect(hasButton(renderer, 'Cancelar mi solicitud')).toBe(false);
    expect(hasButton(renderer, 'PREGUNTAR OTRA VEZ')).toBe(false);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('...and the form to claim is closed to him while her account is on the phone', async () => {
    const renderer = await open(
      device(AccountStatus.REJECTED),
      bridge(2, ANA, LUIS),
    );
    expect(textsOf(renderer)).toContain(OTHER_LINE);
    expect(hasButton(renderer, 'ENVIAR DE NUEVO')).toBe(false);
  });

  it('attendance never locks: he marks his own, and the account opens by itself when she is the current profile', async () => {
    const renderer = await open(
      device(AccountStatus.PENDING),
      bridge(2, ANA, LUIS),
    );
    press(renderer, 'MARCAR ASISTENCIA');
    await flush();
    expect(textsOf(renderer)).toContain('attendance:Login');
    // She verifies her face there: the profile read at the return says so.
    mockSnapshot.mockResolvedValue(bridge(1, ANA, LUIS));
    act(() => mockFacialNav?.navigate('Dashboard'));
    expect(pressBack()).toBe(true);
    await flush();
    press(renderer, 'Volver a tu cuenta');
    await flush();
    await flush();
    expect(textsOf(renderer)).toContain('Esperando aprobación');
    expect(textsOf(renderer)).not.toContain(OTHER_LINE);
  });

  it('fails closed when attendance cannot be read, and says how to try again', async () => {
    const renderer = await open(device(AccountStatus.PENDING), null);
    expect(textsOf(renderer)).toContain(
      'No pudimos comprobar quién eres. Abre la asistencia e inténtalo de nuevo.',
    );
    expect(textsOf(renderer)).not.toContain('Esperando aprobación');
    expect(hasButton(renderer, 'MARCAR ASISTENCIA')).toBe(true);
  });

  it('when her profile is gone from the phone the account can be left, asking first', async () => {
    const renderer = await open(device(AccountStatus.PENDING), bridge(2, LUIS));
    expect(textsOf(renderer)).toContain(
      'La persona que activó esta cuenta ya no está en este teléfono.',
    );
    press(renderer, 'Salir de esta cuenta');
    await flush();
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(textsOf(renderer)).toContain('Salir de esta cuenta');
    press(renderer, 'SALIR DE ESTA CUENTA');
    await flush();
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it('an account whose owner is not known (cache lost, Keychain kept) is shut for everyone, and can only be left', async () => {
    for (const [account, role] of [
      [AccountStatus.PENDING, ''],
      [AccountStatus.ACTIVE, UserRole.STOREKEEPER],
    ] as const) {
      const unbound = device(account, role, 1);
      delete (unbound as { profile: { claimantPersonaId?: number } }).profile
        .claimantPersonaId;
      // Even the profile that would have been the owner sees it shut: nobody can be shown to be her.
      const renderer = await open(unbound, bridge(1, ANA, LUIS));
      expect(textsOf(renderer)).toContain(
        'No sabemos quién activó esta cuenta en este teléfono. Para usarla, sal de ella y actívala otra vez.',
      );
      expect(textsOf(renderer)).not.toContain('Esperando aprobación');
      expect(textsOf(renderer)).not.toContain('Por ahora, reporta en la web');
      expect(hasButton(renderer, 'PREGUNTAR OTRA VEZ')).toBe(false);
      expect(hasButton(renderer, 'MARCAR ASISTENCIA')).toBe(true);
      press(renderer, 'Salir de esta cuenta');
      await flush();
      expect(mockSignOut).not.toHaveBeenCalled();
      act(() => renderer.unmount());
    }
  });

  it('an email session is bound to no profile: it opens for whoever is current, as before', async () => {
    const renderer = await open(
      signedIn(UserRole.RESIDENT),
      bridge(2, ANA, LUIS),
    );
    expect(textsOf(renderer)).toContain('Por ahora, reporta en la web');
  });
});

describe('RootNavigator: leaving a phone’s own account', () => {
  const approved = (): AuthState => ({
    status: SessionStatus.SIGNED_IN,
    profile: {
      user: {
        ...userWith(UserRole.OM_TECHNICIAN, ''),
        name: null,
      },
      client: {
        reportScreen: false,
        minVersion: null,
        account: AccountStatus.ACTIVE,
      },
      savedAt: '2026-12-04T12:00:00.000Z',
      claimantPersonaId: 1,
    },
  });
  const mine = snapshotWith(1, 'Juan');

  it('asks first, says it cannot be undone from the phone and how many reports are waiting, and is never one tap', async () => {
    mockOutbox.snapshot = { ...mockOutbox.snapshot, pendingMine: 3 };
    const renderer = await open(approved(), mine);
    press(renderer, 'Cerrar sesión');
    await flush();
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'No se puede deshacer desde este teléfono: para volver tendrías que activar tu cuenta otra vez y esperar otra aprobación.',
        'Tienes 3 reportes sin enviar. Si sales, no saldrán desde este teléfono.',
      ]),
    );
    expect(hasButton(renderer, 'ENVIAR PRIMERO')).toBe(true);
    press(renderer, 'ENVIAR PRIMERO');
    await flush();
    expect(mockOutbox.sendNow).toHaveBeenCalledTimes(1);
    expect(mockSignOut).not.toHaveBeenCalled();
    press(renderer, 'No salir');
    await flush();
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it('with nothing waiting it says so, offers no sending, and leaving takes the confirmation', async () => {
    const renderer = await open(approved(), mine);
    press(renderer, 'Cerrar sesión');
    await flush();
    expect(textsOf(renderer)).toContain('No tienes reportes sin enviar.');
    expect(hasButton(renderer, 'ENVIAR PRIMERO')).toBe(false);
    press(renderer, 'SALIR DE ESTA CUENTA');
    await flush();
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it('without signal it says how many are waiting but cannot send them first', async () => {
    const netInfo = require('@react-native-community/netinfo');
    mockOutbox.snapshot = { ...mockOutbox.snapshot, pendingMine: 1 };
    netInfo.__setConnected(false);
    try {
      const renderer = await open(approved(), mine);
      press(renderer, 'Cerrar sesión');
      await flush();
      await flush();
      expect(textsOf(renderer)).toContain(
        'Tienes 1 reporte sin enviar. Si sales, no saldrá desde este teléfono.',
      );
      expect(hasButton(renderer, 'ENVIAR PRIMERO')).toBe(false);
    } finally {
      netInfo.__setConnected(true);
    }
  });

  it('counts not read yet are not «none»', async () => {
    mockOutbox.snapshot = { ...mockOutbox.snapshot, countsKnown: false };
    const renderer = await open(approved(), mine);
    press(renderer, 'Cerrar sesión');
    await flush();
    expect(textsOf(renderer)).toContain(
      'No pudimos contar tus reportes sin enviar.',
    );
  });

  it('the office’s email session signs out with one tap, as it always did', async () => {
    const renderer = await open(signedIn(UserRole.OM_TECHNICIAN), mine);
    press(renderer, 'Cerrar sesión');
    await flush();
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });
});

describe('RootNavigator: a device session the server ended, with no profile saved', () => {
  it('can be re-entered as a field person, not only with an email', async () => {
    const renderer = await open(EXPIRED_NO_PROFILE);
    expect(hasButton(renderer, 'ENTRAR')).toBe(true);
    press(renderer, 'Soy de campo: activar mi cuenta');
    await flush();
    expect(textsOf(renderer)).toContain('Se abre pronto');
  });
});
