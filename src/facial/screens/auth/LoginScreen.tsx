import React, { useCallback, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView, Image, Modal,
  TextInput, KeyboardAvoidingView, Platform, ActivityIndicator, DeviceEventEmitter,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { databaseService } from '../../services/DatabaseService';
import { getRegisteredIds, getCurrentUser, isDemoMode } from '../../services/SessionService';
import {
  clearAbandonedDemoData,
  startDemoSession,
  validateDemoAccessCode,
} from '../../services/DemoService';
import { Colors, Spacing, Radii, Shadows } from '../../constants/theme';
import type { AuthScreenProps } from '../../navigation/types';

// Tintes de las tarjetas informativas (diseño Figma "app Solé"). Sólidos
// (equivalentes sobre blanco): con elevation, Android muestra la sombra a
// través de un fondo translúcido como una mancha gris.
const CARD_GREEN = '#E9F8E1';
const CARD_BLUE = '#E5F1F8';
const CARD_LIME = '#F8FFE9';
const BADGE_BLUE = '#EDF8FD';

export default function LoginScreen({ navigation }: AuthScreenProps<'Login'>) {
  const insets = useSafeAreaInsets();
  // Diseño "cuenta existente" cuando hay al menos una cuenta en el equipo;
  // diseño "primer registro" cuando no hay ninguna. Se re-evalúa al volver a
  // la pantalla (tras el primer registro o al eliminar cuentas).
  const [hasUsers, setHasUsers] = useState<boolean>(false);
  const [demoVisible, setDemoVisible] = useState(false);
  const [demoCode, setDemoCode] = useState('');
  const [demoError, setDemoError] = useState('');
  const [demoLoading, setDemoLoading] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (!isDemoMode()) clearAbandonedDemoData();
      getRegisteredIds()
        .then(ids => { if (active) setHasUsers(ids.length > 0); })
        .catch(() => { if (active) setHasUsers(false); });
      return () => { active = false; };
    }, [])
  );

  // "Ingresar a mi cuenta": va directo a la verificación facial del usuario
  // actual; si no hay usuario actual válido, abre la lista de cuentas.
  const handleIngresar = async () => {
    try {
      const currentId = await getCurrentUser();
      if (currentId != null && databaseService.getPersonaById(currentId)) {
        navigation.navigate('Onboarding', { mode: 'verify', personaId: currentId });
        return;
      }
    } catch {
      // Sin sesión previa — cae a la lista de cuentas
    }
    navigation.navigate('SwitchAccount');
  };

  const closeDemo = () => {
    if (demoLoading) return;
    setDemoVisible(false);
    setDemoCode('');
    setDemoError('');
  };

  const handleDemoAccess = async () => {
    if (!validateDemoAccessCode(demoCode)) {
      setDemoError('Código de acceso inválido.');
      return;
    }
    setDemoLoading(true);
    setDemoError('');
    try {
      await startDemoSession();
      setDemoVisible(false);
      DeviceEventEmitter.emit('authSuccess');
    } catch {
      setDemoError('No se pudo iniciar la demostración.');
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.safe}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scroll}
        >
          <View style={styles.hero}>
            <View style={styles.logoBadge}>
              <Image source={require('../../assets/icon_shield_tick.png')} style={styles.heroIcon} />
            </View>
            <Image source={require('../../assets/sole_logo.png')} style={styles.logo} />
            <Text style={styles.subtitle} numberOfLines={1} adjustsFontSizeToFit>
              seguridad y transparencia en campo
            </Text>
          </View>

          <View style={styles.cards}>
            <InfoCard color={CARD_GREEN} icon={require('../../assets/icon_personalcard.png')}
              title="Identidad Biométrica"
              desc="Reconocimiento facial al 100% local en el dispositivo" />
            <InfoCard color={CARD_BLUE} icon={require('../../assets/icon_home_wifi.png')}
              title="Funciona sin internet"
              desc="Registra asistencia sin conexión a internet." />
            <InfoCard color={CARD_LIME} icon={require('../../assets/icon_shield_tick.png')}
              title="Datos protegidos"
              desc="Tus fotos nunca se comparten con terceros." />
          </View>
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, Spacing.lg) }]}>
          {hasUsers ? (
            <>
              <TouchableOpacity style={styles.primaryBtn} onPress={handleIngresar} activeOpacity={0.85}>
                <Text style={styles.primaryBtnText} numberOfLines={1} adjustsFontSizeToFit>INGRESAR A MI CUENTA</Text>
                <Image source={require('../../assets/icon_arrow_right.png')} style={styles.btnArrow} />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={() => navigation.navigate('SwitchAccount')}
                activeOpacity={0.85}
              >
                <Text style={styles.secondaryBtnText} numberOfLines={1} adjustsFontSizeToFit>CAMBIAR DE CUENTA</Text>
              </TouchableOpacity>
            </>
          ) : (
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={() => navigation.navigate('Onboarding', { mode: 'register' })}
              activeOpacity={0.85}
            >
              <Text style={styles.primaryBtnText} numberOfLines={1} adjustsFontSizeToFit>COMENZAR MI REGISTRO</Text>
              <Image source={require('../../assets/icon_arrow_right.png')} style={styles.btnArrow} />
            </TouchableOpacity>
          )}

          <TouchableOpacity style={styles.demoLink} onPress={() => setDemoVisible(true)}>
            <Text style={styles.demoLinkText}>Acceso de demostración</Text>
          </TouchableOpacity>
        </View>

        <Modal visible={demoVisible} transparent animationType="fade" onRequestClose={closeDemo}>
          <KeyboardAvoidingView
            style={styles.demoOverlay}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={styles.demoCard}>
              <Text style={styles.demoTitle}>Acceso de demostración</Text>
              <Text style={styles.demoDescription}>
                Ingresa el código proporcionado para revisar las funciones de la aplicación.
              </Text>
              <TextInput
                style={styles.demoInput}
                value={demoCode}
                onChangeText={value => {
                  setDemoCode(value);
                  setDemoError('');
                }}
                placeholder="Código de acceso"
                placeholderTextColor={Colors.textMuted}
                autoCapitalize="characters"
                autoCorrect={false}
                secureTextEntry
                editable={!demoLoading}
                onSubmitEditing={handleDemoAccess}
              />
              {!!demoError && <Text style={styles.demoError}>{demoError}</Text>}
              <TouchableOpacity
                style={[styles.demoEnterBtn, demoLoading && styles.demoEnterBtnDisabled]}
                onPress={handleDemoAccess}
                disabled={demoLoading || !demoCode.trim()}
              >
                {demoLoading
                  ? <ActivityIndicator color={Colors.paper} />
                  : <Text style={styles.demoEnterText}>INGRESAR</Text>}
              </TouchableOpacity>
              <TouchableOpacity style={styles.demoCancelBtn} onPress={closeDemo} disabled={demoLoading}>
                <Text style={styles.demoCancelText}>Cancelar</Text>
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </Modal>
      </SafeAreaView>
    </View>
  );
}

function InfoCard({ icon, color, title, desc }: {
  icon: number; color: string; title: string; desc: string;
}) {
  return (
    <View style={[styles.infoCard, { backgroundColor: color }]}>
      <Image source={icon} style={styles.infoIcon} />
      <View style={styles.infoText}>
        <Text style={styles.infoTitle}>{title}</Text>
        <Text style={styles.infoDesc}>{desc}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.paper },
  safe: { flex: 1 },
  scroll: { paddingHorizontal: 24, paddingBottom: Spacing.xl },
  hero: { alignItems: 'center', marginTop: Spacing.xxl + 18, gap: 30 },
  logoBadge: {
    width: 93, height: 93, borderRadius: 29,
    backgroundColor: BADGE_BLUE,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 4.4,
    elevation: 3,
  },
  heroIcon: { width: 55, height: 55 },
  logo: { width: 88, height: 34, resizeMode: 'contain' },
  subtitle: {
    fontSize: 13, lineHeight: 18, color: '#4B5563',
    textAlign: 'center', textTransform: 'capitalize', marginTop: -20,
  },
  cards: { marginTop: 44, gap: 12 },
  infoCard: {
    flexDirection: 'row', alignItems: 'center',
    padding: 15, borderRadius: 20, gap: 10,
  },
  infoIcon: { width: 28, height: 28, resizeMode: 'contain' },
  infoText: { flex: 1, gap: 7 },
  infoTitle: {
    fontSize: 13, lineHeight: 18, fontWeight: '600',
    color: '#1F2937', textTransform: 'capitalize',
  },
  infoDesc: { fontSize: 12, lineHeight: 18, color: '#4B5563' },
  footer: { paddingHorizontal: 24, gap: 10 },
  primaryBtn: {
    backgroundColor: Colors.brandNavy, borderRadius: 46,
    paddingVertical: 16, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'center', gap: 10,
  },
  primaryBtnText: {
    fontSize: 13, lineHeight: 18, fontWeight: '700',
    color: Colors.background, textTransform: 'uppercase',
  },
  btnArrow: { width: 18, height: 18, resizeMode: 'contain' },
  secondaryBtn: {
    backgroundColor: Colors.brandLime, borderRadius: 42,
    paddingVertical: 13, alignItems: 'center', justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: 12, lineHeight: 18, fontWeight: '600',
    color: Colors.brandNavy, textTransform: 'uppercase',
  },
  demoLink: { alignItems: 'center', paddingVertical: Spacing.sm },
  demoLinkText: {
    color: Colors.textMuted,
    fontSize: 12,
    textDecorationLine: 'underline',
  },
  demoOverlay: {
    flex: 1,
    backgroundColor: 'rgba(17, 24, 39, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.xl,
  },
  demoCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: Colors.paper,
    borderRadius: Radii.lg,
    padding: Spacing.xl,
    ...Shadows.lg,
  },
  demoTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  demoDescription: {
    fontSize: 13,
    lineHeight: 19,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: Spacing.sm,
    marginBottom: Spacing.lg,
  },
  demoInput: {
    borderWidth: 1,
    borderColor: Colors.divider,
    borderRadius: Radii.sm,
    color: Colors.textPrimary,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    fontSize: 14,
  },
  demoError: {
    color: Colors.error,
    fontSize: 12,
    marginTop: Spacing.sm,
  },
  demoEnterBtn: {
    backgroundColor: Colors.brandNavy,
    borderRadius: Radii.full,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.md,
  },
  demoEnterBtnDisabled: { opacity: 0.6 },
  demoEnterText: { color: Colors.paper, fontSize: 13, fontWeight: '700' },
  demoCancelBtn: { alignItems: 'center', paddingTop: Spacing.md },
  demoCancelText: { color: Colors.textSecondary, fontSize: 13, fontWeight: '600' },
});
