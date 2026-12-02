/**
 * @jest-environment node
 */
import React from 'react';
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import { LandingKind } from '../../../src/onsite/auth/access';
import { KlimaCasa } from '../../../src/onsite/home/KlimaCasa';
import type { KlimaCasaProps } from '../../../src/onsite/home/KlimaCasa';
import { MenuEntry } from '../../../src/onsite/menu/menu';
import { OnsiteScreen } from '../../../src/onsite/navigation/screens';
import { render, textsOf } from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

// The reporter's home has its own suite; here only what KlimaCasa hands it.
const mockReporter: { props: Record<string, unknown> | null } = { props: null };
jest.mock('../../../src/onsite/home/ReporterHome', () => {
  const { Text } = jest.requireActual('react-native');
  const ReactMock = jest.requireActual('react');
  return {
    ReporterHome: (given: Record<string, unknown>) => {
      mockReporter.props = given;
      return ReactMock.createElement(Text, null, 'REPORTER_HOME');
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
    attendance: { profiles: 1, ownerName: 'Ana', waiting: 0 },
    project: PROJECT,
    actions: {
      openAttendance: jest.fn(),
      signIn: jest.fn(),
      signOut: jest.fn().mockResolvedValue(undefined),
    },
    homeNavigation: {
      onOpenGuide: jest.fn(),
      onOpenAvisos: jest.fn(),
      onOpenRecord: jest.fn(),
    },
    ...overrides,
  };
}

beforeEach(() => {
  mockReporter.props = null;
});

describe('KlimaCasa: the reporter home', () => {
  it('«Hoy» with a project is the reporter home, full screen: no «Klima Onsite» bar and no ☰', () => {
    const given = props();
    const renderer = render(<KlimaCasa {...given} />);
    expect(textsOf(renderer)).toEqual(['REPORTER_HOME']);
    expect(mockReporter.props).toMatchObject({
      user: USER,
      project: PROJECT,
      attendance: given.attendance,
      onOpenGuide: given.homeNavigation.onOpenGuide,
      onOpenAvisos: given.homeNavigation.onOpenAvisos,
      onOpenRecord: given.homeNavigation.onOpenRecord,
    });
  });

  it('its Jornada card opens attendance as «Mi asistencia» does', () => {
    const given = props();
    render(<KlimaCasa {...given} />);
    (mockReporter.props?.onOpenAttendance as () => void)();
    expect(given.actions.openAttendance).toHaveBeenCalledWith(
      MenuEntry.MY_ATTENDANCE,
    );
  });

  it('an outdated app still says so, as a band under the home’s header', () => {
    render(<KlimaCasa {...props({ outdated: true })} />);
    expect(mockReporter.props?.notice).toBeTruthy();
  });
});
