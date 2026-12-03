/**
 * «Cómo va la obra», the screen the card opens: every milestone of the obra with a bar — done, and a mark where it was
 * expected to be — and its state in words. The overall progress is small, under the title; the date of the data is
 * always there, and when what is shown is the copy kept on the phone it says so. Nothing here asks anything of the
 * person.
 */
import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MilestoneStatus } from '~/features/schedule/types';
import { Card, CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { ScreenHeader } from '../../ui/ScreenHeader';
import {
  JORNADA_COLORS,
  JORNADA_RADIUS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { bogotaDay } from '../version';
import { scheduleScreenOf, ScheduleCardState } from './schedule';
import type { MilestoneRow, ScheduleScreenView } from './schedule';
import { SCHEDULE_TEXTS } from './texts';
import { useMySchedule } from './use-my-schedule';

const BAR_HEIGHT = 12;
const MARK_WIDTH = 4;
const PERCENT_FULL = 100;

/** What the tests find the bar of a milestone by. */
export const SCHEDULE_BAR_TEST_ID = 'schedule-bar';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.lg },
  gap: { height: JORNADA_SPACE.md },
  small: { marginTop: JORNADA_SPACE.xs },
  track: {
    height: BAR_HEIGHT,
    marginTop: JORNADA_SPACE.sm,
    borderRadius: JORNADA_RADIUS.control,
    backgroundColor: JORNADA_COLORS.marcaSuave,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: JORNADA_COLORS.marcaSuaveBorde,
    overflow: 'hidden',
  },
  done: {
    height: BAR_HEIGHT,
    backgroundColor: JORNADA_COLORS.marca,
  },
  mark: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: MARK_WIDTH,
    backgroundColor: JORNADA_COLORS.acentoBorde,
  },
  numbers: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: JORNADA_SPACE.xs,
  },
});

const STATUS_TONE: Record<MilestoneStatus, TextTone> = {
  [MilestoneStatus.AHEAD]: TextTone.SUCCESS,
  [MilestoneStatus.ON_TRACK]: TextTone.DEFAULT,
  [MilestoneStatus.BEHIND]: TextTone.WARNING,
  [MilestoneStatus.NO_PLAN]: TextTone.SOFT,
};

function MilestoneCard(props: { row: MilestoneRow }): React.JSX.Element {
  const { row } = props;
  const done = row.doneText ?? '';
  const expected = row.expectedText ?? '';
  return (
    <Card variant={CardVariant.PLAIN} title={row.name}>
      <JText role={TextRole.BODY_LG} tone={STATUS_TONE[row.status]}>
        {row.statusWord}
      </JText>
      <View
        testID={SCHEDULE_BAR_TEST_ID}
        accessible
        accessibilityLabel={SCHEDULE_TEXTS.barLabel(row.name, done, expected)}
        style={styles.track}
      >
        <View style={[styles.done, { width: `${row.done ?? 0}%` }]} />
        {row.expected === null ? null : (
          <View
            style={[
              styles.mark,
              { left: `${Math.min(row.expected, PERCENT_FULL - 1)}%` },
            ]}
          />
        )}
      </View>
      <View style={styles.numbers}>
        <JText role={TextRole.BODY} tone={TextTone.SOFT}>
          {done}
        </JText>
        <JText role={TextRole.BODY} tone={TextTone.SOFT}>
          {expected}
        </JText>
      </View>
    </Card>
  );
}

/** How the screen looks for a given schedule view: also what the dev gallery draws. */
export function ScheduleScreenBody(props: {
  view: ScheduleScreenView;
  onBack: () => void;
}): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const { view } = props;
  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={SCHEDULE_TEXTS.title}
        back={{ label: SCHEDULE_TEXTS.back, onPress: props.onBack }}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
        ]}
      >
        {view.state === ScheduleCardState.LOADING ? (
          <JText role={TextRole.BODY} tone={TextTone.SOFT}>
            {SCHEDULE_TEXTS.loading}
          </JText>
        ) : null}
        {view.emptyLine ? (
          <JText role={TextRole.BODY_LG}>{view.emptyLine}</JText>
        ) : null}
        {view.state === ScheduleCardState.SHOWN ? (
          <>
            {view.overall ? (
              <JText role={TextRole.BODY} tone={TextTone.SOFT}>
                {view.overall}
              </JText>
            ) : null}
            {view.dateLine ? (
              <View style={styles.small}>
                <JText role={TextRole.BODY} tone={TextTone.SOFT}>
                  {view.dateLine}
                </JText>
              </View>
            ) : null}
            {view.savedLine ? (
              <View style={styles.small}>
                <JText role={TextRole.BODY} tone={TextTone.SOFT}>
                  {view.savedLine}
                </JText>
              </View>
            ) : null}
            <View style={styles.gap} />
            {view.rows.map(row => (
              <View key={row.name}>
                <MilestoneCard row={row} />
                <View style={styles.gap} />
              </View>
            ))}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

/** «Cómo va la obra», wired to the person's schedule. */
export function ScheduleScreen(props: {
  onBack: () => void;
}): React.JSX.Element {
  const schedule = useMySchedule();
  return (
    <ScheduleScreenBody
      view={scheduleScreenOf({
        enabled: schedule.enabled,
        copy: schedule.copy,
        settled: schedule.settled,
        fresh: schedule.fresh,
        today: bogotaDay(),
      })}
      onBack={props.onBack}
    />
  );
}
