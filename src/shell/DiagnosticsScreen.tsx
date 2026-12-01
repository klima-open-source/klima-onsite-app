import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { runHermesChecks } from '../platform/hermes-checks';

/** Development builds only: what the shared Klima domain needs from this phone's engine. */
export function DiagnosticsScreen(): React.JSX.Element | null {
  const results = useMemo(() => (__DEV__ ? runHermesChecks() : null), []);
  if (!results) return null;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Diagnóstico</Text>
      {Object.entries(results).map(([check, passed]) => (
        <View key={check} style={styles.row}>
          <Text style={styles.label}>{check}</Text>
          <Text style={passed ? styles.pass : styles.fail}>
            {passed ? 'OK' : 'FALLA'}
          </Text>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 24, backgroundColor: '#ffffff', flexGrow: 1 },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: '#000000',
    marginBottom: 16,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', minHeight: 56 },
  label: { fontSize: 18, color: '#000000' },
  pass: { fontSize: 18, fontWeight: '700', color: '#146c2e' },
  fail: { fontSize: 18, fontWeight: '700', color: '#b00020' },
});
