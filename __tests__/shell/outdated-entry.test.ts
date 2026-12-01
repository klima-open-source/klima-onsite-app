/**
 * @jest-environment node
 */
import { UserRole } from '~/types/user';
import { SessionStatus } from '../../src/onsite/auth/auth-service';
import { homeScreen } from '../../src/onsite/auth/access';
import { OnsiteScreen } from '../../src/onsite/navigation/screens';
import { EntryAction, decideEntry, entryActions } from '../../src/shell/entry';

describe('an outdated app', () => {
  it('being outdated never changes where the app opens', () => {
    const user = {
      id: 'u1',
      email: 'a@b.co',
      role: UserRole.RESIDENT,
      created_at: '',
      updated_at: '',
    };
    for (const reportScreen of [true, false]) {
      expect(homeScreen({ user, hasProject: true, reportScreen })).toBe(
        reportScreen ? OnsiteScreen.HOY : OnsiteScreen.USA_LA_WEB,
      );
    }
    const profile = (minVersion: string | null) => ({
      user,
      client: { reportScreen: false, minVersion },
      savedAt: '',
    });
    const at = (minVersion: string | null) =>
      decideEntry({
        auth: { status: SessionStatus.SIGNED_IN, profile: profile(minVersion) },
        faceProfiles: 0,
        hasProject: false,
        appVersion: '1.3.3',
      });
    expect(at('9.0.0').outdated).toBe(true);
    expect({ ...at('9.0.0'), outdated: false }).toEqual(at(null));
  });

  it('an outdated app still sends its outbox: the update only adds a band, and nothing in the entry blocks attendance or sending', () => {
    // Phase 1 has no outbox; T2.5 extends this with the runner. What holds today:
    // «Marcar asistencia» stays reachable from the outdated home.
    const decision = decideEntry({
      auth: {
        status: SessionStatus.SIGNED_IN,
        profile: {
          user: {
            id: 'u1',
            email: 'a@b.co',
            role: UserRole.RESIDENT,
            created_at: '',
            updated_at: '',
          },
          client: { reportScreen: false, minVersion: '9.0.0' },
          savedAt: '',
        },
      },
      faceProfiles: 0,
      hasProject: false,
      appVersion: '1.3.3',
    });
    expect(decision.outdated).toBe(true);
    expect(entryActions(decision)).toContain(EntryAction.MARK_ATTENDANCE);
  });
});
