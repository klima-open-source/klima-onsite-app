import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors, Spacing, Radii } from '../constants/theme';

export type DayStatus = 'completed' | 'incomplete' | 'missing' | 'upcoming';

export interface WeekDay {
  dayName: string;   // 'Lun', 'Mar', etc.
  dateNum: string;   // '4', '5', etc.
  status: DayStatus;
  isToday: boolean;
}

export function getDayStyle(status: DayStatus, isToday: boolean): { bg: string; text: string } {
  if (isToday) return { bg: Colors.brandNavy, text: Colors.brandNavyText };
  switch (status) {
    case 'completed': return { bg: Colors.brandGreenLight, text: Colors.brandGreen };
    case 'missing':   return { bg: Colors.redAlertLight, text: Colors.redAlert };
    case 'incomplete':return { bg: Colors.warningLight, text: Colors.warning };
    default:          return { bg: 'transparent',       text: Colors.textMuted };
  }
}

interface Props {
  days: WeekDay[];
}

export default function WeekStrip({ days }: Props) {
  return (
    <View style={styles.row}>
      {days.map((d, i) => {
        const { bg, text } = getDayStyle(d.status, d.isToday);
        return (
          <View key={i} style={styles.col}>
            <Text style={[styles.dayName, { color: d.isToday ? Colors.brandNavy : Colors.textMuted }]}>
              {d.dayName.toUpperCase()}
            </Text>
            <View style={[styles.circle, { backgroundColor: bg }]}>
              <Text style={[styles.dateNum, { color: text }]}>{d.dateNum}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.ph,
    paddingVertical: Spacing.md,
  },
  col: {
    alignItems: 'center',
    gap: 6,
  },
  dayName: {
    fontSize: 12,
    fontWeight: '600',
  },
  circle: {
    width: 38,
    height: 38,
    borderRadius: Radii.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateNum: {
    fontSize: 13,
    fontWeight: '600',
  },
});
