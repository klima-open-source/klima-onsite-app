/**
 * @jest-environment node
 *
 * Which home a person with a project opens on «Hoy», by role: the report they
 * send decides it, as the server stamps it.
 */
import { reportTypeOf } from '~/features/reports/checklist';
import { ReportType } from '~/features/reports/types';
import { UserRole } from '~/types/user';
import { canOpen } from '../../../src/onsite/auth/access';
import { homeReportOf } from '../../../src/onsite/home/homes';
import { OnsiteScreen } from '../../../src/onsite/navigation/screens';

describe('the home of each role', () => {
  it('the resident, and a regional leader or an admin with a project: the site’s; the SST: safety; the storekeeper: the store', () => {
    expect(
      Object.fromEntries(
        Object.values(UserRole).map(role => [role, homeReportOf(role)]),
      ),
    ).toEqual({
      [UserRole.ADMIN]: ReportType.SITE,
      [UserRole.COORDINATOR]: null,
      [UserRole.QUALITY]: null,
      [UserRole.REGIONAL_LEADER]: ReportType.SITE,
      [UserRole.RESIDENT]: ReportType.SITE,
      [UserRole.OM_TECHNICIAN]: null,
      [UserRole.SAFETY_OFFICER]: ReportType.SAFETY,
      [UserRole.STOREKEEPER]: ReportType.STORE,
    });
  });

  it('asks for the list the server will listen for: the report it stamps for that role', () => {
    for (const role of Object.values(UserRole)) {
      const home = homeReportOf(role);
      if (home !== null)
        expect([role, home]).toEqual([role, reportTypeOf(role)]);
    }
  });

  it('a role without a reporter home never lands on «Hoy», and one that lands there always has one', () => {
    for (const role of Object.values(UserRole)) {
      expect([role, canOpen({ role }, OnsiteScreen.HOY)]).toEqual([
        role,
        homeReportOf(role) !== null,
      ]);
    }
  });

  it('a role this app does not know, or none, gets no reporter home', () => {
    for (const role of [
      'vigilante',
      'trabajador',
      '',
      'constructor',
      'toString',
      '__proto__',
      null,
      undefined,
    ]) {
      expect([role, homeReportOf(role)]).toEqual([role, null]);
    }
  });
});
