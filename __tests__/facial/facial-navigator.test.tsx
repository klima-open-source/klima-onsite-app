/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
import React from 'react';
import { DeviceEventEmitter } from 'react-native';
import {
  NavigationContainer,
  createNavigationContainerRef,
} from '@react-navigation/native';
import TestRenderer, { act } from 'react-test-renderer';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import FacialNavigator from '../../src/facial/navigation/FacialNavigator';

// Every screen is an empty component: this test is about the stack, not the screens.
jest.mock('../../src/facial/screens/auth/LoginScreen', () => () => null);
jest.mock(
  '../../src/facial/screens/auth/SwitchAccountScreen',
  () => () => null,
);
jest.mock('../../src/facial/screens/auth/OnboardingScreen', () => () => null);
jest.mock('../../src/facial/screens/auth/EditarCuentaScreen', () => () => null);
jest.mock('../../src/facial/screens/home/DashboardScreen', () => () => null);
jest.mock('../../src/facial/screens/profile/ProfileScreen', () => () => null);
jest.mock(
  '../../src/facial/screens/calendario/CalendarScreen',
  () => () => null,
);
jest.mock(
  '../../src/facial/screens/proyectos/ReconocimientoFacialScreen',
  () => () => null,
);
jest.mock(
  '../../src/facial/screens/proyectos/RegistroComentarioScreen',
  () => () => null,
);
jest.mock(
  '../../src/facial/screens/proyectos/ResultadoReconocimientoScreen',
  () => () => null,
);

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/** The keys of `RootStackParams`, read from the type itself so the test follows it. */
function paramsKeys(): string[] {
  const source = fs.readFileSync(
    path.resolve(__dirname, '../../src/facial/navigation/types.ts'),
    'utf8',
  );
  const block = source.match(/export type RootStackParams = \{([\s\S]*?)\n\};/);
  if (!block) throw new Error('RootStackParams not found');
  return [...block[1].matchAll(/^ {2}(\w+):/gm)].map(match => match[1]);
}

/** The navigator inside someone else's container, as the shell will mount it. */
function mount() {
  const ref = createNavigationContainerRef();
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <NavigationContainer ref={ref}>
        <FacialNavigator />
      </NavigationContainer>,
    );
  });
  return { ref, renderer };
}

describe('FacialNavigator', () => {
  it('nested in the shell, authSuccess and authLogout reset the attendance stack and not the shell', () => {
    const Shell = createNativeStackNavigator();
    const Home = () => null;
    const ref = createNavigationContainerRef();
    act(() => {
      TestRenderer.create(
        <NavigationContainer ref={ref}>
          <Shell.Navigator initialRouteName="Inicio">
            <Shell.Screen name="Inicio" component={Home} />
            <Shell.Screen name="Asistencia" component={FacialNavigator} />
          </Shell.Navigator>
        </NavigationContainer>,
      );
    });
    act(() => ref.navigate('Asistencia' as never));
    const nested = () =>
      ref.getRootState().routes[1].state?.routes.map(r => r.name);

    act(() => {
      DeviceEventEmitter.emit('authSuccess');
    });
    expect(ref.getRootState().routes.map(route => route.name)).toEqual([
      'Inicio',
      'Asistencia',
    ]);
    expect(nested()).toEqual(['Dashboard']);

    act(() => {
      DeviceEventEmitter.emit('authLogout');
    });
    expect(ref.getRootState().routes.map(route => route.name)).toEqual([
      'Inicio',
      'Asistencia',
    ]);
    expect(nested()).toEqual(['Login']);
  });

  it('the attendance stack registers the same ten screens, starting at Login', () => {
    const { ref } = mount();
    const state = ref.getRootState();

    expect(paramsKeys()).toHaveLength(10);
    expect([...state.routeNames].sort()).toEqual([...paramsKeys()].sort());
    expect(state.routes.map(route => route.name)).toEqual(['Login']);
  });

  it('authSuccess resets the attendance stack to Dashboard', () => {
    const { ref } = mount();
    act(() =>
      ref.navigate('Onboarding' as never, { mode: 'register' } as never),
    );
    expect(ref.getRootState().routes).toHaveLength(2);

    act(() => {
      DeviceEventEmitter.emit('authSuccess');
    });

    expect(ref.getRootState().routes.map(route => route.name)).toEqual([
      'Dashboard',
    ]);
  });

  it('authLogout resets it to Login', () => {
    const { ref } = mount();
    act(() => {
      DeviceEventEmitter.emit('authSuccess');
    });

    act(() => {
      DeviceEventEmitter.emit('authLogout');
    });

    expect(ref.getRootState().routes.map(route => route.name)).toEqual([
      'Login',
    ]);
  });

  it('only resets its own stack: it brings no container of its own and stops listening when unmounted', () => {
    const source = fs.readFileSync(
      path.resolve(
        __dirname,
        '../../src/facial/navigation/FacialNavigator.tsx',
      ),
      'utf8',
    );
    expect(source).not.toMatch(/<NavigationContainer/);

    const { ref, renderer } = mount();
    act(() => renderer.unmount());
    expect(() =>
      act(() => {
        DeviceEventEmitter.emit('authLogout');
      }),
    ).not.toThrow();
    expect(ref.isReady()).toBe(false);
  });
});
