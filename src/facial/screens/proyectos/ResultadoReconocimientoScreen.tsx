import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Feather from 'react-native-vector-icons/Feather';
import RNFS from 'react-native-fs';
import { databaseService } from '../../services/DatabaseService';
import { publishPendingRegistros } from '../../services/BackendService';
import type { LocationVerification } from '../../services/LocationService';
import { getBogotaDateTime } from '../../utils/dateUtils';
import { getClockAnchor, getTimeSettings } from '../../utils/timeIntegrity';
import { isDemoMode } from '../../services/SessionService';
import { Colors, Shadows, Spacing, Radii } from '../../constants/theme';
import PrimaryButton from '../../components/PrimaryButton';
import type { AppScreenProps } from '../../navigation/types';

export default function ResultadoReconocimientoScreen({ route, navigation }: AppScreenProps<'ResultadoReconocimiento'>) {
  const { resultado, proyecto_id, tipo, coordinates, photoPath, withinRadius, locationMessage, observacion } = route.params;
  const savedRef = useRef(false);
  const [isSaving, setIsSaving] = useState(resultado.matched);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [locationVerification, setLocationVerification] =
    useState<LocationVerification | null>(null);

  const [eventDateTime, setEventDateTime] = useState(() => getBogotaDateTime(Date.now()));
  const { fecha, hora } = eventDateTime;
  useEffect(() => {
    async function saveRegistro() {
      if (!resultado.matched || !resultado.persona || savedRef.current) {
        setIsSaving(false);
        return;
      }

      savedRef.current = true;

      try {
        if (isDemoMode()) {
          const registroId = databaseService.insertRegistro({
            persona_id: resultado.persona.id,
            proyecto_id,
            tipo,
            fecha,
            hora,
            nombre_snapshot: resultado.persona.nombre,
            cedula_snapshot: resultado.persona.cedula,
            observacion: observacion ?? null,
          });
          databaseService.markRegistroEnviado(registroId);
          setLocationVerification({
            coordinates: null,
            distanceMeters: null,
            requiresVerification: false,
            withinRadius: true,
            message: 'Ubicación simulada para demostración.',
            needsLocationSettings: false,
          });
          return;
        }

        // Coordinates already verified in ReconocimientoFacialScreen — reuse them
        setLocationVerification({
          coordinates: coordinates
            ? {
                ...coordinates,
                accuracy: null,
              }
            : null,
          distanceMeters: null,
          requiresVerification: true,
          withinRadius: withinRadius ?? true,
          message: withinRadius === false ? (locationMessage ?? 'Fuera del área.') : 'Ubicación verificada.',
          needsLocationSettings: false,
        });

        // Clock anchor captured at check-in: the wall clock paired with the
        // tamper-proof monotonic clock + boot counter. The backend cross-checks
        // wall-vs-monotonic across check-ins and reconstructs the true time from an
        // online anchor, so a faked wall clock is caught even fully offline.
        const [anchor, timeSettings] = await Promise.all([
          getClockAnchor(),
          getTimeSettings(),
        ]);
        if (timeSettings.autoTimeZone === false) {
          if (photoPath) {
            try { await RNFS.unlink(photoPath); } catch { /* best-effort cleanup */ }
          }
          throw new Error(
            'Activa la zona horaria automática en la configuración del dispositivo para registrar tu asistencia.'
          );
        }
        // Use the exact wall-clock sample paired with elapsedMs and always render it
        // as Colombia time. Device time-zone changes cannot shift the stored event.
        const capturedDateTime = getBogotaDateTime(anchor.wallMs);
        setEventDateTime(capturedDateTime);
        const autoTimeOff = timeSettings.autoTime === false;

        if (!photoPath) {
          throw new Error('No se pudo conservar la foto del reconocimiento. Intenta de nuevo.');
        }

        const registroId = databaseService.insertRegistro({
          persona_id: resultado.persona.id,
          proyecto_id,
          tipo,
          fecha: capturedDateTime.fecha,
          hora: capturedDateTime.hora,
          elapsed_ms: anchor.elapsedMs,
          boot_count: anchor.bootCount,
          auto_time_off: autoTimeOff,
          nombre_snapshot: resultado.persona.nombre,
          cedula_snapshot: resultado.persona.cedula,
          latitud: coordinates?.latitude ?? null,
          longitud: coordinates?.longitude ?? null,
          observacion: observacion ?? null,
        });

        if (!registroId) {
          throw new Error('No se pudo guardar el registro de asistencia.');
        }

        const dir = `${RNFS.DocumentDirectoryPath}/registros`;
        await RNFS.mkdir(dir);
        const finalPath = `${dir}/registro_${registroId}.jpg`;
        if (await RNFS.exists(finalPath)) {
          await RNFS.unlink(finalPath);
        }
        await RNFS.moveFile(photoPath, finalPath);
        databaseService.updateRegistroFotoPath(registroId, finalPath);

        // Fire-and-forget publish — non-fatal if it fails
        publishPendingRegistros().catch(() => {});
      } catch (error) {
        setSaveError(error instanceof Error ? error.message : 'No se pudo guardar el registro.');
      } finally {
        setIsSaving(false);
      }
    }

    saveRegistro();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <SafeAreaView style={rStyles.container} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={rStyles.content}>
        {/* Status icon */}
        <View style={[rStyles.iconCircle, resultado.matched && !saveError ? rStyles.iconSuccess : rStyles.iconError]}>
          {isSaving ? (
            <ActivityIndicator color={Colors.paper} size="large" />
          ) : (
            <Feather
              name={resultado.matched && !saveError ? 'check' : 'x'}
              size={40}
              color={Colors.paper}
            />
          )}
        </View>

        <Text style={rStyles.statusTitle} numberOfLines={2} adjustsFontSizeToFit>
          {saveError
            ? 'Registro no guardado'
            : resultado.matched
              ? resultado.persona?.nombre ?? 'Identidad Confirmada'
              : 'No Reconocido'}
        </Text>
        <Text style={rStyles.statusSub} numberOfLines={3} adjustsFontSizeToFit>
          {saveError
            ? 'Corrige la configuración indicada y vuelve a intentar el registro.'
            : resultado.matched
            ? 'Identidad Verificada'
            : 'No pudimos reconocerte. Intenta mejorar la iluminación, usa la linterna o cambia de posición.'}
        </Text>

        {/* Data card */}
        {resultado.matched && (
          <View style={rStyles.card}>
            {[
              { label: 'Tipo', value: tipo },
              { label: 'Fecha', value: fecha },
              { label: 'Hora', value: hora },
              { label: 'Ubicación', value: locationVerification?.withinRadius ? '✓ Dentro del área' : locationVerification?.message ?? 'Verificando...' },
            ].map(row => (
              <View key={row.label} style={rStyles.row}>
                <Text style={rStyles.rowLabel} numberOfLines={1}>{row.label}</Text>
                <Text style={rStyles.rowValue} numberOfLines={2}>{row.value}</Text>
              </View>
            ))}
          </View>
        )}

        {saveError && (
          <View style={rStyles.errorCard}>
            <Feather name="alert-triangle" size={18} color={Colors.error} />
            <Text style={rStyles.errorText}>{saveError}</Text>
          </View>
        )}
      </ScrollView>

      <View style={rStyles.footer}>
        <PrimaryButton label="Volver al Inicio" loading={isSaving} onPress={() => navigation.navigate('Dashboard')} />
      </View>
    </SafeAreaView>
  );
}

const rStyles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { alignItems: 'center', padding: Spacing.xl, paddingTop: Spacing.xxl },
  iconCircle: {
    width: 96,
    height: 96,
    borderRadius: Radii.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.lg,
  },
  iconSuccess: { backgroundColor: Colors.success },
  iconError: { backgroundColor: Colors.error },
  statusTitle: { fontSize: 22, fontWeight: '800', color: Colors.textPrimary, textAlign: 'center' },
  statusSub: { fontSize: 14, color: Colors.textSecondary, marginTop: 4, marginBottom: Spacing.xl, textAlign: 'center' },
  card: {
    width: '100%',
    backgroundColor: Colors.paper,
    borderRadius: Radii.lg,
    padding: Spacing.lg,
    ...Shadows.sm,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: Spacing.md,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  // La etiqueta no se encoge; el valor toma el resto y envuelve a 2 líneas
  // (mensajes largos como "Fuera del radio permitido (1234 m).").
  rowLabel: { fontSize: 14, color: Colors.textSecondary, flexShrink: 0 },
  rowValue: { fontSize: 14, fontWeight: '600', color: Colors.textPrimary, flex: 1, textAlign: 'right' },
  errorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.errorLight,
    borderRadius: Radii.md,
    padding: Spacing.md,
    marginTop: Spacing.lg,
    width: '100%',
  },
  errorText: { flex: 1, fontSize: 14, color: Colors.error },
  footer: { padding: Spacing.xl, paddingBottom: Spacing.xxl },
});
