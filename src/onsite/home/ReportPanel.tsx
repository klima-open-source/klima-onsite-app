/**
 * The pieces of a screen that records a report, the same on every home that
 * has one (the resident's and the SST's, and the store's report screen):
 * the bands under the header, AUDIO with the status line, the captures the
 * phone could not keep, FOTO and ENVIAR on one row, and — after ENVIAR — how
 * the report stands and what the review heard. Only what they are given: the
 * screen that wires them gives the outbox, the report and the person.
 * Nothing here is sample data.
 */
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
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
import { BandTone, StatusBand } from '../../ui/StatusBand';
import { SyncBanner } from '../../ui/SyncBanner';
import { JORNADA_SPACE, TextRole } from '../../ui/tokens';
import { OutboxProblemKind } from '../outbox/outbox-controller';
import type { OutboxSnapshot } from '../outbox/outbox-controller';
import type { PendingCapture } from '../report/capture-keeper';
import { CAPTURE_COPIED_TEXTS } from '../report/texts';
import {
  capturedLine,
  heardOf,
  pendingChoices,
  SENT_TITLE,
  SentState,
} from './casa';
import { CASA_COPIED_TEXTS, CASA_TEXTS, SESSION_TEXTS } from './texts';
import { RecorderPhase } from './use-report';
import type { ReportView } from './use-report';

/** The status line is always two lines tall, said or not: AUDIO never moves. */
const STATUS_LINE_HEIGHT = 48;

const styles = StyleSheet.create({
  gap: { height: JORNADA_SPACE.md },
  status: {
    minHeight: STATUS_LINE_HEIGHT,
    justifyContent: 'center',
    marginVertical: JORNADA_SPACE.sm,
  },
  row: { flexDirection: 'row' },
  half: { flex: 1 },
  rowGap: { width: JORNADA_SPACE.lg },
  actions: { marginTop: JORNADA_SPACE.sm },
});

/** What the header and AUDIO say while the recorder is busy. */
export const PHASE_LINE: Record<
  Exclude<RecorderPhase, RecorderPhase.IDLE>,
  string
> = {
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

/**
 * The captures of this person the phone could not keep, oldest first, each
 * with what its reason allows: under AUDIO on the report, and on the store's
 * home too, so «Reintentar» and «Descartar» are never a screen away.
 */
export function PendingCards(props: {
  report: ReportView;
  signingOut: boolean;
}): React.JSX.Element {
  const { report, signingOut } = props;
  return (
    <>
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
    </>
  );
}

/**
 * After ENVIAR: how the report stands and, once the review heard it, what it
 * heard and what it missed — with the titles of the list its points belong to.
 */
export function SentCards(props: {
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
                {CASA_TEXTS.toldAll[heard.type]}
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

function bandOf(snapshot: OutboxSnapshot): ScreenBand | null {
  return screenBand({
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
}

/**
 * The attendance's «Sincronización pendiente» banner, for the reports waiting
 * on this phone: «Por enviar» (or «Enviando…» while they go out) and «N
 * reportes guardados. Salen solos cuando haya señal.». Not drawn when the
 * stuck band above already says it with its «Enviar ahora», nor with nothing
 * waiting.
 */
export function SyncNotice(props: {
  snapshot: OutboxSnapshot;
}): React.JSX.Element | null {
  const { snapshot } = props;
  if (snapshot.pendingMine === 0 || bandOf(snapshot) === ScreenBand.STUCK) {
    return null;
  }
  return (
    <SyncBanner
      title={
        snapshot.sendingNow
          ? CASA_COPIED_TEXTS.sending
          : CASA_TEXTS.pendingTitle
      }
      line={CASA_TEXTS.reportsKept(snapshot.pendingMine)}
    />
  );
}

/**
 * Under the header: «Cerrando sesión…» or the room's own band (a newer
 * version), then a report the server refused («Ver» opens Avisos) or reports
 * stuck with signal («Enviar ahora»).
 */
export function ReportBands(props: {
  snapshot: OutboxSnapshot;
  signingOut: boolean;
  recording: boolean;
  notice?: React.ReactNode;
  onOpenAvisos: () => void;
  onSendNow: () => void;
}): React.JSX.Element {
  const { snapshot, signingOut } = props;
  const band = bandOf(snapshot);
  return (
    <>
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
              disabled: props.recording || signingOut,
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
    </>
  );
}

/**
 * AUDIO, and under it: while the recorder is busy, the status line and
 * `whileRecording` (what to tell); otherwise the status line, the captures
 * the phone could not keep and FOTO / ENVIAR on one row. One thing is filled
 * at a time: AUDIO until something is said, then ENVIAR. `listingToday`: the
 * report just sent is on screen, so AUDIO starts a new one.
 */
export function ReportPanel(props: {
  report: ReportView;
  signingOut: boolean;
  listingToday: boolean;
  whileRecording: React.ReactNode;
  onOpenCamera: () => void;
}): React.JSX.Element {
  const { report, signingOut, listingToday } = props;
  const { phase } = report;
  const media = report.inProgress?.media ?? [];
  const photos = media.filter(item => item.kind === MediaKind.PHOTO).length;
  const audios = media.filter(item => item.kind === MediaKind.AUDIO).length;
  const said = !!report.inProgress && hasSomethingSaid(report.inProgress);
  const photosFull = photos >= MAX_PHOTOS_PER_REPORT;
  const primary = primaryAction({ said, review: null });
  const statusLine =
    report.problem ??
    (photosFull ? PHOTOS_FULL_LINE : null) ??
    savedLine(media);
  const blocked = signingOut || report.pendings.length > 0;

  return (
    <>
      <RecordButton
        recording={phase === RecorderPhase.RECORDING}
        quiet={primary === PrimaryAction.SEND && !listingToday}
        label={
          phase === RecorderPhase.RECORDING
            ? formatClock(report.recordingSeconds)
            : CASA_COPIED_TEXTS.audio
        }
        sublabel={
          phase === RecorderPhase.RECORDING
            ? CASA_TEXTS.stopHint
            : phase === RecorderPhase.IDLE
            ? audioHint({ primary, audios, listingToday })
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

      {phase !== RecorderPhase.IDLE ? (
        <>
          <View style={styles.status}>
            <JText role={TextRole.BODY} accessibilityLiveRegion="polite">
              {report.problem ?? CASA_TEXTS.keptWhileTalking}
            </JText>
          </View>
          {props.whileRecording}
        </>
      ) : (
        <>
          <View style={styles.status}>
            <JText role={TextRole.BODY} accessibilityLiveRegion="polite">
              {statusLine}
            </JText>
          </View>
          <PendingCards report={report} signingOut={signingOut} />
          <View style={styles.row}>
            <View style={styles.half}>
              <BigActionButton
                label={
                  photos > 0
                    ? CASA_TEXTS.photoWithCount(CASA_COPIED_TEXTS.photo, photos)
                    : CASA_COPIED_TEXTS.photo
                }
                accessibilityHint={photosSavedLine(photos)}
                singleLine
                soft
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
                soft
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
        </>
      )}
    </>
  );
}
