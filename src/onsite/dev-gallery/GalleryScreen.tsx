/**
 * «Galería de pantallas», development builds only: the real screens of Klima
 * for a signed-in reporter — the resident, the SST, the storekeeper — which an
 * emulator cannot reach without an account, each with fixed sample data and
 * under a banner that says so.
 * Opened from its row of the diagnostics (`GalleryRow`) on its own route
 * (`GALLERY_ROUTE`): this file is the shell's only door, required only when
 * `__DEV__`, so a release bundle carries none of it — not even its name. Its screens are the pure views: nothing
 * here touches `onsite.db`, the recorder, the camera, the network or the
 * Keychain, and every button does nothing — but the storekeeper's «REPORTE DE
 * AUDIO», which opens the store's report over the home, as the real one does
 * (its arrow and the phone's back come home).
 */
import React, { useEffect, useState } from 'react';
import { BackHandler, ScrollView, StyleSheet, View } from 'react-native';
import {
  SafeAreaInsetsContext,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { ReportMoment, ReportType } from '~/features/reports/types';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { JText } from '../../ui/JText';
import { MenuRow, MenuRowRole } from '../../ui/MenuRow';
import { ScreenHeader } from '../../ui/ScreenHeader';
import {
  JORNADA_BORDER,
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import type { MonthOnTime } from '~/features/ranking/types';
import type { MyBlocker } from '~/features/reports/types';
import type { Jornada } from '../../day/month-overtime';
import { WaitingKind } from '../account/account-phase';
import { ClaimantLock } from '../account/claimant-lock';
import { ClaimView } from '../account/ClaimView';
import { LockedView } from '../account/LockedView';
import {
  ClaimStage,
  EMPTY_CLAIM_FORM,
  refusalLine,
} from '../account/claim-form';
import type { ClaimForm } from '../account/claim-form';
import { ClaimRefusal } from '../account/claim-gateway';
import { WaitingMessage } from '../account/use-waiting';
import { WaitingView } from '../account/WaitingView';
import { recordLine } from '../day/jornada-lines';
import { JornadaView } from '../day/JornadaScreen';
import { AvisosView } from '../home/AvisosScreen';
import { GuideScreen } from '../home/GuideScreen';
import { MyAccountView } from '../home/MyAccountScreen';
import { MyRecordScreen } from '../home/MyRecordScreen';
import { ProjectLoadingScreen } from '../home/ProjectLoadingScreen';
import { ProjectProblem } from '../home/use-my-project';
import type { ReporterType } from '../home/homes';
import { ReporterHomeView } from '../home/ReporterHomeView';
import type { ReportView } from '../home/use-report';
import { WhatWeRecordScreen } from '../home/WhatWeRecordScreen';
import { menuItems } from '../menu/menu';
import { NATIVE_SCREENS } from '../navigation/native-screens';
import { onTimeShown } from '../on-time/on-time';
import type { OutboxSnapshot } from '../outbox/outbox-controller';
import {
  PresenceChoice,
  PresenceIntroStep,
} from '../presence/presence-controller';
import { PresenceIntroScreen } from '../presence/PresenceIntroScreen';
import { PendingReason } from '../report/capture-keeper';
import { EntryScreen } from '../../shell/EntryScreen';
import { RenameNoticeSheet } from '../../shell/RenameNotice';
import { StoreHomeView } from '../store/StoreHomeView';
import { StoreReportScreen } from '../store/StoreReportScreen';
import {
  QUIET_OUTBOX,
  REFUSED_OUTBOX,
  reportWithPending,
  SAMPLE_ATTENDANCE,
  SAMPLE_CLAIM,
  SAMPLE_DAY,
  SAMPLE_JORNADAS,
  SAMPLE_ON_TIME,
  SAMPLE_REQUESTS,
  SAMPLE_RESOLVED,
  SAMPLE_PROJECT,
  SAMPLE_USER_OF,
  SAMPLE_REPORTS,
  SAMPLE_STORE_ATTENDANCE,
  SAMPLE_USER,
  STUCK_OUTBOX,
  UNREAD_OUTBOX,
} from './samples';
import { GALLERY_TEXTS } from './texts';

const noop = () => undefined;
const noopAsync = async () => undefined;

function claim(
  stage: ClaimStage,
  options: { form?: ClaimForm; notice?: string | null } = {},
): React.JSX.Element {
  return (
    <ClaimView
      controller={{
        stage,
        profile: SAMPLE_CLAIM.profile,
        consent: SAMPLE_CLAIM.consent,
        form: options.form ?? EMPTY_CLAIM_FORM,
        problems: {},
        notice: options.notice ?? null,
        busy: false,
        setCompany: noop,
        setRole: noop,
        setCode: noop,
        setConsent: noop,
        submit: noopAsync,
      }}
      onBack={noop}
      onOpenAttendance={noop}
      onOffice={noop}
    />
  );
}

function locked(
  lock: Exclude<ClaimantLock, ClaimantLock.OPEN | ClaimantLock.CHECKING>,
): React.JSX.Element {
  return (
    <LockedView
      lock={lock}
      ownerName={SAMPLE_CLAIM.profile.name}
      onOpenAttendance={noop}
      onLeave={noop}
    />
  );
}

function waiting(
  kind: WaitingKind,
  message: WaitingMessage | null = null,
): React.JSX.Element {
  return (
    <WaitingView
      kind={kind}
      controller={{
        message,
        asking: false,
        cancelling: false,
        leaving: false,
        askAgain: noopAsync,
        cancelRequest: noopAsync,
        leave: noopAsync,
      }}
      onMarkAttendance={noop}
      onSendAgain={noop}
    />
  );
}

function presenceIntro(
  step: PresenceIntroStep.INTRO | PresenceIntroStep.BACKGROUND,
  withAppClosed: boolean,
): React.JSX.Element {
  return (
    <PresenceIntroScreen
      step={step}
      withAppClosed={withAppClosed}
      onContinue={noopAsync}
      onNotNow={noop}
      onBackground={noop}
    />
  );
}

function whatWeRecordWith(choice: PresenceChoice): React.JSX.Element {
  return (
    <WhatWeRecordScreen
      onBack={noop}
      presence={{
        choice,
        onTurnOn: noop,
        onTurnOff: noop,
        onOpenSettings: noop,
      }}
    />
  );
}

/** The gallery's route in the shell's stack (development builds only). */
export const GALLERY_ROUTE = 'Galeria';
export type GalleryRoute = typeof GALLERY_ROUTE;

/** The row of the diagnostics that opens the gallery. */
export function GalleryRow(props: { onPress: () => void }): React.JSX.Element {
  return (
    <MenuRow
      icon="layout"
      label={GALLERY_TEXTS.title}
      detail={GALLERY_TEXTS.rowDetail}
      role={MenuRowRole.BUTTON}
      onPress={props.onPress}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  list: { paddingHorizontal: SCREEN_GUTTER },
  banner: {
    backgroundColor: JORNADA_COLORS.aviso,
    paddingHorizontal: SCREEN_GUTTER,
    paddingBottom: JORNADA_SPACE.xs,
    borderBottomWidth: JORNADA_BORDER.control,
    borderBottomColor: JORNADA_COLORS.avisoBorde,
  },
  fill: { flex: 1 },
});

function home(
  report: ReportView,
  snapshot: OutboxSnapshot = QUIET_OUTBOX,
  signingOut = false,
  type: ReporterType = ReportType.SITE,
  jornada: Jornada | null = null,
  resolved: readonly MyBlocker[] = [],
  onTime: MonthOnTime | null = null,
): React.JSX.Element {
  return (
    <ReporterHomeView
      type={type}
      user={SAMPLE_USER_OF[type]}
      project={SAMPLE_PROJECT}
      attendance={SAMPLE_ATTENDANCE}
      jornada={jornada}
      onTime={onTime}
      snapshot={snapshot}
      resolved={resolved}
      report={report}
      signingOut={signingOut}
      onOpenCamera={noop}
      onSendNow={noop}
      onOpenJornada={noop}
      onOpenGuide={noop}
      onOpenAvisos={noop}
      onOpenRecord={noop}
    />
  );
}

/** The storekeeper's home: «REPORTE DE AUDIO» opens the store's report in place; its arrow and the phone's back come home. */
function StoreHomeSample(props: {
  report: ReportView;
  jornada: Jornada | null;
  onTime: MonthOnTime | null;
}): React.JSX.Element {
  const [reportOpen, setReportOpen] = useState(false);
  useEffect(() => {
    if (!reportOpen) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setReportOpen(false);
      return true;
    });
    return () => sub.remove();
  }, [reportOpen]);
  if (reportOpen) {
    return storeReport(props.report, () => setReportOpen(false));
  }
  return (
    <StoreHomeView
      user={SAMPLE_USER_OF[ReportType.STORE]}
      project={SAMPLE_PROJECT}
      attendance={SAMPLE_STORE_ATTENDANCE}
      jornada={props.jornada}
      onTime={props.onTime}
      snapshot={QUIET_OUTBOX}
      resolved={[]}
      report={props.report}
      signingOut={false}
      onOpenReport={() => setReportOpen(true)}
      onSendNow={noop}
      onOpenJornada={noop}
      onOpenAvisos={noop}
      onOpenRecord={noop}
    />
  );
}

function storeHome(
  report: ReportView,
  jornada: Jornada | null = null,
  onTime: MonthOnTime | null = null,
): React.JSX.Element {
  return <StoreHomeSample report={report} jornada={jornada} onTime={onTime} />;
}

function myRecord(
  record: string | null,
  onTime: { line: string; copy: string | null } | null,
): React.JSX.Element {
  return (
    <MyRecordScreen
      record={record}
      onTime={onTime}
      onBack={noop}
      onOpenWhatWeRecord={noop}
      onOpenAccount={noop}
    />
  );
}

function jornadaScreen(
  jornada: Jornada | null,
  attendance = SAMPLE_ATTENDANCE,
): React.JSX.Element {
  return (
    <JornadaView
      jornada={jornada}
      today={SAMPLE_DAY}
      attendance={attendance}
      onMark={noop}
      onBack={noop}
    />
  );
}

function storeReport(
  report: ReportView,
  onBack: () => void = noop,
): React.JSX.Element {
  return (
    <StoreReportScreen
      project={SAMPLE_PROJECT}
      snapshot={QUIET_OUTBOX}
      report={report}
      signingOut={false}
      onBack={onBack}
      onOpenCamera={noop}
      onSendNow={noop}
      onOpenAvisos={noop}
      onOpenGuide={noop}
    />
  );
}

/** Every state the gallery shows, by name; `back` returns to the list (for a sheet that covers the banner). */
const STATES: ReadonlyArray<{
  title: string;
  render: (back: () => void) => React.JSX.Element;
}> = [
  { title: 'Casa · en reposo', render: () => home(SAMPLE_REPORTS.idle) },
  { title: 'Casa · grabando', render: () => home(SAMPLE_REPORTS.recording) },
  {
    title: 'Casa · guardando el audio',
    render: () => home(SAMPLE_REPORTS.savingAudio),
  },
  {
    title: 'Casa · capturado sin enviar',
    render: () => home(SAMPLE_REPORTS.captured),
  },
  {
    title: 'Casa · enviado, sin señal',
    render: () => home(SAMPLE_REPORTS.sentWaiting, STUCK_OUTBOX),
  },
  {
    title: 'Casa · enviado, con lo que oyó la revisión',
    render: () => home(SAMPLE_REPORTS.sentHeard),
  },
  ...Object.values(PendingReason).map(reason => ({
    title: `Casa · captura pendiente (${reason})`,
    render: () => home(reportWithPending(reason)),
  })),
  {
    title: 'Casa · un reporte no se pudo enviar',
    render: () => home(SAMPLE_REPORTS.idle, REFUSED_OUTBOX),
  },
  {
    title: 'Casa · cerrando sesión',
    render: () => home(SAMPLE_REPORTS.idle, QUIET_OUTBOX, true),
  },
  {
    title: 'Buscando tu obra (sin señal)',
    render: () => (
      <ProjectLoadingScreen
        problem={ProjectProblem.NO_CONNECTION}
        signingOut={false}
        onMarkAttendance={noop}
        onSignOut={noop}
      />
    ),
  },
  {
    title: 'Qué contar · mediodía',
    render: () => (
      <GuideScreen
        moment={ReportMoment.MIDDAY}
        type={ReportType.SITE}
        onBack={noop}
      />
    ),
  },
  {
    title: 'Qué contar · cierre',
    render: () => (
      <GuideScreen
        moment={ReportMoment.AFTERNOON}
        type={ReportType.SITE}
        onBack={noop}
      />
    ),
  },
  {
    title: 'Casa de SST · en reposo',
    render: () =>
      home(SAMPLE_REPORTS.idle, QUIET_OUTBOX, false, ReportType.SAFETY),
  },
  {
    title: 'Casa de SST · enviado, con lo que oyó la revisión',
    render: () =>
      home(
        SAMPLE_REPORTS.safetySentHeard,
        QUIET_OUTBOX,
        false,
        ReportType.SAFETY,
      ),
  },
  {
    title: 'Qué contar · seguridad, mañana',
    render: () => (
      <GuideScreen
        moment={ReportMoment.MORNING}
        type={ReportType.SAFETY}
        onBack={noop}
      />
    ),
  },
  {
    title: 'Casa del almacenista',
    render: () => storeHome(SAMPLE_REPORTS.idle),
  },
  {
    title: 'Casa del almacenista · enviado, con lo que oyó la revisión',
    render: () => storeHome(SAMPLE_REPORTS.storeSentHeard),
  },
  {
    title: 'Reporte del almacén',
    render: () => storeReport(SAMPLE_REPORTS.idle),
  },
  {
    title: 'Reporte del almacén · grabando',
    render: () => storeReport(SAMPLE_REPORTS.recording),
  },
  {
    title: 'Qué contar · almacén',
    render: () => (
      <GuideScreen
        moment={ReportMoment.MIDDAY}
        type={ReportType.STORE}
        onBack={noop}
      />
    ),
  },
  {
    title: 'Casa · Jornada sin marcas hoy',
    render: () =>
      home(
        SAMPLE_REPORTS.idle,
        QUIET_OUTBOX,
        false,
        ReportType.SITE,
        SAMPLE_JORNADAS.none,
      ),
  },
  {
    title: 'Casa · Jornada corriendo, con el tiempo extra del mes',
    render: () =>
      home(
        SAMPLE_REPORTS.idle,
        QUIET_OUTBOX,
        false,
        ReportType.SITE,
        SAMPLE_JORNADAS.running,
      ),
  },
  {
    title: 'Casa · Jornada con dos perfiles en el teléfono',
    render: () => (
      <ReporterHomeView
        type={ReportType.SITE}
        user={SAMPLE_USER_OF[ReportType.SITE]}
        project={SAMPLE_PROJECT}
        attendance={{ ...SAMPLE_ATTENDANCE, profiles: 2 }}
        jornada={SAMPLE_JORNADAS.running}
        onTime={null}
        snapshot={QUIET_OUTBOX}
        resolved={[]}
        report={SAMPLE_REPORTS.idle}
        signingOut={false}
        onOpenCamera={noop}
        onSendNow={noop}
        onOpenJornada={noop}
        onOpenGuide={noop}
        onOpenAvisos={noop}
        onOpenRecord={noop}
      />
    ),
  },
  {
    title: 'Casa del almacenista · Jornada cerrada',
    render: () => storeHome(SAMPLE_REPORTS.idle, SAMPLE_JORNADAS.closed),
  },
  {
    title: 'Jornada · corriendo',
    render: () => jornadaScreen(SAMPLE_JORNADAS.running),
  },
  {
    title: 'Jornada · día cerrado',
    render: () => jornadaScreen(SAMPLE_JORNADAS.closed),
  },
  {
    title: 'Jornada · sin marcas',
    render: () => jornadaScreen(SAMPLE_JORNADAS.none),
  },
  {
    title: 'Jornada · sin cara inscrita',
    render: () =>
      jornadaScreen(null, {
        ...SAMPLE_ATTENDANCE,
        profiles: 0,
        ownerPersonaId: null,
        ownerName: null,
      }),
  },
  {
    title: 'Avisos · por enviar',
    render: () => (
      <AvisosView
        snapshot={STUCK_OUTBOX}
        requests={SAMPLE_REQUESTS.fresh}
        onSendNow={noop}
        onBack={noop}
      />
    ),
  },
  {
    title: 'Avisos · todo enviado',
    render: () => (
      <AvisosView
        snapshot={QUIET_OUTBOX}
        requests={SAMPLE_REQUESTS.fresh}
        onSendNow={noop}
        onBack={noop}
      />
    ),
  },
  {
    title: 'Avisos · sin leer todavía',
    render: () => (
      <AvisosView
        snapshot={UNREAD_OUTBOX}
        requests={SAMPLE_REQUESTS.looking}
        onSendNow={noop}
        onBack={noop}
      />
    ),
  },
  {
    title: 'Avisos · lo que pediste, sin señal (la copia guardada)',
    render: () => (
      <AvisosView
        snapshot={QUIET_OUTBOX}
        requests={SAMPLE_REQUESTS.kept}
        onSendNow={noop}
        onBack={noop}
      />
    ),
  },
  {
    title: 'Avisos · todavía no ha pedido nada',
    render: () => (
      <AvisosView
        snapshot={QUIET_OUTBOX}
        requests={SAMPLE_REQUESTS.empty}
        onSendNow={noop}
        onBack={noop}
      />
    ),
  },
  {
    title: 'Casa · Avisos con dos resueltos nuevos',
    render: () =>
      home(
        SAMPLE_REPORTS.idle,
        QUIET_OUTBOX,
        false,
        ReportType.SITE,
        null,
        SAMPLE_RESOLVED,
      ),
  },
  {
    title: 'Mi registro',
    render: () => myRecord(null, null),
  },
  {
    title: 'Mi registro · con el tiempo extra del mes',
    render: () =>
      myRecord(recordLine(SAMPLE_JORNADAS.running, SAMPLE_ATTENDANCE), null),
  },
  {
    title: 'Mi registro · con reportes a tiempo y el tiempo extra del mes',
    render: () =>
      myRecord(
        recordLine(SAMPLE_JORNADAS.running, SAMPLE_ATTENDANCE),
        onTimeShown(SAMPLE_ON_TIME.fresh.copy, SAMPLE_ON_TIME.fresh.fresh),
      ),
  },
  {
    title: 'Mi registro · reportes a tiempo sin señal (la copia guardada)',
    render: () =>
      myRecord(
        null,
        onTimeShown(SAMPLE_ON_TIME.kept.copy, SAMPLE_ON_TIME.kept.fresh),
      ),
  },
  {
    title: 'Casa · Mi registro con reportes a tiempo y el tiempo extra',
    render: () =>
      home(
        SAMPLE_REPORTS.idle,
        QUIET_OUTBOX,
        false,
        ReportType.SITE,
        SAMPLE_JORNADAS.running,
        [],
        SAMPLE_ON_TIME.fresh.copy.count,
      ),
  },
  {
    title: 'Casa · Mi registro sin reportes esperados todavía (sin número)',
    render: () =>
      home(
        SAMPLE_REPORTS.idle,
        QUIET_OUTBOX,
        false,
        ReportType.SITE,
        null,
        [],
        SAMPLE_ON_TIME.nothingExpected.copy.count,
      ),
  },
  {
    title: 'Casa del almacenista · Mi registro con reportes a tiempo',
    render: () =>
      storeHome(SAMPLE_REPORTS.idle, null, SAMPLE_ON_TIME.store.copy.count),
  },
  {
    title: 'Qué registra la app',
    render: () => <WhatWeRecordScreen onBack={noop} />,
  },
  {
    title: 'Qué registra la app · registro de ingreso activado',
    render: () => whatWeRecordWith(PresenceChoice.ON),
  },
  {
    title: 'Qué registra la app · registro de ingreso apagado',
    render: () => whatWeRecordWith(PresenceChoice.OFF),
  },
  {
    title: 'Qué registra la app · registro de ingreso sin permiso de ubicación',
    render: () => whatWeRecordWith(PresenceChoice.ON_WITHOUT_LOCATION),
  },
  {
    title: 'Antes de empezar · con la app cerrada',
    render: () => presenceIntro(PresenceIntroStep.INTRO, true),
  },
  {
    title: 'Antes de empezar · mientras usas la app',
    render: () => presenceIntro(PresenceIntroStep.INTRO, false),
  },
  {
    title: 'Antes de empezar · el paso de ajustes (Android 11+)',
    render: () => presenceIntro(PresenceIntroStep.BACKGROUND, true),
  },
  {
    title: 'Aviso del nombre nuevo (sobre el Login de la asistencia)',
    render: back => <RenameNoticeSheet open onClose={back} />,
  },
  {
    title:
      'Inicio · invitación a activar la cuenta (ya hay perfil de asistencia)',
    render: () => (
      <EntryScreen
        onAttendance={noop}
        onAccount={noop}
        onOffice={noop}
        invite={{ onActivate: noop, onDismiss: noop }}
      />
    ),
  },
  {
    title: 'Activar mi cuenta',
    render: () => claim(ClaimStage.FORM),
  },
  {
    title: 'Activar mi cuenta · lleno, listo para ENVIAR',
    render: () => claim(ClaimStage.FORM, { form: SAMPLE_CLAIM.filled }),
  },
  {
    title: 'Activar mi cuenta · el código no es de ninguna obra',
    render: () =>
      claim(ClaimStage.FORM, {
        form: SAMPLE_CLAIM.filled,
        notice: refusalLine(ClaimRefusal.UNKNOWN_CODE),
      }),
  },
  {
    title: 'Activar mi cuenta · ya enviaste varias solicitudes hoy',
    render: () =>
      claim(ClaimStage.FORM, {
        form: SAMPLE_CLAIM.filled,
        notice: refusalLine(ClaimRefusal.TOO_MANY_TODAY),
      }),
  },
  {
    title: 'Activar mi cuenta · solicitudes cerradas',
    render: () =>
      claim(ClaimStage.FORM, {
        form: SAMPLE_CLAIM.filled,
        notice: refusalLine(ClaimRefusal.CLOSED),
      }),
  },
  {
    title: 'Activar mi cuenta · autorización sin publicar',
    render: () =>
      claim(ClaimStage.FORM, {
        form: SAMPLE_CLAIM.filled,
        notice: refusalLine(ClaimRefusal.CONSENT_MISSING),
      }),
  },
  {
    title: 'Activar mi cuenta · sin marca de hoy',
    render: () => claim(ClaimStage.NEEDS_MARK),
  },
  {
    title: 'Activar mi cuenta · sin señal',
    render: () => claim(ClaimStage.OFFLINE),
  },
  {
    title: 'Activar mi cuenta · sin perfil de asistencia',
    render: () => claim(ClaimStage.NO_PROFILE),
  },
  {
    title: 'Activar mi cuenta · la cédula del perfil no sirve',
    render: () => claim(ClaimStage.BAD_CEDULA),
  },
  {
    title: 'Activar mi cuenta · todavía no disponible',
    render: () => claim(ClaimStage.UNAVAILABLE),
  },
  {
    title: 'Esperando aprobación',
    render: () => waiting(WaitingKind.PENDING),
  },
  {
    title: 'Esperando aprobación · todavía no la aprueban',
    render: () => waiting(WaitingKind.PENDING, WaitingMessage.NOT_YET),
  },
  {
    title: 'Esperando aprobación · sin señal',
    render: () => waiting(WaitingKind.PENDING, WaitingMessage.OFFLINE),
  },
  {
    title: 'Tu cuenta fue aprobada',
    render: () => waiting(WaitingKind.APPROVED),
  },
  {
    title: 'No aprobaron tu cuenta',
    render: () => waiting(WaitingKind.REJECTED),
  },
  {
    title: 'Tu cuenta está desactivada',
    render: () => waiting(WaitingKind.DEACTIVATED),
  },
  {
    title: 'Cuenta de otra persona (otro perfil tiene el teléfono)',
    render: () => locked(ClaimantLock.OTHER),
  },
  {
    title: 'Cuenta de otra persona · sin poder comprobar quién eres',
    render: () => locked(ClaimantLock.UNREADABLE),
  },
  {
    title: 'Cuenta de otra persona · su perfil ya no está en el teléfono',
    render: () => locked(ClaimantLock.GONE),
  },
  {
    title: 'Mi cuenta',
    render: () => (
      <MyAccountView
        user={SAMPLE_USER}
        project={SAMPLE_PROJECT}
        items={menuItems({
          user: SAMPLE_USER,
          nativeScreens: NATIVE_SCREENS,
          attendance: SAMPLE_ATTENDANCE,
        })}
        signingOut={false}
        webFailed={false}
        onSelect={noop}
        onOpenDiagnostics={noop}
        onBack={noop}
      />
    ),
  },
];

/** The banner over every sample screen; the screen under it starts below it. */
function SampleFrame(props: {
  onBack: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.screen}>
      <View
        style={[styles.banner, { paddingTop: insets.top + JORNADA_SPACE.sm }]}
      >
        <JText role={TextRole.LABEL} tone={TextTone.WARNING}>
          {GALLERY_TEXTS.banner}
        </JText>
        <BigActionButton
          label={GALLERY_TEXTS.backToList}
          variant={ButtonVariant.QUIET}
          size={ButtonSize.L}
          onPress={props.onBack}
        />
      </View>
      <SafeAreaInsetsContext.Provider value={{ ...insets, top: 0 }}>
        <View style={styles.fill}>{props.children}</View>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

export function GalleryScreen(props: {
  onBack: () => void;
}): React.JSX.Element {
  const [shown, setShown] = useState<number | null>(null);

  // A sample screen in front: the phone's back returns to the list first.
  useEffect(() => {
    if (shown === null) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setShown(null);
      return true;
    });
    return () => sub.remove();
  }, [shown]);

  if (shown !== null) {
    return (
      <SampleFrame onBack={() => setShown(null)}>
        {STATES[shown].render(() => setShown(null))}
      </SampleFrame>
    );
  }
  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={GALLERY_TEXTS.title}
        subtitle={GALLERY_TEXTS.subtitle}
        back={{ label: GALLERY_TEXTS.back, onPress: props.onBack }}
      />
      <ScrollView contentContainerStyle={styles.list}>
        {STATES.map((state, index) => (
          <MenuRow
            key={state.title}
            icon="eye"
            label={state.title}
            role={MenuRowRole.BUTTON}
            onPress={() => setShown(index)}
          />
        ))}
      </ScrollView>
    </View>
  );
}
