/**
 * «Cómo va la obra» on a home: one small card, after the others and before «Foto del día», with at most three plain
 * lines («Hincado: va adelante») and the date of the data. A tap opens the screen. It is only words about the obra: it
 * never blocks, delays or asks anything of the report.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { StatusCard } from '../../ui/StatusCard';
import { JORNADA_SPACE, TextRole, TextTone } from '../../ui/tokens';
import { ScheduleCardState } from './schedule';
import type { ScheduleHomeView } from './schedule-view';
import { SCHEDULE_TEXTS } from './texts';

/** What the tests find the card's rows by. */
export const SCHEDULE_CARD_ROW_TEST_ID = 'schedule-card-row';

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'baseline' },
  // The name gives way (an ellipsis); the value at its right never does.
  label: { flexShrink: 1 },
  value: { flexShrink: 0, marginLeft: JORNADA_SPACE.sm },
});

/** The plain words of the card, for a screen reader: every line whole, nothing cut. */
export function scheduleCardLine(card: ScheduleHomeView['card']): string {
  switch (card.state) {
    case ScheduleCardState.SHOWN:
      return [...card.lines, card.dateLine]
        .filter((line): line is string => line !== null)
        .join('. ');
    case ScheduleCardState.EMPTY:
      return SCHEDULE_TEXTS.empty;
    case ScheduleCardState.LOADING:
    case ScheduleCardState.HIDDEN:
      return SCHEDULE_TEXTS.loading;
  }
}

/**
 * Each item is ONE line: the name is cut with an ellipsis when it is long, the short value stays whole at the right.
 * At a larger font a line grows taller, never into a second line.
 */
function ScheduleRows(props: {
  card: ScheduleHomeView['card'];
}): React.JSX.Element {
  const { card } = props;
  if (card.state !== ScheduleCardState.SHOWN) {
    return (
      <JText role={TextRole.BODY} tone={TextTone.SOFT}>
        {scheduleCardLine(card)}
      </JText>
    );
  }
  return (
    <View>
      {card.rows.map(row => (
        <View
          key={row.text}
          testID={SCHEDULE_CARD_ROW_TEST_ID}
          style={styles.row}
        >
          <View style={styles.label}>
            <JText role={TextRole.BODY} tone={TextTone.SOFT} numberOfLines={1}>
              {row.label}
            </JText>
          </View>
          {row.value === null ? null : (
            <View style={styles.value}>
              <JText
                role={TextRole.LABEL}
                tone={TextTone.DEFAULT}
                numberOfLines={1}
              >
                {row.value}
              </JText>
            </View>
          )}
        </View>
      ))}
      {card.dateLine ? (
        <View testID={SCHEDULE_CARD_ROW_TEST_ID} style={styles.row}>
          <JText role={TextRole.BODY} tone={TextTone.SOFT} numberOfLines={1}>
            {card.dateLine}
          </JText>
        </View>
      ) : null}
    </View>
  );
}

export function ScheduleCard(props: {
  view: ScheduleHomeView;
  disabled?: boolean;
}): React.JSX.Element {
  const { card } = props.view;
  return (
    <StatusCard
      variant={CardVariant.PLAIN}
      title={SCHEDULE_TEXTS.title}
      line={scheduleCardLine(card)}
      body={<ScheduleRows card={card} />}
      icon="bar-chart-2"
      disabled={props.disabled}
      onPress={props.view.onPress}
    />
  );
}
