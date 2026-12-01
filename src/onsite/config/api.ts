import { Platform } from 'react-native';

export enum OnsiteEnvironment {
  PRODUCTION = 'production',
  LOCAL = 'local',
}

/** Public addresses only: no token of the API is ever compiled into the app. */
export const ONSITE_API_BASE_URLS: Record<OnsiteEnvironment, string> = {
  [OnsiteEnvironment.PRODUCTION]: 'https://klima-onsite.vercel.app',
  // The local stack (web/scripts/local-stack) seen from the emulator or the simulator.
  [OnsiteEnvironment.LOCAL]:
    Platform.OS === 'android'
      ? 'http://10.0.2.2:3000'
      : 'http://localhost:3000',
};

export const ONSITE_ENVIRONMENT: OnsiteEnvironment = __DEV__
  ? OnsiteEnvironment.LOCAL
  : OnsiteEnvironment.PRODUCTION;
