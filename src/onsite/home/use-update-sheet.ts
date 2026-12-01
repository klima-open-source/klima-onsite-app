import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { logger } from '~/core/logger';
import { OnsiteStorageKey } from '../auth/profile-cache';
import { bogotaDay, updateSheetDue } from '../version';

/**
 * Whether the update sheet is open: at most once per Bogotá day, written the
 * moment it first shows so that closing the app does not bring it back. Nothing
 * waits for the storage: until it answers (or if it fails) the sheet stays shut.
 */
export function useUpdateSheet(outdated: boolean): {
  open: boolean;
  close: () => void;
} {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!outdated) {
      setOpen(false);
      return undefined;
    }
    let cancelled = false;
    const today = bogotaDay();
    AsyncStorage.getItem(OnsiteStorageKey.UPDATE_SHEET_DAY)
      .then(lastShownDay => {
        if (cancelled || !updateSheetDue({ outdated, lastShownDay, today })) {
          return;
        }
        setOpen(true);
        return AsyncStorage.setItem(OnsiteStorageKey.UPDATE_SHEET_DAY, today);
      })
      .catch(err => logger.error('update-sheet', err));
    return () => {
      cancelled = true;
    };
  }, [outdated]);

  return { open, close: () => setOpen(false) };
}
