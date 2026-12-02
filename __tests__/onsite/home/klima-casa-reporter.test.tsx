/**
 * @jest-environment node
 */
import React from 'react';
import { ReportType } from '~/features/reports/types';
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import { LandingKind } from '../../../src/onsite/auth/access';
import { KlimaCasa } from '../../../src/onsite/home/KlimaCasa';
import type { KlimaCasaProps } from '../../../src/onsite/home/KlimaCasa';
import { OnsiteScreen } from '../../../src/onsite/navigation/screens';
import { SessionStatus } from '../../../src/onsite/auth/auth-service';
import type { AuthState } from '../../../src/onsite/auth/auth-service';
import { MyProjectProvider } from '../../../src/onsite/home/use-my-project';
import { flush, render, rerender, textsOf } from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

// The reporter's home has its own suite; here only what KlimaCasa hands it.
// A home that holds (or not) a report on screen, as the real one tells the project provider.
const mockReporter: {
  props: Record<string, unknown> | null;
  holding: boolean;
} = { props: null, holding: false };
jest.mock('../../../src/onsite/home/ReporterHome', () => {
  const { Text } = jest.requireActual('react-native');
  const ReactMock = jest.requireActual('react');
  const { HomeHold, useProjectHold } = jest.requireActual(
    '../../../src/onsite/home/use-my-project',
  );
  return {
    ReporterHome: (given: Record<string, unknown>) => {
      mockReporter.props = given;
      useProjectHold(mockReporter.holding ? HomeHold.REPORT : HomeHold.NONE);
      return ReactMock.createElement(Text, null, 'REPORTER_HOME');
    },
  };
});

let mockSession: AuthState = {
  status: SessionStatus.SIGNED_OUT,
  profile: null,
};
jest.mock('../../../src/onsite/auth/SessionProvider', () => ({
  useSession: () => ({
    state: mockSession,
    api: { request: () => new Promise(() => undefined) },
    provisional: false,
  }),
}));
jest.mock('../../../src/platform/net-state', () => ({
  onConnectivityRegained: () => () => undefined,
}));

const mockStore: { props: Record<string, unknown> | null } = { props: null };
jest.mock('../../../src/onsite/store/StoreHome', () => {
  const { Text } = jest.requireActual('react-native');
  const ReactMock = jest.requireActual('react');
  return {
    StoreHome: (given: Record<string, unknown>) => {
      mockStore.props = given;
      return ReactMock.createElement(Text, null, 'STORE_HOME');
    },
  };
});

const USER: User = {
  id: 'u1',
  email: 'ana@example.com',
  name: 'Ana',
  role: UserRole.RESIDENT,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};
const PROJECT = { id: 'p1', code: '0054', name: 'Magangué Occidente' };

function props(overrides: Partial<KlimaCasaProps> = {}): KlimaCasaProps {
  return {
    start: { kind: LandingKind.SCREEN, screen: OnsiteScreen.HOY },
    user: USER,
    outdated: false,
    attendance: { profiles: 1, ownerPersonaId: 1, ownerName: 'Ana', waiting: 0 },
    project: PROJECT,
    actions: {
      openAttendance: jest.fn(),
      signIn: jest.fn(),
      signOut: jest.fn().mockResolvedValue(undefined),
    },
    homeNavigation: {
      onOpenJornada: jest.fn(),
      onOpenGuide: jest.fn(),
      onOpenAvisos: jest.fn(),
      onOpenRecord: jest.fn(),
    },
    ...overrides,
  };
}

beforeEach(() => {
  mockReporter.props = null;
  mockReporter.holding = false;
  mockStore.props = null;
});

describe('KlimaCasa: the reporter home', () => {
  it('«Hoy» with a project is the reporter home, full screen: no «Klima Onsite» bar and no ☰', () => {
    const given = props();
    const renderer = render(<KlimaCasa {...given} />);
    expect(textsOf(renderer)).toEqual(['REPORTER_HOME']);
    expect(mockReporter.props).toMatchObject({
      type: ReportType.SITE,
      user: USER,
      project: PROJECT,
      attendance: given.attendance,
      onOpenGuide: given.homeNavigation.onOpenGuide,
      onOpenAvisos: given.homeNavigation.onOpenAvisos,
      onOpenRecord: given.homeNavigation.onOpenRecord,
      onOpenJornada: given.homeNavigation.onOpenJornada,
    });
  });

  it('its Jornada card opens «Jornada» (MARCAR is there), never attendance straight away', () => {
    const given = props();
    render(<KlimaCasa {...given} />);
    expect(mockReporter.props?.onOpenJornada).toBe(
      given.homeNavigation.onOpenJornada,
    );
    expect(given.actions.openAttendance).not.toHaveBeenCalled();
  });

  it('an outdated app still says so, as a band under the home’s header', () => {
    render(<KlimaCasa {...props({ outdated: true })} />);
    expect(mockReporter.props?.notice).toBeTruthy();
  });
});

describe('KlimaCasa: the home of each role', () => {
  const withRole = (role: string) =>
    props({ user: { ...USER, role: role as UserRole } });

  it('the SST gets the reporter home with the safety report', () => {
    const given = withRole(UserRole.SAFETY_OFFICER);
    const renderer = render(<KlimaCasa {...given} />);
    expect(textsOf(renderer)).toEqual(['REPORTER_HOME']);
    expect(mockReporter.props).toMatchObject({
      type: ReportType.SAFETY,
      project: PROJECT,
      onOpenGuide: given.homeNavigation.onOpenGuide,
    });
  });

  it('the storekeeper gets the store’s home, with the same cards and the same ways out', () => {
    const given = withRole(UserRole.STOREKEEPER);
    const renderer = render(<KlimaCasa {...given} />);
    expect(textsOf(renderer)).toEqual(['STORE_HOME']);
    expect(mockReporter.props).toBeNull();
    expect(mockStore.props).toMatchObject({
      user: { role: UserRole.STOREKEEPER },
      project: PROJECT,
      attendance: given.attendance,
      onOpenGuide: given.homeNavigation.onOpenGuide,
      onOpenAvisos: given.homeNavigation.onOpenAvisos,
      onOpenRecord: given.homeNavigation.onOpenRecord,
      onOpenJornada: given.homeNavigation.onOpenJornada,
    });
  });

  it('a regional leader and an admin with a project keep the resident’s home', () => {
    for (const role of [UserRole.REGIONAL_LEADER, UserRole.ADMIN]) {
      render(<KlimaCasa {...withRole(role)} />);
      expect([role, mockReporter.props?.type]).toEqual([role, ReportType.SITE]);
    }
  });

  it('a role this app does not know is never given a reporter home, even on «Hoy»', () => {
    const renderer = render(<KlimaCasa {...withRole('vigilante')} />);
    expect(mockReporter.props).toBeNull();
    expect(mockStore.props).toBeNull();
    expect(textsOf(renderer)).not.toContain('REPORTER_HOME');
    expect(textsOf(renderer)).not.toContain('STORE_HOME');
  });
});

describe('KlimaCasa: a role changed at a session refresh', () => {
  function signedInAs(role: UserRole): AuthState {
    return {
      status: SessionStatus.SIGNED_IN,
      profile: {
        user: { ...USER, role },
        client: { reportScreen: true, minVersion: null },
        savedAt: '2026-12-01T12:00:00.000Z',
      },
    };
  }

  function room(role: UserRole) {
    mockSession = signedInAs(role);
    return (
      <MyProjectProvider>
        <KlimaCasa {...props({ user: { ...USER, role } })} />
      </MyProjectProvider>
    );
  }

  it('switches the home only once the home holds no report: never under a recording or captures not sent', async () => {
    mockReporter.holding = true;
    const renderer = render(room(UserRole.RESIDENT));
    await flush();
    expect(textsOf(renderer)).toEqual(['REPORTER_HOME']);

    rerender(renderer, room(UserRole.STOREKEEPER));
    await flush();
    expect(textsOf(renderer)).toEqual(['REPORTER_HOME']);
    expect(mockReporter.props?.type).toBe(ReportType.SITE);

    mockReporter.holding = false;
    rerender(renderer, room(UserRole.STOREKEEPER));
    await flush();
    expect(textsOf(renderer)).toEqual(['STORE_HOME']);
  });

  it('with nothing held, the new role’s home is there at once', async () => {
    const renderer = render(room(UserRole.RESIDENT));
    await flush();
    rerender(renderer, room(UserRole.SAFETY_OFFICER));
    await flush();
    expect(textsOf(renderer)).toEqual(['REPORTER_HOME']);
    expect(mockReporter.props?.type).toBe(ReportType.SAFETY);
  });
});
