import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useRef } from 'react';
import { Linking } from 'react-native';
import { logger } from '~/core/logger';
import { isConnected, onConnectivityRegained } from '../../platform/net-state';
import { STORE_URL } from '../config/store';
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
      isConnected,
      onConnectivityRegained,
    },
    mode,
    props.onEntered,
  );
  const { reload } = controller;
  const openStore = useCallback(() => {
    if (STORE_URL === null) return;
    Linking.openURL(STORE_URL).catch(err => logger.error('update', err));
  }, []);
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
  return { controller, openStore };
}

/** «Entrar a reportar». `ended`: why this phone's account no longer holds her, when it did (another phone, restored, retired). */
export function LoginScreen(
  props: EntryScreenProps & { ended: string | null; onFirstTime: () => void },
): React.JSX.Element {
  const { controller, openStore } = useWiredEntry(props, EntryMode.LOGIN);
  return (
    <LoginView
      controller={controller}
      ended={props.ended}
      onFirstTime={props.onFirstTime}
      onBack={props.onBack}
      onOpenAttendance={props.onOpenAttendance}
      onOffice={props.onOffice}
      onUpdate={STORE_URL === null ? undefined : openStore}
    />
  );
}

/** «Primera vez». */
export function FirstTimeScreen(props: EntryScreenProps): React.JSX.Element {
  const { controller, openStore } = useWiredEntry(props, EntryMode.FIRST_TIME);
  return (
    <FirstTimeView
      controller={controller}
      onBack={props.onBack}
      onOpenAttendance={props.onOpenAttendance}
      onOffice={props.onOffice}
      onUpdate={STORE_URL === null ? undefined : openStore}
    />
  );
}
