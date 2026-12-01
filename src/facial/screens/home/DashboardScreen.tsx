import React, { useCallback, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView, Image,
  Modal, FlatList, Alert, ActivityIndicator, TextInput,
  KeyboardAvoidingView, Platform, DeviceEventEmitter,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Feather from 'react-native-vector-icons/Feather';
import { useFocusEffect } from '@react-navigation/native';
import { Colors, Shadows, Spacing, Radii } from '../../constants/theme';
import { databaseService } from '../../services/DatabaseService';
import {
  fetchAndSyncProjects, fetchAndSyncBranches, publishPendingRegistros,
} from '../../services/BackendService';
import {
  getCurrentUser, getActiveProjectId, setActiveProjectId, clearActiveProjectId,
  getActiveLugarTipo, setActiveLugarTipo, clearActiveLugarTipo,
  isDemoMode,
} from '../../services/SessionService';
import { endDemoSession } from '../../services/DemoService';
import WeekStrip from '../../components/WeekStrip';
import type { WeekDay, DayStatus } from '../../components/WeekStrip';
import { getBogotaDate } from '../../utils/dateUtils';
import type { Persona, Proyecto, RegistroAsistencia } from '../../types';
import type { AppScreenProps } from '../../navigation/types';

// Case/accent-insensitive folding; also folds ñ→n so keyboards without ñ still match.
function normalizeSearchText(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export default function DashboardScreen({ navigation }: AppScreenProps<'Dashboard'>) {
  const insets = useSafeAreaInsets();
  const demo = isDemoMode();
  const [persona, setPersona] = useState<Persona | null>(null);
  // "Lugar" unifica proyectos y sedes: la tabla `proyectos` los discrimina con
  // `tipo_lugar` y el tipo decide si el check-in viaja como project_id o branch_id.
  const [lugar, setLugar] = useState<Proyecto | null>(null);
  const [proyectos, setProyectos] = useState<Proyecto[]>([]);
  const [sedes, setSedes] = useState<Proyecto[]>([]);
  const [tipoLugar, setTipoLugar] = useState<'proyecto' | 'sede'>('proyecto');
  const [weekDays, setWeekDays] = useState<WeekDay[]>([]);
  const [todayEntrada, setTodayEntrada] = useState<RegistroAsistencia | null>(null);
  const [todaySalida, setTodaySalida] = useState<RegistroAsistencia | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [showLugarModal, setShowLugarModal] = useState(false);
  const [lugarSearch, setLugarSearch] = useState('');
  const [locationVerifying, setLocationVerifying] = useState(false);
  const [isSyncingLugares, setIsSyncingLugares] = useState(false);
  const isFirstLoad = useRef(true);

  // El segmented control solo aparece con sedes disponibles; sin ninguna, el
  // modal se comporta como antes (proyectos únicamente).
  const hasSedes = sedes.length > 0;
  const activeTipo: 'proyecto' | 'sede' = hasSedes ? tipoLugar : 'proyecto';
  const isProyecto = activeTipo === 'proyecto';
  const searchQuery = normalizeSearchText(lugarSearch.trim());
  const activeLugares = isProyecto ? proyectos : sedes;
  const filteredLugares = searchQuery
    ? activeLugares.filter(p => normalizeSearchText(p.nombre).includes(searchQuery))
    : activeLugares;
  const otherLugares = isProyecto ? sedes : proyectos;
  const otherMatches = searchQuery
    ? otherLugares.filter(p => normalizeSearchText(p.nombre).includes(searchQuery))
    : [];
  // Pista de búsqueda cruzada: el texto existe en el OTRO tipo de lugar.
  const showCrossHint = searchQuery !== '' && filteredLugares.length === 0 && otherMatches.length > 0;
  const otherLabel = otherMatches.length === 1
    ? (isProyecto ? 'sede' : 'proyecto')
    : (isProyecto ? 'sedes' : 'proyectos');

  // loadData se redefine cada render; suscribirlo al foco no debe re-ejecutar el efecto.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useFocusEffect(useCallback(() => { loadData(); }, []));

  async function loadData() {
    const uid = await getCurrentUser();
    if (!uid) return;

    const p = databaseService.getPersonaById(uid);
    setPersona(p);

    setProyectos(databaseService.getUbicaciones('proyecto'));
    setSedes(databaseService.getUbicaciones('sede'));
    if (isFirstLoad.current) {
      const activeProjectId = await getActiveProjectId();
      setLugar(demo && activeProjectId ? databaseService.getProyectoById(activeProjectId) : null);
      isFirstLoad.current = false;
    }

    // Sync lugares from backend in background. Proyectos y sedes se refrescan
    // por separado: que falle un endpoint no debe impedir actualizar el otro.
    if (!demo) {
      fetchAndSyncProjects()
        .then(() => setProyectos(databaseService.getUbicaciones('proyecto')))
        .catch(() => {/* offline or auth failure — use cached */});
      fetchAndSyncBranches()
        .then(() => setSedes(databaseService.getUbicaciones('sede')))
        .catch(() => {/* sin endpoint de sedes o sin conexión — usar caché */});
    }

    const today = todayIso();
    const [weekStart, weekEnd] = getWeekRange(today);

    const weekRegistros: RegistroAsistencia[] = demo
      ? databaseService.getRegistros({ persona_id: uid, fecha_inicio: weekStart, fecha_fin: weekEnd })
      : [];

    setWeekDays(buildWeekDays(weekStart, today, weekRegistros));

    const todayRegistros = databaseService.getRegistros({ persona_id: uid, fecha_inicio: today, fecha_fin: today });

    setTodayEntrada(todayRegistros.find(r => r.tipo === 'Entrada') ?? null);
    setTodaySalida(todayRegistros.find(r => r.tipo === 'Salida') ?? null);

    const allPending = databaseService.getRegistros({ persona_id: uid });
    const pendientes = allPending.filter(r => !r.enviado).length;
    setPendingCount(pendientes);

    // The check-in screen fires a background publish; thanks to the single-flight
    // guard this joins it (or retries if it already failed) and clears the
    // "Sincronización Pendiente" banner as soon as the upload actually lands.
    if (!demo && pendientes > 0) {
      publishPendingRegistros()
        .then(r => {
          if (r.published > 0) {
            const still = databaseService.getRegistros({ persona_id: uid });
            setPendingCount(still.filter(x => !x.enviado).length);
          }
        })
        .catch(() => {/* offline — keep banner */});
    }
  }

  function todayIso(): string {
    return getBogotaDate();
  }

  function getWeekRange(todayIso: string): [string, string] {
    const d = new Date(todayIso + 'T12:00:00');
    const dow = d.getDay(); // 0=Sun
    const mon = new Date(d);
    mon.setDate(d.getDate() - ((dow === 0 ? 7 : dow) - 1));
    const sun = new Date(mon);
    sun.setDate(mon.getDate() + 6);
    const fmt = (dt: Date) => {
      const y = dt.getFullYear();
      const m = String(dt.getMonth() + 1).padStart(2, '0');
      const day = String(dt.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };
    return [fmt(mon), fmt(sun)];
  }

  function buildWeekDays(weekStart: string, today: string, registros: RegistroAsistencia[]): WeekDay[] {
    const DAY_NAMES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    const days: WeekDay[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(weekStart + 'T12:00:00');
      d.setDate(d.getDate() + i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const isToday = iso === today;
      const isPast = iso < today;
      const dow = d.getDay();
      const isWeekend = dow === 0 || dow === 6;
      const dayRegistros = registros.filter(r => r.fecha === iso);
      const hasEntrada = dayRegistros.some(r => r.tipo === 'Entrada');
      const hasSalida = dayRegistros.some(r => r.tipo === 'Salida');

      let status: DayStatus = 'upcoming';
      if (isPast && !isWeekend) {
        if (hasEntrada && hasSalida) status = 'completed';
        else if (hasEntrada) status = 'incomplete';
        else status = 'missing';
      } else if (isToday) {
        status = hasEntrada ? (hasSalida ? 'completed' : 'incomplete') : 'upcoming';
      }

      days.push({ dayName: DAY_NAMES[dow], dateNum: String(d.getDate()), status, isToday });
    }
    return days;
  }

  function initials(nombre: string): string {
    return nombre.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2);
  }

  async function selectLugar(p: Proyecto) {
    await setActiveProjectId(p.id);
    await setActiveLugarTipo(p.tipo_lugar);
    setLugar(p);
    closeLugarModal();
    loadData();
  }

  async function clearLugar() {
    await clearActiveProjectId();
    await clearActiveLugarTipo();
    setLugar(null);
    closeLugarModal();
  }

  function closeLugarModal() {
    setShowLugarModal(false);
    setLugarSearch('');
  }

  // Al abrir, posicionarse en la pestaña del lugar actualmente seleccionado.
  async function openLugarModal() {
    if (locationVerifying) return;
    const active = await getActiveLugarTipo();
    setTipoLugar(active === 'sede' && sedes.length > 0 ? 'sede' : 'proyecto');
    setShowLugarModal(true);
  }

  async function openFaceScan(tipo: 'Entrada' | 'Salida') {
    if (locationVerifying) return;
    if (!lugar) {
      Alert.alert('Lugar requerido', 'Selecciona un proyecto o una sede');
      return;
    }
    if (demo) {
      const demoPersona = persona ?? databaseService.getPersonaById(await getCurrentUser() ?? -1);
      if (!demoPersona) {
        Alert.alert('Modo demo', 'No se pudo cargar el perfil de demostración.');
        return;
      }
      navigation.navigate('RegistroComentario', {
        resultado: { persona: demoPersona, similarity: 1, matched: true },
        proyecto_id: lugar.id,
        tipo,
        coordinates: null,
        photoPath: null,
        withinRadius: true,
        locationMessage: 'Ubicación simulada para demostración.',
      });
      return;
    }
    setLocationVerifying(true);

    try {
      // Refresh the selected lugar from its backend if it has no local coordinates.
      let proj = lugar;
      if (proj.latitud == null || proj.longitud == null) {
        try {
          if (proj.tipo_lugar === 'sede') await fetchAndSyncBranches();
          else await fetchAndSyncProjects();
          const refreshed = databaseService.getProyectoById(proj.id);
          if (refreshed) {
            proj = refreshed;
            setLugar(refreshed);
          }
        } catch {
          // Offline — proceed with local data
        }
      }

      navigation.navigate('ReconocimientoFacial', { proyecto_id: proj.id, tipo: tipo });
    } catch {
      Alert.alert(
        'Error de ubicación',
        'No se pudo verificar tu ubicación. Verifica que el GPS esté activo e intenta de nuevo.',
      );
    } finally {
      setLocationVerifying(false);
    }
  }

  return (
    <View style={styles.container}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scroll, { paddingBottom: 140 + insets.bottom }]}
      >
        <View style={styles.inner}>
        {/* Header */}
        <SafeAreaView edges={['top']}>
          <View style={styles.header}>
            <View style={styles.userRow}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText} numberOfLines={1} adjustsFontSizeToFit>{persona ? initials(persona.nombre) : '?'}</Text>
              </View>
              <View style={styles.userInfo}>
                <Image source={require('../../assets/sole_logo.png')} style={styles.headerLogo} />
                {!!persona?.rol && <Text style={styles.userRole} numberOfLines={1} adjustsFontSizeToFit>{persona.rol}</Text>}
              </View>
            </View>
          </View>
        </SafeAreaView>

        {demo && (
          <View style={styles.demoBanner}>
            <View style={styles.demoBannerText}>
              <Text style={styles.demoBannerTitle}>Modo demostración</Text>
              <Text style={styles.demoBannerDescription}>Datos ficticios · Sin envíos al servidor</Text>
            </View>
            <TouchableOpacity
              style={styles.demoExitButton}
              onPress={async () => {
                await endDemoSession();
                DeviceEventEmitter.emit('authLogout');
              }}
            >
              <Text style={styles.demoExitText}>Salir</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Lugar pill */}
        <TouchableOpacity
          style={styles.projectPill}
          onPress={openLugarModal}
          disabled={locationVerifying}
        >
          <Image source={require('../../assets/icon_location.png')} style={styles.pillIcon} />
          {lugar?.tipo_lugar === 'sede' && (
            <View style={styles.pillTypeChip}>
              <Text style={styles.pillTypeChipText} numberOfLines={1} adjustsFontSizeToFit>Sede</Text>
            </View>
          )}
          <Text style={styles.projectPillText} numberOfLines={1} adjustsFontSizeToFit>
            {lugar?.nombre ?? 'Selecciona un lugar'}
          </Text>
          {locationVerifying
            ? <ActivityIndicator size="small" color={Colors.brandSky} />
            : <Image source={require('../../assets/icon_arrow_down.png')} style={styles.pillIcon} />}
        </TouchableOpacity>

        {/* Week strip */}
        <View style={styles.section}>
          <WeekStrip days={weekDays} />
        </View>

        {/* Sync banner */}
        {pendingCount > 0 && (
          <View style={styles.syncBanner}>
            <View style={styles.syncIconBg}>
              <Feather name="cloud-off" size={18} color={Colors.warning} />
            </View>
            <View style={styles.syncText}>
              <Text style={styles.syncTitle} numberOfLines={1} adjustsFontSizeToFit>Sincronización Pendiente</Text>
              <Text style={styles.syncDesc} numberOfLines={1} adjustsFontSizeToFit>{pendingCount} registro{pendingCount !== 1 ? 's' : ''} sin subir</Text>
            </View>
            <TouchableOpacity
              style={styles.syncBtn}
              disabled={isSyncing}
              onPress={async () => {
                setIsSyncing(true);
                try {
                  const result = await publishPendingRegistros();
                  if (result.errors.length > 0) {
                    Alert.alert('Sincronización', `${result.published}/${result.attempted} subidos.\n${result.errors[0]}`);
                  } else if (result.published > 0) {
                    Alert.alert('Sincronización completa', `${result.published} registro${result.published !== 1 ? 's' : ''} subido${result.published !== 1 ? 's' : ''} correctamente.`);
                  }
                  loadData();
                } catch {
                  Alert.alert('Error', 'No se pudo sincronizar. Verifica tu conexión.');
                } finally {
                  setIsSyncing(false);
                }
              }}
            >
              {isSyncing
                ? <ActivityIndicator size="small" color={Colors.paper} />
                : <Feather name="refresh-cw" size={14} color={Colors.paper} />}
              <Text style={styles.syncBtnText} numberOfLines={1} adjustsFontSizeToFit>Sincronizar</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Check-in / Check-out cards */}
        <View style={styles.registryRow}>
          <TouchableOpacity
            style={[styles.registryCard, todayEntrada && styles.registryCardDoneIn, locationVerifying && styles.registryCardDisabled]}
            onPress={() => !todayEntrada && openFaceScan('Entrada')}
            disabled={!!todayEntrada || locationVerifying}
          >
            <Image source={require('../../assets/icon_sun_fog.png')} style={styles.registryIcon} />
            <Text style={[styles.registryCardLabel, todayEntrada && styles.registryCardLabelDone]} numberOfLines={1} adjustsFontSizeToFit>Check-In</Text>
            {locationVerifying
              ? <ActivityIndicator size="small" color={Colors.brandSky} />
              : todayEntrada
                ? <View style={styles.registryTimeChip}><Text style={styles.registryTimeChipText} numberOfLines={1} adjustsFontSizeToFit>{todayEntrada.hora}</Text></View>
                : <View style={styles.registrarChip}><Text style={styles.registrarChipText} numberOfLines={1} adjustsFontSizeToFit>Registrar</Text></View>}
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.registryCard, todaySalida && styles.registryCardDoneOut, (!todayEntrada || locationVerifying) && !todaySalida && styles.registryCardBlocked]}
            onPress={() => todayEntrada && !todaySalida && openFaceScan('Salida')}
            disabled={!todayEntrada || !!todaySalida || locationVerifying}
          >
            <Image source={require('../../assets/icon_moon.png')} style={styles.registryIcon} />
            <Text style={[styles.registryCardLabel, todaySalida && styles.registryCardLabelDone]} numberOfLines={1} adjustsFontSizeToFit>Check-Out</Text>
            {todaySalida
              ? <View style={styles.registryTimeChip}><Text style={styles.registryTimeChipText} numberOfLines={1} adjustsFontSizeToFit>{todaySalida.hora}</Text></View>
              : todayEntrada
                ? <View style={styles.registrarChip}><Text style={styles.registrarChipText} numberOfLines={1} adjustsFontSizeToFit>Registrar</Text></View>
                : <Text style={styles.blockedChipText} numberOfLines={1} adjustsFontSizeToFit>Primero Check-In</Text>}
          </TouchableOpacity>
        </View>
        </View>
      </ScrollView>

      {/* Floating bottom nav */}
      {/* insets.bottom ADITIVO (no Math.max): con la barra de botones de Android
          edge-to-edge, max(inset, 24) deja el pill al ras de la barra. */}
      <View style={[styles.bottomNav, { bottom: insets.bottom + Spacing.md }]}>
        <View style={styles.bottomNavBg} />
        <View style={styles.bottomNavContent}>
          <TouchableOpacity style={styles.navIcon} onPress={() => Alert.alert('Próximamente', 'Las notificaciones estarán disponibles en una próxima versión.')}>
            <Image source={require('../../assets/icon_notification.png')} style={styles.navIconImg} />
            {pendingCount > 0 && <View style={styles.bellDot} />}
          </TouchableOpacity>

          <TouchableOpacity style={styles.navIcon} hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }} onPress={() => persona && navigation.navigate('Profile', { persona_id: persona.id, proyecto_id: lugar?.id })}>
            <Image source={require('../../assets/icon_user.png')} style={styles.navIconImg} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Lugar picker modal */}
      <Modal visible={showLugarModal} transparent animationType="fade" onRequestClose={closeLugarModal}>
        <KeyboardAvoidingView style={styles.modalAvoider} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={closeLugarModal}>
            <TouchableOpacity style={styles.modalContent} activeOpacity={1} onPress={() => {}}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle} numberOfLines={1} adjustsFontSizeToFit>Seleccionar lugar</Text>
              {!demo && <TouchableOpacity
                style={styles.syncProjectsBtn}
                disabled={isSyncingLugares}
                onPress={async () => {
                  setIsSyncingLugares(true);
                  // Refresco independiente por tipo: si uno falla, el otro igual
                  // se actualiza y el usuario ve el resultado parcial.
                  const errors: string[] = [];
                  try {
                    await fetchAndSyncProjects();
                  } catch (e) {
                    errors.push(`proyectos: ${(e as Error).message}`);
                  }
                  try {
                    await fetchAndSyncBranches();
                  } catch (e) {
                    errors.push(`sedes: ${(e as Error).message}`);
                  }
                  const syncedProyectos = databaseService.getUbicaciones('proyecto');
                  const syncedSedes = databaseService.getUbicaciones('sede');
                  setProyectos(syncedProyectos);
                  setSedes(syncedSedes);
                  if (lugar && !syncedProyectos.find(p => p.id === lugar.id) && !syncedSedes.find(s => s.id === lugar.id)) {
                    clearLugar();
                  }
                  if (errors.length > 0) {
                    Alert.alert('Error', `No se pudo sincronizar (${errors.join('; ')}). Verifica tu conexión.`);
                  }
                  setIsSyncingLugares(false);
                }}
              >
                {isSyncingLugares
                  ? <ActivityIndicator size="small" color={Colors.primary} />
                  : <Feather name="refresh-cw" size={16} color={Colors.primary} />}
              </TouchableOpacity>}
            </View>
            {hasSedes && (
              <View style={styles.segmented}>
                <TouchableOpacity
                  style={[styles.segment, isProyecto && styles.segmentActive]}
                  onPress={() => setTipoLugar('proyecto')}
                >
                  <Text style={[styles.segmentText, isProyecto && styles.segmentTextActive]} numberOfLines={1} adjustsFontSizeToFit>Proyectos</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.segment, !isProyecto && styles.segmentActive]}
                  onPress={() => setTipoLugar('sede')}
                >
                  <Text style={[styles.segmentText, !isProyecto && styles.segmentTextActive]} numberOfLines={1} adjustsFontSizeToFit>Sedes</Text>
                </TouchableOpacity>
              </View>
            )}
            <View style={styles.searchBox}>
              <Feather name="search" size={16} color={Colors.textSecondary} />
              <TextInput
                style={styles.searchInput}
                placeholder={isProyecto ? 'Buscar proyecto...' : 'Buscar sede...'}
                placeholderTextColor={Colors.textSecondary}
                value={lugarSearch}
                onChangeText={setLugarSearch}
                autoCorrect={false}
                autoCapitalize="none"
              />
              {lugarSearch.length > 0 && (
                <TouchableOpacity onPress={() => setLugarSearch('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Feather name="x" size={16} color={Colors.textSecondary} />
                </TouchableOpacity>
              )}
            </View>
            {showCrossHint && (
              <TouchableOpacity
                style={styles.crossHint}
                onPress={() => setTipoLugar(isProyecto ? 'sede' : 'proyecto')}
              >
                <Feather name="corner-up-right" size={14} color={Colors.primary} />
                <Text style={styles.crossHintText} numberOfLines={2}>
                  Hay {otherMatches.length} {otherLabel} con “{lugarSearch.trim()}”
                </Text>
              </TouchableOpacity>
            )}
            <FlatList
              data={[{ id: -1, nombre: isProyecto ? 'Selecciona un proyecto' : 'Selecciona una sede' } as Proyecto, ...filteredLugares]}
              keyboardShouldPersistTaps="handled"
              ListFooterComponent={
                searchQuery !== '' && filteredLugares.length === 0 && !showCrossHint
                  ? <Text style={styles.noResultsText}>{isProyecto ? 'No hay proyectos que coincidan' : 'No hay sedes que coincidan'}</Text>
                  : null
              }
              keyExtractor={p => String(p.id)}
              renderItem={({ item }) => {
                const isPlaceholder = item.id === -1;
                const isActive = !isPlaceholder && lugar?.id === item.id;
                return (
                  <TouchableOpacity
                    style={[styles.projectOption, isActive && styles.projectOptionActive]}
                    onPress={() => {
                      if (isPlaceholder) {
                        clearLugar();
                      } else {
                        selectLugar(item);
                      }
                    }}
                  >
                    <Text style={[styles.projectOptionText, isPlaceholder && styles.projectOptionPlaceholder, isActive && styles.projectOptionTextActive]} numberOfLines={1} adjustsFontSizeToFit>
                      {item.nombre}
                    </Text>
                    {isActive && <Feather name="check" size={16} color={Colors.primary} />}
                  </TouchableOpacity>
                );
              }}
            />
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.paper },
  scroll: {},
  inner: { paddingHorizontal: Spacing.ph, alignSelf: 'stretch' },
  demoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.brandLime,
    borderRadius: Radii.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    marginTop: Spacing.sm,
    marginBottom: Spacing.md,
  },
  demoBannerText: { flex: 1 },
  demoBannerTitle: { color: Colors.brandNavy, fontSize: 13, fontWeight: '700' },
  demoBannerDescription: { color: Colors.textSecondary, fontSize: 11, marginTop: 2 },
  demoExitButton: { minWidth: 64, minHeight: 40, alignItems: 'center', justifyContent: 'center', marginLeft: Spacing.sm },
  demoExitText: { color: Colors.brandNavy, fontSize: 13, fontWeight: '700', padding: Spacing.sm },
  header: { paddingVertical: Spacing.lg },
  userRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  userInfo: { flex: 1, alignItems: 'flex-start', gap: Spacing.xs + 2 },
  avatar: {
    width: 46, height: 46, borderRadius: Radii.full,
    backgroundColor: Colors.divider, alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { fontSize: 16, fontWeight: '600', color: Colors.textSecondary },
  headerLogo: { width: 78, height: 29, resizeMode: 'contain' },
  userRole: { fontSize: 12, color: Colors.textMuted, textTransform: 'capitalize' },
  projectPill: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    backgroundColor: Colors.paper, borderRadius: Radii.full,
    borderWidth: 1, borderColor: Colors.divider,
    paddingVertical: 10, paddingHorizontal: Spacing.md,
    shadowColor: '#000', shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.04, shadowRadius: 4.5, elevation: 2,
    alignSelf: 'stretch', marginBottom: Spacing.md,
  },
  pillIcon: { width: 22, height: 22, resizeMode: 'contain' },
  pillTypeChip: {
    backgroundColor: Colors.brandSkyLight, borderRadius: Radii.full,
    paddingHorizontal: Spacing.sm, paddingVertical: 3,
  },
  pillTypeChipText: { fontSize: 10, fontWeight: '700', color: Colors.brandNavy },
  projectPillText: { fontSize: 15, fontWeight: '600', color: Colors.textSecondary, flex: 1 },
  section: { marginBottom: Spacing.md },
  syncBanner: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    backgroundColor: Colors.warningLight, borderRadius: Radii.md,
    padding: Spacing.sm, marginBottom: Spacing.md,
  },
  syncIconBg: {
    width: 36, height: 36, borderRadius: Radii.sm,
    backgroundColor: Colors.paper, alignItems: 'center', justifyContent: 'center',
  },
  syncText: { flex: 1 },
  syncTitle: { fontSize: 13, fontWeight: '700', color: '#92400E' },
  syncDesc: { fontSize: 11, color: '#B45309' },
  syncBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: Colors.warning, borderRadius: Radii.full,
    paddingVertical: 6, paddingHorizontal: Spacing.sm,
  },
  syncBtnText: { color: Colors.paper, fontSize: 11, fontWeight: '700' },
  registryRow: { flexDirection: 'row', gap: Spacing.md },
  registryCard: {
    flex: 1, backgroundColor: Colors.paper, borderRadius: 23,
    paddingVertical: Spacing.md, paddingHorizontal: Spacing.sm,
    alignItems: 'center', gap: Spacing.sm,
    borderWidth: 1, borderColor: Colors.divider,
    shadowColor: '#000', shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.04, shadowRadius: 4.5, elevation: 2,
  },
  // Estados "hecho" según Figma (nodo 331:475): entrada en verde lima,
  // salida en índigo — un color por caso, texto navy en ambos.
  registryCardDoneIn: { backgroundColor: Colors.brandGreenLight, borderColor: Colors.brandLimeBorder },
  registryCardDoneOut: { backgroundColor: Colors.brandIndigoLight, borderColor: Colors.brandIndigo },
  registryCardDisabled: { opacity: 0.5 },
  registryCardBlocked: { backgroundColor: Colors.border },
  registryIcon: { width: 28, height: 28, resizeMode: 'contain' },
  registryCardLabel: { fontSize: 15, fontWeight: '600', color: Colors.textSecondary, textAlign: 'center' },
  registryCardLabelDone: { color: Colors.brandIndigo },
  registryTimeChip: {
    backgroundColor: Colors.paper, borderRadius: 11,
    paddingHorizontal: Spacing.md, paddingVertical: 7,
    shadowColor: '#6B7280', shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1, shadowRadius: 3.1, elevation: 1,
  },
  registryTimeChipText: { color: Colors.brandIndigo, fontSize: 12, fontWeight: '600', textAlign: 'center' },
  registrarChip: {
    backgroundColor: Colors.redAlert, borderRadius: 11,
    paddingHorizontal: Spacing.md, paddingVertical: 7,
    alignSelf: 'stretch', alignItems: 'center',
    shadowColor: '#6B7280', shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1, shadowRadius: 3.1, elevation: 1,
  },
  registrarChipText: { color: Colors.paper, fontSize: 12, fontWeight: '500', textAlign: 'center' },
  blockedChipText: { color: Colors.textMuted, fontSize: 12, fontWeight: '600', textAlign: 'center', paddingVertical: 7 },

  // Floating nav
  bottomNav: { position: 'absolute', left: Spacing.xl, right: Spacing.xl },
  bottomNavBg: {
    ...StyleSheet.absoluteFill,
    backgroundColor: Colors.paper, borderRadius: Radii.full,
    borderWidth: 1, borderColor: Colors.divider,
    shadowColor: '#000', shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.04, shadowRadius: 4.5, elevation: 3,
  },
  bottomNavContent: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around',
    paddingVertical: Spacing.sm, paddingHorizontal: Spacing.ph,
  },
  navIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  navIconImg: { width: 30, height: 30, resizeMode: 'contain' },
  bellDot: {
    position: 'absolute', top: 8, right: 8,
    width: 8, height: 8, borderRadius: 4,
    backgroundColor: Colors.error, borderWidth: 1.5, borderColor: Colors.paper,
  },

  // Modals
  modalAvoider: { flex: 1 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: Spacing.xl },
  modalContent: { backgroundColor: Colors.paper, borderRadius: Radii.lg, padding: Spacing.lg, maxHeight: '70%', ...Shadows.lg },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Spacing.sm },
  modalTitle: { fontSize: 18, fontWeight: '800', color: Colors.textPrimary },
  syncProjectsBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: Radii.sm, backgroundColor: Colors.primaryLight },
  // Segmented control nativo: pista gris con el segmento activo en "papel" elevado.
  segmented: {
    flexDirection: 'row', backgroundColor: Colors.divider,
    borderRadius: Radii.sm, padding: 3, marginBottom: Spacing.sm,
  },
  segment: {
    flex: 1, paddingVertical: 7, alignItems: 'center', justifyContent: 'center',
    borderRadius: 6,
  },
  segmentActive: { backgroundColor: Colors.paper, ...Shadows.sm },
  segmentText: { fontSize: 13, fontWeight: '600', color: Colors.textSecondary },
  segmentTextActive: { color: Colors.primary, fontWeight: '700' },
  crossHint: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    backgroundColor: Colors.primaryLight, borderRadius: Radii.sm,
    paddingHorizontal: Spacing.sm, paddingVertical: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  crossHintText: { flex: 1, fontSize: 13, fontWeight: '600', color: Colors.primary },
  projectOption: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: Spacing.md, borderBottomWidth: 1, borderBottomColor: Colors.divider,
  },
  projectOptionActive: { backgroundColor: Colors.primaryLight, marginHorizontal: -Spacing.lg, paddingHorizontal: Spacing.lg },
  projectOptionText: { fontSize: 15, color: Colors.textPrimary, flex: 1, marginRight: Spacing.sm },
  projectOptionPlaceholder: { color: Colors.textSecondary, fontStyle: 'italic' },
  projectOptionTextActive: { color: Colors.primary, fontWeight: '700' },
  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    borderWidth: 1, borderColor: Colors.divider, borderRadius: Radii.sm,
    paddingHorizontal: Spacing.sm, marginBottom: Spacing.sm,
  },
  searchInput: { flex: 1, paddingVertical: Spacing.sm, fontSize: 15, color: Colors.textPrimary },
  noResultsText: { textAlign: 'center', color: Colors.textSecondary, fontStyle: 'italic', paddingVertical: Spacing.md },
});
