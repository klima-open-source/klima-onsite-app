/**
 * @jest-environment node
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import React from 'react';
import { Linking, Modal } from 'react-native';
import { act } from 'react-test-renderer';
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import { LandingKind } from '../../../src/onsite/auth/access';
import { OnsiteStorageKey } from '../../../src/onsite/auth/profile-cache';
import {
  KlimaCasa,
  RESTORE_OTHER_ACCOUNT_AFTER_MS,
} from '../../../src/onsite/home/KlimaCasa';
import { SIGN_OUT_SCREEN_DEADLINE_MS } from '../../../src/onsite/home/use-sign-out';
import type {
  KlimaActions,
  KlimaCasaProps,
} from '../../../src/onsite/home/KlimaCasa';
import { MenuEntry } from '../../../src/onsite/menu/menu';
import { OnsiteScreen } from '../../../src/onsite/navigation/screens';
import { webUrlFor } from '../../../src/onsite/web-fallback';
import { bogotaDay } from '../../../src/onsite/version';
import {
  buttonLabels,
  findButton,
  flush,
  hasButton,
  press,
  render,
  rerender,
  textsOf,
} from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

function userWith(role: UserRole): User {
  return {
    id: 'u1',
    email: 'ana@example.com',
    name: 'Ana',
    role,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

function actions(): jest.Mocked<KlimaActions> {
  return {
    openAttendance: jest.fn(),
    signIn: jest.fn(),
    signOut: jest.fn().mockResolvedValue(undefined),
  };
}

function casa(overrides: Partial<KlimaCasaProps> & { actions?: KlimaActions }) {
  const given = actions();
  const props: KlimaCasaProps = {
    start: { kind: LandingKind.SCREEN, screen: OnsiteScreen.USA_LA_WEB },
    user: userWith(UserRole.RESIDENT),
    outdated: false,
    attendance: { profiles: 0, ownerPersonaId: null, ownerName: null, waiting: 0 },
    project: null,
    actions: given,
    homeNavigation: {
      onOpenJornada: jest.fn(),
      onOpenGuide: jest.fn(),
      onOpenAvisos: jest.fn(),
      onOpenRecord: jest.fn(),
    },
    ...overrides,
  };
  return { props, actions: props.actions as jest.Mocked<KlimaActions> };
}

let openURL: jest.SpyInstance;

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** Presses that follow each other inside the buttons' double-tap guard need the clock to move. */
function later(ms = 2_000) {
  jest.spyOn(Date, 'now').mockReturnValue(Date.now() + ms);
}

describe('KlimaCasa: restoring', () => {
  it('is the skeleton of Klima with «Marcar asistencia» reachable from the first moment', () => {
    const { props, actions: given } = casa({
      start: { kind: LandingKind.RESTORING },
      user: null,
    });
    const renderer = render(<KlimaCasa {...props} />);

    expect(textsOf(renderer)).toContain('Abriendo tu sesión…');
    expect(textsOf(renderer)).toContain('Klima Onsite');
    // Not a role screen, not the sign-in form, not a menu.
    expect(buttonLabels(renderer).join('|')).not.toMatch(
      /Menú|ABRIR EN EL NAVEGADOR/,
    );
    press(renderer, 'MARCAR ASISTENCIA');
    expect(given.openAttendance).toHaveBeenCalledWith(MenuEntry.MY_ATTENDANCE);
  });

  it('offers «Entrar con otra cuenta» on request, and by itself after the short wait', () => {
    jest.useFakeTimers();
    const { props, actions: given } = casa({
      start: { kind: LandingKind.RESTORING },
      user: null,
    });
    const renderer = render(<KlimaCasa {...props} />);
    expect(hasButton(renderer, 'Entrar con otra cuenta')).toBe(false);
    expect(hasButton(renderer, '¿Tarda mucho?')).toBe(true);

    press(renderer, '¿Tarda mucho?');
    expect(hasButton(renderer, 'Entrar con otra cuenta')).toBe(true);
    // The same button slot: its double-tap guard is still running.
    act(() => {
      jest.advanceTimersByTime(1_500);
    });
    press(renderer, 'Entrar con otra cuenta');
    expect(given.signIn).toHaveBeenCalledWith(null);

    const waited = render(<KlimaCasa {...props} />);
    expect(hasButton(waited, 'Entrar con otra cuenta')).toBe(false);
    act(() => {
      jest.advanceTimersByTime(RESTORE_OTHER_ACCOUNT_AFTER_MS + 10);
    });
    expect(hasButton(waited, 'Entrar con otra cuenta')).toBe(true);
  });

  it('the same room becomes the home when the restore finishes, without remounting', () => {
    const { props } = casa({
      start: { kind: LandingKind.RESTORING },
      user: null,
    });
    const renderer = render(<KlimaCasa {...props} />);
    expect(textsOf(renderer)).toContain('Abriendo tu sesión…');
    rerender(
      renderer,
      <KlimaCasa
        {...props}
        start={{ kind: LandingKind.SCREEN, screen: OnsiteScreen.USA_LA_WEB }}
        user={userWith(UserRole.RESIDENT)}
      />,
    );
    expect(textsOf(renderer)).toContain('Por ahora, reporta en la web');
  });
});

describe('KlimaCasa: expired session', () => {
  it('with no profile offers Entrar and Marcar asistencia, never a role menu', () => {
    const { props, actions: given } = casa({
      start: { kind: LandingKind.EXPIRED, email: null },
      user: null,
    });
    const renderer = render(<KlimaCasa {...props} />);

    expect(textsOf(renderer)).toContain(
      'Tu sesión se cerró. Entra otra vez para enviar.',
    );
    expect(hasButton(renderer, 'Menú')).toBe(false);
    expect(hasButton(renderer, 'Cerrar sesión')).toBe(false);
    press(renderer, 'ENTRAR');
    expect(given.signIn).toHaveBeenCalledWith(null);
    later();
    press(renderer, 'MARCAR ASISTENCIA');
    expect(given.openAttendance).toHaveBeenCalledTimes(1);
  });

  it('with a profile enters with the email of the session that ended', () => {
    const { props, actions: given } = casa({
      start: { kind: LandingKind.EXPIRED, email: 'ana@example.com' },
    });
    const renderer = render(<KlimaCasa {...props} />);
    press(renderer, 'ENTRAR');
    expect(given.signIn).toHaveBeenCalledWith('ana@example.com');
  });
});

describe('KlimaCasa: no access', () => {
  it('says «No tienes acceso.» and keeps sign-out and attendance reachable', async () => {
    const { props, actions: given } = casa({
      start: { kind: LandingKind.NO_ACCESS },
      user: userWith(UserRole.OM_TECHNICIAN),
    });
    const renderer = render(<KlimaCasa {...props} />);

    expect(textsOf(renderer)).toContain('No tienes acceso.');
    expect(hasButton(renderer, 'Menú')).toBe(false);
    press(renderer, 'MARCAR ASISTENCIA');
    expect(given.openAttendance).toHaveBeenCalledWith(MenuEntry.MY_ATTENDANCE);
    later();
    press(renderer, 'Cerrar sesión');
    await flush();
    expect(given.signOut).toHaveBeenCalledTimes(1);
  });
});

describe('KlimaCasa: «Usa la web»', () => {
  it('opens the web in the system browser, never in the app', async () => {
    const { props } = casa({});
    const renderer = render(<KlimaCasa {...props} />);
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Por ahora, reporta en la web',
        'Tu reporte sigue en Klima Onsite en el navegador.',
      ]),
    );

    press(renderer, 'ABRIR EN EL NAVEGADOR');
    await flush();

    const url = webUrlFor(OnsiteScreen.USA_LA_WEB);
    expect(url).toMatch(/^https?:\/\/[^/]+\/$/);
    expect(openURL).toHaveBeenCalledWith(url);
    expect(JSON.stringify(renderer.toJSON())).not.toMatch(/WebView/);
  });

  it('says so when the browser could not open, and offers it again', async () => {
    openURL.mockRejectedValue(new Error('sin navegador'));
    const { props } = casa({});
    const renderer = render(<KlimaCasa {...props} />);
    press(renderer, 'ABRIR EN EL NAVEGADOR');
    await flush();
    expect(textsOf(renderer)).toContain(
      'No pudimos abrir el navegador. Intenta de nuevo.',
    );
  });

  it('keeps MARCAR ASISTENCIA one tap away, with origin «mine»', () => {
    const { props, actions: given } = casa({});
    const renderer = render(<KlimaCasa {...props} />);
    press(renderer, 'MARCAR ASISTENCIA');
    expect(given.openAttendance).toHaveBeenCalledWith(MenuEntry.MY_ATTENDANCE);
  });
});

describe('KlimaCasa: menu', () => {
  function openMenu(renderer: ReturnType<typeof render>) {
    press(renderer, 'Menú');
  }

  it('☰ opens a sheet with what a resident can do, and Cerrar closes it', () => {
    const { props } = casa({
      attendance: { profiles: 1, ownerPersonaId: 1, ownerName: 'Juan Pérez', waiting: 0 },
    });
    const renderer = render(<KlimaCasa {...props} />);
    expect(textsOf(renderer)).not.toContain('Ranking de la semana');

    openMenu(renderer);
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Mi asistencia',
        'Perfil: Juan Pérez',
        'Asistencia de otra persona',
        'Avisos de la oficina',
        'Ranking de la semana',
        'Cerrar sesión',
      ]),
    );
    later();
    // Exactly «Cerrar»: «Cerrar sesión» starts the same way.
    const close = renderer.root.find(
      node =>
        node.props.accessibilityRole === 'button' &&
        node.props.accessibilityLabel === 'Cerrar' &&
        typeof node.props.onPress === 'function',
    );
    act(() => close.props.onPress());
    expect(textsOf(renderer)).not.toContain('Ranking de la semana');
  });

  it('the system back closes the sheet', () => {
    const { props } = casa({});
    const renderer = render(<KlimaCasa {...props} />);
    openMenu(renderer);
    const sheet = renderer.root
      .findAllByType(Modal)
      .find(modal => modal.props.visible);
    expect(sheet).toBeDefined();
    act(() => sheet?.props.onRequestClose());
    expect(textsOf(renderer)).not.toContain('Ranking de la semana');
  });

  it('Mi asistencia and Asistencia de otra persona open attendance with their origin', () => {
    const { props, actions: given } = casa({
      attendance: { profiles: 1, ownerPersonaId: 1, ownerName: 'Juan Pérez', waiting: 0 },
    });
    const renderer = render(<KlimaCasa {...props} />);
    openMenu(renderer);
    press(renderer, 'Mi asistencia');
    expect(given.openAttendance).toHaveBeenLastCalledWith(
      MenuEntry.MY_ATTENDANCE,
    );
    later();
    openMenu(renderer);
    press(renderer, 'Asistencia de otra persona');
    expect(given.openAttendance).toHaveBeenLastCalledWith(
      MenuEntry.OTHER_ATTENDANCE,
    );
  });

  it('the office lands on the menu itself, and its web rows open the web at their own path', async () => {
    const { props } = casa({
      start: { kind: LandingKind.SCREEN, screen: OnsiteScreen.MENU },
      user: userWith(UserRole.ADMIN),
      attendance: null,
    });
    const renderer = render(<KlimaCasa {...props} />);

    expect(hasButton(renderer, 'Menú')).toBe(false);
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining(['Tablero', 'Enviar avisos', 'Cerrar sesión']),
    );
    press(renderer, 'Tablero');
    await flush();
    expect(openURL).toHaveBeenCalledWith(webUrlFor(OnsiteScreen.TABLERO));
    expect(String(openURL.mock.calls[0][0])).toMatch(/\/tablero$/);
  });
});

describe('KlimaCasa: signing out', () => {
  function pending() {
    let finish: () => void = () => undefined;
    let fail: (err: Error) => void = () => undefined;
    const promise = new Promise<void>((resolve, reject) => {
      finish = resolve;
      fail = reject;
    });
    return { promise, finish, fail };
  }

  it('shows progress while it runs, refuses a second press, and ends when it ends', async () => {
    const run = pending();
    const { props, actions: given } = casa({
      start: { kind: LandingKind.NO_ACCESS },
      user: userWith(UserRole.OM_TECHNICIAN),
    });
    given.signOut.mockReturnValue(run.promise);
    const renderer = render(<KlimaCasa {...props} />);

    press(renderer, 'Cerrar sesión');
    await flush();
    expect(textsOf(renderer)).toContain('Cerrando sesión…');
    expect(hasButton(renderer, 'Cerrar sesión')).toBe(false);
    expect(hasButton(renderer, 'Entrar')).toBe(false);
    expect(given.signOut).toHaveBeenCalledTimes(1);

    run.finish();
    await flush();
    expect(hasButton(renderer, 'Cerrar sesión')).toBe(true);
  });

  it('can never leave the screen stuck: a failure ends the progress', async () => {
    const { props, actions: given } = casa({
      start: { kind: LandingKind.NO_ACCESS },
      user: userWith(UserRole.OM_TECHNICIAN),
    });
    given.signOut.mockRejectedValue(new Error('Keychain colgado'));
    const renderer = render(<KlimaCasa {...props} />);
    press(renderer, 'Cerrar sesión');
    await flush();
    expect(hasButton(renderer, 'Cerrar sesión')).toBe(true);
    expect(textsOf(renderer)).not.toContain('Cerrando sesión…');
  });

  it('can never leave the screen stuck: a sign-out that never answers ends at the screen deadline', async () => {
    jest.useFakeTimers();
    const { props, actions: given } = casa({
      start: { kind: LandingKind.NO_ACCESS },
      user: userWith(UserRole.OM_TECHNICIAN),
    });
    given.signOut.mockReturnValue(new Promise(() => undefined));
    const renderer = render(<KlimaCasa {...props} />);
    press(renderer, 'Cerrar sesión');
    await flush();
    expect(textsOf(renderer)).toContain('Cerrando sesión…');

    await act(async () => {
      jest.advanceTimersByTime(SIGN_OUT_SCREEN_DEADLINE_MS + 10);
    });
    expect(hasButton(renderer, 'Cerrar sesión')).toBe(true);
  });

  it('while it runs MARCAR ASISTENCIA and every row of the menu refuse the press', async () => {
    const run = pending();
    const { props, actions: given } = casa({
      attendance: { profiles: 1, ownerPersonaId: 1, ownerName: 'Juan Pérez', waiting: 0 },
    });
    given.signOut.mockReturnValue(run.promise);
    const renderer = render(<KlimaCasa {...props} />);
    press(renderer, 'Menú');
    press(renderer, 'Cerrar sesión');
    await flush();

    later();
    expect(
      findButton(renderer, 'MARCAR ASISTENCIA').props.accessibilityState,
    ).toMatchObject({ disabled: true });
    for (const row of ['Mi asistencia', 'Asistencia de otra persona']) {
      expect(findButton(renderer, row).props.accessibilityState).toMatchObject({
        disabled: true,
      });
    }
    press(renderer, 'MARCAR ASISTENCIA');
    press(renderer, 'Mi asistencia');
    expect(given.openAttendance).not.toHaveBeenCalled();

    run.finish();
    await flush();
    expect(
      findButton(renderer, 'MARCAR ASISTENCIA').props.accessibilityState,
    ).toMatchObject({ disabled: false });
  });

  it('the progress band stays on screen after the sheet is closed, and everything stays refused', async () => {
    const run = pending();
    const { props, actions: given } = casa({
      attendance: { profiles: 1, ownerPersonaId: 1, ownerName: 'Juan Pérez', waiting: 0 },
    });
    given.signOut.mockReturnValue(run.promise);
    const renderer = render(<KlimaCasa {...props} />);
    press(renderer, 'Menú');
    press(renderer, 'Cerrar sesión');
    await flush();
    const sheet = renderer.root
      .findAllByType(Modal)
      .find(modal => modal.props.visible);
    act(() => sheet?.props.onRequestClose());
    await flush();

    expect(textsOf(renderer)).not.toContain('Ranking de la semana'); // the sheet is closed
    expect(textsOf(renderer)).toContain('Cerrando sesión…'); // the band is not
    later();
    expect(
      findButton(renderer, 'MARCAR ASISTENCIA').props.accessibilityState,
    ).toMatchObject({ disabled: true });
    press(renderer, 'MARCAR ASISTENCIA');
    expect(given.openAttendance).not.toHaveBeenCalled();

    run.finish();
    await flush();
    expect(textsOf(renderer)).not.toContain('Cerrando sesión…');
  });

  it('the attendance door of «sin acceso» is refused too while it runs', async () => {
    const run = pending();
    const { props, actions: given } = casa({
      start: { kind: LandingKind.NO_ACCESS },
      user: userWith(UserRole.OM_TECHNICIAN),
    });
    given.signOut.mockReturnValue(run.promise);
    const renderer = render(<KlimaCasa {...props} />);
    press(renderer, 'Cerrar sesión');
    await flush();
    later();
    press(renderer, 'MARCAR ASISTENCIA');
    expect(given.openAttendance).not.toHaveBeenCalled();
    run.finish();
    await flush();
  });

  it('from the menu the sign-out row shows the same progress', async () => {
    const run = pending();
    const { props, actions: given } = casa({});
    given.signOut.mockReturnValue(run.promise);
    const renderer = render(<KlimaCasa {...props} />);
    press(renderer, 'Menú');
    press(renderer, 'Cerrar sesión');
    await flush();
    expect(textsOf(renderer)).toContain('Cerrando sesión…');
    run.finish();
    await flush();
  });
});

describe('KlimaCasa: a web row that cannot open', () => {
  it('says so with the same line as «Usa la web», and takes it back on the next try', async () => {
    const { props } = casa({
      start: { kind: LandingKind.SCREEN, screen: OnsiteScreen.MENU },
      user: userWith(UserRole.ADMIN),
      attendance: null,
    });
    const renderer = render(<KlimaCasa {...props} />);
    openURL.mockRejectedValueOnce(new Error('sin navegador'));
    press(renderer, 'Tablero');
    await flush();
    expect(textsOf(renderer)).toContain(
      'No pudimos abrir el navegador. Intenta de nuevo.',
    );

    later();
    press(renderer, 'Tablero');
    await flush();
    expect(textsOf(renderer)).not.toContain(
      'No pudimos abrir el navegador. Intenta de nuevo.',
    );
  });
});

describe('KlimaCasa: an outdated app', () => {
  const gate = () => bogotaDay();

  it('shows the band, keeps opening on its home, and the sheet appears once a day', async () => {
    const { props } = casa({ outdated: true });
    const first = render(<KlimaCasa {...props} />);
    await flush();

    expect(textsOf(first)).toEqual(
      expect.arrayContaining([
        'Por ahora, reporta en la web',
        'Hay una versión nueva de Klima Onsite.',
        'Actualiza Klima Onsite',
        'Hay una versión nueva. Lo que ya grabaste se sigue enviando.',
      ]),
    );
    expect(await AsyncStorage.getItem(OnsiteStorageKey.UPDATE_SHEET_DAY)).toBe(
      gate(),
    );
    // Attendance is never behind the update.
    expect(hasButton(first, 'MARCAR ASISTENCIA')).toBe(true);
    expect(hasButton(first, 'ABRIR EN EL NAVEGADOR')).toBe(true);

    const second = render(<KlimaCasa {...props} />);
    await flush();
    expect(textsOf(second)).toContain('Hay una versión nueva de Klima Onsite.');
    expect(textsOf(second)).not.toContain('Actualiza Klima Onsite');
  });

  it('an app that is up to date shows neither', async () => {
    const { props } = casa({ outdated: false });
    const renderer = render(<KlimaCasa {...props} />);
    await flush();
    expect(textsOf(renderer)).not.toContain(
      'Hay una versión nueva de Klima Onsite.',
    );
    expect(textsOf(renderer)).not.toContain('Actualiza Klima Onsite');
  });

  it('a storage that fails never breaks the screen', async () => {
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValue(new Error('disco'));
    const { props } = casa({ outdated: true });
    const renderer = render(<KlimaCasa {...props} />);
    await flush();
    expect(textsOf(renderer)).toContain('Por ahora, reporta en la web');
  });
});
