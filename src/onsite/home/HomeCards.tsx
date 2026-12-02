/**
 * The soft cards under a home's main action, each telling its state and
 * opening its screen: «Qué contar» on a home that records a report there as a
 * compact row, then «Jornada» — the attendance's pair of registry cards — and,
 * only when it has real numbers, «Mi registro» as one compact card. «Avisos»
 * and «Mi registro» themselves are reached through the floating bar
 * (`HomeBar`). Every line comes from something real (`casa.ts`, this phone's
 * marks, the server's count of reports on time); none carries a number without
 * a source — «Mi registro» shows the person's reports on time this month once
 * something was expected of her, then the month's estimated overtime, named,
 * only once a day of the month has an entry and an exit and the phone has a
 * single attendance profile.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { CardVariant } from '../../ui/Card';
import { StatusCard } from '../../ui/StatusCard';
import { JORNADA_SPACE } from '../../ui/tokens';
import type { MonthOnTime } from '~/features/ranking/types';
import type { Jornada } from '../../day/month-overtime';
import { JornadaCard } from '../day/JornadaCard';
import { recordLine } from '../day/jornada-lines';
import { onTimeLine } from '../on-time/on-time';
import type { AttendanceSummary } from './casa';
import { CASA_TEXTS } from './texts';

/** The coordinator's ruling: at least this much between the last action and the first card, against a gloved mis-tap. */
export const CARDS_GAP_DP = JORNADA_SPACE.xl;
/** Where the cards begin: what the tests measure. */
export const CASA_CARDS_TEST_ID = 'casa-cards';
/** Between the numbers of «Mi registro»'s card: one per line. */
const RECORD_LINE_BREAK = '\n';

const styles = StyleSheet.create({
  cards: { marginTop: CARDS_GAP_DP },
  gap: { height: JORNADA_SPACE.md },
});

export function HomeCards(props: {
  attendance: AttendanceSummary | null;
  /** The hours of this phone's marks; null while unread or with nobody's to read. */
  jornada: Jornada | null;
  /** The person's own count of reports on time this month, from the server or its copy; null without one. */
  onTime: MonthOnTime | null;
  disabled: boolean;
  /** «Qué contar», on a home whose report is recorded right there: its line and where it leads. */
  guide?: { line: string; onPress: () => void };
  onOpenJornada: () => void;
  onOpenRecord: () => void;
}): React.JSX.Element {
  const { guide, disabled } = props;
  // Each number on its own line, only the ones that exist: the count, then the hours.
  const record = [
    onTimeLine(props.onTime),
    props.jornada && recordLine(props.jornada, props.attendance),
  ].filter((line): line is string => Boolean(line));
  return (
    <View style={styles.cards} testID={CASA_CARDS_TEST_ID}>
      {guide ? (
        <>
          <StatusCard
            variant={CardVariant.PLAIN}
            title={CASA_TEXTS.guideTitle}
            line={guide.line}
            icon="list"
            disabled={disabled}
            onPress={guide.onPress}
          />
          <View style={styles.gap} />
        </>
      ) : null}
      <JornadaCard
        attendance={props.attendance}
        jornada={props.jornada}
        disabled={disabled}
        onPress={props.onOpenJornada}
      />
      {record.length > 0 ? (
        <>
          <View style={styles.gap} />
          <StatusCard
            variant={CardVariant.SKY}
            title={CASA_TEXTS.recordTitle}
            line={record.join(RECORD_LINE_BREAK)}
            icon="bar-chart-2"
            disabled={disabled}
            onPress={props.onOpenRecord}
          />
        </>
      ) : null}
    </View>
  );
}
