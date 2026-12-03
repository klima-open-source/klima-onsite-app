/**
 * The cards under a home's main action, each telling its state in one line
 * and opening its screen: «Qué contar» on a home that records a report there,
 * then «Jornada», «Avisos» and «Mi registro» on every home. Every line comes
 * from something real (`casa.ts`, this phone's marks, «Lo que pediste», the
 * server's count of reports on time); none carries a number without a source
 * — «Mi registro» shows the person's reports on time this month once
 * something was expected of her, then the month's estimated overtime, named,
 * only once a day of the month has an entry and an exit and the phone has a
 * single attendance profile; «Avisos» counts only the requests resolved since
 * the person last looked. «Foto del día» is one small card after all of them,
 * where the person is asked for it. The storekeeper's «Inventario» goes before it.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { CardVariant } from '../../ui/Card';
import { StatusCard } from '../../ui/StatusCard';
import { JORNADA_SPACE } from '../../ui/tokens';
import type { MonthOnTime } from '~/features/ranking/types';
import type { MyBlocker } from '~/features/reports/types';
import type { Jornada } from '../../day/month-overtime';
import { JornadaCard } from '../day/JornadaCard';
import { recordLine } from '../day/jornada-lines';
import { avisosCardLine } from '../notices/requests';
import { REQUESTS_TEXTS } from '../notices/texts';
import { onTimeLine } from '../on-time/on-time';
import { InventoryCard } from '../inventory/InventoryCard';
import type { InventoryView } from '../inventory/InventoryCard';
import { PhotoDayCard } from '../photo-day/PhotoDayCard';
import type { PhotoDayView } from '../photo-day/PhotoDayCard';
import { PhotoCardState } from '../photo-day/photo-day';
import type { OutboxSnapshot } from '../outbox/outbox-controller';
import type { AttendanceSummary } from './casa';
import { LOOK_ICONS } from '../look/icons';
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
  snapshot: OutboxSnapshot;
  /** The requests resolved since the person last opened «Avisos», newest first. */
  resolved: readonly MyBlocker[];
  disabled: boolean;
  /** «Qué contar», on a home whose report is recorded right there: its line and where it leads. */
  guide?: { line: string; onPress: () => void };
  /** «Inventario»: one card after the others and before «Foto del día», only on the storekeeper's home. */
  inventory?: InventoryView | null;
  /** «Foto del día»: one small card after the others, only where the person is asked for it. */
  photoDay?: PhotoDayView | null;
  onOpenJornada: () => void;
  onOpenAvisos: () => void;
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
      <View style={styles.gap} />
      <StatusCard
        variant={CardVariant.PLAIN}
        title={CASA_TEXTS.avisosTitle}
        image={LOOK_ICONS.bell}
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
        // The one card with its own colour (the lime of a done day): «Mi registro» is what the person has earned, not another row.
        variant={CardVariant.LIME}
        title={CASA_TEXTS.recordTitle}
        image={LOOK_ICONS.person}
        line={
          record.length > 0
            ? record.join(RECORD_LINE_BREAK)
            : CASA_TEXTS.recordLine
        }
        disabled={disabled}
        onPress={props.onOpenRecord}
      />
      {props.inventory ? (
        <>
          <View style={styles.gap} />
          <InventoryCard
            card={props.inventory.card}
            disabled={disabled}
            onPress={props.inventory.onPress}
          />
        </>
      ) : null}
      {props.photoDay && props.photoDay.card.state !== PhotoCardState.HIDDEN ? (
        <>
          <View style={styles.gap} />
          <PhotoDayCard
            card={props.photoDay.card}
            disabled={disabled}
            onPress={props.photoDay.onPress}
          />
        </>
      ) : null}
    </View>
  );
}
