import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useRef } from 'react';
import { onConnectivityRegained } from '../../platform/net-state';
import { useSession } from '../auth/SessionProvider';
import { bogotaDay } from '../version';
import { ACCOUNT_CONSENT } from './consent';
import { EntryMode } from './entry-form';
import type { ReadLinkIdentity } from './link-identity';
import { FirstTimeView, LoginView } from './EntryView';
import { useCedulaEntry } from './use-cedula-entry';

interface EntryScreenProps {
  /** The door that reads the attendance profile: given by the shell, the only one allowed to hold it. */
  readIdentity: ReadLinkIdentity;
  onBack: () => void;
  onOpenAttendance: () => void;
  onOffice: () => void;
  /** Entered: the session is a live one with its role, and the shell opens its home. */
  onEntered: () => void;
}

/**
 * The entry hook wired to the app: the session, the Bogotá day, the phone's
 * signal, and a new read of the profile each time the screen comes back into
 * view (a mark made in attendance is seen at once).
 */
function useWiredEntry(props: EntryScreenProps, mode: EntryMode) {
  const { enterWithCedula } = useSession();
  const controller = useCedulaEntry(
    {
      readIdentity: props.readIdentity,
      today: bogotaDay,
      consent: ACCOUNT_CONSENT,
      enter: enterWithCedula,
      now: Date.now,
      onConnectivityRegained,
    },
    mode,
    props.onEntered,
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
  return controller;
}

/** «Entrar a reportar». `replaced`: this phone's account ended elsewhere (another phone, or retired). */
export function LoginScreen(
  props: EntryScreenProps & { replaced: boolean; onFirstTime: () => void },
): React.JSX.Element {
  const controller = useWiredEntry(props, EntryMode.LOGIN);
  return (
    <LoginView
      controller={controller}
      replaced={props.replaced}
      onFirstTime={props.onFirstTime}
      onBack={props.onBack}
      onOpenAttendance={props.onOpenAttendance}
      onOffice={props.onOffice}
    />
  );
}

/** «Primera vez». */
export function FirstTimeScreen(props: EntryScreenProps): React.JSX.Element {
  const controller = useWiredEntry(props, EntryMode.FIRST_TIME);
  return (
    <FirstTimeView
      controller={controller}
      onBack={props.onBack}
      onOpenAttendance={props.onOpenAttendance}
      onOffice={props.onOffice}
    />
  );
}
