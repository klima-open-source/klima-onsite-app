/**
 * The cards under a home's main action, each telling its state in one line
 * and opening its screen: «Qué contar» on a home that records a report there,
 * then «Jornada», «Avisos» and «Mi registro» on every home. Every line comes
 * from something real (`casa.ts`, this phone's marks, «Lo que pediste»);
 * none carries a number without a source — «Mi registro» shows the month's
 * estimated overtime, named, only once a day of the month has an entry and an
 * exit and the phone has a single attendance profile, and «Avisos» counts
 * only the requests resolved since the person last looked.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { CardVariant } from '../../ui/Card';
import { StatusCard } from '../../ui/StatusCard';
import { JORNADA_SPACE } from '../../ui/tokens';
import type { MyBlocker } from '~/features/reports/types';
import type { Jornada } from '../../day/month-overtime';
import { JornadaCard } from '../day/JornadaCard';
import { recordLine } from '../day/jornada-lines';
import { avisosCardLine } from '../notices/requests';
import { REQUESTS_TEXTS } from '../notices/texts';
import type { OutboxSnapshot } from '../outbox/outbox-controller';
import type { AttendanceSummary } from './casa';
import { CASA_TEXTS } from './texts';

/** The coordinator's ruling: at least this much between the last action and the first card, against a gloved mis-tap. */
export const CARDS_GAP_DP = JORNADA_SPACE.xl;
/** Where the cards begin: what the tests measure. */
export const CASA_CARDS_TEST_ID = 'casa-cards';

const styles = StyleSheet.create({
  cards: { marginTop: CARDS_GAP_DP },
  gap: { height: JORNADA_SPACE.md },
});

export function HomeCards(props: {
  attendance: AttendanceSummary | null;
  /** The hours of this phone's marks; null while unread or with nobody's to read. */
  jornada: Jornada | null;
  snapshot: OutboxSnapshot;
  /** The requests resolved since the person last opened «Avisos», newest first. */
  resolved: readonly MyBlocker[];
  disabled: boolean;
  /** «Qué contar», on a home whose report is recorded right there: its line and where it leads. */
  guide?: { line: string; onPress: () => void };
  onOpenJornada: () => void;
  onOpenAvisos: () => void;
  onOpenRecord: () => void;
}): React.JSX.Element {
  const { guide, disabled } = props;
  return (
    <View style={styles.cards} testID={CASA_CARDS_TEST_ID}>
      {guide ? (
        <>
          <StatusCard
            variant={CardVariant.PLAIN}
            title={CASA_TEXTS.guideTitle}
            line={guide.line}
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
      <View style={styles.gap} />
      <StatusCard
        variant={CardVariant.PLAIN}
        title={CASA_TEXTS.avisosTitle}
        line={avisosCardLine(props.snapshot, props.resolved)}
        badge={
          props.resolved.length > 0
            ? {
                count: props.resolved.length,
                label: REQUESTS_TEXTS.newCount(props.resolved.length),
              }
            : undefined
        }
        disabled={disabled}
        onPress={props.onOpenAvisos}
      />
      <View style={styles.gap} />
      <StatusCard
        variant={CardVariant.NAVY}
        title={CASA_TEXTS.recordTitle}
        line={
          (props.jornada && recordLine(props.jornada, props.attendance)) ??
          CASA_TEXTS.recordLine
        }
        disabled={disabled}
        onPress={props.onOpenRecord}
      />
    </View>
  );
}
