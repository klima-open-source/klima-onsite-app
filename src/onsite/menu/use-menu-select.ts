import { useState } from 'react';
import { openWebFor } from '../web-fallback';
import { MenuDestination, MenuEntry } from './menu';
import type { MenuItem } from './menu';

/**
 * What a menu row does, wherever the rows are shown (the ☰ sheet, «Mi
 * cuenta»): attendance opens the attendance module, a web row opens the
 * browser (and says so when it could not), sign-out signs out. While signing
 * out no row does anything: the session is about to go.
 */
export function useMenuSelect(input: {
  signingOut: boolean;
  openAttendance: (
    entry: MenuEntry.MY_ATTENDANCE | MenuEntry.OTHER_ATTENDANCE,
  ) => void;
  signOut: () => void;
}): { select: (item: MenuItem) => void; webFailed: boolean } {
  const [webFailed, setWebFailed] = useState(false);
  const select = (item: MenuItem) => {
    if (input.signingOut) return;
    switch (item.destination) {
      case MenuDestination.ATTENDANCE:
        if (
          item.entry === MenuEntry.MY_ATTENDANCE ||
          item.entry === MenuEntry.OTHER_ATTENDANCE
        ) {
          input.openAttendance(item.entry);
        }
        break;
      case MenuDestination.WEB:
        if (item.screen) {
          setWebFailed(false);
          openWebFor(item.screen).then(opened => setWebFailed(!opened));
        }
        break;
      case MenuDestination.ACTION:
        input.signOut();
        break;
      case MenuDestination.NATIVE:
        break;
    }
  };
  return { select, webFailed };
}
