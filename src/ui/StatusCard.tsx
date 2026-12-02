import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';
import { CARD_BASE, CARD_STYLE, CARD_TEXT } from './Card';
import type { CardVariant } from './Card';
import { JText } from './JText';
import { JORNADA_SPACE, TONE_COLOR, TextRole } from './tokens';

const MIN_HEIGHT = 72;
const ICON_SIZE = 24;
const DISABLED_OPACITY = 0.4;
const PRESSED_OPACITY = 0.85;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: MIN_HEIGHT },
  texts: { flex: 1 },
  chevron: { marginLeft: JORNADA_SPACE.sm, flexShrink: 0 },
  disabled: { opacity: DISABLED_OPACITY },
  pressed: { opacity: PRESSED_OPACITY },
});

/**
 * A card that tells the state of something in one line and opens it: the
 * title, the line, a chevron. One button for a screen reader («title. line»),
 * at least 56 dp tall.
 */
export function StatusCard(props: {
  variant: CardVariant;
  title: string;
  line: string;
  onPress: () => void;
  disabled?: boolean;
}): React.JSX.Element {
  const { variant, title, line, disabled } = props;
  const tones = CARD_TEXT[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${line}`}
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
      <View style={styles.texts}>
        <JText role={TextRole.LABEL} tone={tones.title}>
          {title}
        </JText>
        <JText role={TextRole.BODY} tone={tones.body}>
          {line}
        </JText>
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
