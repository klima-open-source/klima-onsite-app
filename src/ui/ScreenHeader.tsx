import React from 'react';
import { Pressable, StatusBar, StyleSheet, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { JText } from './JText';
import {
  JORNADA_BORDER,
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from './tokens';

/** What the tests (and the dev gallery) find the header by. */
export const SCREEN_HEADER_TEST_ID = 'screen-header';

const TARGET = 56;
const RING = 40;
const ICON_SIZE = 24;
const BAR_HEIGHT = 64;

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: BAR_HEIGHT,
    backgroundColor: JORNADA_COLORS.marca,
    paddingBottom: JORNADA_SPACE.sm,
  },
  back: {
    minHeight: TARGET,
    minWidth: TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: JORNADA_SPACE.xs,
  },
  ring: {
    width: RING,
    height: RING,
    borderRadius: RING / 2,
    borderWidth: JORNADA_BORDER.control,
    borderColor: JORNADA_COLORS.sobreMarca,
    alignItems: 'center',
    justifyContent: 'center',
  },
  texts: { flex: 1, paddingVertical: JORNADA_SPACE.xs },
  trailing: { marginLeft: JORNADA_SPACE.md, flexShrink: 0 },
});

/**
 * The navy bar on top of every screen: a title (the screen's header for a
 * screen reader), a line under it, an optional round «‹» of 56 dp to go back
 * and an optional element at its right. It sits under the status bar, which
 * it paints navy with light icons for as long as it is on screen (where the
 * phone draws the app behind the status bar, the header's own padding is the
 * navy under it).
 */
export function ScreenHeader(props: {
  title: string;
  subtitle?: string;
  back?: { label: string; onPress: () => void };
  trailing?: React.ReactNode;
}): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const { back } = props;
  return (
    <View
      testID={SCREEN_HEADER_TEST_ID}
      style={[
        styles.bar,
        {
          paddingTop: insets.top + JORNADA_SPACE.sm,
          paddingLeft: (back ? JORNADA_SPACE.xs : SCREEN_GUTTER) + insets.left,
          paddingRight: SCREEN_GUTTER + insets.right,
        },
      ]}
    >
      <StatusBar
        barStyle="light-content"
        backgroundColor={JORNADA_COLORS.marca}
      />
      {back ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={back.label}
          onPress={back.onPress}
          style={styles.back}
        >
          <View style={styles.ring}>
            <Feather
              name="chevron-left"
              size={ICON_SIZE}
              color={JORNADA_COLORS.sobreMarca}
            />
          </View>
        </Pressable>
      ) : null}
      <View style={styles.texts}>
        <JText
          role={TextRole.HEADING}
          tone={TextTone.ON_BRAND}
          accessibilityRole="header"
        >
          {props.title}
        </JText>
        {props.subtitle ? (
          <JText role={TextRole.BODY} tone={TextTone.ON_BRAND}>
            {props.subtitle}
          </JText>
        ) : null}
      </View>
      {props.trailing ? (
        <View style={styles.trailing}>{props.trailing}</View>
      ) : null}
    </View>
  );
}
