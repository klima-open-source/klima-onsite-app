import React from 'react';
import { StyleSheet, View } from 'react-native';
import { JText } from './JText';
import { JORNADA_COLORS, JORNADA_SPACE, TextRole, TextTone } from './tokens';

export enum WeekDayState {
  /** An entry and the exit that closes the day. */
  COMPLETE = 'complete',
  /** Some mark, but not a complete day. */
  PARTIAL = 'partial',
  NONE = 'none',
}

export interface WeekStripDay {
  /** Stable: the date. */
  key: string;
  /** «L», «M»… */
  initial: string;
  /** «15». */
  number: string;
  state: WeekDayState;
  today: boolean;
  /** What a screen reader says: «lunes, día completo». */
  label: string;
  /** A glyph under the number («✓»), for a screen that draws what the colour says too. */
  glyph?: string;
}

const CIRCLE = 40;
const GLYPH_LINE = 24;

const CIRCLE_COLORS: Record<
  WeekDayState,
  { background: string; text: TextTone }
> = {
  [WeekDayState.COMPLETE]: {
    background: JORNADA_COLORS.exitoFondo,
    text: TextTone.SUCCESS,
  },
  [WeekDayState.PARTIAL]: {
    background: JORNADA_COLORS.aviso,
    text: TextTone.WARNING,
  },
  [WeekDayState.NONE]: { background: 'transparent', text: TextTone.SOFT },
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  col: { flex: 1, alignItems: 'center' },
  circle: {
    width: CIRCLE,
    height: CIRCLE,
    borderRadius: CIRCLE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: JORNADA_SPACE.xs,
  },
  today: { backgroundColor: JORNADA_COLORS.marca },
  glyph: { minHeight: GLYPH_LINE, alignItems: 'center' },
});

/**
 * The week as the attendance's strip draws it: the day's initial over a round
 * date — navy for today, lime for a complete day, amber for a partial one —
 * from plain data (the screen that has the marks gives the days). Each day is
 * one element that says its state in words; colour never carries it alone.
 */
export function WeekStrip(props: {
  days: readonly WeekStripDay[];
}): React.JSX.Element {
  return (
    <View style={styles.row}>
      {props.days.map(day => {
        const colors = CIRCLE_COLORS[day.state];
        return (
          <View
            key={day.key}
            style={styles.col}
            accessible
            accessibilityLabel={day.label}
          >
            <JText
              role={TextRole.LABEL}
              tone={day.today ? TextTone.DEFAULT : TextTone.SOFT}
            >
              {day.initial}
            </JText>
            <View
              style={[
                styles.circle,
                { backgroundColor: colors.background },
                day.today && styles.today,
              ]}
            >
              <JText
                role={TextRole.LABEL}
                tone={day.today ? TextTone.ON_BRAND : colors.text}
              >
                {day.number}
              </JText>
            </View>
            {day.glyph !== undefined ? (
              <View style={styles.glyph}>
                <JText role={TextRole.BODY} tone={TextTone.DEFAULT}>
                  {day.glyph}
                </JText>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
