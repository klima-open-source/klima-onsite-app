import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  Appearance,
  AppState,
  Platform,
  StatusBar,
  View,
  StyleSheet,
} from 'react-native';
import type { StatusBarProps } from 'react-native';
import {
  DefaultTheme,
  NavigationContainer,
  createNavigationContainerRef,
  useFocusEffect,
  useIsFocused,
  useNavigationState,
} from '@react-navigation/native';
import type { NavigationState } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import FacialGate from '../facial/FacialGate';
import FacialNavigator from '../facial/navigation/FacialNavigator';
import type { RootStackParams } from '../facial/navigation/types';
import { AccountPhase, accountPhaseOf } from '../onsite/account/account-phase';
import { ClaimScreen } from '../onsite/account/ClaimScreen';
import { useDeviceSignOut } from '../onsite/account/DeviceSignOutSheet';
import { WaitingScreen } from '../onsite/account/WaitingScreen';
import { canOpenInSession, homeScreen } from '../onsite/auth/access';
import {
  SessionStatus,
  RESTORE_AUTO_RETRY_MS,
} from '../onsite/auth/auth-service';
import { SessionKind, sessionKind } from '../onsite/auth/session-kind';
import { useSession } from '../onsite/auth/SessionProvider';
import { SignInScreen } from '../onsite/auth/SignInScreen';
import { PendingCapturesProvider } from '../onsite/home/pending-captures';
import { ProjectLoadingScreen } from '../onsite/home/ProjectLoadingScreen';
import { useSignOut } from '../onsite/home/use-sign-out';
import {
  MyProjectProvider,
  ProjectStatus,
  useCaptureUnderWay,
  useMyProject,
} from '../onsite/home/use-my-project';
import { MenuEntry } from '../onsite/menu/menu';
import OnsiteNavigator from '../onsite/navigation/OnsiteNavigator';
import { OnsiteScreen } from '../onsite/navigation/screens';
import { PresenceIntroStep } from '../onsite/presence/presence-controller';
import { PresenceIntroScreen } from '../onsite/presence/PresenceIntroScreen';
import {
  usePresenceHold,
  usePresenceIntro,
} from '../onsite/presence/usePresence';
import { NATIVE_APP_VERSION } from '../onsite/version';
import { JORNADA_COLORS } from '../ui/tokens';
import { DiagnosticsScreen } from './DiagnosticsScreen';
import { EntryScreen } from './EntryScreen';
import { RenameNoticeSheet, useRenameNotice } from './RenameNotice';
import type { RenameNotice } from './RenameNotice';
import { ShellStripBar } from './ShellStrip';
import { readLinkIdentity } from './attendance-identity';
import { ClaimantGate } from './ClaimantGate';
import {
  decideEntry,
  routeAfterAccountChange,
  routeAfterSessionChange,
} from './entry';
import { shellStripFor, ShellStripKind } from './strip';
import { STRIP_TEXTS } from './texts';
import { AttendanceOrigin, ShellRoute } from './types';
import type { ShellStackParams } from './types';
import { useAccountInvite } from './use-account-invite';
import { useAttendance } from './use-attendance-snapshot';

const Stack = createNativeStackNavigator<ShellStackParams>();
const navigationRef = createNavigationContainerRef<ShellStackParams>();

const THEME = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: JORNADA_COLORS.fondo },
};

const styles = StyleSheet.create({
  fill: { flex: 1 },
  /** What a phone with no session shows for the moment the attendance read takes: no screen to draw before it. */
  neutral: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
});

/**
 * Development builds only: the gallery of signed-in screens with sample data —
 * its screen, its route name and its row. Required here, behind `__DEV__`,
 * never imported: Metro folds `__DEV__` to false in a release bundle and drops
 * the branch, and with it everything of the gallery.
 */
function devGallery():
  | typeof import('../onsite/dev-gallery/GalleryScreen')
  | null {
  if (__DEV__) {
    return require('../onsite/dev-gallery/GalleryScreen') as typeof import('../onsite/dev-gallery/GalleryScreen');
  }
  return null;
}

/** A blank screen in the app's own white, before the first screen is known. */
function NeutralScreen(): React.JSX.Element {
  return <View style={styles.neutral} />;
}

/** The restoring session is tried again this many times on its own (every `RESTORE_AUTO_RETRY_MS * 2`); after that only a foreground or the person do. */
export const RESTORE_AUTO_RETRY_MAX_TRIES = 6;

/** Whether the sign-in form is in the middle of being used; the root reads it before moving anyone on a restore. */
const SignInEditingContext = createContext<{ current: boolean }>({
  current: false,
});

/** `FacialNavigator`'s `initialRouteName`. */
const FACIAL_INITIAL_ROUTE: keyof RootStackParams = 'Login';

/** Whether the notice of the new name is owed, read once by the root; attendance shows it over its Login. */
const RenameNoticeContext = createContext<RenameNotice>({
  due: false,
  dismiss: () => undefined,
});

type ShellProps<R extends ShellRoute> = NativeStackScreenProps<
  ShellStackParams,
  R
>;

/**
 * The attendance stack's active screen, read from the shell's own state: no
 * attendance screen is touched. The nested stack writes its state into ours
 * only once it moves; until then it is at its initial route, `Login`.
 */
function activeFacialRoute(
  state: NavigationState,
  key: string,
): keyof RootStackParams | null {
  const route = state.routes.find(candidate => candidate.key === key);
  if (!route) return null;
  const nested = route.state;
  if (!nested || nested.routes.length === 0) return FACIAL_INITIAL_ROUTE;
  const active = nested.routes[nested.index ?? nested.routes.length - 1];
  return active.name as keyof RootStackParams;
}

function resetTo(route: ShellRoute): void {
  if (!navigationRef.isReady()) return;
  if (route === ShellRoute.ASISTENCIA) {
    navigationRef.reset({
      index: 0,
      routes: [
        {
          name: ShellRoute.ASISTENCIA,
          params: { origin: AttendanceOrigin.ENTRY },
        },
      ],
    });
    return;
  }
  navigationRef.reset({ index: 0, routes: [{ name: route }] });
}

function InicioRoute({ navigation }: ShellProps<ShellRoute.INICIO>) {
  const attendance = useAttendance();
  const invite = useAccountInvite(
    (attendance.snapshot?.profiles.length ?? 0) > 0,
  );
  return (
    <EntryScreen
      onAttendance={() =>
        navigation.navigate(ShellRoute.ASISTENCIA, {
          origin: AttendanceOrigin.ENTRY,
        })
      }
      onAccount={() => navigation.navigate(ShellRoute.ACTIVAR)}
      onOffice={() => navigation.navigate(ShellRoute.ENTRAR)}
      invite={
        invite.visible
          ? {
              onActivate: () => navigation.navigate(ShellRoute.ACTIVAR),
              onDismiss: invite.dismiss,
            }
          : undefined
      }
      onLogoLongPress={
        __DEV__ ? () => navigation.navigate(ShellRoute.DIAGNOSTICO) : undefined
      }
    />
  );
}

function AsistenciaRoute({
  navigation,
  route,
}: ShellProps<ShellRoute.ASISTENCIA>) {
  const { state } = useSession();
  const { project } = useMyProject();
  const { refresh: readAttendanceAgain } = useAttendance();
  const renameNotice = useContext(RenameNoticeContext);
  const focused = useIsFocused();
  // Leaving attendance — back to Klima or anywhere else — what it holds (a face enrolled,
  // a mark made) is read again at once, not only at the next return to the foreground.
  useFocusEffect(useCallback(() => readAttendanceAgain, [readAttendanceAgain]));
  const facialRoute = useNavigationState(shellState =>
    activeFacialRoute(shellState, route.key),
  );
  const home =
    state.status === SessionStatus.SIGNED_IN
      ? homeScreen({
          user: state.profile.user,
          hasProject: project !== null,
          reportScreen: state.profile.client.reportScreen,
        })
      : null;
  const account = accountPhaseOf(state);
  const strip = shellStripFor({
    facialRoute,
    session: state.status,
    home,
    account,
  });
  const toKlima = () => resetTo(ShellRoute.KLIMA);
  // A phone's own account that has claimed no one is no session for the way back: there is nothing to go back to.
  const hasSession =
    state.status !== SessionStatus.SIGNED_OUT && account !== AccountPhase.IDLE;
  const backLabel =
    account === AccountPhase.WAITING
      ? STRIP_TEXTS.backToAccount
      : home === OnsiteScreen.TABLERO
      ? STRIP_TEXTS.backToBoard
      : STRIP_TEXTS.backToHome;

  return (
    <>
      <View style={styles.fill}>
        <View style={styles.fill}>
          <FacialGate
            onLeave={hasSession ? toKlima : undefined}
            leaveLabel={hasSession ? backLabel : undefined}
            reassureReports={canOpenInSession(state, OnsiteScreen.HOY)}
          >
            <FacialNavigator />
          </FacialGate>
        </View>
        {strip ? (
          <ShellStripBar
            strip={strip}
            onPress={() =>
              strip.kind === ShellStripKind.ACTIVATE
                ? navigation.navigate(ShellRoute.ACTIVAR)
                : toKlima()
            }
          />
        ) : null}
      </View>
      {/* Over the Login (or the gate before it), never over a camera or another attendance screen. */}
      <RenameNoticeSheet
        open={
          renameNotice.due && focused && facialRoute === FACIAL_INITIAL_ROUTE
        }
        onClose={renameNotice.dismiss}
      />
    </>
  );
}

function EntrarRoute({ navigation, route }: ShellProps<ShellRoute.ENTRAR>) {
  const editing = useContext(SignInEditingContext);
  const setEditing = useCallback(
    (value: boolean) => {
      editing.current = value;
    },
    [editing],
  );
  return (
    <SignInScreen
      initialEmail={route.params?.email}
      onEditingChange={setEditing}
      onSignedIn={() => resetTo(ShellRoute.KLIMA)}
      onBack={() =>
        navigation.canGoBack()
          ? navigation.goBack()
          : resetTo(ShellRoute.INICIO)
      }
    />
  );
}

function ActivarRoute({ navigation }: ShellProps<ShellRoute.ACTIVAR>) {
  const openAttendance = () =>
    navigation.navigate(ShellRoute.ASISTENCIA, {
      origin: AttendanceOrigin.ENTRY,
    });
  return (
    <ClaimantGate onOpenAttendance={openAttendance}>
      <ClaimScreen
        readIdentity={readLinkIdentity}
        onBack={() =>
          navigation.canGoBack()
            ? navigation.goBack()
            : resetTo(ShellRoute.INICIO)
        }
        onOpenAttendance={openAttendance}
        onOffice={() => navigation.navigate(ShellRoute.ENTRAR)}
        onSent={() => resetTo(ShellRoute.ESPERA)}
      />
    </ClaimantGate>
  );
}

function EsperaRoute({ navigation }: ShellProps<ShellRoute.ESPERA>) {
  const openAttendance = () =>
    navigation.navigate(ShellRoute.ASISTENCIA, {
      origin: AttendanceOrigin.ENTRY,
    });
  return (
    <ClaimantGate onOpenAttendance={openAttendance}>
      <WaitingScreen
        onMarkAttendance={openAttendance}
        onSendAgain={() => navigation.navigate(ShellRoute.ACTIVAR)}
      />
    </ClaimantGate>
  );
}

/**
 * Klima's home opens only for the profile that holds the account, when it is a phone's own account; and leaving
 * such an account asks first (it cannot be undone from the phone). The office's sessions pass through both.
 */
function KlimaRoute(props: ShellProps<ShellRoute.KLIMA>) {
  const { state, signOut } = useSession();
  const leaving = useDeviceSignOut(
    signOut,
    state.status === SessionStatus.SIGNED_IN &&
      sessionKind(state.profile) === SessionKind.DEVICE,
  );
  return (
    <ClaimantGate
      onOpenAttendance={() =>
        props.navigation.navigate(ShellRoute.ASISTENCIA, {
          origin: AttendanceOrigin.MINE,
        })
      }
    >
      <KlimaContent {...props} signOut={leaving.request} />
      {leaving.sheet}
    </ClaimantGate>
  );
}

function KlimaContent({
  navigation,
  signOut,
}: ShellProps<ShellRoute.KLIMA> & { signOut: () => Promise<void> }) {
  const { state } = useSession();
  const attendance = useAttendance();
  const presence = usePresenceIntro();
  // The home's hold, passed on to the farm-entry record: while a capture is under way
  // (a recording, the camera) the record shows no system dialog — on iOS one makes
  // the app inactive, and the recorder then ends the recording.
  usePresenceHold(useCaptureUnderWay());
  const projectView = useMyProject();
  // «Buscando tu obra…» is outside Klima's own stack: its sign-out is its own, with progress.
  const loadingSignOut = useSignOut(signOut);
  const { project } = projectView;
  const decision = decideEntry({
    auth: state,
    faceProfiles: attendance.snapshot?.profiles.length ?? null,
    hasProject: project !== null,
    appVersion: NATIVE_APP_VERSION,
  });
  // Signed out: there is no Klima to show. Whenever this route is in front — also when the
  // person comes back to it from attendance, after the sign-out finished meanwhile — it
  // sends them to where a signed-out phone opens, so back never lands on a blank screen.
  const gone = decision.klima === null;
  const goneTo = decision.route;
  useFocusEffect(
    useCallback(() => {
      if (gone) resetTo(goneTo);
    }, [gone, goneTo]),
  );
  if (!decision.klima) return null;
  // Once per person, before Klima's first room: «Ahora no» is one tap away. Asked for again
  // from «Qué registra la app», it shows there instead (`offered`), over the Klima stack.
  if (presence.step !== PresenceIntroStep.NONE && !presence.offered) {
    return (
      <PresenceIntroScreen
        step={presence.step}
        withAppClosed={presence.withAppClosed}
        onContinue={presence.accept}
        onNotNow={presence.decline}
        onBackground={presence.answerBackground}
      />
    );
  }
  // The copy of the project on the phone decides between the report and «Usa la web»: one
  // neutral moment (bounded) rather than one home drawn and replaced by another.
  if (projectView.status === ProjectStatus.READING) {
    return <NeutralScreen />;
  }
  // No copy: «Usa la web» only once the server said there is no single project.
  if (projectView.status === ProjectStatus.LOOKING) {
    return (
      <ProjectLoadingScreen
        problem={projectView.problem}
        signingOut={loadingSignOut.signingOut}
        onMarkAttendance={() =>
          navigation.navigate(ShellRoute.ASISTENCIA, {
            origin: AttendanceOrigin.MINE,
          })
        }
        onSignOut={() => {
          loadingSignOut.run().catch(() => undefined);
        }}
      />
    );
  }
  const snapshot = attendance.snapshot;
  const owner = snapshot?.profiles.find(
    profile => profile.personaId === snapshot.currentPersonaId,
  );
  return (
    <OnsiteNavigator
      start={decision.klima}
      user={state.profile?.user ?? null}
      outdated={decision.outdated}
      project={project}
      attendance={
        snapshot
          ? {
              profiles: snapshot.profiles.length,
              ownerPersonaId: owner?.personaId ?? null,
              ownerName: owner?.name ?? null,
              waiting: snapshot.waiting,
            }
          : null
      }
      actions={{
        openAttendance: entry =>
          navigation.navigate(ShellRoute.ASISTENCIA, {
            origin:
              entry === MenuEntry.MY_ATTENDANCE
                ? AttendanceOrigin.MINE
                : AttendanceOrigin.OTHER,
          }),
        signIn: email =>
          navigation.navigate(ShellRoute.ENTRAR, email ? { email } : undefined),
        activate: () => navigation.navigate(ShellRoute.ACTIVAR),
        signOut,
        openDiagnostics: __DEV__
          ? () => navigation.navigate(ShellRoute.DIAGNOSTICO)
          : undefined,
      }}
    />
  );
}

/**
 * The app: one NavigationContainer, the doors (Inicio, Asistencia, Entrar,
 * Klima, and the field person's Activar and Espera) and what changes between
 * them as the session does.
 *
 * A phone with no session waits for the attendance read (a neutral screen, at
 * most `ATTENDANCE_BRIDGE_TIMEOUT_MS`) so that one with face profiles opens
 * straight on attendance and Inicio is never drawn for it. Every other state
 * draws at once with what is known: the session and the profiles only move
 * the person afterwards, and only from places where that is safe.
 */
export default function RootNavigator(): React.JSX.Element {
  const { state } = useSession();
  const attendance = useAttendance();
  const [entered, setEntered] = useState(false);
  // A phone's own account that has claimed no one is, for where the app opens, a phone with no session.
  const opensOnAttendanceIfAny =
    state.status === SessionStatus.SIGNED_OUT ||
    accountPhaseOf(state) === AccountPhase.IDLE;
  const ready = entered || !opensOnAttendanceIfAny || attendance.settled;
  useEffect(() => {
    if (ready) setEntered(true);
  }, [ready]);
  // Once the app is up it never goes back to waiting (a sign-out must not unmount the stack).
  if (!ready) return <NeutralScreen />;
  return (
    <PendingCapturesProvider>
      <MyProjectProvider>
        <Shell />
      </MyProjectProvider>
    </PendingCapturesProvider>
  );
}

/**
 * The shell routes whose screens wear the light look (white, a light top bar):
 * only while one of them is in front is the status bar white with dark icons.
 * Over attendance (its own screens and cameras, frozen) the bar is the one it
 * had before Klima had a look of its own (`ATTENDANCE_STATUS_BAR`).
 */
const KLIMA_ROUTES: ReadonlySet<ShellRoute> = new Set([
  ShellRoute.INICIO,
  ShellRoute.ENTRAR,
  ShellRoute.ACTIVAR,
  ShellRoute.ESPERA,
  ShellRoute.KLIMA,
  ShellRoute.DIAGNOSTICO,
]);

export const KLIMA_STATUS_BAR: StatusBarProps = {
  barStyle: 'dark-content',
  backgroundColor: JORNADA_COLORS.fondo,
};

/**
 * Android's bar over attendance, as it has always been: AppCompat's own
 * `colorPrimaryDark` with light icons — `material_grey_600` by day, black by
 * night. The launch theme paints the window's bar white now (`styles.xml`, so
 * no grey strip shows while the app loads), and that white would otherwise be
 * the bar over the frozen screens, with light icons on it. iOS changed nothing
 * at launch: there attendance keeps the system's bar, with nothing pushed.
 */
export const ATTENDANCE_STATUS_BAR = {
  day: { barStyle: 'light-content', backgroundColor: '#757575' },
  night: { barStyle: 'light-content', backgroundColor: '#000000' },
} as const satisfies Record<string, StatusBarProps>;

/** The bar for the shell route in front; null leaves the system's. */
function statusBarFor(name: string): StatusBarProps | null {
  if (
    KLIMA_ROUTES.has(name as ShellRoute) ||
    name === devGallery()?.GALLERY_ROUTE
  ) {
    return KLIMA_STATUS_BAR;
  }
  if (name === ShellRoute.ASISTENCIA && Platform.OS === 'android') {
    return Appearance.getColorScheme() === 'dark'
      ? ATTENDANCE_STATUS_BAR.night
      : ATTENDANCE_STATUS_BAR.day;
  }
  return null;
}

/**
 * Paints the status bar for the shell route in front: call it when the
 * navigation is ready and on every change. Attendance as the first screen (a
 * phone with face profiles and no session) gets its bar earlier, in the commit
 * that first draws it, so the launch's white never shows over the frozen
 * screens. The app's own first screens are painted when the container is
 * ready, as always.
 */
function useShellStatusBar(initialRoute: ShellRoute): () => void {
  const entry = useRef<StatusBarProps | null>(null);
  const painted = useRef<StatusBarProps | null>(null);
  const paint = useCallback((name: string) => {
    const wanted = statusBarFor(name);
    if (wanted === painted.current) return;
    if (entry.current) StatusBar.popStackEntry(entry.current);
    entry.current = wanted ? StatusBar.pushStackEntry(wanted) : null;
    painted.current = wanted;
  }, []);
  useLayoutEffect(() => {
    if (initialRoute === ShellRoute.ASISTENCIA) paint(initialRoute);
  }, [initialRoute, paint]);
  useEffect(
    () => () => {
      if (entry.current) StatusBar.popStackEntry(entry.current);
      entry.current = null;
    },
    [],
  );
  return useCallback(() => {
    if (!navigationRef.isReady()) return;
    const root = navigationRef.getRootState();
    paint(root.routes[root.index].name);
  }, [paint]);
}

function Shell(): React.JSX.Element {
  const { state, retryRestore } = useSession();
  const attendance = useAttendance();
  const { project } = useMyProject();
  const faceProfiles = attendance.snapshot
    ? attendance.snapshot.profiles.length
    : null;
  const [initialRoute] = useState(
    () =>
      decideEntry({
        auth: state,
        faceProfiles,
        hasProject: project !== null,
        appVersion: NATIVE_APP_VERSION,
      }).route,
  );
  const signInEditing = useRef(false);
  const renameNotice = useRenameNotice(faceProfiles);
  const paintStatusBar = useShellStatusBar(initialRoute);
  const gallery = devGallery();
  // Always the latest function, without being a reason to restart the retry timer below.
  const retry = useRef(retryRestore);
  retry.current = retryRestore;
  const restoreTries = useRef(0);
  /** Any touch on the app, before it reaches a screen: from then on nothing moves the person by itself. */
  const touched = useRef(false);
  /** The late redirect happens at most once per launch. */
  const lateRedirected = useRef(false);

  // The FIRST read was unknown (it timed out), so the app opened on Inicio; a later one
  // found face profiles. Once per launch, and only an untouched Inicio, with nothing opened over it, goes to
  // attendance — never after the person did anything.
  useEffect(() => {
    if (
      !(
        state.status === SessionStatus.SIGNED_OUT ||
        accountPhaseOf(state) === AccountPhase.IDLE
      ) ||
      !faceProfiles ||
      attendance.firstReadUnknown !== true ||
      lateRedirected.current ||
      touched.current ||
      !navigationRef.isReady()
    ) {
      return;
    }
    const root = navigationRef.getRootState();
    if (root.routes.length === 1 && root.routes[0].name === ShellRoute.INICIO) {
      lateRedirected.current = true;
      resetTo(ShellRoute.ASISTENCIA);
    }
  }, [state, faceProfiles, attendance.firstReadUnknown]);

  const previous = useRef(state.status);
  useEffect(() => {
    const from = previous.current;
    previous.current = state.status;
    if (!navigationRef.isReady()) return;
    const root = navigationRef.getRootState();
    const target = routeAfterSessionChange({
      from,
      to: state.status,
      current: root.routes[root.index].name as ShellRoute,
      hasFacialProfiles: (faceProfiles ?? 0) > 0,
      signInEditing: signInEditing.current,
    });
    if (target) resetTo(target);
  }, [state.status, faceProfiles]);

  // «Esperando aprobación» follows the account: approved, it opens the home; withdrawn, it leaves.
  useEffect(() => {
    if (!navigationRef.isReady()) return;
    const root = navigationRef.getRootState();
    const target = decideEntry({
      auth: state,
      faceProfiles,
      hasProject: project !== null,
      appVersion: NATIVE_APP_VERSION,
    }).route;
    const move = routeAfterAccountChange({
      current: root.routes[root.index].name as ShellRoute,
      target,
    });
    if (move) resetTo(move);
  }, [state, faceProfiles, project]);

  // Restoring: try again on foreground, and every few seconds a bounded number of times
  // (the signal may be back — but a profile that keeps coming back malformed must not
  // keep rotating tokens for ever).
  useEffect(() => {
    const sub = AppState.addEventListener('change', next => {
      if (next === 'active') retry.current().catch(() => undefined);
    });
    const timer =
      state.status === SessionStatus.RESTORING
        ? setInterval(() => {
            restoreTries.current += 1;
            if (restoreTries.current > RESTORE_AUTO_RETRY_MAX_TRIES) {
              clearInterval(timer);
              return;
            }
            retry.current().catch(() => undefined);
          }, RESTORE_AUTO_RETRY_MS * 2)
        : undefined;
    // Only the status restarts the timer; a fresh RESTORING object per try must not reset the count.
    if (state.status !== SessionStatus.RESTORING) restoreTries.current = 0;
    return () => {
      sub.remove();
      if (timer) clearInterval(timer);
    };
  }, [state.status]);

  return (
    <SignInEditingContext.Provider value={signInEditing}>
      <RenameNoticeContext.Provider value={renameNotice}>
        <View
          style={styles.fill}
          onStartShouldSetResponderCapture={() => {
            touched.current = true;
            return false; // only watching: the touch goes on to whoever it was for
          }}
        >
          <NavigationContainer
            ref={navigationRef}
            theme={THEME}
            onReady={paintStatusBar}
            onStateChange={paintStatusBar}
          >
            <Stack.Navigator
              initialRouteName={initialRoute}
              screenOptions={{ headerShown: false }}
            >
              <Stack.Screen name={ShellRoute.INICIO} component={InicioRoute} />
              <Stack.Screen
                name={ShellRoute.ASISTENCIA}
                component={AsistenciaRoute}
                initialParams={{ origin: AttendanceOrigin.ENTRY }}
              />
              <Stack.Screen name={ShellRoute.ENTRAR} component={EntrarRoute} />
              <Stack.Screen
                name={ShellRoute.ACTIVAR}
                component={ActivarRoute}
              />
              <Stack.Screen name={ShellRoute.ESPERA} component={EsperaRoute} />
              <Stack.Screen name={ShellRoute.KLIMA} component={KlimaRoute} />
              {__DEV__ ? (
                <Stack.Screen name={ShellRoute.DIAGNOSTICO}>
                  {({ navigation }) => {
                    return (
                      <DiagnosticsScreen
                        onBack={() => navigation.goBack()}
                        tools={
                          gallery ? (
                            <gallery.GalleryRow
                              onPress={() =>
                                navigation.navigate(gallery.GALLERY_ROUTE)
                              }
                            />
                          ) : null
                        }
                      />
                    );
                  }}
                </Stack.Screen>
              ) : null}
              {__DEV__ && gallery ? (
                <Stack.Screen name={gallery.GALLERY_ROUTE}>
                  {({ navigation }) => (
                    <gallery.GalleryScreen onBack={() => navigation.goBack()} />
                  )}
                </Stack.Screen>
              ) : null}
            </Stack.Navigator>
          </NavigationContainer>
        </View>
      </RenameNoticeContext.Provider>
    </SignInEditingContext.Provider>
  );
}
