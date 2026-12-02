import React, { useMemo } from 'react';
import { onConnectivityRegained } from '../../platform/net-state';
import { useSession } from '../auth/SessionProvider';
import { WaitingKind, waitingKindOf } from './account-phase';
import { createClaimGateway } from './claim-gateway';
import { useDeviceSignOut } from './DeviceSignOutSheet';
import { useWaiting } from './use-waiting';
import { WaitingView } from './WaitingView';

/**
 * «Esperando aprobación» and its siblings (approved, refused, deactivated),
 * wired to the session. It draws what the session says the account is waiting
 * for; when that is nothing (the account moved on), it draws nothing and the
 * shell moves the person.
 */
export function WaitingScreen(props: {
  onMarkAttendance: () => void;
  onSendAgain: () => void;
}): React.JSX.Element | null {
  const { state, api, noteAccount, renewSession, signOut } = useSession();
  const kind = waitingKindOf(state);
  // Leaving the account asks first: it cannot be undone from this phone.
  const leaving = useDeviceSignOut(signOut, true);
  const gateway = useMemo(() => createClaimGateway(api), [api]);
  const controller = useWaiting(
    {
      gateway,
      session: { noteAccount, renewSession, signOut: leaving.request },
      onConnectivityRegained,
    },
    kind === WaitingKind.PENDING || kind === WaitingKind.APPROVED,
  );
  if (kind === null) return null;
  return (
    <>
      <WaitingView
        kind={kind}
        controller={controller}
        onMarkAttendance={props.onMarkAttendance}
        onSendAgain={props.onSendAgain}
      />
      {leaving.sheet}
    </>
  );
}
