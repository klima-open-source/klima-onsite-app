import React from 'react';
import { StyleSheet, View } from 'react-native';
import { ClaimantLock, claimantLockOf } from '../onsite/account/claimant-lock';
import { useDeviceSignOut } from '../onsite/account/DeviceSignOutSheet';
import { LockedView } from '../onsite/account/LockedView';
import { useSession } from '../onsite/auth/SessionProvider';
import { JORNADA_COLORS } from '../ui/tokens';
import { useAttendance } from './use-attendance-snapshot';

const styles = StyleSheet.create({
  neutral: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
});

/**
 * Around everything of Klima that is a phone's own account's — its home, its
 * waiting, its claim: they open only for the attendance profile that activated
 * it. For any other profile, or when attendance cannot be read, they show whose
 * account it is and the way to attendance instead (never attendance itself).
 * Sessions of the office, and accounts that claimed no one, pass through.
 */
export function ClaimantGate(props: {
  onOpenAttendance: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const { state, signOut } = useSession();
  const attendance = useAttendance();
  const { lock, ownerName } = claimantLockOf({
    auth: state,
    settled: attendance.settled,
    snapshot: attendance.snapshot,
    read: attendance.read,
  });
  const leaving = useDeviceSignOut(signOut, true);
  if (lock === ClaimantLock.OPEN) return <>{props.children}</>;
  if (lock === ClaimantLock.CHECKING) return <View style={styles.neutral} />;
  return (
    <>
      <LockedView
        lock={lock}
        ownerName={ownerName}
        onOpenAttendance={props.onOpenAttendance}
        onLeave={() => {
          leaving.request().catch(() => undefined);
        }}
      />
      {leaving.sheet}
    </>
  );
}
