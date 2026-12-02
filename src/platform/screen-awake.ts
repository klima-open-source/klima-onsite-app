/**
 * Keeps the screen on while a voice note is recorded (spec §5.1): a screen
 * that locks itself would end the recording. Over
 * `@sayem314/react-native-keep-awake` (`FLAG_KEEP_SCREEN_ON` on Android,
 * `isIdleTimerDisabled` on iOS). Never throws: a screen that could not be
 * held on is no reason to lose a recording — locking it then stops the
 * recording and keeps what was said.
 */
import {
  activateKeepAwake,
  deactivateKeepAwake,
} from '@sayem314/react-native-keep-awake';
import { logger } from '~/core/logger';

const LOG_SCOPE = 'screen-awake';

export function keepScreenOn(on: boolean): void {
  try {
    if (on) activateKeepAwake();
    else deactivateKeepAwake();
  } catch (err) {
    logger.error(LOG_SCOPE, err);
  }
}
