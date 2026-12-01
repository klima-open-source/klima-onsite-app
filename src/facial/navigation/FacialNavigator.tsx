import React, { useEffect } from 'react';
import { DeviceEventEmitter } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { NavigationHelpers } from '@react-navigation/native';

import LoginScreen from '../screens/auth/LoginScreen';
import SwitchAccountScreen from '../screens/auth/SwitchAccountScreen';
import OnboardingScreen from '../screens/auth/OnboardingScreen';
import EditarCuentaScreen from '../screens/auth/EditarCuentaScreen';
import DashboardScreen from '../screens/home/DashboardScreen';
import ProfileScreen from '../screens/profile/ProfileScreen';
import CalendarScreen from '../screens/calendario/CalendarScreen';
import ReconocimientoFacialScreen from '../screens/proyectos/ReconocimientoFacialScreen';
import RegistroComentarioScreen from '../screens/proyectos/RegistroComentarioScreen';
import ResultadoReconocimientoScreen from '../screens/proyectos/ResultadoReconocimientoScreen';

import type { RootStackParams } from './types';

const Stack = createNativeStackNavigator<RootStackParams>();

/** Restarts THIS stack when the person signs in or out of the attendance module. */
function ResetOnAuth(props: {
  navigation: Pick<NavigationHelpers<RootStackParams>, 'reset'>;
  children: React.ReactNode;
}) {
  const { navigation } = props;

  useEffect(() => {
    const onSuccess = DeviceEventEmitter.addListener('authSuccess', () => {
      navigation.reset({ index: 0, routes: [{ name: 'Dashboard' }] });
    });
    const onLogout = DeviceEventEmitter.addListener('authLogout', () => {
      navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
    });
    return () => { onSuccess.remove(); onLogout.remove(); };
  }, [navigation]);

  return <>{props.children}</>;
}

const withAuthResets: React.ComponentProps<typeof Stack.Navigator>['layout'] = ({
  navigation,
  children,
}) => <ResetOnAuth navigation={navigation}>{children}</ResetOnAuth>;

export default function FacialNavigator() {
  return (
    <Stack.Navigator
      initialRouteName="Login"
      screenOptions={{ headerShown: false }}
      layout={withAuthResets}
    >
      <Stack.Screen name="Login" component={LoginScreen} />
      <Stack.Screen name="SwitchAccount" component={SwitchAccountScreen} />
      <Stack.Screen name="Onboarding" component={OnboardingScreen} />
      <Stack.Screen name="EditarCuenta" component={EditarCuentaScreen} />
      <Stack.Screen name="Dashboard" component={DashboardScreen} />
      <Stack.Screen name="Profile" component={ProfileScreen} />
      <Stack.Screen name="Calendar" component={CalendarScreen} />
      <Stack.Screen name="ReconocimientoFacial" component={ReconocimientoFacialScreen} />
      <Stack.Screen name="RegistroComentario" component={RegistroComentarioScreen} />
      <Stack.Screen name="ResultadoReconocimiento" component={ResultadoReconocimientoScreen} />
    </Stack.Navigator>
  );
}
