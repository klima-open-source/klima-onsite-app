import React, { useCallback, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, FlatList, Alert, DeviceEventEmitter, Image,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Feather from 'react-native-vector-icons/Feather';
import { useFocusEffect } from '@react-navigation/native';
import { Colors, Spacing } from '../../constants/theme';
import { databaseService } from '../../services/DatabaseService';
import {
  getRegisteredIds, removeRegisteredId, clearCurrentUser,
} from '../../services/SessionService';
import type { Persona } from '../../types';
import type { AuthScreenProps } from '../../navigation/types';
import type { AppScreenProps } from '../../navigation/types';

// SwitchAccountScreen is used in both AuthStack and AppStack — accept either props
type Props = AuthScreenProps<'SwitchAccount'> | AppScreenProps<'SwitchAccount'>;

export default function SwitchAccountScreen({ navigation }: Props) {
  const insets = useSafeAreaInsets();
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [editing, setEditing] = useState(false);

  useFocusEffect(useCallback(() => {
    loadPersonas();
  }, []));

  async function loadPersonas() {
    const ids = await getRegisteredIds();
    const all = databaseService.getAllPersonas();
    setPersonas(all.filter(p => ids.includes(p.id)));
  }

  function handleSelect(persona: Persona) {
    if (editing) return;
    (navigation as any).navigate('Onboarding', { mode: 'verify', personaId: persona.id });
  }

  async function handleDelete(persona: Persona) {
    Alert.alert(
      'Eliminar perfil',
      `¿Eliminar el perfil de ${persona.nombre}? Esta acción no se puede deshacer.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar', style: 'destructive',
          onPress: async () => {
            databaseService.deletePersona(persona.id);
            await removeRegisteredId(persona.id);
            const remaining = await getRegisteredIds();
            if (remaining.length === 0) {
              await clearCurrentUser();
              DeviceEventEmitter.emit('authLogout');
            } else {
              loadPersonas();
            }
          },
        },
      ]
    );
  }

  function handleEdit(persona: Persona) {
    // Cambiar nombre/cédula cambia la identidad de asistencia: exige validar el rostro.
    (navigation as any).navigate('Onboarding', { mode: 'verify', personaId: persona.id, next: 'edit' });
  }

  function initials(nombre: string): string {
    return nombre.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2);
  }

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.safe}>
        <View style={styles.header}>
          <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.goBack()}>
            <Image source={require('../../assets/icon_chevron_left.png')} style={styles.headerChevron} />
          </TouchableOpacity>
          <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Cambiar de cuenta</Text>
          <TouchableOpacity style={styles.iconBtn} onPress={() => setEditing(e => !e)}>
            <Feather name={editing ? 'check' : 'edit-2'} size={20}
              color={editing ? Colors.brandGreen : Colors.brandNavy} />
          </TouchableOpacity>
        </View>

        <Text style={styles.intro}>
          {editing
            ? 'Edita los datos de un perfil (requiere validar tu rostro) o elimínalo con el ícono rojo.'
            : 'Selecciona el perfil que usará este equipo.'}
        </Text>

        <FlatList
          data={personas}
          keyExtractor={p => String(p.id)}
          contentContainerStyle={{ paddingHorizontal: 0, gap: Spacing.sm }}
          renderItem={({ item }) => (
            <View style={styles.cardRow}>
              <TouchableOpacity
                style={[styles.card, editing && { marginRight: 92 }]}
                onPress={() => handleSelect(item)}
                disabled={editing}
              >
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{initials(item.nombre)}</Text>
                </View>
                <View style={styles.cardText}>
                  <Text style={styles.cardName}>{item.nombre}</Text>
                  <Text style={styles.cardRole}>{item.rol ?? 'Operario'}</Text>
                </View>
                {!editing && <Image source={require('../../assets/icon_chevron_left.png')} style={styles.chevronRight} />}
              </TouchableOpacity>
              {editing && (
                <TouchableOpacity style={styles.editBtn} onPress={() => handleEdit(item)}>
                  <Feather name="edit-2" size={20} color={Colors.brandNavy} />
                </TouchableOpacity>
              )}
              {editing && (
                <TouchableOpacity style={styles.deleteBtn} onPress={() => handleDelete(item)}>
                  <Feather name="trash-2" size={20} color={Colors.redAlert} />
                </TouchableOpacity>
              )}
            </View>
          )}
          ListFooterComponent={
            <TouchableOpacity
              style={styles.newUserBtn}
              onPress={() => (navigation as any).navigate('Onboarding', { mode: 'register' })}
            >
              <Feather name="plus-circle" size={20} color={Colors.brandNavy} />
              <Text style={styles.newUserText}>REGISTRAR NUEVO USUARIO</Text>
            </TouchableOpacity>
          }
        />
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.paper },
  safe: { flex: 1 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: Spacing.ph, paddingVertical: Spacing.lg,
  },
  headerTitle: { fontSize: 20, fontWeight: '600', color: '#374151' },
  headerChevron: { width: 29, height: 29, resizeMode: 'contain' },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  intro: { fontSize: 13, color: Colors.textSecondary, paddingHorizontal: Spacing.ph, marginBottom: Spacing.md },
  cardRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Spacing.ph },
  card: {
    flex: 1, flexDirection: 'row', alignItems: 'center',
    backgroundColor: Colors.paper, borderRadius: 16,
    borderWidth: 1, borderColor: Colors.divider,
    padding: Spacing.md, gap: Spacing.md,
    shadowColor: '#000', shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.04, shadowRadius: 4.5, elevation: 2,
  },
  avatar: {
    width: 46, height: 46, borderRadius: 12,
    backgroundColor: Colors.divider,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { fontSize: 16, fontWeight: '600', color: Colors.textSecondary },
  cardText: { flex: 1 },
  cardName: { fontSize: 15, fontWeight: '600', color: '#4B5563' },
  cardRole: { fontSize: 12, color: Colors.textSecondary, marginTop: 2, textTransform: 'capitalize' },
  chevronRight: { width: 24, height: 24, resizeMode: 'contain', transform: [{ scaleX: -1 }] },
  editBtn: {
    position: 'absolute', right: 44,
    width: 44, height: 44, alignItems: 'center', justifyContent: 'center',
  },
  deleteBtn: {
    position: 'absolute', right: 0,
    width: 44, height: 44, alignItems: 'center', justifyContent: 'center',
  },
  newUserBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: Spacing.sm, marginTop: Spacing.md, marginHorizontal: Spacing.ph,
    backgroundColor: Colors.brandLime, borderRadius: 42, paddingVertical: 13,
  },
  newUserText: { fontSize: 12, fontWeight: '600', color: Colors.brandNavy },
});
