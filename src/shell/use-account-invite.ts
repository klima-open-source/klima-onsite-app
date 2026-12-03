import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import { OnsiteStorageKey } from '../onsite/auth/profile-cache';

/**
 * The invitation to activate an account, on Inicio. It is for someone who
 * already has an attendance profile (a person with none has nothing to link
 * and sees the plain doors), and it stays closed once she closes it. Closing
 * is written down, but a store that does not answer only means it shows again:
 * it never blocks anything, and nothing here is about the person.
 */
export function useAccountInvite(hasAttendanceProfile: boolean): {
  visible: boolean;
  dismiss: () => void;
} {
  const [dismissed, setDismissed] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(OnsiteStorageKey.ACCOUNT_INVITE_DISMISSED)
      .then(value => {
        if (!cancelled) setDismissed(value !== null);
      })
      .catch(() => {
        if (!cancelled) setDismissed(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const dismiss = useCallback(() => {
    setDismissed(true);
    AsyncStorage.setItem(OnsiteStorageKey.ACCOUNT_INVITE_DISMISSED, '1').catch(
      () => undefined,
    );
  }, []);

  return { visible: hasAttendanceProfile && dismissed === false, dismiss };
}
