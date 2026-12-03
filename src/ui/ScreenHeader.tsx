import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { JText } from './JText';
import {
  JORNADA_COLORS,
  JORNADA_SHADOW,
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
    backgroundColor: JORNADA_COLORS.fondo,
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
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: JORNADA_COLORS.divisorSuave,
    backgroundColor: JORNADA_COLORS.fondo,
    ...JORNADA_SHADOW.tarjeta,
    alignItems: 'center',
    justifyContent: 'center',
  },
  texts: { flex: 1, paddingVertical: JORNADA_SPACE.xs },
  above: { alignItems: 'flex-start', marginBottom: JORNADA_SPACE.xs },
  trailing: { marginLeft: JORNADA_SPACE.md, flexShrink: 0 },
});

/**
 * The light bar on top of the inner screens, as the attendance's: white, a
 * title (the screen's header for a screen reader), a line under it, an
 * optional element over the title (the logo of Inicio), an
 * optional round «‹» (a 56 dp target around a 40 dp soft circle) to go back
 * and an optional element at its right. It sits under the status bar (where
 * the phone draws the app behind it, the header's own padding is the white
 * under it); the shell paints the bar with dark icons.
 */
export function ScreenHeader(props: {
  title: string;
  subtitle?: string;
  back?: { label: string; onPress: () => void };
  trailing?: React.ReactNode;
  /** Over the title, as the logo over the role on a home. */
  above?: React.ReactNode;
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
              color={JORNADA_COLORS.marca}
            />
          </View>
        </Pressable>
      ) : null}
      <View style={styles.texts}>
        {props.above ? <View style={styles.above}>{props.above}</View> : null}
        <JText
          role={TextRole.HEADING}
          tone={TextTone.DEFAULT}
          accessibilityRole="header"
        >
          {props.title}
        </JText>
        {props.subtitle ? (
          <JText role={TextRole.BODY} tone={TextTone.SOFT}>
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
