import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';
import type { CameraPermissionStatus } from 'react-native-vision-camera';
import { Colors, Radii, Spacing } from '../constants/theme';

interface Props {
  status: CameraPermissionStatus;
  mustUseSettings: boolean;
  onContinue: () => void;
  onOpenSettings: () => void;
  onBack: () => void;
  isRequesting?: boolean;
  dark?: boolean;
}

export default function PermissionScreen({
  status,
  mustUseSettings,
  onContinue,
  onOpenSettings,
  onBack,
  isRequesting = false,
  dark = false,
}: Props) {
  const body = status === 'restricted'
    ? 'El acceso a la cámara está restringido en este dispositivo. Revisa la configuración del sistema.'
    : mustUseSettings
      ? 'El acceso a la cámara está desactivado. Actívalo en Configuración para usar esta función.'
      : 'La cámara se usa para registrar y verificar tu identidad facial.';

  return (
    <View style={[styles.container, dark && styles.containerDark]}>
      <Feather name="camera" size={52} color={dark ? Colors.brandSky : Colors.primary} />
      <Text style={[styles.title, dark && styles.textDark]}>Acceso a la cámara</Text>
      <Text style={[styles.body, dark && styles.bodyDark]}>
        {body}
      </Text>
      <View style={styles.actions}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={mustUseSettings ? 'Abrir Configuración' : 'Continuar'}
          onPress={mustUseSettings ? onOpenSettings : onContinue}
          disabled={isRequesting}
          style={[
            styles.btn,
            dark && styles.btnDark,
            isRequesting && styles.btnDisabled,
          ]}
        >
          <Text style={[styles.btnText, dark && styles.btnTextDark]}>
            {mustUseSettings ? 'Abrir Configuración' : isRequesting ? 'Continuando…' : 'Continuar'}
          </Text>
        </TouchableOpacity>
        {mustUseSettings && (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Volver"
            onPress={onBack}
            disabled={isRequesting}
            style={[styles.backBtn, isRequesting && styles.btnDisabled]}
          >
            <Feather name="chevron-left" size={20} color={dark ? Colors.paper : Colors.primary} />
            <Text style={[styles.backBtnText, dark && styles.backBtnTextDark]}>Volver</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.ph,
    paddingVertical: 32,
    backgroundColor: '#fff',
  },
  containerDark: { backgroundColor: '#000' },
  title: {
    marginTop: Spacing.lg,
    marginBottom: Spacing.sm,
    textAlign: 'center',
    fontSize: 22,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  textDark: { color: Colors.paper },
  body: {
    maxWidth: 440,
    color: Colors.textSecondary,
    textAlign: 'center',
    fontSize: 16,
    lineHeight: 23,
    marginBottom: Spacing.xl,
  },
  bodyDark: { color: 'rgba(255,255,255,0.75)' },
  actions: {
    width: '100%',
    maxWidth: 280,
    alignItems: 'stretch',
  },
  btn: {
    minHeight: 48,
    minWidth: 200,
    width: '100%',
    backgroundColor: Colors.primary,
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.md,
    borderRadius: Radii.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnDark: { backgroundColor: Colors.brandSky },
  btnDisabled: { opacity: 0.55 },
  btnText: { color: Colors.paper, fontWeight: '700' },
  btnTextDark: { color: Colors.brandNavy },
  backBtn: {
    minHeight: 48,
    width: '100%',
    marginTop: Spacing.md,
    paddingHorizontal: Spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backBtnText: {
    marginLeft: Spacing.xs,
    color: Colors.primary,
    fontWeight: '700',
  },
  backBtnTextDark: { color: Colors.paper },
});
