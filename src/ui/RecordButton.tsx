import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';
import { JText } from './JText';
import { JORNADA_COLORS, JORNADA_SPACE, TextRole, TextTone } from './tokens';

/** UX §3.1: AUDIO is 144 to 208 dp; this one leaves room for its two centred lines at 130 %. */
const SIZE = 184;
/** The widest the lines may be: what a circle of `SIZE` leaves at their height. */
const TEXT_WIDTH = Math.round(SIZE * 0.72);
/** A line of the round button, at most this many characters; longer words never come (see the tests). */
export const ROUND_LINE_CHARS = 14;
const RING = 4;
const HALO = 8;
const ICON_SIZE = 28;
const PRESSED_OPACITY = 0.85;

const styles = StyleSheet.create({
  halo: {
    alignSelf: 'center',
    padding: HALO,
    borderRadius: SIZE / 2 + HALO,
  },
  haloOn: { backgroundColor: JORNADA_COLORS.grabandoAnillo },
  button: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    borderWidth: RING,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: JORNADA_SPACE.md,
  },
  idle: {
    backgroundColor: JORNADA_COLORS.marca,
    borderColor: JORNADA_COLORS.acento,
  },
  quiet: {
    backgroundColor: JORNADA_COLORS.fondo,
    borderColor: JORNADA_COLORS.marca,
  },
  recording: {
    backgroundColor: JORNADA_COLORS.grabando,
    borderColor: JORNADA_COLORS.sobreMarca,
  },
  texts: { alignItems: 'center', width: TEXT_WIDTH },
  // Grey fill, grey ring and dark-grey words: readable on white, and plainly not the one to press.
  disabled: {
    backgroundColor: JORNADA_COLORS.desactivadoFondo,
    borderColor: JORNADA_COLORS.desactivadoBorde,
  },
  pressed: { opacity: PRESSED_OPACITY },
});

/**
 * The big round button: navy with a lime ring and a microphone while idle —
 * white with a navy ring when another action is the one to take (`quiet`), so
 * only one thing on screen is filled — and red with a white ring and a halo
 * while recording. It only draws: what a tap means (and when one is too soon)
 * is the screen's to decide.
 */
export function RecordButton(props: {
  recording: boolean;
  /** The verb while idle; the clock while recording. */
  label: string;
  /** What a tap does now. */
  sublabel: string;
  onPress: () => void;
  disabled?: boolean;
  /** Not the action to take now: outlined instead of filled. */
  quiet?: boolean;
}): React.JSX.Element {
  const { recording, label, sublabel, disabled } = props;
  const quiet = !recording && props.quiet === true;
  const tone = disabled
    ? TextTone.DISABLED
    : quiet
    ? TextTone.DEFAULT
    : recording
    ? TextTone.ON_BRAND
    : TextTone.ON_ACTION;
  return (
    <View style={[styles.halo, recording && styles.haloOn]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}. ${sublabel}`}
        accessibilityState={{ disabled: Boolean(disabled) }}
        disabled={disabled}
        onPress={props.onPress}
        style={({ pressed }) => [
          styles.button,
          recording ? styles.recording : quiet ? styles.quiet : styles.idle,
          disabled && styles.disabled,
          pressed && styles.pressed,
        ]}
      >
        {recording ? null : (
          <Feather
            name="mic"
            size={ICON_SIZE}
            color={
              disabled
                ? JORNADA_COLORS.desactivadoTinta
                : quiet
                ? JORNADA_COLORS.marca
                : JORNADA_COLORS.sobreMarca
            }
          />
        )}
        <View style={styles.texts}>
          <JText
            role={recording ? TextRole.TITLE_XL : TextRole.TITLE}
            tone={tone}
            centered
            numberOfLines={1}
          >
            {label}
          </JText>
          <JText role={TextRole.BODY} tone={tone} centered>
            {sublabel}
          </JText>
        </View>
      </Pressable>
    </View>
  );
}
