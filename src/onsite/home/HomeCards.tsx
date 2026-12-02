/**
 * The cards under a home's main action, each telling its state in one line
 * and opening its screen: «Qué contar» on a home that records a report there,
 * then «Jornada», «Avisos» and «Mi registro» on every home. Every line comes
 * from something real (`casa.ts`); none carries a number without a source.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { CardVariant } from '../../ui/Card';
import { StatusCard } from '../../ui/StatusCard';
import { JORNADA_SPACE } from '../../ui/tokens';
import type { OutboxSnapshot } from '../outbox/outbox-controller';
import { avisosLine, jornadaLine } from './casa';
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
  snapshot: OutboxSnapshot;
  disabled: boolean;
  /** «Qué contar», on a home whose report is recorded right there: its line and where it leads. */
  guide?: { line: string; onPress: () => void };
  onOpenAttendance: () => void;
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
      <StatusCard
        variant={CardVariant.PLAIN}
        title={CASA_TEXTS.jornadaTitle}
        line={jornadaLine(props.attendance)}
        disabled={disabled}
        onPress={props.onOpenAttendance}
      />
      <View style={styles.gap} />
      <StatusCard
        variant={CardVariant.PLAIN}
        title={CASA_TEXTS.avisosTitle}
        line={avisosLine(props.snapshot)}
        disabled={disabled}
        onPress={props.onOpenAvisos}
      />
      <View style={styles.gap} />
      <StatusCard
        variant={CardVariant.NAVY}
        title={CASA_TEXTS.recordTitle}
        line={CASA_TEXTS.recordLine}
        disabled={disabled}
        onPress={props.onOpenRecord}
      />
    </View>
  );
}
