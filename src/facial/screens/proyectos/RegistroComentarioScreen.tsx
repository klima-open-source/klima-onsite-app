import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Modal,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Feather from 'react-native-vector-icons/Feather';
import { Colors, Shadows, Spacing, Radii } from '../../constants/theme';
import PrimaryButton from '../../components/PrimaryButton';
import type { AppScreenProps } from '../../navigation/types';

const MAX_OBSERVACION = 500;

// Se muestra solo después de que el reconocimiento facial validó la identidad y
// antes de la pantalla de resultado. La observación viaja como parámetro y se
// guarda junto con el registro en ResultadoReconocimientoScreen.
export default function RegistroComentarioScreen({ route, navigation }: AppScreenProps<'RegistroComentario'>) {
  const [observacion, setObservacion] = useState('');
  const [confirmVisible, setConfirmVisible] = useState(false);

  const trimmed = observacion.trim();

  const continueToResult = (comment: string) => {
    setConfirmVisible(false);
    navigation.replace('ResultadoReconocimiento', {
      ...route.params,
      observacion: comment || null,
    });
  };

  const handleSave = () => {
    if (!trimmed) {
      // Sin comentario no hay nada que confirmar — continúa el check-in
      continueToResult('');
      return;
    }
    setConfirmVisible(true);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => continueToResult('')} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Feather name="arrow-left" size={24} color={Colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Registro Diario</Text>
        <View style={{ width: 44 }} />
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.question}>¿Tienes algún comentario?</Text>
          <View style={styles.divider} />

          <Text style={styles.label}>OBSERVACIÓN</Text>
          <TextInput
            style={styles.textArea}
            multiline
            maxLength={MAX_OBSERVACION}
            placeholder="Escribe tu observación o comentario aquí..."
            placeholderTextColor={Colors.textSecondary}
            value={observacion}
            onChangeText={setObservacion}
            textAlignVertical="top"
          />
          <Text style={styles.counter}>{observacion.length} / {MAX_OBSERVACION}</Text>

          <View style={styles.infoCard}>
            <Feather name="info" size={18} color={Colors.primary} />
            <Text style={styles.infoText}>
              Los comentarios serán revisados por el supervisor del turno.
            </Text>
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <PrimaryButton
            label={trimmed ? 'Guardar comentario' : 'Continuar sin comentario'}
            onPress={handleSave}
          />
        </View>
      </KeyboardAvoidingView>

      <Modal visible={confirmVisible} transparent animationType="fade" onRequestClose={() => setConfirmVisible(false)}>
        <View style={styles.dimmer}>
          <View style={styles.modalCard}>
            <View style={styles.modalIconBadge}>
              <Feather name="check" size={28} color={Colors.primary} />
            </View>
            <Text style={styles.modalTitle}>¿Confirmar comentario?</Text>
            <Text style={styles.modalSub}>
              Una vez guardado, el comentario no podrá ser editado.
            </Text>
            <View style={styles.modalActions}>
              <PrimaryButton label="Confirmar" onPress={() => continueToResult(trimmed)} />
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setConfirmVisible(false)} activeOpacity={0.8}>
                <Text style={styles.cancelLabel}>Cancelar</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.ph,
    paddingVertical: Spacing.lg,
    backgroundColor: Colors.paper,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  headerTitle: { fontSize: 18, fontWeight: '800', color: Colors.textPrimary },
  content: { padding: Spacing.ph, paddingTop: Spacing.md },
  question: { fontSize: 20, fontWeight: '700', color: Colors.textPrimary },
  divider: { height: 1, backgroundColor: Colors.border, marginVertical: Spacing.lg },
  label: { fontSize: 13, fontWeight: '700', color: Colors.textSecondary, marginBottom: Spacing.sm + 4 },
  textArea: {
    height: 160,
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.md,
    padding: Spacing.md,
    fontSize: 14,
    color: Colors.textPrimary,
  },
  counter: {
    fontSize: 12,
    fontWeight: '500',
    color: Colors.textSecondary,
    alignSelf: 'flex-end',
    marginTop: Spacing.sm,
  },
  infoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm + 4,
    backgroundColor: Colors.primaryLight,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.md,
    padding: Spacing.md,
    marginTop: Spacing.lg,
  },
  infoText: { flex: 1, fontSize: 13, lineHeight: 18, color: Colors.textSecondary },
  footer: {
    padding: Spacing.ph,
    paddingBottom: Spacing.lg,
    backgroundColor: Colors.paper,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  dimmer: {
    flex: 1,
    backgroundColor: 'rgba(17, 24, 39, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.xl,
  },
  modalCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: Colors.paper,
    borderRadius: Radii.lg,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm + 4,
    ...Shadows.md,
  },
  modalIconBadge: {
    width: 64,
    height: 64,
    borderRadius: Radii.xl,
    backgroundColor: Colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.sm,
  },
  modalTitle: { fontSize: 20, fontWeight: '700', color: Colors.textPrimary, textAlign: 'center' },
  modalSub: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  modalActions: { alignSelf: 'stretch', gap: Spacing.sm + 4, marginTop: Spacing.sm },
  cancelBtn: {
    height: 48,
    borderRadius: Radii.full,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.paper,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelLabel: { fontSize: 15, fontWeight: '600', color: Colors.textSecondary },
});
