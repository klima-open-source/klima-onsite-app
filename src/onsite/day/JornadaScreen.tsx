/**
 * «Jornada» (identidad H9): whose day it is, today's marks, MARCAR, the hours
 * so far and the estimated extra with who approves it, the week from Monday
 * to Sunday, and the estimated overtime of the month — all from the marks of
 * this phone, which the screen says, with what the estimate leaves out. The
 * hours are the attendance's current profile's, which may not be the
 * signed-in person: they are always named, and never shown for nobody. Every
 * overtime figure is «estimado»; a figure without marks to come from is not
 * drawn.
 *
 * MARCAR opens attendance as the home's card did (origin MINE), and coming
 * back from it lands on the home.
 */
import React, { useEffect } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { Card, CARD_TEXT, CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { ScreenHeader } from '../../ui/ScreenHeader';
import {
  JORNADA_BORDER,
  JORNADA_COLORS,
  JORNADA_RADIUS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { formatDuration } from '../../day/month-overtime';
import type { Jornada, WorkDay } from '../../day/month-overtime';
import type { AttendanceSummary } from '../home/casa';
import { CASA_TEXTS } from '../home/texts';
import {
  dateTitle,
  jornadaTitle,
  markLabel,
  monthExtraTitle,
  todayLines,
  weekLegend,
} from './jornada-lines';
import { APP_TIME_ZONE } from '~/config/app';
import { timeOfDay } from '~/utils/date';
import { JORNADA_TEXTS } from './texts';
import { useJornada } from './use-jornada';

const DAY_CELL_MIN_HEIGHT = 56;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.lg },
  row: { flexDirection: 'row' },
  half: { flex: 1 },
  between: { width: JORNADA_SPACE.md },
  gap: { height: JORNADA_SPACE.md },
  section: { marginTop: JORNADA_SPACE.xl },
  line: { marginTop: JORNADA_SPACE.xs },
  week: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: JORNADA_SPACE.sm,
  },
  day: {
    flex: 1,
    minHeight: DAY_CELL_MIN_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: JORNADA_RADIUS.campo,
    borderWidth: JORNADA_BORDER.control,
    borderColor: 'transparent',
  },
  today: { borderColor: JORNADA_COLORS.marca },
});

/** One of today's two cards: «Entrada · 7:02 a. m.» or «Salida · Pendiente». */
function MarkCard(props: {
  title: string;
  at: string | null;
}): React.JSX.Element {
  const variant = props.at === null ? CardVariant.PLAIN : CardVariant.LIME;
  return (
    <Card variant={variant} title={props.title}>
      <JText role={TextRole.BODY_LG} tone={CARD_TEXT[variant].body}>
        {props.at === null
          ? JORNADA_TEXTS.pending
          : timeOfDay(props.at, APP_TIME_ZONE)}
      </JText>
    </Card>
  );
}

/** Monday to Sunday: ✓ entry and exit, ● started, ○ nothing; today framed. */
function WeekRow(props: {
  week: readonly WorkDay[];
  today: string;
}): React.JSX.Element {
  return (
    <View style={styles.week}>
      {props.week.map((day, index) => (
        <View
          key={day.date}
          accessible
          accessibilityLabel={JORNADA_TEXTS.dayOfWeek(
            JORNADA_TEXTS.weekdays[index],
            JORNADA_TEXTS.dayStates[day.status],
          )}
          style={[styles.day, day.date === props.today && styles.today]}
        >
          <JText role={TextRole.LABEL}>
            {JORNADA_TEXTS.weekdayInitials[index]}
          </JText>
          <JText role={TextRole.BODY_LG}>
            {JORNADA_TEXTS.dayGlyphs[day.status]}
          </JText>
        </View>
      ))}
    </View>
  );
}

export interface JornadaViewProps {
  /** Null while the marks are unread, and with no profile to read them for. */
  jornada: Jornada | null;
  today: string;
  attendance: AttendanceSummary | null;
  onMark: () => void;
  onBack: () => void;
}

/** How «Jornada» looks for given hours. */
export function JornadaView(props: JornadaViewProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const { attendance } = props;
  const owner = attendance?.ownerName ?? null;
  // Hours are shown only with the name of whose they are.
  const jornada = owner ? props.jornada : null;
  const lines = owner && jornada ? todayLines(jornada.today, owner) : null;
  // No face on this phone yet: the button leads to enrolment, and says so.
  const enroll = attendance?.profiles === 0;
  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={owner && jornada ? jornadaTitle(owner) : JORNADA_TEXTS.title}
        subtitle={dateTitle(props.today)}
        back={{ label: CASA_TEXTS.back, onPress: props.onBack }}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
        ]}
      >
        {jornada ? (
          <>
            <View style={styles.row}>
              <View style={styles.half}>
                <MarkCard
                  title={JORNADA_TEXTS.entry}
                  at={jornada.today.entryAt}
                />
              </View>
              <View style={styles.between} />
              <View style={styles.half}>
                <MarkCard title={JORNADA_TEXTS.exit} at={jornada.today.exitAt} />
              </View>
            </View>
            <View style={styles.gap} />
          </>
        ) : null}
        {enroll ? (
          <BigActionButton
            label={JORNADA_TEXTS.enroll}
            sublabel={JORNADA_TEXTS.enrollHint}
            icon="user-plus"
            variant={ButtonVariant.FILLED}
            size={ButtonSize.XL}
            onPress={props.onMark}
          />
        ) : (
          <BigActionButton
            label={markLabel(jornada?.today ?? null)}
            icon="log-in"
            variant={ButtonVariant.FILLED}
            size={ButtonSize.XL}
            onPress={props.onMark}
          />
        )}
        {lines?.hours ? (
          <View style={styles.section}>
            <JText role={TextRole.BODY_LG}>{lines.hours}</JText>
            {lines.extra ? (
              <>
                <View style={styles.line}>
                  <JText role={TextRole.BODY_LG}>{lines.extra}</JText>
                </View>
                <JText role={TextRole.BODY} tone={TextTone.SOFT}>
                  {JORNADA_TEXTS.approves}
                </JText>
              </>
            ) : null}
          </View>
        ) : null}
        {owner && jornada && jornada.month.completeDays > 0 ? (
          <View style={styles.section}>
            <Card variant={CardVariant.PLAIN}>
              <JText role={TextRole.BODY} tone={TextTone.SOFT}>
                {monthExtraTitle(jornada, owner)}
              </JText>
              <JText role={TextRole.TITLE_XL}>
                {formatDuration(jornada.month.extraMinutes)}
              </JText>
              <JText role={TextRole.BODY}>{JORNADA_TEXTS.approves}</JText>
            </Card>
          </View>
        ) : null}
        {jornada ? (
          <View style={styles.section}>
            <JText role={TextRole.HEADING} accessibilityRole="header">
              {JORNADA_TEXTS.week}
            </JText>
            <WeekRow week={jornada.week} today={props.today} />
            {/* For the eyes: each day already tells a screen reader its state in words. */}
            <View
              style={styles.line}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <JText role={TextRole.BODY} tone={TextTone.SOFT}>
                {weekLegend()}
              </JText>
            </View>
          </View>
        ) : null}
        <View style={styles.section}>
          <JText role={TextRole.BODY} tone={TextTone.SOFT}>
            {JORNADA_TEXTS.fromThisPhone}
          </JText>
          <JText role={TextRole.BODY} tone={TextTone.SOFT}>
            {JORNADA_TEXTS.notCounted}
          </JText>
          {attendance && attendance.waiting > 0 ? (
            <JText role={TextRole.BODY} tone={TextTone.SOFT}>
              {CASA_TEXTS.marksWaiting(attendance.waiting)}
            </JText>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

/** «Jornada», wired: the hours of the Klima stack, read again as it opens. */
export function JornadaScreen(props: {
  attendance: AttendanceSummary | null;
  onMark: () => void;
  onBack: () => void;
}): React.JSX.Element {
  const { jornada, today, refresh } = useJornada();
  useEffect(() => {
    refresh();
  }, [refresh]);
  return (
    <JornadaView
      jornada={jornada}
      today={today}
      attendance={props.attendance}
      onMark={props.onMark}
      onBack={props.onBack}
    />
  );
}
