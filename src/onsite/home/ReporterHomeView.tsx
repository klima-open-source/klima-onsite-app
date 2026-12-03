/**
 * How the reporter's home looks, in the attendance's light look: the avatar,
 * logo and role; the place pill and the report of the moment; AUDIO, then
 * FOTO and ENVIAR on one row; then the soft cards in their order — «Qué
 * contar», «Jornada», «Avisos» and «Mi registro». Recording takes the home over
 * in place (the clock, the points, «Toca para parar»); after ENVIAR the home itself says how the report stands, and what the review
 * heard once it has heard it.
 *
 * The same home for the resident and for the SST (`type`): only whose report
 * it is changes — the header («SST · …», «Reporte de seguridad de la
 * mañana») and the points, always the shared list's for that report.
 *
 * Only what it is given: the screen that wires it (`ReporterHome`) gives it
 * the outbox, the report and the person. Nothing here is sample data.
 */
import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CHECKLIST_TITLES, checklistFor } from '~/features/reports/checklist';
import type { ReportMoment, ReportType } from '~/features/reports/types';
import { Card, CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
} from '../../ui/tokens';
import type { MonthOnTime } from '~/features/ranking/types';
import type { MyBlocker } from '~/features/reports/types';
import type { Jornada } from '../../day/month-overtime';
import type { User } from '~/types/user';
import type { OutboxSnapshot } from '../outbox/outbox-controller';
import type { PhotoDayView } from '../photo-day/PhotoDayCard';
import type { ScheduleHomeView } from '../schedule/schedule-view';
import {
  guideLine,
  momentOnScreen,
  projectLabel,
  reportWindowLine,
} from './casa';
import type { AttendanceSummary } from './casa';
import { HomeCards } from './HomeCards';
import { HomeTop } from './HomeTop';
import type { ReporterType } from './homes';
import type { HomeProject } from './my-project';
import { PHASE_LINE, ReportBands, ReportPanel, SentCards } from './ReportPanel';
import { CASA_TEXTS } from './texts';
import { RecorderPhase } from './use-report';
import type { ReportView } from './use-report';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.lg },
  point: { marginTop: JORNADA_SPACE.xs },
});

export interface ReporterHomeViewProps {
  /** Whose report the home records: the site's (resident) or the SST's. */
  type: ReporterType;
  /** Whose home it is: the avatar's letters and the role under the logo. */
  user: User;
  project: HomeProject;
  attendance: AttendanceSummary | null;
  /** The hours of this phone's marks, for the Jornada and «Mi registro» cards. */
  jornada: Jornada | null;
  /** The person's own count of reports on time this month, for «Mi registro»'s card; null without one. */
  onTime: MonthOnTime | null;
  snapshot: OutboxSnapshot;
  /** The requests resolved since the person last opened «Avisos», for its card. */
  resolved: readonly MyBlocker[];
  report: ReportView;
  /** Signing out: «Cerrando sesión…», and nothing on the home takes a tap. */
  signingOut: boolean;
  /** A band of the room around it (a newer version), under the header. */
  notice?: React.ReactNode;
  /** «Cómo va la obra», before «Foto del día»; null or absent where the obra has nothing to say. */
  schedule?: ScheduleHomeView | null;
  /** «Foto del día», the last card; null or absent where the person is not asked for it. */
  photoDay?: PhotoDayView | null;
  onOpenCamera: () => void;
  onSendNow: () => void;
  onOpenJornada: () => void;
  onOpenGuide: (moment: ReportMoment, type: ReportType) => void;
  onOpenAvisos: () => void;
  onOpenRecord: () => void;
}

export function ReporterHomeView(
  props: ReporterHomeViewProps,
): React.JSX.Element {
  const { type, project, report, signingOut } = props;
  const insets = useSafeAreaInsets();
  const { phase } = report;
  const recording = phase !== RecorderPhase.IDLE;
  const moment = momentOnScreen(report.inProgress, new Date());
  const showingSent = report.sent !== null && !report.inProgress;

  return (
    <View style={styles.screen}>
      <HomeTop
        user={props.user}
        project={project}
        caption={
          phase === RecorderPhase.IDLE
            ? reportWindowLine(type, moment)
            : PHASE_LINE[phase]
        }
      />
      <ReportBands
        snapshot={props.snapshot}
        signingOut={signingOut}
        recording={recording}
        notice={props.notice}
        onOpenAvisos={props.onOpenAvisos}
        onSendNow={props.onSendNow}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
        ]}
      >
        {showingSent && report.sent?.state && !recording ? (
          <SentCards
            sent={report.sent}
            state={report.sent.state}
            project={projectLabel(project)}
          />
        ) : null}

        <ReportPanel
          report={report}
          signingOut={signingOut}
          listingToday={showingSent}
          onOpenCamera={props.onOpenCamera}
          whileRecording={
            <Card variant={CardVariant.PLAIN} title={CASA_TEXTS.tell}>
              {checklistFor(type).map(item => (
                <View key={item} style={styles.point}>
                  <JText role={TextRole.BODY_LG}>
                    {CHECKLIST_TITLES[item]}
                  </JText>
                </View>
              ))}
            </Card>
          }
        />

        {recording ? null : (
          <HomeCards
            attendance={props.attendance}
            jornada={props.jornada}
            onTime={props.onTime}
            snapshot={props.snapshot}
            resolved={props.resolved}
            disabled={signingOut}
            schedule={props.schedule}
            photoDay={props.photoDay}
            guide={{
              line: guideLine(type),
              onPress: () => props.onOpenGuide(moment, type),
            }}
            onOpenJornada={props.onOpenJornada}
            onOpenAvisos={props.onOpenAvisos}
            onOpenRecord={props.onOpenRecord}
          />
        )}
      </ScrollView>
    </View>
  );
}
