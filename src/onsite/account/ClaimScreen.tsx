import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useMemo, useRef } from 'react';
import { isConnected, onConnectivityRegained } from '../../platform/net-state';
import { SessionStatus } from '../auth/auth-service';
import { useSession } from '../auth/SessionProvider';
import { SessionKind, sessionKind } from '../auth/session-kind';
import { bogotaDay } from '../version';
import { ONSITE_API_BASE_URLS, ONSITE_ENVIRONMENT } from '../config/api';
import { useCaptchaProvider } from './captcha';
import { ClaimView } from './ClaimView';
import { createClaimAvailability } from './claim-availability';
import { createClaimGateway } from './claim-gateway';
import { CLAIM_CONSENT } from './consent';
import { createDeviceBackoff } from './device-backoff';
import type { ReadLinkIdentity } from './link-identity';
import { useClaim } from './use-claim';

/**
 * «Activar mi cuenta» wired to the app: the session, the claim's gateway, the
 * phone's signal and the door that reads the attendance profile (given by the
 * shell, which is the only one allowed to hold it). It reads again each time
 * it comes back into view, so that a mark made in attendance is seen at once.
 */
export function ClaimScreen(props: {
  readIdentity: ReadLinkIdentity;
  onBack: () => void;
  onOpenAttendance: () => void;
  onOffice: () => void;
  /** The claim was received: the shell moves the person to «Esperando aprobación». */
  onSent: () => void;
}): React.JSX.Element {
  const { state, api, activateDevice, noteAccount, noteClaimant } =
    useSession();
  const captcha = useCaptchaProvider();
  const gateway = useMemo(() => createClaimGateway(api), [api]);
  const availability = useMemo(
    () =>
      createClaimAvailability({
        baseUrl: ONSITE_API_BASE_URLS[ONSITE_ENVIRONMENT],
      }),
    [],
  );
  const backoff = useMemo(() => createDeviceBackoff(AsyncStorage), []);
  const hasDeviceSession =
    state.status === SessionStatus.SIGNED_IN &&
    sessionKind(state.profile) === SessionKind.DEVICE;
  const controller = useClaim(
    {
      readIdentity: props.readIdentity,
      today: bogotaDay,
      consent: CLAIM_CONSENT,
      gateway,
      session: {
        hasDeviceSession,
        activateDevice,
        noteAccount,
        noteClaimant,
        claimantPersonaId:
          (hasDeviceSession ? state.profile?.claimantPersonaId : undefined) ??
          null,
      },
      captcha,
      backoff,
      availability,
      isConnected,
      onConnectivityRegained,
    },
    props.onSent,
  );
  const { reload } = controller;
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      // The hook read once when it opened: only a return to the screen reads again.
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      reload();
    }, [reload]),
  );
  return (
    <ClaimView
      controller={controller}
      onBack={props.onBack}
      onOpenAttendance={props.onOpenAttendance}
      onOffice={props.onOffice}
    />
  );
}
