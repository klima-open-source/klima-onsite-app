import React from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import type { ImageSourcePropType } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';
import { CARD_BASE, CARD_STYLE, CARD_TEXT } from './Card';
import type { CardVariant } from './Card';
import { JText } from './JText';
import {
  ICON_STROKE,
  JORNADA_COLORS,
  JORNADA_RADIUS,
  JORNADA_SPACE,
  TONE_COLOR,
  TextRole,
  TextTone,
} from './tokens';

const MIN_HEIGHT = 72;
const ICON_SIZE = 24;
/** The leading icon sits in a soft square, as the attendance's rows. */
const ICON_BOX = 40;
const DISABLED_OPACITY = 0.4;
const PRESSED_OPACITY = 0.85;
/** The count of what is new: a navy circle of 32 dp with the number at 18 sp (identidad §R.4, «Insignias»). */
const BADGE_SIZE = 32;

/** What the tests find the count by. */
export const STATUS_CARD_BADGE_TEST_ID = 'status-card-badge';

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: MIN_HEIGHT },
  texts: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center' },
  badge: {
    height: BADGE_SIZE,
    minWidth: BADGE_SIZE,
    borderRadius: JORNADA_RADIUS.control,
    backgroundColor: JORNADA_COLORS.marca,
    paddingHorizontal: JORNADA_SPACE.sm,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: JORNADA_SPACE.sm,
  },
  icon: {
    width: ICON_BOX,
    height: ICON_BOX,
    borderRadius: JORNADA_RADIUS.campo,
    backgroundColor: JORNADA_COLORS.fondo,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: JORNADA_SPACE.md,
  },
  picture: {
    width: ICON_SIZE,
    height: ICON_SIZE,
    resizeMode: 'contain',
    tintColor: ICON_STROKE,
  },
  chevron: { marginLeft: JORNADA_SPACE.sm, flexShrink: 0 },
  disabled: { opacity: DISABLED_OPACITY },
  pressed: { opacity: PRESSED_OPACITY },
});

/**
 * A card that tells the state of something in one line and opens it: the
 * title, the line, a chevron — and, when something is new, its count next to
 * the title, never a dot without a number. One button for a screen reader
 * («title. 2 nuevos. line»), at least 56 dp tall.
 */
export function StatusCard(props: {
  variant: CardVariant;
  title: string;
  /** The line in plain words: what a screen reader says, and what shows unless `body` is given. */
  line: string;
  /** What shows in place of `line`, when the line is several rows of its own. */
  body?: React.ReactNode;
  onPress: () => void;
  disabled?: boolean;
  /** A Feather glyph name, in a soft square before the title. */
  icon?: string;
  /** The attendance's own picture in that square, instead of a glyph. */
  image?: ImageSourcePropType;
  /** How many things are new, and how a screen reader says it («2 nuevos»). */
  badge?: { count: number; label: string };
}): React.JSX.Element {
  const { variant, title, line, disabled, badge } = props;
  const tones = CARD_TEXT[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        badge ? `${title}. ${badge.label}. ${line}` : `${title}. ${line}`
      }
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={props.onPress}
      style={({ pressed }) => [
        CARD_BASE,
        CARD_STYLE[variant],
        styles.row,
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      {props.icon || props.image ? (
        <View
          style={styles.icon}
          importantForAccessibility="no-hide-descendants"
        >
          {props.image ? (
            <Image
              source={props.image}
              style={styles.picture}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
          ) : (
            <Feather
              name={props.icon as string}
              size={ICON_SIZE}
              color={JORNADA_COLORS.marca}
            />
          )}
        </View>
      ) : null}
      <View style={styles.texts}>
        <View style={styles.titleRow}>
          <JText role={TextRole.LABEL} tone={tones.title}>
            {title}
          </JText>
          {badge ? (
            <View testID={STATUS_CARD_BADGE_TEST_ID} style={styles.badge}>
              <JText role={TextRole.LABEL} tone={TextTone.ON_BRAND}>
                {String(badge.count)}
              </JText>
            </View>
          ) : null}
        </View>
        {props.body ?? (
          <JText role={TextRole.BODY} tone={tones.body}>
            {line}
          </JText>
        )}
      </View>
      <Feather
        name="chevron-right"
        size={ICON_SIZE}
        color={TONE_COLOR[tones.title]}
        style={styles.chevron}
      />
    </Pressable>
  );
}
