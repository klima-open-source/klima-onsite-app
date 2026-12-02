import React from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import type { ImageSourcePropType } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { JText } from './JText';
import {
  JORNADA_COLORS,
  JORNADA_RADIUS,
  JORNADA_SHADOW,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from './tokens';

export interface FloatingBarItem {
  key: string;
  /** The short word under the icon: «Avisos». */
  label: string;
  icon: ImageSourcePropType;
  /** How many things are new; the count is drawn on the icon and never a dot alone. */
  badge?: { count: number; label: string };
  onPress: () => void;
  disabled?: boolean;
}

/** What the tests find the bar and its counts by. */
export const FLOATING_BAR_TEST_ID = 'floating-bar';
export const FLOATING_BAR_BADGE_TEST_ID = 'floating-bar-badge';

const TARGET = 56;
const ICON = 28;
const BADGE = 22;
const PADDING = JORNADA_SPACE.sm;
/** What the bar takes of the screen, bottom to top, above the gesture inset. */
export const FLOATING_BAR_HEIGHT = 64 + PADDING * 2;
/** The bar floats this far above the gesture inset. */
export const FLOATING_BAR_LIFT = JORNADA_SPACE.lg;
/** The content keeps at least this much between what it ends with and the bar. */
export const FLOATING_BAR_CLEARANCE = JORNADA_SPACE.lg;
const DISABLED_OPACITY = 0.4;
const PRESSED_OPACITY = 0.85;

/** Room a scrolling screen leaves under its content so the bar never covers it. */
export function floatingBarPadding(bottomInset: number): number {
  return (
    bottomInset +
    FLOATING_BAR_LIFT +
    FLOATING_BAR_HEIGHT +
    FLOATING_BAR_CLEARANCE
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: SCREEN_GUTTER,
    right: SCREEN_GUTTER,
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    minHeight: FLOATING_BAR_HEIGHT,
    paddingHorizontal: JORNADA_SPACE.md,
    backgroundColor: JORNADA_COLORS.fondo,
    borderRadius: JORNADA_RADIUS.control,
    borderWidth: 1,
    borderColor: JORNADA_COLORS.divisorSuave,
    ...JORNADA_SHADOW.barra,
  },
  item: {
    flex: 1,
    minHeight: TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: { width: ICON, height: ICON, resizeMode: 'contain' },
  badge: {
    position: 'absolute',
    top: -8,
    right: -BADGE,
    height: BADGE,
    minWidth: BADGE,
    borderRadius: BADGE / 2,
    paddingHorizontal: JORNADA_SPACE.xs,
    backgroundColor: JORNADA_COLORS.peligro,
    borderWidth: 2,
    borderColor: JORNADA_COLORS.fondo,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: DISABLED_OPACITY },
  pressed: { opacity: PRESSED_OPACITY },
});

/**
 * The attendance's floating pill at the bottom of a home: icon buttons with
 * their short word under each (bell «Avisos», person «Mi registro»), a soft
 * shadow, floating above the gesture inset. Each is a 56 dp target; what is new
 * shows as a count on its icon. The screen gives its scroll `floatingBarPadding`
 * so nothing is covered, and does not draw the bar while something else (a
 * recording) asks for the whole screen.
 */
export function FloatingBar(props: {
  items: readonly FloatingBarItem[];
}): React.JSX.Element {
  const insets = useSafeAreaInsets();
  return (
    <View
      testID={FLOATING_BAR_TEST_ID}
      style={[styles.bar, { bottom: insets.bottom + FLOATING_BAR_LIFT }]}
    >
      {props.items.map(item => (
        <Pressable
          key={item.key}
          accessibilityRole="button"
          accessibilityLabel={
            item.badge ? `${item.label}. ${item.badge.label}` : item.label
          }
          accessibilityState={{ disabled: Boolean(item.disabled) }}
          disabled={item.disabled}
          onPress={item.onPress}
          style={({ pressed }) => [
            styles.item,
            item.disabled && styles.disabled,
            pressed && styles.pressed,
          ]}
        >
          <View>
            <Image
              source={item.icon}
              style={styles.icon}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
            {item.badge ? (
              <View testID={FLOATING_BAR_BADGE_TEST_ID} style={styles.badge}>
                <JText role={TextRole.LABEL} tone={TextTone.ON_BRAND}>
                  {String(item.badge.count)}
                </JText>
              </View>
            ) : null}
          </View>
          <JText role={TextRole.BODY} tone={TextTone.DEFAULT} numberOfLines={1}>
            {item.label}
          </JText>
        </Pressable>
      ))}
    </View>
  );
}
