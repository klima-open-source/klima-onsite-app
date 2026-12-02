import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionProvider } from './src/onsite/auth/SessionProvider';
import { OutboxProvider } from './src/onsite/outbox/useOutbox';
import { PresenceProvider } from './src/onsite/presence/usePresence';
import RootNavigator from './src/shell/RootNavigator';
import { AttendanceProvider } from './src/shell/use-attendance-snapshot';

// The app is Klima Onsite. Attendance is read first and above the session, so
// the local read (bounded, 1.5 s) overlaps the Keychain restore (bounded, 3 s)
// instead of following it; then the root navigator decides the first screen.
// The attendance module itself is mounted lazily inside it, behind its own gate.
// The outbox sends on its own (start, foreground, network back) for whoever is
// signed in; it never holds a screen back. So does the farm-entry record, for a
// signed-in person whose role records entries (and who said yes to it).
export default function App() {
  return (
    <SafeAreaProvider>
      <AttendanceProvider>
        <SessionProvider>
          <OutboxProvider>
            <PresenceProvider>
              <RootNavigator />
            </PresenceProvider>
          </OutboxProvider>
        </SessionProvider>
      </AttendanceProvider>
    </SafeAreaProvider>
  );
}
