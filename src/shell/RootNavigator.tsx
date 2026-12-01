import React, { useEffect, useRef, useState } from 'react';
import { AppState, View, StyleSheet } from 'react-native';
import {
  DefaultTheme,
  NavigationContainer,
  createNavigationContainerRef,
  useNavigationState,
} from '@react-navigation/native';
import type { NavigationState } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import FacialGate from '../facial/FacialGate';
import FacialNavigator from '../facial/navigation/FacialNavigator';
import type { RootStackParams } from '../facial/navigation/types';
import { canOpenInSession, homeScreen } from '../onsite/auth/access';
import {
  SessionStatus,
  RESTORE_AUTO_RETRY_MS,
} from '../onsite/auth/auth-service';
import { useSession } from '../onsite/auth/SessionProvider';
import { SignInScreen } from '../onsite/auth/SignInScreen';
import { MenuEntry } from '../onsite/menu/menu';
import OnsiteNavigator from '../onsite/navigation/OnsiteNavigator';
import { OnsiteScreen } from '../onsite/navigation/screens';
import { NATIVE_APP_VERSION } from '../onsite/version';
import { JORNADA_COLORS } from '../ui/tokens';
import { DiagnosticsScreen } from './DiagnosticsScreen';
import { EntryScreen } from './EntryScreen';
import { ShellStripBar } from './ShellStrip';
import { decideEntry, routeAfterSessionChange } from './entry';
import { shellStripFor, ShellStripKind } from './strip';
import { STRIP_TEXTS } from './texts';
import { AttendanceOrigin, ShellRoute } from './types';
import type { ShellStackParams } from './types';
import {
  AttendanceContext,
  useAttendance,
  useAttendanceSnapshot,
} from './use-attendance-snapshot';

const Stack = createNativeStackNavigator<ShellStackParams>();
const navigationRef = createNavigationContainerRef<ShellStackParams>();

const THEME = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: JORNADA_COLORS.fondo },
};

const styles = StyleSheet.create({ fill: { flex: 1 } });

/** `FacialNavigator`'s `initialRouteName`. */
const FACIAL_INITIAL_ROUTE: keyof RootStackParams = 'Login';

type ShellProps<R extends ShellRoute> = NativeStackScreenProps<
  ShellStackParams,
  R
>;

/** Phase 1 has no project on the profile: nothing here depends on it until «Hoy» arrives (T2). */
const HAS_PROJECT_UNKNOWN = false;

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
  return (
    <EntryScreen
      onAttendance={() =>
        navigation.navigate(ShellRoute.ASISTENCIA, {
          origin: AttendanceOrigin.ENTRY,
        })
      }
      onAccount={() => navigation.navigate(ShellRoute.ENTRAR)}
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
  const facialRoute = useNavigationState(shellState =>
    activeFacialRoute(shellState, route.key),
  );
  const home =
    state.status === SessionStatus.SIGNED_IN
      ? homeScreen({
          user: state.profile.user,
          hasProject: HAS_PROJECT_UNKNOWN,
          reportScreen: state.profile.client.reportScreen,
        })
      : null;
  const strip = shellStripFor({ facialRoute, session: state.status, home });
  const toKlima = () => resetTo(ShellRoute.KLIMA);
  const hasSession = state.status !== SessionStatus.SIGNED_OUT;
  const backLabel =
    home === OnsiteScreen.TABLERO
      ? STRIP_TEXTS.backToBoard
      : STRIP_TEXTS.backToHoy;

  return (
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
            strip.kind === ShellStripKind.SIGN_IN
              ? navigation.navigate(ShellRoute.ENTRAR)
              : toKlima()
          }
        />
      ) : null}
    </View>
  );
}

function EntrarRoute({ navigation, route }: ShellProps<ShellRoute.ENTRAR>) {
  return (
    <SignInScreen
      initialEmail={route.params?.email}
      onBack={() =>
        navigation.canGoBack()
          ? navigation.goBack()
          : resetTo(ShellRoute.INICIO)
      }
    />
  );
}

function KlimaRoute({ navigation }: ShellProps<ShellRoute.KLIMA>) {
  const { state, signOut } = useSession();
  const attendance = useAttendance();
  const decision = decideEntry({
    auth: state,
    faceProfiles: attendance.snapshot?.profiles.length ?? null,
    hasProject: HAS_PROJECT_UNKNOWN,
    appVersion: NATIVE_APP_VERSION,
  });
  // Signing out leaves this route on the next commit; until then there is nothing to show.
  if (!decision.klima) return null;
  const snapshot = attendance.snapshot;
  const owner = snapshot?.profiles.find(
    profile => profile.personaId === snapshot.currentPersonaId,
  );
  return (
    <OnsiteNavigator
      start={decision.klima}
      user={state.profile?.user ?? null}
      outdated={decision.outdated}
      attendance={
        snapshot
          ? {
              profiles: snapshot.profiles.length,
              ownerName: owner?.name ?? null,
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
        signOut,
      }}
    />
  );
}

/**
 * The app: one NavigationContainer, the four doors (Inicio, Asistencia,
 * Entrar, Klima) and what changes between them as the session does. Nothing
 * here waits: the first frame is drawn with what is known, and the session and
 * the attendance profiles only move the person afterwards, and only from
 * places where that is safe.
 */
export default function RootNavigator(): React.JSX.Element {
  const { state, retryRestore } = useSession();
  const attendance = useAttendanceSnapshot();
  const faceProfiles = attendance.snapshot
    ? attendance.snapshot.profiles.length
    : null;
  const [initialRoute] = useState(
    () =>
      decideEntry({
        auth: state,
        faceProfiles,
        hasProject: HAS_PROJECT_UNKNOWN,
        appVersion: NATIVE_APP_VERSION,
      }).route,
  );

  // The profiles arrive after the first frame: a signed-out phone that has some
  // goes to attendance, as 1.3.3 did — but only from the untouched Inicio.
  const profilesHandled = useRef(false);
  useEffect(() => {
    if (!attendance.settled || profilesHandled.current) return;
    profilesHandled.current = true;
    if (
      faceProfiles !== null &&
      faceProfiles > 0 &&
      state.status === SessionStatus.SIGNED_OUT &&
      navigationRef.isReady() &&
      navigationRef.getRootState().routes.length === 1 &&
      navigationRef.getRootState().routes[0].name === ShellRoute.INICIO
    ) {
      resetTo(ShellRoute.ASISTENCIA);
    }
  }, [attendance.settled, faceProfiles, state.status]);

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
    });
    if (target) resetTo(target);
  }, [state.status, faceProfiles]);

  // Restoring: try again on foreground and every few seconds (the signal may be back).
  useEffect(() => {
    const sub = AppState.addEventListener('change', next => {
      if (next === 'active') retryRestore().catch(() => undefined);
    });
    const timer =
      state.status === SessionStatus.RESTORING
        ? setInterval(() => {
            retryRestore().catch(() => undefined);
          }, RESTORE_AUTO_RETRY_MS * 2)
        : undefined;
    return () => {
      sub.remove();
      if (timer) clearInterval(timer);
    };
  }, [state.status, retryRestore]);

  return (
    <AttendanceContext.Provider value={attendance}>
      <NavigationContainer ref={navigationRef} theme={THEME}>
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
          <Stack.Screen name={ShellRoute.KLIMA} component={KlimaRoute} />
          {__DEV__ ? (
            <Stack.Screen
              name={ShellRoute.DIAGNOSTICO}
              component={DiagnosticsScreen}
            />
          ) : null}
        </Stack.Navigator>
      </NavigationContainer>
    </AttendanceContext.Provider>
  );
}
