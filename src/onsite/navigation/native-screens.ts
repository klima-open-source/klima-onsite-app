import { OnsiteScreen } from './screens';

/**
 * The screens that exist natively in this build. A role's home that is not in
 * the set is shown by `nativeHome` as what stands in for it: «Usa la web» for
 * the report, the menu (whose rows open the web) for everything else.
 * `HOY` is the reporter's home; `CUAL_ES_TU_OBRA` comes with T2.11.
 */
export const NATIVE_SCREENS: ReadonlySet<OnsiteScreen> = new Set([
  OnsiteScreen.HOY,
  OnsiteScreen.USA_LA_WEB,
  OnsiteScreen.MENU,
]);

const REPORT_FAMILY: ReadonlySet<OnsiteScreen> = new Set([
  OnsiteScreen.HOY,
  OnsiteScreen.CUAL_ES_TU_OBRA,
]);

/** Where a role's home really opens while part of it is still the web's. */
export function nativeHome(
  home: OnsiteScreen,
  native: ReadonlySet<OnsiteScreen> = NATIVE_SCREENS,
): OnsiteScreen {
  if (native.has(home)) return home;
  return REPORT_FAMILY.has(home) ? OnsiteScreen.USA_LA_WEB : OnsiteScreen.MENU;
}
