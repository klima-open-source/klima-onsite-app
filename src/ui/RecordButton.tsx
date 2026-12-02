import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';
import { JText } from './JText';
import { JORNADA_COLORS, JORNADA_SPACE, TextRole, TextTone } from './tokens';

/** UX §3.1: AUDIO is at least 144 dp; this one leaves room for its text at 140 %. */
const SIZE = 168;
const RING = 4;
const HALO = 8;
const ICON_SIZE = 32;
const DISABLED_OPACITY = 0.4;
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
  recording: {
    backgroundColor: JORNADA_COLORS.grabando,
    borderColor: JORNADA_COLORS.sobreMarca,
  },
  texts: { alignItems: 'center' },
  disabled: { opacity: DISABLED_OPACITY },
  pressed: { opacity: PRESSED_OPACITY },
});

/**
 * The big round button: navy with a lime ring and a microphone while idle;
 * red with a white ring and a halo while recording. It only draws: what a tap
 * means (and when one is too soon) is the screen's to decide.
 */
export function RecordButton(props: {
  recording: boolean;
  /** The verb while idle; the clock while recording. */
  label: string;
  /** What a tap does now. */
  sublabel: string;
  onPress: () => void;
  disabled?: boolean;
}): React.JSX.Element {
  const { recording, label, sublabel, disabled } = props;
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
          recording ? styles.recording : styles.idle,
          disabled && styles.disabled,
          pressed && styles.pressed,
        ]}
      >
        {recording ? null : (
          <Feather
            name="mic"
            size={ICON_SIZE}
            color={JORNADA_COLORS.sobreMarca}
          />
        )}
        <View style={styles.texts}>
          <JText
            role={recording ? TextRole.TITLE_XL : TextRole.TITLE}
            tone={TextTone.ON_BRAND}
          >
            {label}
          </JText>
          <JText role={TextRole.BODY} tone={TextTone.ON_BRAND}>
            {sublabel}
          </JText>
        </View>
      </Pressable>
    </View>
  );
}
