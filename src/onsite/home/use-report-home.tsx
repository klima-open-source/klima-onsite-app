/**
 * What every home that records a report wires the same way — the resident's,
 * the SST's and the storekeeper's: the outbox, the report on the phone
 * (`useReport`), the camera, the hold on what the home is built from, and the
 * phone's back. While the microphone is open or the audio is being saved,
 * back keeps the person where they are and says why; a sign-out first stops
 * and keeps a recording under way. A report on screen (its own screen or the
 * camera open for one, or «Enviado» just shown) holds the project and the
 * home: a change the server made waits until it is sent or let go, and the
 * person has seen it was sent; a tap that starts a capture holds at once. A
 * capture under way (the microphone opening, open or saving; the camera open;
 * a photo being kept) is the strongest hold: the farm-entry record shows no
 * system dialog until it is over.
 */
import { ownerKeyOf } from '../auth/session-kind';
import React, { useEffect, useState } from 'react';
import { BackHandler, StatusBar } from 'react-native';
import { logger } from '~/core/logger';
import { MediaKind } from '~/features/reports/types';
import type { User } from '~/types/user';
import { JORNADA_COLORS } from '../../ui/tokens';
import type { OutboxSnapshot } from '../outbox/outbox-controller';
import { useOutbox } from '../outbox/useOutbox';
import { PhotoCaptureScreen } from '../report/PhotoCaptureScreen';
import type { HomeProject } from './my-project';
import { useBeforeSignOut } from './sign-out';
import { CASA_COPIED_TEXTS } from './texts';
import { HomeHold, useProjectHold } from './use-my-project';
import { RecorderPhase, useReport } from './use-report';
import type { ReportDeps, ReportView } from './use-report';

const LOG_SCOPE = 'report';

/**
 * After ENVIAR the home keeps holding this long, so «Enviado» is seen before
 * a change of project or role that waited swaps the home.
 */
export const SENT_CARD_HOLD_MS = 15_000;

/**
 * Something still being kept or finished (`report.busy`) once the microphone
 * and the camera are closed counts as a capture under way at most this long:
 * a keep that hangs (a native file step with no deadline) never pauses the
 * farm-entry record for good. Nothing can be recording then — AUDIO and FOTO
 * wait for the keep — and the project and the role stay held while it runs.
 */
export const KEEP_HOLD_MAX_MS = 60_000;

/** Why a screen cannot be left while the recorder is busy (the web's `leaveBlockReason`). */
const LEAVE_LINE: Record<Exclude<RecorderPhase, RecorderPhase.IDLE>, string> = {
  [RecorderPhase.STARTING]: CASA_COPIED_TEXTS.finishRecording,
  [RecorderPhase.RECORDING]: CASA_COPIED_TEXTS.finishRecording,
  [RecorderPhase.STOPPING]: CASA_COPIED_TEXTS.waitForAudio,
};

interface ReportHome {
  /** The report, with AUDIO holding the home from its tap. */
  report: ReportView;
  snapshot: OutboxSnapshot;
  cameraOpen: boolean;
  openCamera(): void;
  closeCamera(): void;
  sendNow(): void;
  /** Why the screen cannot be left now (the recorder is busy); null when it can. */
  leaveLine: string | null;
}

export function useReportHome(input: {
  user: User;
  project: HomeProject;
  deps?: ReportDeps;
  onSent?: () => void;
  /** The report's own screen is open over the home (the store's): it holds as the camera does. */
  reportOpen?: boolean;
}): ReportHome {
  const outbox = useOutbox();
  const [sentAt, setSentAt] = useState<number | null>(null);
  const report = useReport({
    ownerId: ownerKeyOf({ user: input.user }) ?? input.user.id,
    projectId: input.project.id,
    outbox,
    deps: input.deps,
    onSent: () => {
      setSentAt(Date.now());
      input.onSent?.();
    },
  });
  const [cameraOpen, setCameraOpen] = useState(false);
  const { tell, phase } = report;

  // «Enviado» on screen: held for a moment, then let go.
  useEffect(() => {
    if (sentAt === null) return undefined;
    const timer = setTimeout(() => setSentAt(null), SENT_CARD_HOLD_MS);
    return () => clearTimeout(timer);
  }, [sentAt]);

  // Only keeping or finishing, nothing recording and no camera: a capture under way for a bounded time.
  const keepingOnly =
    report.busy && phase === RecorderPhase.IDLE && !cameraOpen;
  const [keepHoldOver, setKeepHoldOver] = useState(false);
  useEffect(() => {
    if (!keepingOnly) return undefined;
    const timer = setTimeout(() => setKeepHoldOver(true), KEEP_HOLD_MAX_MS);
    return () => {
      clearTimeout(timer);
      setKeepHoldOver(false);
    };
  }, [keepingOnly]);

  useBeforeSignOut(report.finishCaptures);
  const capturing =
    cameraOpen ||
    phase !== RecorderPhase.IDLE ||
    (report.busy && !keepHoldOver);
  const reportOnScreen =
    input.reportOpen === true ||
    sentAt !== null ||
    report.busy ||
    report.pendings.length > 0 ||
    (report.inProgress?.media.length ?? 0) > 0;
  const holdNow = useProjectHold(
    capturing
      ? HomeHold.CAPTURE
      : reportOnScreen
      ? HomeHold.REPORT
      : HomeHold.NONE,
  );

  // Android's back while the microphone is open or the audio is being saved: the recording comes first.
  useEffect(() => {
    if (phase === RecorderPhase.IDLE) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      tell(LEAVE_LINE[phase]);
      return true;
    });
    return () => sub.remove();
  }, [phase, tell]);

  return {
    report: {
      ...report,
      toggleRecording: () => {
        if (phase === RecorderPhase.IDLE) holdNow();
        report.toggleRecording();
      },
    },
    snapshot: outbox.snapshot,
    cameraOpen,
    openCamera: () => {
      holdNow();
      setCameraOpen(true);
    },
    closeCamera: () => setCameraOpen(false),
    sendNow: () => {
      outbox.sendNow().catch(err => logger.error(LOG_SCOPE, err));
    },
    leaveLine: phase === RecorderPhase.IDLE ? null : LEAVE_LINE[phase],
  };
}

/** The camera over the whole screen, for the report: a photo taken goes in it, and either way the screen comes back. */
export function ReportCamera(props: {
  report: ReportView;
  onDone: () => void;
}): React.JSX.Element {
  const { report, onDone } = props;
  const media = report.inProgress?.media ?? [];
  return (
    <>
      <StatusBar
        barStyle="light-content"
        backgroundColor={JORNADA_COLORS.camaraFondo}
      />
      <PhotoCaptureScreen
        photosSoFar={media.filter(item => item.kind === MediaKind.PHOTO).length}
        onPhoto={(photo, openedAt) => {
          report.keepPhoto(photo, openedAt);
          onDone();
        }}
        onClose={onDone}
      />
    </>
  );
}
