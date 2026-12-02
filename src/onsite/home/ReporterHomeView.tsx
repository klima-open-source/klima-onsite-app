/**
 * How the reporter's home looks, from the approved prototype: the navy header
 * with the project and the report of the moment; AUDIO, then FOTO and ENVIAR
 * on one row; then the cards — «Qué contar», «Jornada», «Avisos» and «Mi
 * registro». Recording takes the home over in place (the clock, the five
 * points, «Toca para parar»); after ENVIAR the home itself says how the report
 * stands, and what the review heard once it has heard it.
 *
 * Only what it is given: the screen that wires it (`ReporterHome`) gives it
 * the outbox, the report and the person. One thing is filled at a time: AUDIO
 * until something is said, then ENVIAR. Nothing here is sample data.
 */
import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CHECKLIST, CHECKLIST_TITLES } from '~/features/reports/checklist';
import {
  MAX_PHOTOS_PER_REPORT,
  PHOTOS_FULL_LINE,
} from '~/features/reports/media';
import { hasSomethingSaid } from '~/features/reports/outbox';
import {
  audioHint,
  CaptureFailure,
  PrimaryAction,
  primaryAction,
  savedLine,
  ScreenBand,
  screenBand,
  stuckLine,
} from '~/features/reports/report-screen';
import type { ReportMoment } from '~/features/reports/types';
import { MediaKind } from '~/features/reports/types';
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
import type { OutboxSnapshot } from '../outbox/outbox-controller';
import type { PendingCapture } from '../report/capture-keeper';
import { CAPTURE_COPIED_TEXTS } from '../report/texts';
import {
  avisosLine,
  capturedLine,
  heardOf,
  jornadaLine,
  momentOnScreen,
  pendingChoices,
  projectLabel,
  reportWindowLine,
  SENT_TITLE,
  SentState,
} from './casa';
import type { AttendanceSummary } from './casa';
import type { HomeProject } from './my-project';
import { CASA_COPIED_TEXTS, CASA_TEXTS, SESSION_TEXTS } from './texts';
import { RecorderPhase } from './use-report';
import type { ReportView } from './use-report';

/** The coordinator's ruling: at least this much between ENVIAR and the first card, against a gloved mis-tap. */
export const CARDS_GAP_DP = JORNADA_SPACE.xl;
/** Where the cards begin: what the tests measure. */
export const CASA_CARDS_TEST_ID = 'casa-cards';
/** The status line is always two lines tall, said or not: AUDIO never moves. */
const STATUS_LINE_HEIGHT = 48;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.lg },
  gap: { height: JORNADA_SPACE.md },
  status: {
    minHeight: STATUS_LINE_HEIGHT,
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
  [RecorderPhase.RECORDING]: CASA_COPIED_TEXTS.recording,
  [RecorderPhase.STOPPING]: CASA_COPIED_TEXTS.savingAudio,
};

const SENT_VARIANT: Record<SentState, CardVariant> = {
  [SentState.SENT]: CardVariant.LIME,
  [SentState.SENDING]: CardVariant.SKY,
  [SentState.WAITING]: CardVariant.SKY,
  [SentState.ATTENTION]: CardVariant.WARN,
};

/** «2 fotos guardadas», as the web's photo button says it: what FOTO tells a screen reader. */
function photosSavedLine(count: number): string | undefined {
  if (count === 0) return undefined;
  return `${count} ${
    count === 1
      ? CAPTURE_COPIED_TEXTS.photoSaved
      : CAPTURE_COPIED_TEXTS.photosSaved
  }`;
}

/** A capture the phone could not keep: what its reason allows, and «Descartar» asked twice. */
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

/** After ENVIAR: how the report stands and, once the review heard it, what it heard and what it missed. */
function SentCards(props: {
  sent: NonNullable<ReportView['sent']>;
  state: SentState;
  project: string;
}): React.JSX.Element {
  const { sent, state } = props;
  const variant = SENT_VARIANT[state];
  const heard = sent.entry ? heardOf(sent.entry) : null;
  return (
    <>
      <Card variant={variant} title={SENT_TITLE[state]}>
        <JText
          role={TextRole.BODY}
          tone={CARD_TEXT[variant].body}
          accessibilityLiveRegion="polite"
        >
          {[
            CASA_TEXTS.sentTo(props.project),
            capturedLine(sent.entry?.media ?? []),
          ]
            .filter(Boolean)
            .join(' · ')}
        </JText>
      </Card>
      <View style={styles.gap} />
      {heard && heard.told.length > 0 ? (
        <>
          <Card variant={CardVariant.PLAIN} title={CASA_TEXTS.told}>
            {heard.told.map(title => (
              <JText key={title} role={TextRole.BODY}>
                {`✓ ${title}`}
              </JText>
            ))}
            {heard.complete ? (
              <JText
                role={TextRole.BODY}
                tone={CARD_TEXT[CardVariant.PLAIN].body}
              >
                {CASA_TEXTS.toldAll}
              </JText>
            ) : null}
          </Card>
          <View style={styles.gap} />
        </>
      ) : null}
      {heard && heard.missing.length > 0 ? (
        <>
          <Card variant={CardVariant.WARN} title={CASA_TEXTS.notTold}>
            {heard.missing.map(title => (
              <JText
                key={title}
                role={TextRole.BODY}
                tone={CARD_TEXT[CardVariant.WARN].body}
              >
                {title}
              </JText>
            ))}
          </Card>
          <View style={styles.gap} />
        </>
      ) : null}
    </>
  );
}

export interface ReporterHomeViewProps {
  project: HomeProject;
  attendance: AttendanceSummary | null;
  snapshot: OutboxSnapshot;
  report: ReportView;
  /** Signing out: «Cerrando sesión…», and nothing on the home takes a tap. */
  signingOut: boolean;
  /** A band of the room around it (a newer version), under the header. */
  notice?: React.ReactNode;
  onOpenCamera: () => void;
  onSendNow: () => void;
  onOpenAttendance: () => void;
  onOpenGuide: (moment: ReportMoment) => void;
  onOpenAvisos: () => void;
  onOpenRecord: () => void;
}

export function ReporterHomeView(
  props: ReporterHomeViewProps,
): React.JSX.Element {
  const { project, attendance, snapshot, report, signingOut } = props;
  const insets = useSafeAreaInsets();
  const { phase } = report;
  const recording = phase !== RecorderPhase.IDLE;
  const media = report.inProgress?.media ?? [];
  const photos = media.filter(item => item.kind === MediaKind.PHOTO).length;
  const audios = media.filter(item => item.kind === MediaKind.AUDIO).length;
  const moment = momentOnScreen(report.inProgress, new Date());
  const label = projectLabel(project);
  const said = !!report.inProgress && hasSomethingSaid(report.inProgress);
  const showingSent = report.sent !== null && !report.inProgress;
  const photosFull = photos >= MAX_PHOTOS_PER_REPORT;
  const primary = primaryAction({ said, review: null });
  const statusLine =
    report.problem ??
    (photosFull ? PHOTOS_FULL_LINE : null) ??
    savedLine(media);
  const blocked = signingOut || report.pendings.length > 0;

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
      {signingOut ? (
        <StatusBand
          text={SESSION_TEXTS.signingOut}
          tone={BandTone.NEUTRAL}
          actions={[]}
        />
      ) : (
        props.notice
      )}
      {band === ScreenBand.REPORT_FAILED ? (
        <StatusBand
          text={CASA_COPIED_TEXTS.reportFailed}
          tone={BandTone.WARNING}
          actions={[
            {
              label: CASA_COPIED_TEXTS.see,
              onPress: props.onOpenAvisos,
              disabled: recording || signingOut,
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
              onPress: props.onSendNow,
              disabled: signingOut,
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
          <SentCards
            sent={report.sent}
            state={report.sent.state}
            project={label}
          />
        ) : null}

        <RecordButton
          recording={phase === RecorderPhase.RECORDING}
          quiet={primary === PrimaryAction.SEND && !showingSent}
          label={
            phase === RecorderPhase.RECORDING
              ? formatClock(report.recordingSeconds)
              : CASA_COPIED_TEXTS.audio
          }
          sublabel={
            phase === RecorderPhase.RECORDING
              ? CASA_TEXTS.stopHint
              : phase === RecorderPhase.IDLE
              ? audioHint({ primary, audios, listingToday: showingSent })
              : PHASE_LINE[phase]
          }
          disabled={
            phase === RecorderPhase.STARTING ||
            phase === RecorderPhase.STOPPING ||
            // Stopping a recording is never held back; starting one waits.
            (phase === RecorderPhase.IDLE && (blocked || report.busy))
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
              {CHECKLIST.map(item => (
                <View key={item} style={styles.point}>
                  <JText role={TextRole.BODY_LG}>
                    {CHECKLIST_TITLES[item]}
                  </JText>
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
                  busy={report.busy || signingOut}
                  onRetry={() => report.retryPending(pending)}
                  onDiscard={() => report.discardPending(pending)}
                />
                <View style={styles.gap} />
              </View>
            ))}
            <View style={styles.row}>
              <View style={styles.half}>
                <BigActionButton
                  label={
                    photos > 0
                      ? CASA_TEXTS.photoWithCount(
                          CASA_COPIED_TEXTS.photo,
                          photos,
                        )
                      : CASA_COPIED_TEXTS.photo
                  }
                  accessibilityHint={photosSavedLine(photos)}
                  singleLine
                  icon="camera"
                  variant={ButtonVariant.OUTLINE}
                  size={ButtonSize.XL}
                  disabled={blocked || report.busy || photosFull}
                  onPress={props.onOpenCamera}
                />
              </View>
              <View style={styles.rowGap} />
              <View style={styles.half}>
                <BigActionButton
                  label={CASA_COPIED_TEXTS.send}
                  singleLine
                  icon="send"
                  variant={
                    report.canSend && primary === PrimaryAction.SEND
                      ? ButtonVariant.FILLED
                      : ButtonVariant.OUTLINE
                  }
                  size={ButtonSize.XL}
                  disabled={signingOut || !report.canSend}
                  onPress={report.send}
                />
              </View>
            </View>

            <View style={styles.cards} testID={CASA_CARDS_TEST_ID}>
              <StatusCard
                variant={CardVariant.PLAIN}
                title={CASA_TEXTS.guideTitle}
                line={CASA_TEXTS.guideLine}
                disabled={signingOut}
                onPress={() => props.onOpenGuide(moment)}
              />
              <View style={styles.gap} />
              <StatusCard
                variant={CardVariant.PLAIN}
                title={CASA_TEXTS.jornadaTitle}
                line={jornadaLine(attendance)}
                disabled={signingOut}
                onPress={props.onOpenAttendance}
              />
              <View style={styles.gap} />
              <StatusCard
                variant={CardVariant.PLAIN}
                title={CASA_TEXTS.avisosTitle}
                line={avisosLine(snapshot)}
                disabled={signingOut}
                onPress={props.onOpenAvisos}
              />
              <View style={styles.gap} />
              <StatusCard
                variant={CardVariant.NAVY}
                title={CASA_TEXTS.recordTitle}
                line={CASA_TEXTS.recordLine}
                disabled={signingOut}
                onPress={props.onOpenRecord}
              />
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}
