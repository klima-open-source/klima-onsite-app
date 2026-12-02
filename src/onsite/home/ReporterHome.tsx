/**
 * The home of whoever reports (residente), wired: the outbox, the report on
 * the phone (`useReport`), the camera and the phone's back. How it looks is
 * `ReporterHomeView`'s. The camera takes the whole screen; ENVIAR turns the
 * home into «Enviado» right where it is. While the microphone is open or the
 * audio is being saved, back keeps the person here and says why; a sign-out
 * first stops and keeps a recording under way. Nothing here is sample data,
 * and ENVIAR never waits for a review, a position or the signal.
 */
import React, { useEffect, useState } from 'react';
import { BackHandler, StatusBar } from 'react-native';
import { logger } from '~/core/logger';
import type { ReportMoment } from '~/features/reports/types';
import { MediaKind } from '~/features/reports/types';
import type { User } from '~/types/user';
import { JORNADA_COLORS } from '../../ui/tokens';
import { useOutbox } from '../outbox/useOutbox';
import { PhotoCaptureScreen } from '../report/PhotoCaptureScreen';
import type { AttendanceSummary } from './casa';
import type { HomeProject } from './my-project';
import { ReporterHomeView } from './ReporterHomeView';
import { useBeforeSignOut } from './sign-out';
import { useProjectHold } from './use-my-project';
import { CASA_COPIED_TEXTS } from './texts';
import { RecorderPhase, useReport } from './use-report';
import type { ReportDeps } from './use-report';

const LOG_SCOPE = 'report';

/** Why the home cannot be left while the recorder is busy (the web's `leaveBlockReason`). */
const LEAVE_LINE: Record<Exclude<RecorderPhase, RecorderPhase.IDLE>, string> = {
  [RecorderPhase.STARTING]: CASA_COPIED_TEXTS.finishRecording,
  [RecorderPhase.RECORDING]: CASA_COPIED_TEXTS.finishRecording,
  [RecorderPhase.STOPPING]: CASA_COPIED_TEXTS.waitForAudio,
};

export interface ReporterHomeProps {
  user: User;
  project: HomeProject;
  attendance: AttendanceSummary | null;
  /** Signing out: «Cerrando sesión…», and nothing on the home takes a tap. */
  signingOut: boolean;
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

export function ReporterHome(props: ReporterHomeProps): React.JSX.Element {
  const { project } = props;
  const outbox = useOutbox();
  const report = useReport({
    ownerId: props.user.id,
    projectId: project.id,
    outbox,
    deps: props.deps,
  });
  const [camera, setCamera] = useState(false);
  const { tell, phase } = report;

  useBeforeSignOut(report.finishCaptures);
  // A report on screen (or the camera open for one) holds the project: a change the
  // server made waits until it is sent or let go. A tap that starts a capture holds at once.
  const holdNow = useProjectHold(
    camera ||
      report.busy ||
      phase !== RecorderPhase.IDLE ||
      report.pendings.length > 0 ||
      (report.inProgress?.media.length ?? 0) > 0,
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

  if (camera) {
    const media = report.inProgress?.media ?? [];
    return (
      <>
        <StatusBar
          barStyle="light-content"
          backgroundColor={JORNADA_COLORS.camaraFondo}
        />
        <PhotoCaptureScreen
          photosSoFar={
            media.filter(item => item.kind === MediaKind.PHOTO).length
          }
          onPhoto={(photo, openedAt) => {
            report.keepPhoto(photo, openedAt);
            setCamera(false);
          }}
          onClose={() => setCamera(false)}
        />
      </>
    );
  }

  return (
    <ReporterHomeView
      project={project}
      attendance={props.attendance}
      snapshot={outbox.snapshot}
      report={{
        ...report,
        toggleRecording: () => {
          if (phase === RecorderPhase.IDLE) holdNow();
          report.toggleRecording();
        },
      }}
      signingOut={props.signingOut}
      notice={props.notice}
      onOpenCamera={() => {
        holdNow();
        setCamera(true);
      }}
      onSendNow={() => {
        outbox.sendNow().catch(err => logger.error(LOG_SCOPE, err));
      }}
      onOpenAttendance={props.onOpenAttendance}
      onOpenGuide={props.onOpenGuide}
      onOpenAvisos={props.onOpenAvisos}
      onOpenRecord={props.onOpenRecord}
    />
  );
}
