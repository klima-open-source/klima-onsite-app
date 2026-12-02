/**
 * Keeps the screen on while a voice note is recorded (spec §5.1): a screen
 * that locks itself would end the recording. Over
 * `@sayem314/react-native-keep-awake` (`FLAG_KEEP_SCREEN_ON` on Android,
 * `isIdleTimerDisabled` on iOS).
 *
 * The library looks its native module up when it is imported, and throws if
 * the app was built without it (an iOS build before `pod install`). So it is
 * loaded here only when first needed, inside a guard: a binary without it
 * degrades to "the screen may sleep" — logged once — and never crashes at
 * launch, which would also take attendance down. Never throws: a screen that
 * could not be held on is no reason to lose a recording — locking it then
 * stops the recording and keeps what was said.
 */
import { AppError } from '~/core/errors';
import { logger } from '~/core/logger';

const LOG_SCOPE = 'screen-awake';
const MESSAGE_MISSING =
  'Este teléfono no tiene el módulo para mantener la pantalla encendida: puede apagarse mientras graba.';

type KeepAwake = Pick<
  typeof import('@sayem314/react-native-keep-awake'),
  'activateKeepAwake' | 'deactivateKeepAwake'
>;

/** The library once loaded; null when this binary does not have it. A cache of the module, not data. */
let loaded: KeepAwake | null | undefined;

function keepAwake(): KeepAwake | null {
  if (loaded === undefined) {
    try {
      loaded = require('@sayem314/react-native-keep-awake') as KeepAwake;
    } catch (err) {
      loaded = null;
      logger.error(
        LOG_SCOPE,
        new AppError('UNKNOWN', MESSAGE_MISSING, { cause: err }),
      );
    }
  }
  return loaded;
}

export function keepScreenOn(on: boolean): void {
  const library = keepAwake();
  if (!library) return;
  try {
    if (on) library.activateKeepAwake();
    else library.deactivateKeepAwake();
  } catch (err) {
    logger.error(LOG_SCOPE, err);
  }
}
