/**
 * «Cómo va la obra» on a home: one small card, after the others and before «Foto del día», with at most three plain
 * lines («Hincado: va adelante») and the date of the data. A tap opens the screen. It is only words about the obra: it
 * never blocks, delays or asks anything of the report.
 */
import React from 'react';
import { CardVariant } from '../../ui/Card';
import { StatusCard } from '../../ui/StatusCard';
import { ScheduleCardState } from './schedule';
import type { ScheduleHomeView } from './schedule-view';
import { SCHEDULE_TEXTS } from './texts';

/** Between the lines of the card: one per line. */
const LINE_BREAK = '\n';

/** The card's line for its state. */
export function scheduleCardLine(card: ScheduleHomeView['card']): string {
  switch (card.state) {
    case ScheduleCardState.SHOWN:
      return [...card.lines, card.dateLine]
        .filter((line): line is string => line !== null)
        .join(LINE_BREAK);
    case ScheduleCardState.EMPTY:
      return SCHEDULE_TEXTS.empty;
    case ScheduleCardState.LOADING:
    case ScheduleCardState.HIDDEN:
      return SCHEDULE_TEXTS.loading;
  }
}

export function ScheduleCard(props: {
  view: ScheduleHomeView;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <StatusCard
      variant={CardVariant.PLAIN}
      title={SCHEDULE_TEXTS.title}
      line={scheduleCardLine(props.view.card)}
      icon="bar-chart-2"
      disabled={props.disabled}
      onPress={props.view.onPress}
    />
  );
}
