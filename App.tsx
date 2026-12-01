import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionProvider } from './src/onsite/auth/SessionProvider';
import RootNavigator from './src/shell/RootNavigator';

// The app is Klima Onsite: the session first (bounded, 3 s at most), then the
// root navigator, which decides the first screen. Attendance is mounted lazily
// inside it, behind its own startup gate.
export default function App() {
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <RootNavigator />
      </SessionProvider>
    </SafeAreaProvider>
  );
}
