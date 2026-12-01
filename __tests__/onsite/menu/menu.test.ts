/**
 * @jest-environment node
 */
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import {
  MenuDestination,
  MenuEntry,
  menuItems,
} from '../../../src/onsite/menu/menu';
import { NATIVE_SCREENS } from '../../../src/onsite/navigation/native-screens';
import { OnsiteScreen } from '../../../src/onsite/navigation/screens';
import { canOpen } from '../../../src/onsite/auth/access';
import { MENU_TEXTS } from '../../../src/onsite/menu/texts';

function userWith(role: UserRole | string, name: string | null = 'Ana'): User {
  return {
    id: 'u1',
    email: 'ana@example.com',
    name,
    role: role as UserRole,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

const WITH_PROFILE = { profiles: 2, ownerName: 'Juan Pérez' };
const titles = (items: ReturnType<typeof menuItems>) =>
  items.map(item => item.title);

describe('menuItems', () => {
  it('a resident sees Mi asistencia, Avisos de la oficina, Ranking de la semana and Cerrar sesión', () => {
    const items = menuItems({
      user: userWith(UserRole.RESIDENT),
      nativeScreens: NATIVE_SCREENS,
      attendance: { profiles: 0, ownerName: null },
    });
    expect(titles(items)).toEqual([
      'Mi asistencia',
      'Avisos de la oficina',
      'Ranking de la semana',
      'Cerrar sesión',
    ]);
  });

  it('with no face profile Mi asistencia says «Inscribe tu cara para marcar»', () => {
    const [mine] = menuItems({
      user: userWith(UserRole.RESIDENT),
      nativeScreens: NATIVE_SCREENS,
      attendance: { profiles: 0, ownerName: null },
    });
    expect(mine.entry).toBe(MenuEntry.MY_ATTENDANCE);
    expect(mine.detail).toBe('Inscribe tu cara para marcar');
  });

  it('with a profile Mi asistencia names it', () => {
    const [mine] = menuItems({
      user: userWith(UserRole.RESIDENT),
      nativeScreens: NATIVE_SCREENS,
      attendance: WITH_PROFILE,
    });
    expect(mine.detail).toBe('Perfil: Juan Pérez');
  });

  it('Asistencia de otra persona appears only with a profile on the phone', () => {
    const without = menuItems({
      user: userWith(UserRole.RESIDENT),
      nativeScreens: NATIVE_SCREENS,
      attendance: { profiles: 0, ownerName: null },
    });
    const withOne = menuItems({
      user: userWith(UserRole.RESIDENT),
      nativeScreens: NATIVE_SCREENS,
      attendance: WITH_PROFILE,
    });
    expect(titles(without)).not.toContain(MENU_TEXTS.otherAttendance);
    expect(titles(withOne)).toContain(MENU_TEXTS.otherAttendance);
  });

  it('when attendance cannot be read the menu has no attendance rows', () => {
    const items = menuItems({
      user: userWith(UserRole.RESIDENT),
      nativeScreens: NATIVE_SCREENS,
      attendance: null,
    });
    expect(
      items.filter(item => item.destination === MenuDestination.ATTENDANCE),
    ).toEqual([]);
    expect(titles(items)).toContain('Cerrar sesión');
  });

  it('an item not native yet opens the web at its own path', () => {
    const items = menuItems({
      user: userWith(UserRole.ADMIN),
      nativeScreens: NATIVE_SCREENS,
      attendance: null,
    });
    const board = items.find(item => item.entry === MenuEntry.BOARD);
    expect(board).toMatchObject({
      destination: MenuDestination.WEB,
      screen: OnsiteScreen.TABLERO,
    });
    const native = menuItems({
      user: userWith(UserRole.ADMIN),
      nativeScreens: new Set([OnsiteScreen.TABLERO]),
      attendance: null,
    }).find(item => item.entry === MenuEntry.BOARD);
    expect(native?.destination).toBe(MenuDestination.NATIVE);
  });

  it('nothing the role cannot open appears', () => {
    for (const role of [...Object.values(UserRole), 'inventado', '']) {
      const user = userWith(role);
      for (const item of menuItems({
        user,
        nativeScreens: NATIVE_SCREENS,
        attendance: WITH_PROFILE,
      })) {
        if (item.screen) expect(canOpen(user, item.screen)).toBe(true);
      }
    }
    const unknown = menuItems({
      user: userWith('inventado'),
      nativeScreens: NATIVE_SCREENS,
      attendance: null,
    });
    expect(titles(unknown)).toEqual(['Cerrar sesión']);
  });

  it('the office sees the board, and who may send notices sees Enviar avisos', () => {
    const admin = titles(
      menuItems({
        user: userWith(UserRole.ADMIN),
        nativeScreens: NATIVE_SCREENS,
        attendance: null,
      }),
    );
    expect(admin).toEqual(
      expect.arrayContaining(['Tablero', 'Enviar avisos', 'Cerrar sesión']),
    );
    const resident = titles(
      menuItems({
        user: userWith(UserRole.RESIDENT),
        nativeScreens: NATIVE_SCREENS,
        attendance: null,
      }),
    );
    expect(resident).not.toContain('Tablero');
    expect(resident).not.toContain('Enviar avisos');
  });

  it('Cerrar sesión is always last and is an action', () => {
    const items = menuItems({
      user: userWith(UserRole.ADMIN),
      nativeScreens: NATIVE_SCREENS,
      attendance: WITH_PROFILE,
    });
    expect(items[items.length - 1]).toMatchObject({
      entry: MenuEntry.SIGN_OUT,
      destination: MenuDestination.ACTION,
    });
  });
});
