import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import type { ImageSourcePropType } from 'react-native';
import { JText } from './JText';
import {
  ICON_STROKE,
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
    borderColor: JORNADA_COLORS.bordeTarjeta,
    paddingVertical: JORNADA_SPACE.lg,
    paddingHorizontal: JORNADA_SPACE.sm,
    ...JORNADA_SHADOW.tarjeta,
  },
  icon: {
    width: ICON,
    height: ICON,
    resizeMode: 'contain',
    tintColor: ICON_STROKE,
  },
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
  chipWaiting: { backgroundColor: JORNADA_COLORS.fondoSuave },
  inside: { minHeight: 0, shadowOpacity: 0, elevation: 0, borderWidth: 0 },
});

/**
 * One of the attendance's two registry cards — «Entrada» with the sun,
 * «Salida» with the moon: 23 dp round with a soft shadow; once marked it takes
 * its colour (lime for the entry, indigo-light for the exit) and a white chip
 * with the time; pending, a quiet chip. It only shows the state — whatever
 * opens is the screen or the card around it. `inside`: drawn within another
 * card, so without a shadow of its own. One element for a screen reader
 * («Entrada. 7:02 a. m.»).
 */
export function RegistryCard(props: {
  tone: RegistryTone;
  title: string;
  icon: ImageSourcePropType;
  /** The time marked, or null while pending. */
  doneAt: string | null;
  /** What the pending chip says: «Pendiente». */
  pendingLabel: string;
  inside?: boolean;
}): React.JSX.Element {
  const { tone, title, doneAt } = props;
  const done = doneAt !== null;
  const chip = done ? doneAt : props.pendingLabel;
  return (
    <View
      accessible
      accessibilityLabel={`${title}. ${chip}`}
      style={[
        styles.card,
        done && DONE_STYLE[tone],
        props.inside && styles.inside,
      ]}
    >
      <Image
        source={props.icon}
        style={styles.icon}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
      <JText role={TextRole.LABEL} tone={TextTone.DEFAULT} centered>
        {title}
      </JText>
      <View style={[styles.chip, done ? styles.chipDone : styles.chipWaiting]}>
        <JText
          role={TextRole.LABEL}
          tone={TextTone.DEFAULT}
          centered
          fitLines={1}
        >
          {chip}
        </JText>
      </View>
    </View>
  );
}
