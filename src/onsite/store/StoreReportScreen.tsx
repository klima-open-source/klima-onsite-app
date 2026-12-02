/**
 * «Reporte del almacén» (H6b), one tap from the storekeeper's home: the
 * store's report by voice — AUDIO, FOTO and ENVIAR as on the resident's home
 * — with its four points in the shared list's words, and «Qué contar» for
 * what counts as telling each. ENVIAR goes back home (`StoreHome`), where the
 * report just sent says how it stands. The arrow back, or the phone's, goes
 * home too, never while the microphone is open or the audio is being saved.
 *
 * Without the material log (TV.3–TV.5) there is no count of today's
 * movements under the title: nothing is said that has no source.
 */
import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { checklistFor, checklistLabel } from '~/features/reports/checklist';
import { ReportType } from '~/features/reports/types';
import type { ReportMoment } from '~/features/reports/types';
import { Card, CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { ScreenHeader } from '../../ui/ScreenHeader';
import { StatusCard } from '../../ui/StatusCard';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
} from '../../ui/tokens';
import { guideLine, momentOnScreen, projectLabel } from '../home/casa';
import { CARDS_GAP_DP } from '../home/HomeCards';
import type { HomeProject } from '../home/my-project';
import { PHASE_LINE, ReportBands, ReportPanel } from '../home/ReportPanel';
import { CASA_TEXTS } from '../home/texts';
import { RecorderPhase } from '../home/use-report';
import type { ReportView } from '../home/use-report';
import type { OutboxSnapshot } from '../outbox/outbox-controller';
import { STORE_TEXTS } from './texts';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.lg },
  points: { marginTop: CARDS_GAP_DP },
  point: { marginTop: JORNADA_SPACE.xs },
  gap: { height: JORNADA_SPACE.md },
});

/** The store's four points, in the words of the moment: what to tell. */
function StorePoints(props: { moment: ReportMoment }): React.JSX.Element {
  return (
    <View style={styles.points}>
      <Card variant={CardVariant.PLAIN} title={CASA_TEXTS.tell}>
        {checklistFor(ReportType.STORE).map(item => (
          <View key={item} style={styles.point}>
            <JText role={TextRole.BODY_LG}>
              {checklistLabel(item, props.moment)}
            </JText>
          </View>
        ))}
      </Card>
    </View>
  );
}

interface StoreReportScreenProps {
  project: HomeProject;
  snapshot: OutboxSnapshot;
  report: ReportView;
  /** Signing out: «Cerrando sesión…», and nothing here takes a tap. */
  signingOut: boolean;
  /** A band of the room around it (a newer version), under the header. */
  notice?: React.ReactNode;
  onBack: () => void;
  onOpenCamera: () => void;
  onSendNow: () => void;
  onOpenAvisos: () => void;
  onOpenGuide: (moment: ReportMoment, type: ReportType) => void;
}

export function StoreReportScreen(
  props: StoreReportScreenProps,
): React.JSX.Element {
  const { report, signingOut } = props;
  const insets = useSafeAreaInsets();
  const { phase } = report;
  const recording = phase !== RecorderPhase.IDLE;
  const moment = momentOnScreen(report.inProgress, new Date());
  const points = <StorePoints moment={moment} />;

  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={STORE_TEXTS.reportTitle}
        subtitle={
          phase === RecorderPhase.IDLE
            ? projectLabel(props.project)
            : PHASE_LINE[phase]
        }
        back={{ label: CASA_TEXTS.back, onPress: props.onBack }}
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
        <ReportPanel
          report={report}
          signingOut={signingOut}
          listingToday={false}
          onOpenCamera={props.onOpenCamera}
          whileRecording={points}
        />
        {recording ? null : (
          <>
            {points}
            <View style={styles.gap} />
            <StatusCard
              variant={CardVariant.PLAIN}
              title={CASA_TEXTS.guideTitle}
              line={guideLine(ReportType.STORE)}
              disabled={signingOut}
              onPress={() => props.onOpenGuide(moment, ReportType.STORE)}
            />
          </>
        )}
      </ScrollView>
    </View>
  );
}
