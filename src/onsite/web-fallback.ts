import { Linking } from 'react-native';
import { logger } from '~/core/logger';
import { ONSITE_API_BASE_URLS, ONSITE_ENVIRONMENT } from './config/api';
import type { OnsiteEnvironment } from './config/api';
import { WEB_PATH_FOR_SCREEN } from './navigation/screens';
import type { OnsiteScreen } from './navigation/screens';

/** The web page that mirrors a screen, on the configured address; null when the screen has no web page. */
export function webUrlFor(
  screen: OnsiteScreen,
  environment: OnsiteEnvironment = ONSITE_ENVIRONMENT,
): string | null {
  const path = WEB_PATH_FOR_SCREEN[screen];
  return path === undefined
    ? null
    : `${ONSITE_API_BASE_URLS[environment]}${path}`;
}

/**
 * Opens the web page in the SYSTEM browser. Never an in-app WebView: the
 * server's cookies win over the bearer, so a WebView would carry another
 * identity than the one in the Keychain. Resolves false when nothing opened.
 */
export async function openWebFor(screen: OnsiteScreen): Promise<boolean> {
  const url = webUrlFor(screen);
  if (url === null) return false;
  try {
    await Linking.openURL(url);
    return true;
  } catch (err) {
    logger.error('web-fallback', err);
    return false;
  }
}
