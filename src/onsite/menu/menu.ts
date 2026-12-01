import { canOpen } from '../auth/access';
import { OnsiteScreen } from '../navigation/screens';
import type { User } from '~/types/user';
import { MENU_TEXTS } from './texts';

export enum MenuDestination {
  NATIVE = 'native',
  WEB = 'web',
  ATTENDANCE = 'attendance',
  ACTION = 'action',
}

export enum MenuEntry {
  MY_ATTENDANCE = 'my_attendance',
  OTHER_ATTENDANCE = 'other_attendance',
  NOTICES = 'notices',
  RANKING = 'ranking',
  BOARD = 'board',
  SEND_NOTICES = 'send_notices',
  SIGN_OUT = 'sign_out',
}

export interface MenuItem {
  entry: MenuEntry;
  title: string;
  detail: string | null;
  destination: MenuDestination;
  screen: OnsiteScreen | null;
}

/** The rows that mirror a web page: native when the screen exists, the browser otherwise. */
const SCREEN_ENTRIES: ReadonlyArray<{
  entry: MenuEntry;
  title: string;
  screen: OnsiteScreen;
}> = [
  {
    entry: MenuEntry.NOTICES,
    title: MENU_TEXTS.notices,
    screen: OnsiteScreen.OFICINA,
  },
  {
    entry: MenuEntry.RANKING,
    title: MENU_TEXTS.ranking,
    screen: OnsiteScreen.RANKING,
  },
  {
    entry: MenuEntry.BOARD,
    title: MENU_TEXTS.board,
    screen: OnsiteScreen.TABLERO,
  },
  {
    entry: MenuEntry.SEND_NOTICES,
    title: MENU_TEXTS.sendNotices,
    screen: OnsiteScreen.AVISOS,
  },
];

function attendanceDetail(attendance: {
  profiles: number;
  ownerName: string | null;
}): string | null {
  if (attendance.profiles === 0) return MENU_TEXTS.enrollFace;
  return attendance.ownerName
    ? MENU_TEXTS.profileOf(attendance.ownerName)
    : null;
}

/**
 * What this person's menu lists, in order: only what the role opens;
 * attendance rows only when the attendance module answers (`attendance` is
 * null when it did not: no rows, and everything else goes on).
 */
export function menuItems(input: {
  user: User;
  nativeScreens: ReadonlySet<OnsiteScreen>;
  attendance: { profiles: number; ownerName: string | null } | null;
}): MenuItem[] {
  const { user, nativeScreens, attendance } = input;
  const items: MenuItem[] = [];
  if (attendance) {
    items.push({
      entry: MenuEntry.MY_ATTENDANCE,
      title: MENU_TEXTS.myAttendance,
      detail: attendanceDetail(attendance),
      destination: MenuDestination.ATTENDANCE,
      screen: null,
    });
    if (attendance.profiles >= 1) {
      items.push({
        entry: MenuEntry.OTHER_ATTENDANCE,
        title: MENU_TEXTS.otherAttendance,
        detail: MENU_TEXTS.otherAttendanceDetail,
        destination: MenuDestination.ATTENDANCE,
        screen: null,
      });
    }
  }
  for (const { entry, title, screen } of SCREEN_ENTRIES) {
    if (!canOpen(user, screen)) continue;
    const native = nativeScreens.has(screen);
    items.push({
      entry,
      title,
      detail: native ? null : MENU_TEXTS.inBrowser,
      destination: native ? MenuDestination.NATIVE : MenuDestination.WEB,
      screen,
    });
  }
  items.push({
    entry: MenuEntry.SIGN_OUT,
    title: MENU_TEXTS.signOut,
    detail: user.name ?? null,
    destination: MenuDestination.ACTION,
    screen: null,
  });
  return items;
}
