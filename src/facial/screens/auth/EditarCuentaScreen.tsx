import React, { useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, TextInput, Alert, Image,
  KeyboardAvoidingView, Platform, ScrollView, Keyboard,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, Spacing, Radii } from '../../constants/theme';
import { databaseService } from '../../services/DatabaseService';
import type { AppScreenProps } from '../../navigation/types';

export default function EditarCuentaScreen({ route, navigation }: AppScreenProps<'EditarCuenta'>) {
  const { personaId } = route.params;
  const insets = useSafeAreaInsets();
  const [persona] = useState(() => databaseService.getPersonaById(personaId));
  const [nombre, setNombre] = useState(persona?.nombre ?? '');
  const [cedula, setCedula] = useState(persona?.cedula ?? '');
  const [saving, setSaving] = useState(false);

  const nombreTrim = nombre.trim();
  const cedulaTrim = cedula.trim();
  const cedulaChanged = cedulaTrim !== persona?.cedula;
  const changed = nombreTrim !== persona?.nombre || cedulaChanged;
  const canSave = !!persona && !!nombreTrim && !!cedulaTrim && changed && !saving;

  function save() {
    if (!canSave) return;
    Keyboard.dismiss();
    if (databaseService.cedulaExists(cedulaTrim, personaId)) {
      Alert.alert('Cédula ya registrada', 'Ya existe otro perfil con esa cédula.');
      return;
    }
    if (cedulaChanged) {
      Alert.alert(
        'Confirmar cambio de cédula',
        'Úsalo solo para corregir un error de digitación. Los registros pendientes de envío se actualizarán con los datos nuevos; los ya enviados no cambian.',
        [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Guardar', onPress: apply },
        ]
      );
    } else {
      apply();
    }
  }

  function apply() {
    setSaving(true);
    try {
      databaseService.updatePersonaIdentity(personaId, { nombre: nombreTrim, cedula: cedulaTrim });
      navigation.goBack();
    } catch {
      setSaving(false);
      Alert.alert('Error', 'No se pudieron guardar los cambios. Intenta de nuevo.');
    }
  }

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.safe}>
        <View style={styles.header}>
          <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.goBack()}>
            <Image source={require('../../assets/icon_chevron_left.png')} style={styles.headerChevron} />
          </TouchableOpacity>
          <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Editar cuenta</Text>
          <View style={{ width: 44 }} />
        </View>

        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + Spacing.xl }]}
          >
            <Text style={styles.intro}>
              Corrige los datos con los que te registraste. Si la cédula estaba mal escrita, los
              registros que no se han enviado saldrán con la cédula corregida.
            </Text>

            <Text style={styles.inputLabel}>Nombre completo</Text>
            <TextInput
              style={styles.input}
              value={nombre}
              onChangeText={setNombre}
              placeholder="Ej. Juan López"
              placeholderTextColor={Colors.textMuted}
              autoCapitalize="words"
              returnKeyType="next"
            />

            <Text style={styles.inputLabel}>Cédula / ID</Text>
            <TextInput
              style={styles.input}
              value={cedula}
              onChangeText={setCedula}
              placeholder="Ej. 12345678"
              placeholderTextColor={Colors.textMuted}
              keyboardType="numeric"
              returnKeyType="done"
              onSubmitEditing={Keyboard.dismiss}
            />

            <TouchableOpacity
              style={[styles.saveBtn, !canSave && { opacity: 0.5 }]}
              onPress={save}
              disabled={!canSave}
            >
              <Text style={styles.saveBtnText} numberOfLines={1} adjustsFontSizeToFit>Guardar cambios</Text>
            </TouchableOpacity>
          </ScrollView>
        </KeyboardAvoidingView>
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
  body: { paddingHorizontal: Spacing.ph, gap: Spacing.sm },
  intro: { fontSize: 13, color: Colors.textSecondary, marginBottom: Spacing.md },
  inputLabel: { fontSize: 13, fontWeight: '600', color: Colors.textPrimary, marginTop: Spacing.sm },
  input: {
    height: 48, borderWidth: 1.5, borderColor: Colors.border, borderRadius: Radii.md,
    paddingHorizontal: Spacing.md, fontSize: 15, color: Colors.textPrimary,
    backgroundColor: Colors.background,
  },
  saveBtn: {
    height: 52, backgroundColor: Colors.primary, borderRadius: Radii.full,
    alignItems: 'center', justifyContent: 'center', marginTop: Spacing.xl,
  },
  saveBtnText: { fontSize: 16, fontWeight: '700', color: Colors.paper },
});
