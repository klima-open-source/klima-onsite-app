import React, { memo } from 'react';
import { View, StyleSheet, TouchableOpacity, Text } from 'react-native';
import type { Persona } from '../types';
import { Colors, Spacing } from '../constants/theme';

interface Props {
  persona: Persona;
  onPress: () => void;
}

function PersonaCard({ persona, onPress }: Props) {
  const initials = persona.nombre
    .split(' ')
    .slice(0, 2)
    .map((w: string) => w[0] ?? '')
    .join('')
    .toUpperCase();

  return (
    <TouchableOpacity onPress={onPress} style={styles.container}>
      <View style={styles.avatar}>
        <Text style={styles.initials}>{initials}</Text>
      </View>
      <View style={styles.info}>
        <Text style={styles.name}>{persona.nombre}</Text>
        <Text style={styles.cedula}>Cédula: {persona.cedula}</Text>
        {persona.rol ? <Text style={styles.rol}>{persona.rol}</Text> : null}
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.md,
    backgroundColor: Colors.paper,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: { color: Colors.paper, fontWeight: '700', fontSize: 16 },
  info: { marginLeft: 12, flex: 1 },
  name: { color: Colors.textPrimary, fontSize: 16, fontWeight: '600' },
  cedula: { color: Colors.textSecondary, fontSize: 13 },
  rol: { color: Colors.textSecondary, fontSize: 13 },
});

export default memo(PersonaCard);
