import { Platform } from 'react-native';

/**
 * Where «Actualizar» leads: the store page of this app. iOS has none yet (it
 * arrives with the App Store listing, Phase 4): there the band says there is
 * a new version and offers no button rather than a dead one.
 */
export const STORE_URL: string | null =
  Platform.OS === 'android'
    ? 'https://play.google.com/store/apps/details?id=co.solenium.facial'
    : null;
