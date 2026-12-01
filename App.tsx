import React, { useEffect, useState } from 'react';
import { View, ActivityIndicator, Text, StyleSheet, AppState } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AppNavigator from './src/facial/navigation/AppNavigator';
import { databaseService } from './src/facial/services/DatabaseService';
import { mlService } from './src/facial/services/MLService';
import { locationService } from './src/facial/services/LocationService';
import { Colors } from './src/facial/constants/theme';

export default function App() {
  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      databaseService.initialize(),
      mlService.loadModels(),
    ]).then(() => {
      databaseService.purgeOldSyncedRegistros();
      setReady(true);
    }).catch(e => {
      setInitError(String(e?.message ?? e));
    });
  }, []);

  // Keep a warm position watch while the app is in the foreground so a fresh GPS
  // fix is already cached by check-in (no "verificando ubicación" wait). No-op
  // without location permission; AppState 'active' re-arms after the user grants it
  // / returns to the app, and we stop it on background to save battery.
  useEffect(() => {
    locationService.startWatch();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') locationService.startWatch();
      else locationService.stopWatch();
    });
    return () => {
      sub.remove();
      locationService.stopWatch();
    };
  }, []);

  if (initError) {
    return (
      <SafeAreaProvider>
        <View style={styles.loading}>
          <Text style={[styles.loadingText, { color: 'red', textAlign: 'center', margin: 20 }]}>
            Error al iniciar modelos:{'\n'}{initError}
          </Text>
        </View>
      </SafeAreaProvider>
    );
  }

  if (!ready) {
    return (
      <SafeAreaProvider>
        <View style={styles.loading}>
          <ActivityIndicator color={Colors.primary} />
          <Text style={styles.loadingText}>Iniciando...</Text>
        </View>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <AppNavigator />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
  },
  loadingText: {
    marginTop: 12,
    color: Colors.primary,
    fontSize: 14,
  },
});
