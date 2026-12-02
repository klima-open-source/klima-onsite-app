/**
 * The home of whoever reports (residente), from the approved prototype: the
 * navy header with the project and the report of the moment; AUDIO, then FOTO
 * and ENVIAR on one row; then the cards — «Qué contar», «Jornada», «Avisos»
 * and «Mi registro» — each opening its own screen. Recording takes the home
 * over in place (the clock, the five points, «Toca para parar»); the camera
 * takes the whole screen; ENVIAR turns the home into «Enviado» right where it
 * is, and the next AUDIO starts a new report.
 *
 * Nothing here is sample data: a card or a line without a real source is not
 * drawn. ENVIAR never waits for a review, a position or the signal.
 */
import React, { useEffect, useState } from 'react';
import { BackHandler, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  MAX_PHOTOS_PER_REPORT,
  PHOTOS_FULL_LINE,
} from '~/features/reports/media';
import { hasSomethingSaid } from '~/features/reports/outbox';
import {
  audioHint,
  CaptureFailure,
  primaryAction,
  ScreenBand,
  screenBand,
  stuckLine,
} from '~/features/reports/report-screen';
import type { ReportMoment } from '~/features/reports/types';
import { MediaKind } from '~/features/reports/types';
import type { User } from '~/types/user';
import { formatClock } from '~/utils/duration';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { Card, CARD_TEXT, CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { RecordButton } from '../../ui/RecordButton';
import { ScreenHeader } from '../../ui/ScreenHeader';
import { BandTone, StatusBand } from '../../ui/StatusBand';
import { StatusCard } from '../../ui/StatusCard';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
} from '../../ui/tokens';
import { OutboxProblemKind } from '../outbox/outbox-controller';
import { useOutbox } from '../outbox/useOutbox';
import { PhotoCaptureScreen } from '../report/PhotoCaptureScreen';
import type { PendingCapture } from '../report/capture-keeper';
import {
  avisosLine,
  capturedLine,
  pendingChoices,
  guidePointsFor,
  jornadaLine,
  momentOnScreen,
  projectLabel,
  reportWindowLine,
  savedLine,
  SENT_TITLE,
  SentState,
} from './casa';
import type { AttendanceSummary } from './casa';
import type { HomeProject } from './my-project';
import { CASA_COPIED_TEXTS, CASA_TEXTS } from './texts';
import { RecorderPhase, useReport } from './use-report';
import type { ReportDeps } from './use-report';

/** The coordinator's ruling: at least this much between ENVIAR and the first card, against a gloved mis-tap. */
export const CARDS_GAP_DP = JORNADA_SPACE.xl;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.lg },
  gap: { height: JORNADA_SPACE.md },
  status: {
    minHeight: 48,
    justifyContent: 'center',
    marginVertical: JORNADA_SPACE.sm,
  },
  row: { flexDirection: 'row' },
  half: { flex: 1 },
  rowGap: { width: JORNADA_SPACE.lg },
  cards: { marginTop: CARDS_GAP_DP },
  point: { marginTop: JORNADA_SPACE.xs },
  actions: { marginTop: JORNADA_SPACE.sm },
});

/** What the header says under the project while the recorder is busy. */
const PHASE_LINE: Record<Exclude<RecorderPhase, RecorderPhase.IDLE>, string> = {
  [RecorderPhase.STARTING]: CASA_COPIED_TEXTS.openingMicrophone,
  [RecorderPhase.RECORDING]: CASA_TEXTS.recording,
  [RecorderPhase.STOPPING]: CASA_COPIED_TEXTS.savingAudio,
};

/** Why the home cannot be left while the recorder is busy (the web's `leaveBlockReason`). */
const LEAVE_LINE: Record<Exclude<RecorderPhase, RecorderPhase.IDLE>, string> = {
  [RecorderPhase.STARTING]: CASA_COPIED_TEXTS.finishRecording,
  [RecorderPhase.RECORDING]: CASA_COPIED_TEXTS.finishRecording,
  [RecorderPhase.STOPPING]: CASA_COPIED_TEXTS.waitForAudio,
};

const SENT_VARIANT: Record<SentState, CardVariant> = {
  [SentState.SENT]: CardVariant.LIME,
  [SentState.SENDING]: CardVariant.SKY,
  [SentState.WAITING]: CardVariant.SKY,
  [SentState.ATTENTION]: CardVariant.WARN,
};

export interface ReporterHomeProps {
  user: User;
  project: HomeProject;
  attendance: AttendanceSummary | null;
  onOpenAttendance: () => void;
  onOpenGuide: (moment: ReportMoment) => void;
  onOpenAvisos: () => void;
  onOpenRecord: () => void;
  /** A band of the room around it (a newer version), under the header. */
  notice?: React.ReactNode;
  /** Tests give their own outbox folder and recorder parts. */
  deps?: ReportDeps;
}

/** Where the home's cards lead: given by the navigator. */
export type HomeNavigation = Pick<
  ReporterHomeProps,
  'onOpenGuide' | 'onOpenAvisos' | 'onOpenRecord'
>;

/** A capture the phone could not keep: the keeper's «Reintentar», and «Descartar» asked twice. */
function PendingCard(props: {
  pending: PendingCapture;
  busy: boolean;
  onRetry: () => void;
  onDiscard: () => void;
}): React.JSX.Element {
  const { pending } = props;
  const [confirming, setConfirming] = useState(false);
  const audio = pending.capture.kind === MediaKind.AUDIO;
  const clock = formatClock(pending.capture.durationS ?? 0);
  const body = CARD_TEXT[CardVariant.WARN].body;
  const choices = pendingChoices(
    pending.reason,
    pending.failure === CaptureFailure.REFUSED,
  );
  return (
    <Card variant={CardVariant.WARN} title={pending.message}>
      {choices.stillHere ? (
        <JText role={TextRole.BODY} tone={body}>
          {audio ? CASA_TEXTS.stillHereAudio(clock) : CASA_TEXTS.stillHerePhoto}
        </JText>
      ) : null}
      {confirming ? (
        <View style={styles.actions}>
          <JText role={TextRole.LABEL} tone={body}>
            {audio
              ? CASA_TEXTS.confirmDiscardAudio(clock)
              : CASA_TEXTS.confirmDiscardPhoto}
          </JText>
          <View style={styles.gap} />
          <BigActionButton
            label={CASA_COPIED_TEXTS.keepIt}
            variant={ButtonVariant.OUTLINE}
            size={ButtonSize.L}
            onPress={() => setConfirming(false)}
          />
          <View style={styles.gap} />
          <BigActionButton
            label={CASA_COPIED_TEXTS.yesDiscard}
            variant={ButtonVariant.DANGER}
            size={ButtonSize.L}
            onPress={props.onDiscard}
          />
        </View>
      ) : (
        <View style={styles.actions}>
          {choices.retry ? (
            <BigActionButton
              label={CASA_COPIED_TEXTS.retry}
              variant={ButtonVariant.OUTLINE}
              size={ButtonSize.L}
              busy={props.busy}
              onPress={props.onRetry}
            />
          ) : null}
          {choices.retry && choices.discard ? (
            <View style={styles.gap} />
          ) : null}
          {choices.discard ? (
            <BigActionButton
              label={
                audio ? CASA_COPIED_TEXTS.discardAudio : CASA_TEXTS.discardPhoto
              }
              variant={ButtonVariant.QUIET}
              size={ButtonSize.L}
              disabled={props.busy}
              onPress={() => setConfirming(true)}
            />
          ) : null}
        </View>
      )}
    </Card>
  );
}

export function ReporterHome(props: ReporterHomeProps): React.JSX.Element {
  const { project, attendance } = props;
  const insets = useSafeAreaInsets();
  const outbox = useOutbox();
  const { snapshot } = outbox;
  const report = useReport({
    ownerId: props.user.id,
    projectId: project.id,
    outbox,
    deps: props.deps,
  });
  const [camera, setCamera] = useState(false);
  const recording = report.phase !== RecorderPhase.IDLE;
  const { tell, phase } = report;

  // Android's back while the microphone is open or the audio is being saved: the recording comes first.
  useEffect(() => {
    if (phase === RecorderPhase.IDLE) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      tell(LEAVE_LINE[phase]);
      return true;
    });
    return () => sub.remove();
  }, [phase, tell]);

  const media = report.inProgress?.media ?? [];
  const photos = media.filter(item => item.kind === MediaKind.PHOTO).length;
  const audios = media.filter(item => item.kind === MediaKind.AUDIO).length;

  if (camera) {
    return (
      <PhotoCaptureScreen
        photosSoFar={photos}
        onPhoto={(photo, openedAt) => {
          report.keepPhoto(photo, openedAt);
          setCamera(false);
        }}
        onClose={() => setCamera(false)}
      />
    );
  }

  const moment = momentOnScreen(report.inProgress, new Date());
  const label = projectLabel(project);
  const said = !!report.inProgress && hasSomethingSaid(report.inProgress);
  const showingSent = report.sent !== null && !report.inProgress;
  const photosFull = photos >= MAX_PHOTOS_PER_REPORT;
  const statusLine =
    report.problem ??
    (photosFull ? PHOTOS_FULL_LINE : null) ??
    savedLine(media);

  const band = screenBand({
    sessionExpired: false,
    reportFailed:
      snapshot.lastError?.kind === OutboxProblemKind.NEEDS_ATTENTION,
    fileSkipped: false,
    stuck:
      snapshot.pendingMine > 0 &&
      !snapshot.sendingNow &&
      snapshot.lastError?.kind === OutboxProblemKind.RETRY_LATER,
    offline: false,
  });

  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={label}
        subtitle={
          phase === RecorderPhase.IDLE
            ? reportWindowLine(moment)
            : PHASE_LINE[phase]
        }
      />
      {props.notice}
      {band === ScreenBand.REPORT_FAILED ? (
        <StatusBand
          text={CASA_COPIED_TEXTS.reportFailed}
          tone={BandTone.WARNING}
          actions={[
            {
              label: CASA_COPIED_TEXTS.see,
              onPress: props.onOpenAvisos,
              disabled: recording,
            },
          ]}
        />
      ) : null}
      {band === ScreenBand.STUCK ? (
        <StatusBand
          text={stuckLine(snapshot.pendingMine)}
          tone={BandTone.NEUTRAL}
          actions={[
            {
              label: CASA_COPIED_TEXTS.sendNow,
              onPress: () => {
                outbox.sendNow().catch(() => undefined);
              },
            },
          ]}
        />
      ) : null}
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
        ]}
      >
        {showingSent && report.sent?.state && !recording ? (
          <>
            <Card
              variant={SENT_VARIANT[report.sent.state]}
              title={SENT_TITLE[report.sent.state]}
            >
              <JText
                role={TextRole.BODY}
                tone={CARD_TEXT[SENT_VARIANT[report.sent.state]].body}
                accessibilityLiveRegion="polite"
              >
                {[
                  CASA_TEXTS.sentTo(label),
                  capturedLine(report.sent.entry?.media ?? []),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </JText>
            </Card>
            <View style={styles.gap} />
          </>
        ) : null}

        <RecordButton
          recording={report.phase === RecorderPhase.RECORDING}
          label={
            report.phase === RecorderPhase.RECORDING
              ? formatClock(report.recordingSeconds)
              : CASA_TEXTS.audio
          }
          sublabel={
            phase === RecorderPhase.RECORDING
              ? CASA_TEXTS.stopHint
              : phase === RecorderPhase.IDLE
              ? audioHint({
                  primary: primaryAction({ said, review: null }),
                  audios,
                  listingToday: showingSent,
                })
              : PHASE_LINE[phase]
          }
          disabled={
            report.pendings.length > 0 ||
            report.phase === RecorderPhase.STARTING ||
            report.phase === RecorderPhase.STOPPING ||
            (!recording && report.busy)
          }
          onPress={report.toggleRecording}
        />

        {recording ? (
          <>
            <View style={styles.status}>
              <JText role={TextRole.BODY} accessibilityLiveRegion="polite">
                {report.problem ?? CASA_TEXTS.keptWhileTalking}
              </JText>
            </View>
            <Card variant={CardVariant.PLAIN} title={CASA_TEXTS.tell}>
              {guidePointsFor(moment).map(point => (
                <View key={point.title} style={styles.point}>
                  <JText role={TextRole.BODY_LG}>{point.title}</JText>
                </View>
              ))}
            </Card>
          </>
        ) : (
          <>
            <View style={styles.status}>
              <JText role={TextRole.BODY} accessibilityLiveRegion="polite">
                {statusLine}
              </JText>
            </View>
            {report.pendings.map(pending => (
              <View key={pending.capture.mediaId}>
                <PendingCard
                  pending={pending}
                  busy={report.busy}
                  onRetry={() => report.retryPending(pending)}
                  onDiscard={() => report.discardPending(pending)}
                />
                <View style={styles.gap} />
              </View>
            ))}
            <View style={styles.row}>
              <View style={styles.half}>
                <BigActionButton
                  label={CASA_TEXTS.photo}
                  icon="camera"
                  variant={ButtonVariant.OUTLINE}
                  size={ButtonSize.XL}
                  disabled={
                    report.busy || photosFull || report.pendings.length > 0
                  }
                  onPress={() => setCamera(true)}
                />
              </View>
              <View style={styles.rowGap} />
              <View style={styles.half}>
                <BigActionButton
                  label={CASA_TEXTS.send}
                  icon="send"
                  variant={ButtonVariant.FILLED}
                  size={ButtonSize.XL}
                  disabled={!report.canSend}
                  onPress={report.send}
                />
              </View>
            </View>

            <View style={styles.cards} testID="casa-cards">
              <StatusCard
                variant={CardVariant.PLAIN}
                title={CASA_TEXTS.guideTitle}
                line={CASA_TEXTS.guideLine}
                onPress={() => props.onOpenGuide(moment)}
              />
              <View style={styles.gap} />
              <StatusCard
                variant={CardVariant.PLAIN}
                title={CASA_TEXTS.jornadaTitle}
                line={jornadaLine(attendance)}
                onPress={props.onOpenAttendance}
              />
              <View style={styles.gap} />
              <StatusCard
                variant={CardVariant.PLAIN}
                title={CASA_TEXTS.avisosTitle}
                line={avisosLine(snapshot)}
                onPress={props.onOpenAvisos}
              />
              <View style={styles.gap} />
              <StatusCard
                variant={CardVariant.NAVY}
                title={CASA_TEXTS.recordTitle}
                line={CASA_TEXTS.recordLine}
                onPress={props.onOpenRecord}
              />
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}
