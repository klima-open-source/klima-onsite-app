import React from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import type { ImageSourcePropType } from 'react-native';
import { JText } from './JText';
import {
  JORNADA_COLORS,
  JORNADA_RADIUS,
  JORNADA_SHADOW,
  JORNADA_SPACE,
  TextRole,
  TextTone,
} from './tokens';

export enum RegistryTone {
  /** The entry: lime when done, as the attendance's Check-In. */
  ENTRY = 'entry',
  /** The exit: indigo-light when done, as the attendance's Check-Out. */
  EXIT = 'exit',
}

const MIN_HEIGHT = 120;
const ICON = 32;
const DISABLED_OPACITY = 0.4;
const PRESSED_OPACITY = 0.85;

const DONE_STYLE = StyleSheet.create({
  [RegistryTone.ENTRY]: {
    backgroundColor: JORNADA_COLORS.exitoFondo,
    borderColor: JORNADA_COLORS.acentoBorde,
  },
  [RegistryTone.EXIT]: {
    backgroundColor: JORNADA_COLORS.marcaSuave,
    borderColor: JORNADA_COLORS.marcaSuaveBorde,
  },
});

const styles = StyleSheet.create({
  card: {
    flex: 1,
    minHeight: MIN_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: JORNADA_COLORS.fondo,
    borderRadius: JORNADA_RADIUS.tarjeta,
    borderWidth: 1,
    borderColor: JORNADA_COLORS.divisorSuave,
    paddingVertical: JORNADA_SPACE.lg,
    paddingHorizontal: JORNADA_SPACE.sm,
    ...JORNADA_SHADOW.tarjeta,
  },
  icon: { width: ICON, height: ICON, resizeMode: 'contain' },
  chip: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
    marginTop: JORNADA_SPACE.sm,
    paddingHorizontal: JORNADA_SPACE.md,
    borderRadius: JORNADA_RADIUS.chip,
    ...JORNADA_SHADOW.chip,
  },
  chipDone: { backgroundColor: JORNADA_COLORS.fondo },
  chipPending: { backgroundColor: JORNADA_COLORS.marca },
  /** Pending on a card that opens nothing: a quiet chip, not a navy one that invites a tap. */
  chipWaiting: { backgroundColor: JORNADA_COLORS.fondoSuave },
  disabled: { opacity: DISABLED_OPACITY },
  pressed: { opacity: PRESSED_OPACITY },
});

/**
 * One of the attendance's two registry cards — «Entrada» with the sun,
 * «Salida» with the moon: 23 dp round with a soft shadow; once marked it takes
 * its colour (lime for the entry, indigo-light for the exit) and a white chip
 * with the time. With `onPress` it is a button — pending, a navy chip says what
 * pressing does; without it, it only shows the state (a quiet chip). One
 * element for a screen reader («Entrada. 7:02 a. m.»).
 */
export function RegistryCard(props: {
  tone: RegistryTone;
  title: string;
  icon: ImageSourcePropType;
  /** The time marked, or null while pending. */
  doneAt: string | null;
  /** What the pending chip says: «Marcar» on a button, «Pendiente» on a card that opens nothing. */
  pendingLabel: string;
  onPress?: () => void;
  disabled?: boolean;
}): React.JSX.Element {
  const { tone, title, doneAt, disabled, onPress } = props;
  const done = doneAt !== null;
  const chip = done ? doneAt : props.pendingLabel;
  const body = (
    <>
      <Image
        source={props.icon}
        style={styles.icon}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
      <JText role={TextRole.LABEL} tone={TextTone.DEFAULT} centered>
        {title}
      </JText>
      <View
        style={[
          styles.chip,
          done
            ? styles.chipDone
            : onPress
            ? styles.chipPending
            : styles.chipWaiting,
        ]}
      >
        <JText
          role={TextRole.LABEL}
          tone={done || !onPress ? TextTone.DEFAULT : TextTone.ON_BRAND}
          centered
          fitLines={1}
        >
          {chip}
        </JText>
      </View>
    </>
  );
  if (!onPress) {
    return (
      <View
        accessible
        accessibilityLabel={`${title}. ${chip}`}
        style={[styles.card, done && DONE_STYLE[tone]]}
      >
        {body}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${chip}`}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        done && DONE_STYLE[tone],
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      {body}
    </Pressable>
  );
}
