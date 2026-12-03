/**
 * The home of whoever reports from it — the resident, or the SST with the
 * points of safety (`type`) — wired: the outbox, the report on the phone,
 * the camera and the phone's back (`useReportHome`). How it looks is
 * `ReporterHomeView`'s. The camera takes the whole screen; ENVIAR turns the
 * home into «Enviado» right where it is. Nothing here is sample data, and
 * ENVIAR never waits for a review, a position or the signal.
 */
import React from 'react';
import type { ReportMoment, ReportType } from '~/features/reports/types';
import type { User } from '~/types/user';
import { useJornada } from '../day/use-jornada';
import { useMyRequests } from '../notices/use-my-requests';
import { useMyOnTime } from '../on-time/use-my-on-time';
import { usePhotoDay } from '../photo-day/use-photo-day';
import { photoDayViewOf } from '../photo-day/photo-day-view';
import { scheduleHomeViewOf } from '../schedule/schedule-view';
import { useMySchedule } from '../schedule/use-my-schedule';
import type { PhotoFlowMode } from '../photo-day/photo-day';
import type { AttendanceSummary } from './casa';
import type { ReporterType } from './homes';
import type { HomeProject } from './my-project';
import { ReporterHomeView } from './ReporterHomeView';
import type { ReportDeps } from './use-report';
import { ReportCamera, useReportHome } from './use-report-home';

export interface ReporterHomeProps {
  /** Whose report the home records: the site's (resident) or the SST's. */
  type: ReporterType;
  user: User;
  project: HomeProject;
  attendance: AttendanceSummary | null;
  /** Signing out: «Cerrando sesión…», and nothing on the home takes a tap. */
  signingOut: boolean;
  onOpenJornada: () => void;
  onOpenGuide: (moment: ReportMoment, type: ReportType) => void;
  onOpenAvisos: () => void;
  onOpenRecord: () => void;
  /** «Cómo va la obra»: where its card leads. */
  onOpenSchedule: () => void;
  /** «Foto del día»: where its card leads. */
  onOpenPhoto: (mode: PhotoFlowMode) => void;
  /** A band of the room around it (a newer version), under the header. */
  notice?: React.ReactNode;
  /** Tests give their own outbox folder and recorder parts. */
  deps?: ReportDeps;
}

/** Where a home's cards lead: given by the navigator. */
export type HomeNavigation = Pick<
  ReporterHomeProps,
  | 'onOpenJornada'
  | 'onOpenGuide'
  | 'onOpenAvisos'
  | 'onOpenRecord'
  | 'onOpenSchedule'
  | 'onOpenPhoto'
>;

export function ReporterHome(props: ReporterHomeProps): React.JSX.Element {
  const home = useReportHome({
    user: props.user,
    project: props.project,
    deps: props.deps,
  });
  const { jornada } = useJornada();
  const { changed } = useMyRequests();
  const onTime = useMyOnTime();
  const schedule = scheduleHomeViewOf(useMySchedule(), props.onOpenSchedule);
  const photoDay = photoDayViewOf(usePhotoDay(), props.onOpenPhoto);

  if (home.cameraOpen) {
    return <ReportCamera report={home.report} onDone={home.closeCamera} />;
  }

  return (
    <ReporterHomeView
      type={props.type}
      user={props.user}
      project={props.project}
      attendance={props.attendance}
      jornada={jornada}
      onTime={onTime.copy?.count ?? null}
      snapshot={home.snapshot}
      resolved={changed}
      report={home.report}
      signingOut={props.signingOut}
      notice={props.notice}
      schedule={schedule}
      photoDay={photoDay}
      onOpenCamera={home.openCamera}
      onSendNow={home.sendNow}
      onOpenJornada={props.onOpenJornada}
      onOpenGuide={props.onOpenGuide}
      onOpenAvisos={props.onOpenAvisos}
      onOpenRecord={props.onOpenRecord}
    />
  );
}
