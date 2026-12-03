import AsyncStorage from '@react-native-async-storage/async-storage';
import { OnsiteStorageKey } from '../auth/profile-cache';

const BOGOTA_DAY = /^\d{4}-\d{2}-\d{2}$/;

const keyOf = (ownerKey: string) =>
  `${OnsiteStorageKey.DELETE_REQUESTED}:${ownerKey}`;

/**
 * The Bogotá day a person asked the office to erase her account, kept by person so that it is there at the next launch
 * and on another account of hers. Only the day: nothing else about the request is stored. There is no way to take it
 * back from the phone: the office handles it.
 */
export const deleteRequestStore = {
  /** The day, or null when none is kept (or storage could not be read: the screen then offers the request again, which is idempotent). */
  async read(ownerKey: string): Promise<string | null> {
    try {
      const day = await AsyncStorage.getItem(keyOf(ownerKey));
      return day !== null && BOGOTA_DAY.test(day) ? day : null;
    } catch {
      return null;
    }
  },
  async write(ownerKey: string, day: string): Promise<void> {
    await AsyncStorage.setItem(keyOf(ownerKey), day);
  },
};

export type DeleteRequestStore = typeof deleteRequestStore;
