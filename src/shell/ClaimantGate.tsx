import React, { useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { ClaimantLock, claimantLockOf } from '../onsite/account/claimant-lock';
import { useDeviceSignOut } from '../onsite/account/DeviceSignOutSheet';
import { LockedView } from '../onsite/account/LockedView';
import { useSession } from '../onsite/auth/SessionProvider';
import { JORNADA_COLORS } from '../ui/tokens';
import { useAttendance } from './use-attendance-snapshot';

const styles = StyleSheet.create({
  neutral: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  fill: { flex: 1 },
  // Opaque, over everything below, and it takes every touch: nothing under it can be pressed or read while it is up.
  cover: {
    ...(StyleSheet.absoluteFill as object),
    backgroundColor: JORNADA_COLORS.fondo,
  },
});

/**
 * Around everything of Klima that is a phone's own account's — its home, its
 * waiting, its claim: they open only for the attendance profile that activated
 * it. For any other profile they show whose account it is and the way to
 * attendance instead (never attendance itself). Sessions of the office, and
 * accounts that claimed no one, pass through.
 *
 * The tree is NEVER unmounted because attendance is being read again — a return to the foreground, leaving attendance,
 * a retry — or because that read failed: it stays mounted under an opaque cover (so a recording, a report in progress
 * and the navigation stack survive), and the cover comes off when a read succeeds and the profile is still the owner's.
 * It unmounts only when a successful read says the profile that now holds the phone is another person's, or is gone.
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
  /** The tree has been shown to its owner: what is unknown now covers it, and does not remove it. */
  const opened = useRef(false);
  const unknown =
    lock === ClaimantLock.CHECKING || lock === ClaimantLock.UNREADABLE;
  if (lock === ClaimantLock.OPEN) opened.current = true;
  else if (!unknown) opened.current = false;
  if (lock === ClaimantLock.OPEN || (unknown && opened.current)) {
    const covered = lock !== ClaimantLock.OPEN;
    // One structure for «open» and «covered»: the tree keeps its place, so React keeps its state (a cover that
    // changed the wrapper around it would remount it).
    return (
      <View style={styles.fill}>
        <View
          style={styles.fill}
          importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
          accessibilityElementsHidden={covered}
        >
          {props.children}
        </View>
        {covered ? (
          <View style={styles.cover} accessibilityViewIsModal>
            {lock === ClaimantLock.CHECKING ? (
              <View style={styles.neutral} />
            ) : (
              <LockedView
                lock={lock}
                ownerName={null}
                onOpenAttendance={props.onOpenAttendance}
                onLeave={() => undefined}
                onRetry={attendance.refresh}
              />
            )}
          </View>
        ) : null}
      </View>
    );
  }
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
        onRetry={attendance.refresh}
      />
      {leaving.sheet}
    </>
  );
}
