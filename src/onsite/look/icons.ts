/**
 * The attendance's icons, reused by the Klima screens that borrow its look:
 * the logo, the place pin, the sun and moon of its two registry cards, the bell
 * and the person of its floating bar. The images are the attendance's own
 * (`src/facial/assets`); `src/ui` draws them from the sources it is given.
 * Only the picture is borrowed — nothing of the attendance's behaviour.
 */
import type { ImageSourcePropType } from 'react-native';

export const LOOK_ICONS = {
  logo: require('../../facial/assets/sole_logo.png') as ImageSourcePropType,
  place:
    require('../../facial/assets/icon_location.png') as ImageSourcePropType,
  /** The entry card: the sun. */
  entry: require('../../facial/assets/icon_sun_fog.png') as ImageSourcePropType,
  /** The exit card: the end of the day (named «Salida» for everyone, never by the picture). */
  exit: require('../../facial/assets/icon_moon.png') as ImageSourcePropType,
  bell: require('../../facial/assets/icon_notification.png') as ImageSourcePropType,
  /** «Qué registra la app»: the shield. */
  shield: require('../../facial/assets/icon_shield_tick.png') as ImageSourcePropType,
  person: require('../../facial/assets/icon_user.png') as ImageSourcePropType,
};
