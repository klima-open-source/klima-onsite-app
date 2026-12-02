/**
 * Which home a signed-in person with a project opens on «Hoy», by role: the
 * report they send decides it. The resident — and a regional leader or an
 * admin with a project of their own — gets the reporter's home with the
 * site's five points; the SST, the same home with the five points of safety;
 * the storekeeper, the store's home, with the store's report one tap away.
 *
 * Written per role, so a new role does not compile until it is decided here.
 * A role that sends no report has no reporter home (it never lands on «Hoy»:
 * no `reports:create`), and a role this app does not know gets none either —
 * what it gets today (`landingFor`), never a reporter home by accident. The
 * report is the one the server stamps for the role (`reportTypeOf`), so the
 * screen asks for the list the review will listen for.
 */
import { ReportType } from '~/features/reports/types';
import { UserRole } from '~/types/user';

/** The reports whose home is the reporter's (AUDIO, FOTO and ENVIAR on it): the site's and the SST's. */
export type ReporterType = Exclude<ReportType, ReportType.STORE>;

const HOME_REPORT: Record<UserRole, ReportType | null> = {
  [UserRole.ADMIN]: ReportType.SITE,
  [UserRole.COORDINATOR]: null,
  [UserRole.QUALITY]: null,
  [UserRole.REGIONAL_LEADER]: ReportType.SITE,
  [UserRole.RESIDENT]: ReportType.SITE,
  [UserRole.OM_TECHNICIAN]: null,
  [UserRole.SAFETY_OFFICER]: ReportType.SAFETY,
  [UserRole.STOREKEEPER]: ReportType.STORE,
};

/** The server may send a role this app does not know: only a known one is looked up. */
function isKnownRole(role: string | null | undefined): role is UserRole {
  return Object.values(UserRole).some(known => known === role);
}

/** The report whose home this role opens on «Hoy»; null for a role without one, or one this app does not know. */
export function homeReportOf(
  role: string | null | undefined,
): ReportType | null {
  return isKnownRole(role) ? HOME_REPORT[role] : null;
}
