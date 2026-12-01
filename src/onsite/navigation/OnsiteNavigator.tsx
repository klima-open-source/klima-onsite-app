import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { KlimaCasa } from '../home/KlimaCasa';
import type { KlimaCasaProps } from '../home/KlimaCasa';
import { OnsiteRoute } from './types';
import type { OnsiteStackParams } from './types';

const Stack = createNativeStackNavigator<OnsiteStackParams>();

/**
 * Klima's stack, mounted inside the shell's single NavigationContainer. The
 * room reads the live session through its props, so a restore that finishes
 * after the first render changes what it shows without remounting anything.
 */
export default function OnsiteNavigator(
  props: KlimaCasaProps,
): React.JSX.Element {
  return (
    <Stack.Navigator
      initialRouteName={OnsiteRoute.CASA}
      screenOptions={{ headerShown: false }}
    >
      <Stack.Screen name={OnsiteRoute.CASA}>
        {() => <KlimaCasa {...props} />}
      </Stack.Screen>
    </Stack.Navigator>
  );
}
