import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import type { ImageSourcePropType } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { JText } from './JText';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from './tokens';

/** What the tests find the header by. */
export const HOME_HEADER_TEST_ID = 'home-header';

const AVATAR = 52;
const LOGO_WIDTH = 78;
const LOGO_HEIGHT = 29;

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: JORNADA_COLORS.fondo,
    paddingBottom: JORNADA_SPACE.md,
  },
  avatar: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: AVATAR / 2,
    backgroundColor: JORNADA_COLORS.fondoSuave,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: JORNADA_SPACE.md,
  },
  texts: { flex: 1, alignItems: 'flex-start' },
  logo: { width: LOGO_WIDTH, height: LOGO_HEIGHT, resizeMode: 'contain' },
});

/**
 * The light header of a home, as the attendance's: a round avatar with the
 * person's initials, the logo and, in muted text, the role. One element for a
 * screen reader — «Ana. Residente» — the initials and the logo are for the
 * eyes. It sits under the status bar, on white.
 */
export function HomeHeader(props: {
  /** Two letters at most (`personInitials`). */
  initials: string;
  /** Whose home it is, for a screen reader. */
  name: string | null;
  role: string;
  logo: ImageSourcePropType;
}): React.JSX.Element {
  const insets = useSafeAreaInsets();
  return (
    <View
      testID={HOME_HEADER_TEST_ID}
      accessible
      accessibilityLabel={
        props.name ? `${props.name}. ${props.role}` : props.role
      }
      style={[
        styles.bar,
        {
          paddingTop: insets.top + JORNADA_SPACE.md,
          paddingLeft: SCREEN_GUTTER + insets.left,
          paddingRight: SCREEN_GUTTER + insets.right,
        },
      ]}
    >
      <View
        style={styles.avatar}
        importantForAccessibility="no-hide-descendants"
      >
        <JText role={TextRole.HEADING} tone={TextTone.DEFAULT}>
          {props.initials}
        </JText>
      </View>
      <View style={styles.texts}>
        <Image
          source={props.logo}
          style={styles.logo}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />
        <JText role={TextRole.BODY} tone={TextTone.SOFT} numberOfLines={1}>
          {props.role}
        </JText>
      </View>
    </View>
  );
}
