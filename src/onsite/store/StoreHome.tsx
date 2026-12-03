/**
 * The storekeeper's home, wired: the outbox, the store's report on the phone,
 * the camera and the phone's back (`useReportHome`), as on the resident's
 * home. «REPORTE DE AUDIO» opens the report's screen in place, over the home
 * — the same report, recorder and captures whether it is open or not, so
 * nothing in progress is lost by going back and forth. ENVIAR there goes back
 * home, which says how the report stands; back (the arrow or the phone's)
 * goes home too, except while the microphone is open or the audio is being
 * saved: then it says why and stays. The report's screen open, even empty,
 * holds the project and the home, as the camera does. Nothing here is sample
 * data.
 */
import React, { useCallback, useContext, useEffect, useState } from 'react';
import { BackHandler } from 'react-native';
import { NavigationContext } from '@react-navigation/native';
import { useJornada } from '../day/use-jornada';
import { useMyRequests } from '../notices/use-my-requests';
import { useMyOnTime } from '../on-time/use-my-on-time';
import { photoDayViewOf } from '../photo-day/photo-day-view';
import { scheduleHomeViewOf } from '../schedule/schedule-view';
import { useMySchedule } from '../schedule/use-my-schedule';
import { usePhotoDay } from '../photo-day/use-photo-day';
import type { ReporterHomeProps } from '../home/ReporterHome';
import { ReportCamera, useReportHome } from '../home/use-report-home';
import { StoreHomeView } from './StoreHomeView';
import { StoreReportScreen } from './StoreReportScreen';

export type StoreHomeProps = Omit<ReporterHomeProps, 'type'>;

export function StoreHome(props: StoreHomeProps): React.JSX.Element {
  const [reportOpen, setReportOpen] = useState(false);
  const home = useReportHome({
    user: props.user,
    project: props.project,
    deps: props.deps,
    onSent: () => setReportOpen(false),
    reportOpen,
  });
  const { report, leaveLine } = home;
  const { jornada } = useJornada();
  const { changed } = useMyRequests();
  const onTime = useMyOnTime();
  const schedule = scheduleHomeViewOf(
    useMySchedule(),
    props.onOpenSchedule,
    true,
  );
  const photoDay = photoDayViewOf(usePhotoDay(), props.onOpenPhoto);
  const { tell } = report;

  const leaveReport = useCallback(() => {
    if (leaveLine) tell(leaveLine);
    else setReportOpen(false);
  }, [leaveLine, tell]);

  // Android's back on the report's screen: home, unless the recording comes first. With a
  // screen opened over the home (the guide, Avisos), back is that screen's: the stack's.
  const navigation = useContext(NavigationContext);
  useEffect(() => {
    if (!reportOpen) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (navigation && !navigation.isFocused()) return false;
      leaveReport();
      return true;
    });
    return () => sub.remove();
  }, [reportOpen, leaveReport, navigation]);

  if (home.cameraOpen) {
    return <ReportCamera report={report} onDone={home.closeCamera} />;
  }

  if (reportOpen) {
    return (
      <StoreReportScreen
        project={props.project}
        snapshot={home.snapshot}
        report={report}
        signingOut={props.signingOut}
        notice={props.notice}
        onBack={leaveReport}
        onOpenCamera={home.openCamera}
        onSendNow={home.sendNow}
        onOpenAvisos={props.onOpenAvisos}
        onOpenGuide={props.onOpenGuide}
      />
    );
  }

  return (
    <StoreHomeView
      user={props.user}
      project={props.project}
      attendance={props.attendance}
      jornada={jornada}
      onTime={onTime.copy?.count ?? null}
      snapshot={home.snapshot}
      resolved={changed}
      report={report}
      signingOut={props.signingOut}
      notice={props.notice}
      schedule={schedule}
      photoDay={photoDay}
      onOpenReport={() => setReportOpen(true)}
      onSendNow={home.sendNow}
      onOpenJornada={props.onOpenJornada}
      onOpenAvisos={props.onOpenAvisos}
      onOpenRecord={props.onOpenRecord}
    />
  );
}
