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
import { Card, CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { ScreenHeader } from '../../ui/ScreenHeader';
import { RegistryCard, RegistryTone } from '../../ui/RegistryCard';
import { WeekStrip } from '../../ui/WeekStrip';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { formatDuration } from '../../day/month-overtime';
import type { Jornada } from '../../day/month-overtime';
import type { AttendanceSummary } from '../home/casa';
import { CASA_TEXTS } from '../home/texts';
import {
  dateTitle,
  jornadaTitle,
  markLabel,
  markTime,
  monthExtraTitle,
  todayLines,
  weekLegend,
  weekStripDays,
} from './jornada-lines';
import { LOOK_ICONS } from '../look/icons';
import { JORNADA_TEXTS } from './texts';
import { useJornada } from './use-jornada';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.lg },
  row: { flexDirection: 'row' },
  between: { width: JORNADA_SPACE.md },
  gap: { height: JORNADA_SPACE.md },
  section: { marginTop: JORNADA_SPACE.xl },
  line: { marginTop: JORNADA_SPACE.xs },
  week: { marginTop: JORNADA_SPACE.sm },
});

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
              <RegistryCard
                tone={RegistryTone.ENTRY}
                title={JORNADA_TEXTS.entry}
                icon={LOOK_ICONS.entry}
                doneAt={
                  jornada.today.entryAt ? markTime(jornada.today.entryAt) : null
                }
                pendingLabel={JORNADA_TEXTS.pending}
              />
              <View style={styles.between} />
              <RegistryCard
                tone={RegistryTone.EXIT}
                title={JORNADA_TEXTS.exit}
                icon={LOOK_ICONS.exit}
                doneAt={
                  jornada.today.exitAt ? markTime(jornada.today.exitAt) : null
                }
                pendingLabel={JORNADA_TEXTS.pending}
              />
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
            <View style={styles.week}>
              <WeekStrip
                days={weekStripDays(jornada.week, props.today, true)}
              />
            </View>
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
