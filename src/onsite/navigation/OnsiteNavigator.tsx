import React, { useCallback, useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { JornadaScreen } from '../day/JornadaScreen';
import { recordLine } from '../day/jornada-lines';
import { JornadaProvider, useJornada } from '../day/use-jornada';
import { canOpen, LandingKind } from '../auth/access';
import { AvisosScreen } from '../home/AvisosScreen';
import { GuideScreen } from '../home/GuideScreen';
import { KlimaCasa } from '../home/KlimaCasa';
import type { AttendanceSummary } from '../home/casa';
import type { KlimaCasaProps } from '../home/KlimaCasa';
import { MyAccountScreen } from '../home/MyAccountScreen';
import { SignOutProvider, useSignOutState } from '../home/sign-out';
import { MyRecordScreen } from '../home/MyRecordScreen';
import { MenuEntry } from '../menu/menu';
import { RequestsProvider } from '../notices/use-my-requests';
import { onTimeShown } from '../on-time/on-time';
import { OnTimeProvider, useMyOnTime } from '../on-time/use-my-on-time';
import { WhatWeRecordScreen } from '../home/WhatWeRecordScreen';
import { InventoryFlow } from '../inventory/InventoryFlow';
import { InventoryProvider } from '../inventory/use-inventory-state';
import { PhotoDayFlow } from '../photo-day/PhotoDayFlow';
import { isAskedForPhoto, PhotoDayProvider } from '../photo-day/use-photo-day';
import { PresenceIntroStep } from '../presence/presence-controller';
import { PresenceIntroScreen } from '../presence/PresenceIntroScreen';
import { usePresenceChoice, usePresenceIntro } from '../presence/usePresence';
import type { PresenceIntro } from '../presence/usePresence';
import { sentAsOf } from '../auth/session-kind';
import { UserRole } from '~/types/user';
import { OnsiteScreen } from './screens';
import { OnsiteRoute } from './types';
import type { OnsiteStackParams } from './types';

const Stack = createNativeStackNavigator<OnsiteStackParams>();

type OnsiteNavigatorProps = Omit<KlimaCasaProps, 'homeNavigation'>;

/**
 * Klima's stack, mounted inside the shell's single NavigationContainer. The
 * room reads the live session through its props, so a restore that finishes
 * after the first render changes what it shows without remounting anything.
 * Every pushed screen has the header's back arrow; the phone's back does the
 * same (the stack handles it). Nothing is more than two levels deep. The
 * hours of this phone's marks, «Lo que pediste» and the reports on time are
 * read once for the whole stack, and only for a person whose home shows them;
 * the hours again each time Klima is back in front from attendance, where a
 * mark was just made.
 */
export default function OnsiteNavigator(
  props: OnsiteNavigatorProps,
): React.JSX.Element {
  const { user, start } = props;
  // Hours, requests and reports on time are read only for a person whose home shows them: the reporter's home on «Hoy».
  const homeUser =
    user &&
    start.kind === LandingKind.SCREEN &&
    start.screen === OnsiteScreen.HOY &&
    canOpen(user, OnsiteScreen.HOY)
      ? user
      : null;
  return (
    <SignOutProvider signOut={props.actions.signOut}>
      <JornadaProvider
        ownerPersonaId={
          homeUser ? props.attendance?.ownerPersonaId ?? null : null
        }
      >
        <HoursReadOnReturn />
        <RequestsProvider userId={homeUser ? sentAsOf(homeUser) : null}>
          <OnTimeProvider userId={homeUser ? sentAsOf(homeUser) : null}>
            <PhotoDayProvider
              user={isAskedForPhoto(homeUser) ? homeUser : null}
            >
              <InventoryProvider
                user={homeUser?.role === UserRole.STOREKEEPER ? homeUser : null}
              >
                <Screens {...props} />
              </InventoryProvider>
            </PhotoDayProvider>
          </OnTimeProvider>
        </RequestsProvider>
      </JornadaProvider>
    </SignOutProvider>
  );
}

/**
 * Klima back in front (from attendance, by its strip or the phone's back):
 * the hours are read again at once, so a mark just made is on the card and on
 * «Jornada». Not at the first focus: the provider has just read them.
 */
function HoursReadOnReturn(): null {
  const { refresh } = useJornada();
  const shown = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (shown.current) refresh();
      shown.current = true;
    }, [refresh]),
  );
  return null;
}

/** The screens; while signing out, no swipe takes anyone back (the phone's back is held by the provider). */
function Screens(props: OnsiteNavigatorProps): React.JSX.Element {
  const { signingOut } = useSignOutState(props.actions.signOut);
  return (
    <Stack.Navigator
      initialRouteName={OnsiteRoute.CASA}
      screenOptions={{ headerShown: false, gestureEnabled: !signingOut }}
    >
      <Stack.Screen name={OnsiteRoute.CASA}>
        {({ navigation }) => (
          <KlimaCasa
            {...props}
            homeNavigation={{
              onOpenJornada: () => navigation.navigate(OnsiteRoute.JORNADA),
              onOpenGuide: (moment, type) =>
                navigation.navigate(OnsiteRoute.GUIA, { moment, type }),
              onOpenAvisos: () => navigation.navigate(OnsiteRoute.AVISOS),
              onOpenRecord: () => navigation.navigate(OnsiteRoute.REGISTRO),
              onOpenPhoto: mode =>
                navigation.navigate(OnsiteRoute.FOTO, { mode }),
              onOpenInventory: () =>
                navigation.navigate(OnsiteRoute.INVENTARIO),
            }}
          />
        )}
      </Stack.Screen>
      <Stack.Screen name={OnsiteRoute.JORNADA}>
        {({ navigation }) => (
          <JornadaScreen
            attendance={props.attendance}
            onMark={() => props.actions.openAttendance(MenuEntry.MY_ATTENDANCE)}
            onBack={() => navigation.goBack()}
          />
        )}
      </Stack.Screen>
      <Stack.Screen name={OnsiteRoute.GUIA}>
        {({ navigation, route }) => (
          <GuideScreen
            moment={route.params.moment}
            type={route.params.type}
            onBack={() => navigation.goBack()}
          />
        )}
      </Stack.Screen>
      <Stack.Screen name={OnsiteRoute.AVISOS}>
        {({ navigation }) => (
          <AvisosScreen onBack={() => navigation.goBack()} />
        )}
      </Stack.Screen>
      <Stack.Screen name={OnsiteRoute.REGISTRO}>
        {({ navigation }) => (
          <MyRecordRoute
            attendance={props.attendance}
            onBack={() => navigation.goBack()}
            onOpenWhatWeRecord={() =>
              navigation.navigate(OnsiteRoute.QUE_REGISTRA)
            }
            onOpenAccount={() => navigation.navigate(OnsiteRoute.CUENTA)}
          />
        )}
      </Stack.Screen>
      <Stack.Screen name={OnsiteRoute.QUE_REGISTRA}>
        {({ navigation }) => (
          <WhatWeRecordRoute onBack={() => navigation.goBack()} />
        )}
      </Stack.Screen>
      <Stack.Screen name={OnsiteRoute.FOTO}>
        {({ navigation, route }) =>
          props.user && props.project ? (
            <PhotoDayFlow
              mode={route.params.mode}
              user={props.user}
              project={props.project}
              onDone={() => navigation.goBack()}
            />
          ) : null
        }
      </Stack.Screen>
      <Stack.Screen name={OnsiteRoute.INVENTARIO}>
        {({ navigation }) =>
          props.user && props.project ? (
            <InventoryFlow
              user={props.user}
              project={props.project}
              onDone={() => navigation.goBack()}
            />
          ) : null
        }
      </Stack.Screen>
      <Stack.Screen name={OnsiteRoute.CUENTA}>
        {({ navigation }) =>
          props.user ? (
            <MyAccountScreen
              user={props.user}
              attendance={props.attendance}
              project={props.project}
              actions={props.actions}
              onBack={() => navigation.goBack()}
            />
          ) : null
        }
      </Stack.Screen>
    </Stack.Navigator>
  );
}

/** «Mi registro», with the month's numbers as the home's card shows them (the stack's hours and count). */
function MyRecordRoute(props: {
  attendance: AttendanceSummary | null;
  onBack: () => void;
  onOpenWhatWeRecord: () => void;
  onOpenAccount: () => void;
}): React.JSX.Element {
  const { jornada } = useJornada();
  const onTime = useMyOnTime();
  return (
    <MyRecordScreen
      record={jornada ? recordLine(jornada, props.attendance) : null}
      onTime={onTimeShown(onTime.copy, onTime.fresh)}
      onBack={props.onBack}
      onOpenWhatWeRecord={props.onOpenWhatWeRecord}
      onOpenAccount={props.onOpenAccount}
    />
  );
}

/** «Ahora no» for the step of «Antes de empezar» that is showing. */
function notNow(intro: PresenceIntro): void {
  if (intro.step === PresenceIntroStep.BACKGROUND) {
    intro.answerBackground(false);
  } else {
    intro.decline();
  }
}

/**
 * «Qué registra la app», with the farm-entry record's row for a person it is
 * for. «Antes de empezar» asked for from that row shows here, in place of the
 * screen and over the Klima stack, which stays mounted: after the answer the
 * person is back on the row they tapped. While it shows, Android's back is
 * «Ahora no», and so is leaving the screen any other way.
 */
function WhatWeRecordRoute(props: { onBack: () => void }): React.JSX.Element {
  const presence = usePresenceChoice();
  const intro = usePresenceIntro();
  const inPlace = intro.offered && intro.step !== PresenceIntroStep.NONE;
  const latest = useRef({ intro, inPlace });
  latest.current = { intro, inPlace };

  useEffect(() => {
    if (!inPlace) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      notNow(latest.current.intro);
      return true;
    });
    return () => sub.remove();
  }, [inPlace]);

  // Left unanswered (an iOS swipe back): it was not a «sí».
  useEffect(
    () => () => {
      if (latest.current.inPlace) notNow(latest.current.intro);
    },
    [],
  );

  if (intro.offered && intro.step !== PresenceIntroStep.NONE) {
    return (
      <PresenceIntroScreen
        step={intro.step}
        withAppClosed={intro.withAppClosed}
        onContinue={intro.accept}
        onNotNow={intro.decline}
        onBackground={intro.answerBackground}
      />
    );
  }
  return (
    <WhatWeRecordScreen
      onBack={props.onBack}
      presence={{
        choice: presence.choice,
        onTurnOn: presence.turnOn,
        onTurnOff: presence.turnOff,
        onOpenSettings: presence.openSettings,
      }}
    />
  );
}
