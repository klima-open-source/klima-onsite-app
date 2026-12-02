/**
 * The week under the place pill, as the attendance's strip: Monday to Sunday
 * with today marked, from the same marks «Jornada» reads. Like its hours, the
 * week is only drawn with the name of whose it is (the attendance's current
 * profile may not be the signed-in person); with no marks to read, nothing.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { JORNADA_SPACE } from '../../ui/tokens';
import { WeekStrip } from '../../ui/WeekStrip';
import type { Jornada } from '../../day/month-overtime';
import type { AttendanceSummary } from '../home/casa';
import { weekStripDays } from './jornada-lines';

const styles = StyleSheet.create({
  strip: { marginBottom: JORNADA_SPACE.lg },
});

export function HomeWeek(props: {
  attendance: AttendanceSummary | null;
  jornada: Jornada | null;
}): React.JSX.Element | null {
  const { attendance, jornada } = props;
  if (!attendance?.ownerName || !jornada) return null;
  return (
    <View style={styles.strip}>
      <WeekStrip
        days={weekStripDays(jornada.week, jornada.today.date, false)}
      />
    </View>
  );
}
