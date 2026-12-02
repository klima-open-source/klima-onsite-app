import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { JText } from './JText';
import {
  JORNADA_BORDER,
  JORNADA_COLORS,
  JORNADA_RADIUS,
  JORNADA_SHADOW,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
} from './tokens';

export enum BandTone {
  NEUTRAL = 'neutral',
  WARNING = 'warning',
}

export interface BandAction {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}

const BAND_BACKGROUND: Record<BandTone, string> = {
  [BandTone.NEUTRAL]: JORNADA_COLORS.fondoSuave,
  [BandTone.WARNING]: JORNADA_COLORS.aviso,
};

const ACTION_HEIGHT = 56;

const styles = StyleSheet.create({
  band: {
    marginHorizontal: SCREEN_GUTTER,
    marginTop: JORNADA_SPACE.sm,
    paddingHorizontal: JORNADA_SPACE.lg,
    paddingVertical: JORNADA_SPACE.md,
    borderRadius: JORNADA_RADIUS.tarjeta,
    ...JORNADA_SHADOW.tarjeta,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: JORNADA_SPACE.sm,
  },
  action: {
    minHeight: ACTION_HEIGHT,
    justifyContent: 'center',
    paddingHorizontal: JORNADA_SPACE.lg,
    marginRight: JORNADA_SPACE.sm,
    borderWidth: JORNADA_BORDER.control,
    borderColor: JORNADA_COLORS.marca,
    borderRadius: JORNADA_RADIUS.control,
    backgroundColor: JORNADA_COLORS.fondo,
  },
  disabled: { opacity: 0.4 },
});

/**
 * One line of state above the screen, with its actions, as a soft card (23 dp,
 * a soft shadow, no hard edge): a text and, never only by colour, buttons that
 * say what they do. Announced politely.
 */
export function StatusBand(props: {
  text: string;
  tone: BandTone;
  actions: readonly BandAction[];
}): React.JSX.Element {
  return (
    <View
      style={[styles.band, { backgroundColor: BAND_BACKGROUND[props.tone] }]}
    >
      <JText role={TextRole.BODY} accessibilityLiveRegion="polite">
        {props.text}
      </JText>
      {props.actions.length > 0 ? (
        <View style={styles.actions}>
          {props.actions.map(action => (
            <Pressable
              key={action.label}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              accessibilityState={{ disabled: Boolean(action.disabled) }}
              disabled={action.disabled}
              onPress={action.onPress}
              style={[styles.action, action.disabled && styles.disabled]}
            >
              <JText role={TextRole.LABEL}>{action.label}</JText>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}
