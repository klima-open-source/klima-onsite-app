import React, { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';
import { JText } from './JText';
import {
  JORNADA_BORDER,
  JORNADA_COLORS,
  JORNADA_RADIUS,
  JORNADA_SHADOW,
  JORNADA_SPACE,
  PRESS_SETTLE_MS,
  TONE_COLOR,
  TextRole,
  TextTone,
} from './tokens';

export enum ButtonVariant {
  FILLED = 'filled',
  OUTLINE = 'outline',
  DANGER = 'danger',
  QUIET = 'quiet',
}

export enum ButtonSize {
  L = 'l',
  XL = 'xl',
  DOOR = 'door',
}

export const BUTTON_HEIGHT: Record<ButtonSize, number> = {
  [ButtonSize.L]: 56,
  [ButtonSize.XL]: 64,
  [ButtonSize.DOOR]: 80,
};

/** Labels of the bigger buttons are verbs to read from afar: the title role. */
const LABEL_ROLE: Record<ButtonSize, TextRole> = {
  [ButtonSize.L]: TextRole.LABEL,
  [ButtonSize.XL]: TextRole.TITLE,
  [ButtonSize.DOOR]: TextRole.TITLE,
};

const VARIANT_TONE: Record<ButtonVariant, TextTone> = {
  [ButtonVariant.FILLED]: TextTone.ON_ACTION,
  [ButtonVariant.OUTLINE]: TextTone.DEFAULT,
  [ButtonVariant.DANGER]: TextTone.DANGER,
  [ButtonVariant.QUIET]: TextTone.DEFAULT,
};

const ICON_SIZE = 24;
const PRESSED_OPACITY = 0.85;

const VARIANT_STYLE = StyleSheet.create({
  [ButtonVariant.FILLED]: {
    backgroundColor: JORNADA_COLORS.marca,
    borderColor: JORNADA_COLORS.marca,
  },
  [ButtonVariant.OUTLINE]: {
    backgroundColor: JORNADA_COLORS.fondo,
    borderColor: JORNADA_COLORS.marca,
  },
  [ButtonVariant.DANGER]: {
    backgroundColor: JORNADA_COLORS.fondo,
    borderColor: JORNADA_COLORS.peligro,
  },
  [ButtonVariant.QUIET]: {
    backgroundColor: 'transparent',
    borderColor: 'transparent',
  },
});

const SIZE_STYLE = StyleSheet.create({
  [ButtonSize.L]: { minHeight: BUTTON_HEIGHT[ButtonSize.L] },
  [ButtonSize.XL]: { minHeight: BUTTON_HEIGHT[ButtonSize.XL] },
  [ButtonSize.DOOR]: { minHeight: BUTTON_HEIGHT[ButtonSize.DOOR] },
});

const styles = StyleSheet.create({
  /** The attendance's soft shape: 23 dp round, a soft shadow, a faint edge instead of the 2 dp border. */
  soft: {
    borderRadius: JORNADA_RADIUS.tarjeta,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: JORNADA_COLORS.divisorSuave,
    ...JORNADA_SHADOW.tarjeta,
  },
  softFilled: { borderColor: JORNADA_COLORS.marca },
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: JORNADA_BORDER.control,
    borderRadius: JORNADA_RADIUS.control,
    paddingHorizontal: JORNADA_SPACE.lg,
    paddingVertical: JORNADA_SPACE.sm,
  },
  // The ring is 1 dp thicker: the padding gives that dp back so nothing shifts.
  focused: {
    borderWidth: JORNADA_BORDER.focus,
    borderColor: JORNADA_COLORS.foco,
    paddingHorizontal:
      JORNADA_SPACE.lg - (JORNADA_BORDER.focus - JORNADA_BORDER.control),
    paddingVertical:
      JORNADA_SPACE.sm - (JORNADA_BORDER.focus - JORNADA_BORDER.control),
  },
  // Grey and readable, not a faded copy of the active one: the words keep 7:1 on their own fill.
  disabled: {
    backgroundColor: JORNADA_COLORS.desactivadoFondo,
    borderColor: JORNADA_COLORS.desactivadoBorde,
  },
  pressed: { opacity: PRESSED_OPACITY },
  adornment: { marginRight: JORNADA_SPACE.md },
  texts: { flexShrink: 1, alignItems: 'center' },
});

export interface BigActionButtonProps {
  label: string;
  sublabel?: string;
  /** A Feather glyph name (react-native-vector-icons). */
  icon?: string;
  variant: ButtonVariant;
  size: ButtonSize;
  busy?: boolean;
  disabled?: boolean;
  onPress: () => void;
  accessibilityHint?: string;
  /** The verb keeps to one line, shrinking rather than breaking a word (two buttons side by side). */
  singleLine?: boolean;
  /** The soft look (radius 23, soft shadow, no hard border) instead of the pill with a 2 dp border. */
  soft?: boolean;
}

/**
 * The button of the field screens: a pill as in the attendance app, at least
 * 56 dp tall, a 2 dp border (in the sun a shadow does not show), a focus
 * ring, a quiet variant that reads as a link, and a guard against the double tap — a second
 * press within `PRESS_SETTLE_MS` does nothing, so gloves cannot send twice.
 */
export function BigActionButton(
  props: BigActionButtonProps,
): React.JSX.Element {
  const { label, sublabel, icon, variant, size, busy, disabled, onPress } =
    props;
  const [focused, setFocused] = useState(false);
  const lastPress = useRef<number | null>(null);
  const refuses = Boolean(busy || disabled);
  const tone = disabled ? TextTone.DISABLED : VARIANT_TONE[variant];

  const handlePress = () => {
    if (refuses) return;
    const now = Date.now();
    // A clock that jumped backwards must not freeze the button.
    const elapsed = lastPress.current === null ? null : now - lastPress.current;
    if (elapsed !== null && elapsed >= 0 && elapsed < PRESS_SETTLE_MS) {
      return;
    }
    lastPress.current = now;
    onPress();
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={sublabel ? `${label}. ${sublabel}` : label}
      accessibilityHint={props.accessibilityHint}
      accessibilityState={{ disabled: refuses, busy: Boolean(busy) }}
      disabled={refuses}
      onPress={handlePress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.base,
        VARIANT_STYLE[variant],
        SIZE_STYLE[size],
        props.soft && styles.soft,
        props.soft && variant === ButtonVariant.FILLED && styles.softFilled,
        focused && styles.focused,
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={TONE_COLOR[tone]} style={styles.adornment} />
      ) : icon ? (
        <Feather
          name={icon}
          size={ICON_SIZE}
          color={TONE_COLOR[tone]}
          style={styles.adornment}
        />
      ) : null}
      <View style={styles.texts}>
        <JText
          role={LABEL_ROLE[size]}
          tone={tone}
          underline={variant === ButtonVariant.QUIET}
          centered
          fitLines={props.singleLine ? 1 : undefined}
        >
          {label}
        </JText>
        {sublabel ? (
          <JText
            role={TextRole.BODY}
            centered
            tone={variant === ButtonVariant.FILLED ? tone : TextTone.SOFT}
          >
            {sublabel}
          </JText>
        ) : null}
      </View>
    </Pressable>
  );
}
