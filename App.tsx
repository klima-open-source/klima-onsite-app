import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionProvider } from './src/onsite/auth/SessionProvider';
import RootNavigator from './src/shell/RootNavigator';
import { AttendanceProvider } from './src/shell/use-attendance-snapshot';

// The app is Klima Onsite. Attendance is read first and above the session, so
// the local read (bounded, 1.5 s) overlaps the Keychain restore (bounded, 3 s)
// instead of following it; then the root navigator decides the first screen.
// The attendance module itself is mounted lazily inside it, behind its own gate.
export default function App() {
  return (
    <SafeAreaProvider>
      <AttendanceProvider>
        <SessionProvider>
          <RootNavigator />
        </SessionProvider>
      </AttendanceProvider>
    </SafeAreaProvider>
  );
}
