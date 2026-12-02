import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { AvisosScreen } from '../home/AvisosScreen';
import { GuideScreen } from '../home/GuideScreen';
import { KlimaCasa } from '../home/KlimaCasa';
import type { KlimaCasaProps } from '../home/KlimaCasa';
import { MyAccountScreen } from '../home/MyAccountScreen';
import { SignOutProvider, useSignOutState } from '../home/sign-out';
import { MyRecordScreen } from '../home/MyRecordScreen';
import { WhatWeRecordScreen } from '../home/WhatWeRecordScreen';
import { usePresenceChoice } from '../presence/usePresence';
import { OnsiteRoute } from './types';
import type { OnsiteStackParams } from './types';

const Stack = createNativeStackNavigator<OnsiteStackParams>();

type OnsiteNavigatorProps = Omit<KlimaCasaProps, 'homeNavigation'>;

/**
 * Klima's stack, mounted inside the shell's single NavigationContainer. The
 * room reads the live session through its props, so a restore that finishes
 * after the first render changes what it shows without remounting anything.
 * Every pushed screen has the header's back arrow; the phone's back does the
 * same (the stack handles it). Nothing is more than two levels deep.
 */
export default function OnsiteNavigator(
  props: OnsiteNavigatorProps,
): React.JSX.Element {
  return (
    <SignOutProvider signOut={props.actions.signOut}>
      <Screens {...props} />
    </SignOutProvider>
  );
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
              onOpenGuide: moment =>
                navigation.navigate(OnsiteRoute.GUIA, { moment }),
              onOpenAvisos: () => navigation.navigate(OnsiteRoute.AVISOS),
              onOpenRecord: () => navigation.navigate(OnsiteRoute.REGISTRO),
            }}
          />
        )}
      </Stack.Screen>
      <Stack.Screen name={OnsiteRoute.GUIA}>
        {({ navigation, route }) => (
          <GuideScreen
            moment={route.params.moment}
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
          <MyRecordScreen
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

/** «Qué registra la app», with the farm-entry record's row for a person it is for. */
function WhatWeRecordRoute(props: { onBack: () => void }): React.JSX.Element {
  const presence = usePresenceChoice();
  return (
    <WhatWeRecordScreen
      onBack={props.onBack}
      presence={{
        choice: presence.choice,
        onTurnOn: presence.turnOn,
        onTurnOff: presence.turnOff,
      }}
    />
  );
}
