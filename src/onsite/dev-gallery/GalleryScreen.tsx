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
import { activationKeyDigitsOf } from '~/features/auth/activation-key';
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
import { ChangePinSheet } from '../account/ChangePinSheet';
import { digitsOf, MAX_PIN_DIGITS } from '../account/pin-rules';
import { DeleteAccountSheet } from '../account/DeleteAccountSheet';
import { DeviceSignOutView } from '../account/DeviceSignOutSheet';
import { DELETE_ACCOUNT_TEXTS } from '../account/texts';
import { ClaimantLock } from '../account/claimant-lock';
import { FirstTimeView, LoginView } from '../account/EntryView';
import { EMPTY_ENTRY_FORM, endedLine, EntryStage } from '../account/entry-form';
import { AccountEndReason } from '~/features/people/types';
import { NoProjectScreen } from '../home/NoProjectScreen';
import { CHANGE_PIN_TEXTS } from '../account/texts';
import type { EntryForm, EntryNotice } from '../account/entry-form';
import { LockedView } from '../account/LockedView';
import { EntryFailure } from '../auth/entry-failure';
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
import { MenuEntry, menuItems } from '../menu/menu';
import { NATIVE_SCREENS } from '../navigation/native-screens';
import { onTimeShown } from '../on-time/on-time';
import type { OutboxSnapshot } from '../outbox/outbox-controller';
import {
  PresenceChoice,
  PresenceIntroStep,
} from '../presence/presence-controller';
import { PresenceIntroScreen } from '../presence/PresenceIntroScreen';
import { PendingReason } from '../report/capture-keeper';
import { CAPTURE_TEXTS } from '../report/texts';
import { RecorderPhase } from '../home/use-report';
import { projectLabel } from '../home/casa';
import { MovementKind } from '~/features/inventory/types';
import { EntryScreen } from '../../shell/EntryScreen';
import { RenameNoticeSheet } from '../../shell/RenameNotice';
import { EditMovementView } from '../inventory/EditMovementView';
import { InventoryHomeView } from '../inventory/InventoryHomeView';
import { ReviewView } from '../inventory/ReviewView';
import { SavedView } from '../inventory/SavedView';
import { DictationRefusal } from '../inventory/dictation-verdict';
import type { InventoryCard as InventoryCardModel } from '../inventory/inventory-card';
import { editOf, EditProblem } from '../inventory/inventory-rows';
import { emptyListing } from '../inventory/listing';
import { INVENTORY_TEXTS } from '../inventory/texts';
import { FrameConfirmScreen } from '../photo-day/FrameConfirmScreen';
import { CreatePointView } from '../photo-day/CreatePointView';
import { PointCameraView } from '../photo-day/PointCameraView';
import { ReferenceStep } from '../photo-day/photo-day';
import type { PhotoCard } from '../photo-day/photo-day';
import { PhotoFraming } from '~/features/fotograma/types';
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
  LOADED_LISTING,
  SAMPLE_BALANCES,
  SAMPLE_INVENTORY_CARDS,
  SAMPLE_PHOTO_CARDS,
  SAMPLE_REVIEW_ROWS,
  SAMPLE_TODAY,
  SAMPLE_PHOTO_POINT,
  SAMPLE_PHOTO_URI,
  SAMPLE_PROJECT,
  SAMPLE_USER_OF,
  SAMPLE_REPORTS,
  SAMPLE_STORE_ATTENDANCE,
  SAMPLE_USER,
  STUCK_OUTBOX,
  UNREAD_OUTBOX,
} from './samples';
import { PHOTO_TEXTS } from '../photo-day/texts';
import { GALLERY_TEXTS } from './texts';

const noop = () => undefined;
const noopAsync = async () => undefined;

const SAMPLE_ENTRY_CONTROLLER = {
  stage: EntryStage.FORM,
  profile: SAMPLE_CLAIM.profile,
  cedulaEditable: false,
  consentNeeded: false,
  consent: SAMPLE_CLAIM.consent,
  form: EMPTY_ENTRY_FORM,
  problems: {},
  notice: null,
  busy: false,
  waiting: false,
  resetRequired: false,
  setCedula: noop,
  setKey: noop,
  setPin: noop,
  setPinRepeat: noop,
  setConsent: noop,
  submit: noopAsync,
};

/** The controller of a sample: the blocks follow from the notice, as the real one derives them. */
function sampleController<T extends { notice?: EntryNotice | null }>(
  patch: T,
): typeof SAMPLE_ENTRY_CONTROLLER & T {
  const failure = patch.notice?.failure;
  return {
    ...SAMPLE_ENTRY_CONTROLLER,
    waiting:
      failure === EntryFailure.LOCKED || failure === EntryFailure.DEVICE_BUSY,
    resetRequired: failure === EntryFailure.RESET_REQUIRED,
    ...patch,
  };
}

type EntrySamplePatch = {
  stage?: EntryStage;
  cedulaEditable?: boolean;
  consentNeeded?: boolean;
  notice?: EntryNotice | null;
  form?: EntryForm;
};

/** A sample whose fields take typing (digits only, as the real ones), so the keypad, the key's grouping and its limits can be reviewed. */
function useTypedForm(initial: EntryForm | undefined) {
  const [form, setForm] = useState<EntryForm>(initial ?? EMPTY_ENTRY_FORM);
  return {
    form,
    setCedula: (value: string) =>
      setForm(current => ({ ...current, cedula: digitsOf(value, 16) })),
    setKey: (value: string) =>
      setForm(current => ({ ...current, key: activationKeyDigitsOf(value) })),
    setPin: (value: string) =>
      setForm(current => ({
        ...current,
        pin: digitsOf(value, MAX_PIN_DIGITS),
      })),
    setPinRepeat: (value: string) =>
      setForm(current => ({
        ...current,
        pinRepeat: digitsOf(value, MAX_PIN_DIGITS),
      })),
    setConsent: (accepted: boolean) =>
      setForm(current => ({ ...current, consent: accepted })),
  };
}

function LoginSample(props: {
  patch: EntrySamplePatch;
  ended: string | null;
}): React.JSX.Element {
  const typed = useTypedForm(props.patch.form);
  return (
    <LoginView
      controller={sampleController({ ...props.patch, ...typed })}
      ended={props.ended}
      onFirstTime={noop}
      onBack={noop}
      onOpenAttendance={noop}
      onOffice={noop}
    />
  );
}

function FirstTimeSample(props: {
  patch: EntrySamplePatch;
}): React.JSX.Element {
  const typed = useTypedForm(props.patch.form);
  return (
    <FirstTimeView
      controller={sampleController({
        consentNeeded: true,
        ...props.patch,
        ...typed,
      })}
      onBack={noop}
      onOpenAttendance={noop}
      onOffice={noop}
    />
  );
}

function login(
  patch: {
    stage?: EntryStage;
    cedulaEditable?: boolean;
    consentNeeded?: boolean;
    notice?: EntryNotice | null;
    form?: EntryForm;
    ended?: string | null;
  } = {},
): React.JSX.Element {
  const { ended, ...controller } = patch;
  return <LoginSample patch={controller} ended={ended ?? null} />;
}

function firstTime(patch: EntrySamplePatch = {}): React.JSX.Element {
  return <FirstTimeSample patch={patch} />;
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
  cameraStandIn: {
    ...StyleSheet.absoluteFill,
    backgroundColor: JORNADA_COLORS.camaraFondo,
  },
});

function home(
  report: ReportView,
  snapshot: OutboxSnapshot = QUIET_OUTBOX,
  signingOut = false,
  type: ReporterType = ReportType.SITE,
  jornada: Jornada | null = null,
  resolved: readonly MyBlocker[] = [],
  onTime: MonthOnTime | null = null,
  photoCard: PhotoCard | null = null,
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
      photoDay={photoCard ? { card: photoCard, onPress: noop } : null}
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
  inventory: InventoryCardModel | null;
  photoCard: PhotoCard | null;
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
      inventory={
        props.inventory ? { card: props.inventory, onPress: noop } : null
      }
      photoDay={props.photoCard ? { card: props.photoCard, onPress: noop } : null}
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
  inventory: InventoryCardModel | null = SAMPLE_INVENTORY_CARDS.idle,
  photoCard: PhotoCard | null = null,
): React.JSX.Element {
  return (
    <StoreHomeSample
      report={report}
      jornada={jornada}
      onTime={onTime}
      inventory={inventory}
      photoCard={photoCard}
    />
  );
}

/** The screen of «Inventario», each state with what it is given. */
function inventoryHome(
  changes: Partial<React.ComponentProps<typeof InventoryHomeView>> = {},
): React.JSX.Element {
  return (
    <InventoryHomeView
      projectLabel={projectLabel(SAMPLE_PROJECT)}
      phase={RecorderPhase.IDLE}
      seconds={0}
      problem={null}
      queued={0}
      sending={false}
      refusal={null}
      waiting={0}
      unread={0}
      unreadable={0}
      nothingUnderstood={false}
      today={LOADED_LISTING(SAMPLE_TODAY)}
      balances={LOADED_LISTING(SAMPLE_BALANCES)}
      onToggleRecording={noop}
      onReview={noop}
      onDiscardRefused={noop}
      onMoreToday={noop}
      onMoreBalances={noop}
      onBack={noop}
      {...changes}
    />
  );
}

function inventoryReview(
  changes: Partial<React.ComponentProps<typeof ReviewView>> = {},
): React.JSX.Element {
  return (
    <ReviewView
      rows={SAMPLE_REVIEW_ROWS}
      discarded={0}
      saving={false}
      problem={null}
      onSaveAll={noop}
      onEdit={noop}
      onDiscard={noop}
      onBack={noop}
      {...changes}
    />
  );
}

function inventoryEdit(
  rowIndex: number,
  problem: EditProblem | null = null,
  changes: Partial<ReturnType<typeof editOf>> = {},
): React.JSX.Element {
  return (
    <EditMovementView
      edit={{ ...editOf(SAMPLE_REVIEW_ROWS[rowIndex]!), ...changes }}
      problem={problem}
      onChange={noop}
      onDone={noop}
      onCancel={noop}
    />
  );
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

/** The camera of «Foto del día» with a plain dark stand-in for the live preview: the gallery never opens the camera. */
function photoCamera(
  framing: PhotoFraming,
  ghost: boolean,
  ghostShown = true,
): React.JSX.Element {
  // Without the reference on the phone there is no silhouette to match: the screen says so.
  const guidance = ghost ? PHOTO_TEXTS.matchGuide : PHOTO_TEXTS.noReference;
  return (
    <PointCameraView
      preview={<View style={styles.cameraStandIn} />}
      ghostUri={ghost ? SAMPLE_PHOTO_URI : null}
      framing={framing}
      ghostShown={ghostShown}
      guidance={guidance}
      hint={SAMPLE_PHOTO_POINT.hint}
      blocked={null}
      problem={null}
      busy={false}
      canShoot
      showsPreview
      onToggleGhost={noop}
      onChangeFraming={noop}
      onShoot={noop}
      onCancel={noop}
    />
  );
}

function deleteSheet(
  back: () => void,
  patch: {
    requestedOn?: string | null;
    busy?: boolean;
    message?: string | null;
  } = {},
): React.JSX.Element {
  return (
    <DeleteAccountSheet
      open
      onClose={back}
      controller={{
        requestedOn: null,
        busy: false,
        message: null,
        request: noopAsync,
        ...patch,
      }}
    />
  );
}

function leaveSheet(
  back: () => void,
  state: { waiting: number | null; online: boolean },
): React.JSX.Element {
  return (
    <DeviceSignOutView
      {...state}
      sendingNow={false}
      busy={false}
      onClose={back}
      onConfirm={back}
      onSendFirst={noop}
    />
  );
}

/** The confirmation of a photo for the resident, with her option to make it the reference in the step it is at. */
function photoConfirm(step: ReferenceStep): React.JSX.Element {
  return (
    <FrameConfirmScreen
      photoUri={SAMPLE_PHOTO_URI}
      referenceUri={SAMPLE_PHOTO_URI}
      framing={PhotoFraming.SAME}
      busy={false}
      problem={null}
      reference={{ step, onAsk: noop, onConfirm: noop, onCancel: noop }}
      onSend={noop}
      onRetake={noop}
    />
  );
}

/** «Mi cuenta» as a cédula session (with its PIN row) or an email one; «Cerrar sesión» opens the real sheet, closable. */
function AccountSample(props: {
  withPin: boolean;
  back: () => void;
  /** The day the request to erase the account went out, when it did. */
  requestedOn?: string;
}): React.JSX.Element {
  const [leaving, setLeaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [changing, setChanging] = useState(false);
  return (
    <>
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
        onSelect={item => {
          if (props.withPin && item.entry === MenuEntry.SIGN_OUT) {
            setLeaving(true);
          }
        }}
        onChangePin={props.withPin ? () => setChanging(true) : undefined}
        deleteAccount={
          props.withPin
            ? {
                requestedOn: props.requestedOn ?? null,
                onOpen: () => setDeleting(true),
              }
            : undefined
        }
        onOpenDiagnostics={noop}
        onBack={noop}
      />
      <ChangePinSheet
        open={changing}
        onClose={() => setChanging(false)}
        controller={{
          form: { current: '', next: '', repeat: '' },
          problems: {},
          message: null,
          done: false,
          busy: false,
          set: noop,
          submit: noopAsync,
        }}
      />
      <DeleteAccountSheet
        open={deleting}
        onClose={() => setDeleting(false)}
        controller={{
          requestedOn: null,
          busy: false,
          message: null,
          request: noopAsync,
        }}
      />
      {leaving ? (
        <DeviceSignOutView
          waiting={2}
          online
          sendingNow={false}
          busy={false}
          onClose={() => setLeaving(false)}
          onConfirm={props.back}
          onSendFirst={noop}
        />
      ) : null}
    </>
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
    title: 'Foto del día · tarjeta · la obra no tiene puntos (residente)',
    render: () =>
      home(
        SAMPLE_REPORTS.idle,
        QUIET_OUTBOX,
        false,
        ReportType.SITE,
        null,
        [],
        null,
        SAMPLE_PHOTO_CARDS.create,
      ),
  },
  {
    title: 'Foto del día · tarjeta · pide la foto',
    render: () =>
      home(
        SAMPLE_REPORTS.idle,
        QUIET_OUTBOX,
        false,
        ReportType.SITE,
        null,
        [],
        null,
        SAMPLE_PHOTO_CARDS.ask,
      ),
  },
  {
    title: 'Foto del día · tarjeta · lista por hoy',
    render: () =>
      home(
        SAMPLE_REPORTS.idle,
        QUIET_OUTBOX,
        false,
        ReportType.SITE,
        null,
        [],
        null,
        SAMPLE_PHOTO_CARDS.covered,
      ),
  },
  {
    title: 'Foto del día · tarjeta · una foto no se pudo enviar',
    render: () =>
      home(
        SAMPLE_REPORTS.idle,
        QUIET_OUTBOX,
        false,
        ReportType.SITE,
        null,
        [],
        null,
        SAMPLE_PHOTO_CARDS.refused,
      ),
  },
  {
    title: 'Foto del día · tarjeta · guardada, sin señal',
    render: () =>
      home(
        SAMPLE_REPORTS.idle,
        STUCK_OUTBOX,
        false,
        ReportType.SITE,
        null,
        [],
        null,
        SAMPLE_PHOTO_CARDS.queued,
      ),
  },
  {
    title: 'Foto del día · crear un punto',
    render: () => (
      <CreatePointView
        name=""
        hint=""
        photoUri={null}
        busy={false}
        problem={null}
        onName={noop}
        onHint={noop}
        onTakePhoto={noop}
        onSave={noop}
        onBack={noop}
      />
    ),
  },
  {
    title: 'Foto del día · crear un punto · con la referencia, sin señal',
    render: () => (
      <CreatePointView
        name="Entrada"
        hint="Desde el portón, mirando a la mesa 1"
        photoUri={SAMPLE_PHOTO_URI}
        busy={false}
        problem={PHOTO_TEXTS.needSignal}
        onName={noop}
        onHint={noop}
        onTakePhoto={noop}
        onSave={noop}
        onBack={noop}
      />
    ),
  },
  {
    title: 'Foto del día · cámara con la referencia en transparencia',
    render: () => photoCamera(PhotoFraming.SAME, true),
  },
  {
    title: 'Foto del día · cámara · guía oculta',
    render: () => photoCamera(PhotoFraming.SAME, true, false),
  },
  {
    title: 'Foto del día · cámara · otro encuadre',
    render: () => photoCamera(PhotoFraming.DIFFERENT, true),
  },
  {
    title: 'Foto del día · confirmar, junto a la referencia',
    render: () => (
      <FrameConfirmScreen
        photoUri={SAMPLE_PHOTO_URI}
        referenceUri={SAMPLE_PHOTO_URI}
        framing={PhotoFraming.SAME}
        busy={false}
        problem={null}
        onSend={noop}
        onRetake={noop}
      />
    ),
  },
  {
    title: 'Foto del día · cámara · sin la referencia en el teléfono',
    render: () => photoCamera(PhotoFraming.SAME, false),
  },
  {
    title: 'Foto del día · confirmar · la residente puede usarla de referencia',
    render: () => photoConfirm(ReferenceStep.OFFERED),
  },
  {
    title: 'Foto del día · confirmar · pide estar segura',
    render: () => photoConfirm(ReferenceStep.ASKING),
  },
  {
    title: 'Foto del día · confirmar · será la referencia',
    render: () => photoConfirm(ReferenceStep.CHOSEN),
  },
  {
    title: 'Foto del día · confirmar, otro encuadre',
    render: () => (
      <FrameConfirmScreen
        photoUri={SAMPLE_PHOTO_URI}
        referenceUri={SAMPLE_PHOTO_URI}
        framing={PhotoFraming.DIFFERENT}
        busy={false}
        problem={null}
        onSend={noop}
        onRetake={noop}
      />
    ),
  },
  {
    title: 'Inventario · tarjeta en la casa del almacenista · en reposo',
    render: () =>
      storeHome(SAMPLE_REPORTS.idle, null, null, SAMPLE_INVENTORY_CARDS.idle, SAMPLE_PHOTO_CARDS.ask),
  },
  {
    title: 'Inventario · tarjeta · grabaciones esperando señal',
    render: () => storeHome(SAMPLE_REPORTS.idle, null, null, SAMPLE_INVENTORY_CARDS.queued),
  },
  {
    title: 'Inventario · tarjeta · movimientos por confirmar',
    render: () => storeHome(SAMPLE_REPORTS.idle, null, null, SAMPLE_INVENTORY_CARDS.waiting),
  },
  {
    title: 'Inventario · tarjeta · una grabación no se pudo enviar',
    render: () => storeHome(SAMPLE_REPORTS.idle, null, null, SAMPLE_INVENTORY_CARDS.refused),
  },
  {
    title: 'Inventario · pantalla · en reposo',
    render: () => inventoryHome(),
  },
  {
    title: 'Inventario · pantalla · abriendo el micrófono',
    render: () => inventoryHome({ phase: RecorderPhase.STARTING }),
  },
  {
    title: 'Inventario · pantalla · grabando',
    render: () => inventoryHome({ phase: RecorderPhase.RECORDING, seconds: 14 }),
  },
  {
    title: 'Inventario · pantalla · guardando la grabación',
    render: () => inventoryHome({ phase: RecorderPhase.STOPPING }),
  },
  {
    title: 'Inventario · pantalla · el micrófono no abrió',
    render: () => inventoryHome({ problem: CAPTURE_TEXTS.microphoneDenied }),
  },
  {
    title: 'Inventario · pantalla · grabación esperando señal',
    render: () => inventoryHome({ queued: 1 }),
  },
  {
    title: 'Inventario · pantalla · enviando lo que dijiste',
    render: () => inventoryHome({ queued: 1, sending: true }),
  },
  {
    title: 'Inventario · pantalla · una grabación todavía no se pudo leer',
    render: () => inventoryHome({ unread: 1 }),
  },
  {
    title: 'Inventario · pantalla · una grabación se dio por no entendida',
    render: () => inventoryHome({ unreadable: 1 }),
  },
  {
    title: 'Inventario · pantalla · no entendí ningún movimiento',
    render: () => inventoryHome({ nothingUnderstood: true }),
  },
  {
    title: 'Inventario · pantalla · movimientos por confirmar',
    render: () => inventoryHome({ waiting: 4 }),
  },
  {
    title: 'Inventario · pantalla · una grabación no se pudo enviar',
    render: () => inventoryHome({ refusal: DictationRefusal.NOT_ALLOWED }),
  },
  {
    title: 'Inventario · pantalla · sin movimientos ni saldos todavía',
    render: () =>
      inventoryHome({ today: LOADED_LISTING([]), balances: LOADED_LISTING([]) }),
  },
  {
    title: 'Inventario · pantalla · cargando las listas',
    render: () =>
      inventoryHome({
        today: { ...emptyListing(), loading: true },
        balances: { ...emptyListing(), loading: true },
      }),
  },
  {
    title: 'Inventario · pantalla · listas con «Ver más»',
    render: () =>
      inventoryHome({
        today: LOADED_LISTING(SAMPLE_TODAY, true),
        balances: LOADED_LISTING(SAMPLE_BALANCES, true),
      }),
  },
  {
    title: 'Inventario · pantalla · las listas no cargaron',
    render: () =>
      inventoryHome({
        today: { ...LOADED_LISTING(SAMPLE_TODAY), failed: true },
        balances: { ...emptyListing(), failed: true },
      }),
  },
  {
    title: 'Inventario · Esto fue lo que entendí · falta una cantidad',
    render: () => inventoryReview(),
  },
  {
    title: 'Inventario · Esto fue lo que entendí · todo con cantidad',
    render: () => inventoryReview({ rows: SAMPLE_REVIEW_ROWS.slice(0, 3) }),
  },
  {
    title: 'Inventario · Esto fue lo que entendí · guardando',
    render: () => inventoryReview({ rows: SAMPLE_REVIEW_ROWS.slice(0, 3), saving: true }),
  },
  {
    title: 'Inventario · Esto fue lo que entendí · sin señal para guardar',
    render: () =>
      inventoryReview({
        rows: SAMPLE_REVIEW_ROWS.slice(0, 3),
        problem: INVENTORY_TEXTS.needSignal,
      }),
  },
  {
    title: 'Inventario · Esto fue lo que entendí · no se pudo guardar',
    render: () =>
      inventoryReview({
        rows: SAMPLE_REVIEW_ROWS.slice(0, 3),
        problem: INVENTORY_TEXTS.notSaved,
      }),
  },
  {
    title: 'Inventario · Esto fue lo que entendí · todo descartado',
    render: () => inventoryReview({ rows: [], discarded: 4 }),
  },
  {
    title: 'Inventario · editar · lo entendido',
    render: () => inventoryEdit(1),
  },
  {
    title: 'Inventario · editar · falta la cantidad',
    render: () => inventoryEdit(3, EditProblem.NEEDS_QUANTITY),
  },
  {
    title: 'Inventario · editar · unidad propia sin decir cuál',
    render: () => inventoryEdit(3, EditProblem.NEEDS_UNIT, { unitOther: '' }),
  },
  {
    title: 'Inventario · editar · falta el artículo',
    render: () => inventoryEdit(0, EditProblem.NEEDS_ITEM, { itemName: '' }),
  },
  {
    title: 'Inventario · editar · un ajuste, con su sentido',
    render: () => inventoryEdit(0, null, { kind: MovementKind.ADJUST }),
  },
  {
    title: 'Inventario · guardado',
    render: () => <SavedView kept={3} discarded={0} onDone={noop} />,
  },
  {
    title: 'Inventario · guardado, con descartes',
    render: () => <SavedView kept={2} discarded={1} onDone={noop} />,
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
      'Inicio · invitación a entrar a reportar (ya hay perfil de asistencia)',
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
    title: 'Entrar a reportar',
    render: () => login(),
  },
  {
    title: 'Entrar a reportar · con el PIN escrito',
    render: () => login({ form: SAMPLE_CLAIM.filledLogin }),
  },
  {
    title: 'Entrar a reportar · la cédula del perfil no se lee (se escribe)',
    render: () => login({ cedulaEditable: true }),
  },
  {
    title: 'Entrar a reportar · cédula o PIN incorrectos',
    render: () =>
      login({
        form: SAMPLE_CLAIM.filledLogin,
        notice: { failure: EntryFailure.CREDENTIALS, minutes: null },
      }),
  },
  {
    title: 'Entrar a reportar · bloqueado por intentos',
    render: () =>
      login({ notice: { failure: EntryFailure.LOCKED, minutes: 15 } }),
  },
  {
    title: 'Entrar a reportar · todavía no disponible',
    render: () =>
      login({ notice: { failure: EntryFailure.UNAVAILABLE, minutes: null } }),
  },
  {
    title: 'Entrar a reportar · sin señal',
    render: () =>
      login({ notice: { failure: EntryFailure.OFFLINE, minutes: null } }),
  },
  {
    title: 'Entrar a reportar · la autorización cambió',
    render: () =>
      login({
        consentNeeded: true,
        notice: { failure: EntryFailure.CONSENT_REQUIRED, minutes: null },
      }),
  },
  {
    title: 'Entrar a reportar · acceso bloqueado, hay que restablecerlo',
    render: () =>
      login({
        notice: { failure: EntryFailure.RESET_REQUIRED, minutes: null },
      }),
  },
  {
    title: 'Entrar a reportar · muchos teléfonos entrando',
    render: () =>
      login({ notice: { failure: EntryFailure.DEVICE_BUSY, minutes: 5 } }),
  },
  {
    title: 'Entrar a reportar · la activación de cuentas no está disponible',
    render: () =>
      login({
        notice: { failure: EntryFailure.DEVICE_UNAVAILABLE, minutes: null },
      }),
  },
  {
    title: 'Entrar a reportar · no pudimos conectar (señal o servicio)',
    render: () =>
      login({ notice: { failure: EntryFailure.UNREACHABLE, minutes: null } }),
  },
  {
    title: 'Entrar a reportar · el servicio no responde',
    render: () =>
      login({ notice: { failure: EntryFailure.SERVER_DOWN, minutes: null } }),
  },
  {
    title: 'Entrar a reportar · actualiza la app',
    render: () =>
      login({
        consentNeeded: true,
        notice: { failure: EntryFailure.UPDATE_REQUIRED, minutes: null },
      }),
  },
  {
    title: 'Entrar a reportar · entraste en otro teléfono',
    render: () => login({ ended: endedLine(AccountEndReason.OTHER_PHONE) }),
  },
  {
    title: 'Entrar a reportar · te restablecieron el acceso',
    render: () => login({ ended: endedLine(AccountEndReason.ACCESS_RESTORED) }),
  },
  {
    title: 'Entrar a reportar · tu acceso ya no está activo',
    render: () =>
      login({ ended: endedLine(AccountEndReason.NO_LONGER_ACTIVE) }),
  },
  {
    title: 'Entrar a reportar · el motivo no se sabe',
    render: () => login({ ended: endedLine(null) }),
  },
  {
    title: 'Entrar a reportar · sin marca de hoy',
    render: () => login({ stage: EntryStage.NEEDS_MARK }),
  },
  {
    title: 'Entrar a reportar · sin perfil de asistencia',
    render: () => login({ stage: EntryStage.NO_PROFILE }),
  },
  {
    title: 'Primera vez',
    render: () => firstTime(),
  },
  {
    title: 'Primera vez · lleno, listo para ACTIVAR',
    render: () => firstTime({ form: SAMPLE_CLAIM.filledFirstTime }),
  },
  {
    title: 'Primera vez · PIN demasiado fácil',
    render: () =>
      firstTime({
        form: SAMPLE_CLAIM.filledFirstTime,
        notice: { failure: EntryFailure.WEAK_PIN, minutes: null },
      }),
  },
  {
    title: 'Primera vez · clave incorrecta o vencida',
    render: () =>
      firstTime({
        form: SAMPLE_CLAIM.filledFirstTime,
        notice: { failure: EntryFailure.CREDENTIALS, minutes: null },
      }),
  },
  {
    title: 'Primera vez · este teléfono bloqueado un rato',
    render: () =>
      firstTime({
        form: SAMPLE_CLAIM.filledFirstTime,
        notice: { failure: EntryFailure.LOCKED, minutes: 15 },
      }),
  },
  {
    title: 'Primera vez · actualiza la app',
    render: () =>
      firstTime({
        form: SAMPLE_CLAIM.filledFirstTime,
        notice: { failure: EntryFailure.UPDATE_REQUIRED, minutes: null },
      }),
  },
  {
    title: 'Primera vez · sin señal',
    render: () =>
      firstTime({
        form: SAMPLE_CLAIM.filledFirstTime,
        notice: { failure: EntryFailure.OFFLINE, minutes: null },
      }),
  },
  {
    title: 'Primera vez · todavía no disponible (autorización sin terminar)',
    render: () => firstTime({ stage: EntryStage.UNAVAILABLE }),
  },
  {
    title: 'Primera vez · acceso bloqueado, hay que restablecerlo',
    render: () =>
      firstTime({
        form: SAMPLE_CLAIM.filledFirstTime,
        notice: { failure: EntryFailure.RESET_REQUIRED, minutes: null },
      }),
  },
  {
    title: 'Cambiar mi PIN · acceso bloqueado, hay que restablecerlo',
    render: back => (
      <ChangePinSheet
        open
        onClose={back}
        controller={{
          form: { current: '', next: '', repeat: '' },
          problems: {},
          message: CHANGE_PIN_TEXTS.resetRequired,
          done: false,
          busy: false,
          set: noop,
          submit: noopAsync,
        }}
      />
    ),
  },
  {
    title: 'Todavía no tienes obra asignada',
    render: () => (
      <NoProjectScreen onAskAgain={noopAsync} onMarkAttendance={noop} />
    ),
  },
  {
    title: 'Cambiar mi PIN',
    render: back => (
      <ChangePinSheet
        open
        onClose={back}
        controller={{
          form: { current: '', next: '', repeat: '' },
          problems: {},
          message: null,
          done: false,
          busy: false,
          set: noop,
          submit: noopAsync,
        }}
      />
    ),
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
    title: 'Cuenta de otra persona · no se sabe quién la activó',
    render: () => locked(ClaimantLock.UNBOUND),
  },
  {
    title: 'Cuenta de otra persona · su perfil ya no está en el teléfono',
    render: () => locked(ClaimantLock.GONE),
  },
  {
    title:
      'Mi cuenta (cédula: con «Cambiar mi PIN»; Cerrar sesión abre la hoja)',
    render: back => <AccountSample withPin back={back} />,
  },
  {
    title: 'Mi cuenta · sesión de correo (sin «Cambiar mi PIN»)',
    render: back => <AccountSample withPin={false} back={back} />,
  },
  {
    title: 'Eliminar mi cuenta · lo que pasa, antes de confirmar',
    render: back => deleteSheet(back),
  },
  {
    title: 'Eliminar mi cuenta · enviando',
    render: back => deleteSheet(back, { busy: true }),
  },
  {
    title: 'Eliminar mi cuenta · solicitud enviada',
    render: back => deleteSheet(back, { requestedOn: '2026-12-04' }),
  },
  {
    title: 'Eliminar mi cuenta · sin señal',
    render: back =>
      deleteSheet(back, { message: DELETE_ACCOUNT_TEXTS.offline }),
  },
  {
    title: 'Eliminar mi cuenta · la cuenta no está ligada a una persona',
    render: back =>
      deleteSheet(back, { message: DELETE_ACCOUNT_TEXTS.notBound }),
  },
  {
    title: 'Eliminar mi cuenta · el servicio no responde',
    render: back =>
      deleteSheet(back, { message: DELETE_ACCOUNT_TEXTS.serverDown }),
  },
  {
    title: 'Mi cuenta · con la solicitud de eliminar ya enviada',
    render: back => (
      <AccountSample withPin back={back} requestedOn="2026-12-04" />
    ),
  },
  {
    title: 'Salir de esta cuenta · con reportes sin enviar',
    render: back => leaveSheet(back, { waiting: 2, online: true }),
  },
  {
    title: 'Salir de esta cuenta · sin reportes sin enviar',
    render: back => leaveSheet(back, { waiting: 0, online: true }),
  },
  {
    title: 'Salir de esta cuenta · sin señal (no se puede enviar primero)',
    render: back => leaveSheet(back, { waiting: 3, online: false }),
  },
  {
    title: 'Salir de esta cuenta · no se pudieron contar',
    render: back => leaveSheet(back, { waiting: null, online: true }),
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
