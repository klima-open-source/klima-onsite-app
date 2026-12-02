/**
 * Whether the app's own files can be read right now. iOS may wake the app in
 * the background before the phone was unlocked once after a reboot: its
 * files are locked then, and a locked file can look like a file that is gone,
 * which the outbox would send as lost (`MISSING`). So on iOS a run only starts
 * with the app on screen (`active`, or `inactive` under a system sheet): the
 * phone is unlocked. Android never starts the app before the first unlock.
 */
import { AppState, Platform } from 'react-native';

export function filesReadable(): boolean {
  if (Platform.OS !== 'ios') return true;
  return (
    AppState.currentState === 'active' || AppState.currentState === 'inactive'
  );
}
