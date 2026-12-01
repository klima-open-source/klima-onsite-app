import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import FacialGate from './src/facial/FacialGate';
import FacialNavigator from './src/facial/navigation/FacialNavigator';

// Until the root navigator arrives (T1.8) the attendance module is the whole
// app, behind its own startup gate.
export default function App() {
  return (
    <SafeAreaProvider>
      <NavigationContainer>
        <FacialGate>
          <FacialNavigator />
        </FacialGate>
      </NavigationContainer>
    </SafeAreaProvider>
  );
}
