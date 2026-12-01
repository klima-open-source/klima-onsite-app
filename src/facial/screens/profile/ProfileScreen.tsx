import React, { useEffect, useState, useMemo } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Pressable, ScrollView, Dimensions,
  InteractionManager, Image, DeviceEventEmitter,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, Shadows, Spacing, Radii } from '../../constants/theme';
import { databaseService } from '../../services/DatabaseService';
import { getDayStyle } from '../../components/WeekStrip';
import type { DayStatus } from '../../components/WeekStrip';
import { getDaysInMonth, getDayOfWeek, getMonthStart, getMonthEnd } from '../../utils/dateUtils';
import type { Persona, Proyecto, RegistroAsistencia } from '../../types';
import type { AppScreenProps } from '../../navigation/types';
import { isDemoMode } from '../../services/SessionService';
import { endDemoSession } from '../../services/DemoService';

const DAY_NAMES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const SCREEN_W = Dimensions.get('window').width;
const CELL = (SCREEN_W - Spacing.xl * 2 - 16) / 7;

export default function ProfileScreen({ route, navigation }: AppScreenProps<'Profile'>) {
  const { persona_id, proyecto_id } = route.params;
  const demo = isDemoMode();
  const insets = useSafeAreaInsets();
  const [persona, setPersona] = useState<Persona | null>(() => databaseService.getPersonaById(persona_id));
  const [proyecto, setProyecto] = useState<Proyecto | null>(() => proyecto_id ? databaseService.getProyectoById(proyecto_id) : null);
  const [selectedDay, setSelectedDay] = useState<number>(new Date().getDate());
  const [calendarYear, setCalendarYear] = useState(new Date().getFullYear());
  const [calendarMonth, setCalendarMonth] = useState(new Date().getMonth() + 1);
  const [monthRegistros, setMonthRegistros] = useState<RegistroAsistencia[]>([]);
  const [today] = useState(() => {
    const d = new Date();
    return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() };
  });

  useEffect(() => {
    const task = InteractionManager.runAfterInteractions(() => { loadRegistros(); });
    return () => task.cancel();
  }, [calendarYear, calendarMonth]);

  function loadRegistros() {
    const start = getMonthStart(calendarYear, calendarMonth);
    const end = getMonthEnd(calendarYear, calendarMonth);
    setMonthRegistros(databaseService.getRegistros({ persona_id, fecha_inicio: start, fecha_fin: end }));
  }

  function changeMonth(delta: number) {
    let m = calendarMonth + delta;
    let y = calendarYear;
    if (m > 12) { m = 1; y++; }
    if (m < 1) { m = 12; y--; }
    setCalendarMonth(m);
    setCalendarYear(y);
  }

  function initials(n: string) { return n.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2); }

  const daysInMonth = getDaysInMonth(calendarYear, calendarMonth);
  const firstDow = getDayOfWeek(getMonthStart(calendarYear, calendarMonth));
  const todayIso = `${today.y}-${String(today.m).padStart(2, '0')}-${String(today.d).padStart(2, '0')}`;

  const dayCells = useMemo(() => {
    return Array.from({ length: daysInMonth }, (_, i) => {
      const day = i + 1;
      const iso = `${calendarYear}-${String(calendarMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const isToday = calendarYear === today.y && calendarMonth === today.m && day === today.d;
      const isPast = iso < todayIso;
      const dow = getDayOfWeek(iso);
      let status: DayStatus = 'upcoming';
      if (dow !== 0 && dow !== 6 && (isToday || isPast)) {
        const dayRegs = monthRegistros.filter(r => r.fecha === iso);
        const hasE = dayRegs.some(r => r.tipo === 'Entrada');
        const hasS = dayRegs.some(r => r.tipo === 'Salida');
        status = hasE && hasS ? 'completed' : hasE ? 'incomplete' : 'missing';
      }
      return { day, iso, isToday, status };
    });
  }, [daysInMonth, calendarYear, calendarMonth, monthRegistros]);

  const selectedIso = `${calendarYear}-${String(calendarMonth).padStart(2, '0')}-${String(selectedDay).padStart(2, '0')}`;
  const selectedAgenda = monthRegistros.filter(r => r.fecha === selectedIso);
  const MONTH_NAMES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.goBack()}>
          <Image source={require('../../assets/icon_chevron_left.png')} style={styles.headerChevron} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Mi perfil y registro</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
      >
        <View style={styles.inner}>
        {/* Profile card */}
        <View style={styles.profileCard}>
          <View style={styles.profileTop}>
            <View style={styles.avatarLarge}>
              <Text style={styles.avatarTextLarge} numberOfLines={1} adjustsFontSizeToFit>{persona ? initials(persona.nombre) : '?'}</Text>
              <View style={styles.activeDot} />
            </View>
            <View style={styles.profileInfo}>
              <Image source={require('../../assets/sole_logo.png')} style={styles.profileLogo} />
              <Text style={styles.profileRole} numberOfLines={1} adjustsFontSizeToFit>{(persona?.rol ?? 'OPERARIO').toUpperCase()}</Text>
              {proyecto && (
                <View style={styles.projectBadge}>
                  <Image source={require('../../assets/icon_location_lime.png')} style={styles.projectBadgeIcon} />
                  <Text style={styles.projectBadgeText} numberOfLines={1} adjustsFontSizeToFit>{proyecto.nombre}</Text>
                </View>
              )}
            </View>
          </View>
          <View style={styles.divider} />
          <TouchableOpacity
            style={styles.switchRow}
            onPress={async () => {
              if (demo) {
                await endDemoSession();
                DeviceEventEmitter.emit('authLogout');
              } else {
                navigation.navigate('SwitchAccount');
              }
            }}
          >
            <View style={styles.switchLeft}>
              <View style={styles.switchIconBg}>
                <Image source={require('../../assets/icon_people.png')} style={styles.switchIconImg} />
              </View>
              <View style={styles.switchText}>
                <Text style={styles.switchTitle} numberOfLines={1} adjustsFontSizeToFit>
                  {demo ? 'Salir del modo demo' : 'Gestionar Cuentas'}
                </Text>
                <Text style={styles.switchSub} numberOfLines={1} adjustsFontSizeToFit>
                  {demo ? 'Eliminar los datos ficticios' : 'Cambiar a otro perfil'}
                </Text>
              </View>
            </View>
            <Image source={require('../../assets/icon_chevron_left.png')} style={styles.chevronRight} />
          </TouchableOpacity>
        </View>

        {/* Month selector */}
        <View style={styles.monthRow}>
          <Text style={styles.sectionTitle} numberOfLines={1} adjustsFontSizeToFit>Registro mensual</Text>
          <View style={styles.monthNav}>
            <TouchableOpacity onPress={() => changeMonth(-1)}>
              <Image source={require('../../assets/icon_chevron_left.png')} style={styles.monthChevron} />
            </TouchableOpacity>
            <Text style={styles.monthLabel} numberOfLines={1} adjustsFontSizeToFit>{MONTH_NAMES[calendarMonth - 1]} {calendarYear}</Text>
            <TouchableOpacity onPress={() => changeMonth(1)}>
              <Image source={require('../../assets/icon_chevron_left.png')} style={[styles.monthChevron, styles.flippedH]} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Calendar grid */}
        <View style={styles.calendarCard}>
          <View style={styles.weekHeader}>
            {DAY_NAMES.map(n => <Text key={n} style={styles.weekHeaderText}>{n}</Text>)}
          </View>
          <View style={styles.calendarGrid}>
            {Array.from({ length: firstDow }).map((_, i) => (
              <View key={`e${i}`} style={styles.dayCell} />
            ))}
            {dayCells.map(({ day, isToday, status }) => {
              const { bg, text } = getDayStyle(status, isToday);
              return (
                <Pressable
                  key={day}
                  style={[styles.dayCell, { backgroundColor: bg },
                    day === selectedDay && !isToday && styles.dayCellSelected]}
                  onPress={() => setSelectedDay(day)}
                >
                  <Text style={[styles.dayText, { color: text }]}>{day}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Daily agenda */}
        <Text style={styles.sectionTitle} numberOfLines={1} adjustsFontSizeToFit>
          Agenda del {selectedDay} de {MONTH_NAMES[calendarMonth - 1]}
        </Text>
        {selectedAgenda.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText} numberOfLines={1} adjustsFontSizeToFit>Sin registros de este día.</Text>
          </View>
        ) : (
          <View style={styles.agendaList}>
            {selectedAgenda.map(r => (
              <View key={r.id} style={[styles.agendaItem, { backgroundColor: r.tipo === 'Entrada' ? Colors.brandGreenLight : Colors.brandSkyLight }]}>
                <View style={[styles.agendaDot, { backgroundColor: r.tipo === 'Entrada' ? Colors.brandGreen : Colors.brandSky }]} />
                <View>
                  <Text style={styles.agendaTitle} numberOfLines={1} adjustsFontSizeToFit>{r.tipo === 'Entrada' ? 'Check-In Facial' : 'Check-Out Salida'}</Text>
                  <Text style={styles.agendaTime} numberOfLines={1} adjustsFontSizeToFit>{r.hora}</Text>
                </View>
              </View>
            ))}
          </View>
        )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.paper },
  inner: { paddingHorizontal: Spacing.ph, alignSelf: 'stretch' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: Spacing.ph, paddingVertical: Spacing.lg,
  },
  headerTitle: { fontSize: 20, fontWeight: '600', color: '#374151' },
  headerChevron: { width: 29, height: 29, resizeMode: 'contain' },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  profileCard: {
    backgroundColor: Colors.paper, borderRadius: 16, padding: Spacing.md,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.15,
    shadowRadius: 3, elevation: 3, marginBottom: Spacing.lg,
  },
  profileTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  avatarLarge: { width: 60, height: 60, borderRadius: 12, backgroundColor: Colors.divider, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  avatarTextLarge: { fontSize: 20, fontWeight: '600', color: Colors.textSecondary },
  activeDot: { position: 'absolute', bottom: -3, right: -3, width: 13, height: 13, borderRadius: 7, backgroundColor: Colors.brandDot, borderWidth: 1.5, borderColor: Colors.paper },
  profileInfo: { flex: 1, alignItems: 'flex-start', gap: Spacing.xs + 2 },
  profileLogo: { width: 53, height: 20, resizeMode: 'contain' },
  profileRole: { fontSize: 11, fontWeight: '600', color: '#4B5563', letterSpacing: 0.5, textTransform: 'uppercase' },
  projectBadge: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  projectBadgeIcon: { width: 17, height: 17, resizeMode: 'contain' },
  projectBadgeText: { fontSize: 12, fontWeight: '600', color: Colors.textSecondary },
  divider: { height: 1, backgroundColor: Colors.divider, marginVertical: Spacing.md + Spacing.xs },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: Spacing.xs },
  switchLeft: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  switchText: { gap: Spacing.xs },
  switchIconBg: {
    width: 46, height: 46, borderRadius: 11, backgroundColor: Colors.brandSkyLight,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.08,
    shadowRadius: 4.4, elevation: 2,
  },
  switchIconImg: { width: 28, height: 28, resizeMode: 'contain' },
  switchTitle: { fontSize: 15, fontWeight: '600', color: Colors.brandNavy },
  switchSub: { fontSize: 13, fontWeight: '500', color: Colors.textSecondary },
  chevronRight: { width: 29, height: 29, resizeMode: 'contain', transform: [{ scaleX: -1 }] },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Spacing.md },
  sectionTitle: { fontSize: 16, fontWeight: '600', color: Colors.brandNavy, marginBottom: Spacing.sm },
  monthNav: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm + 4 },
  monthChevron: { width: 22, height: 22, resizeMode: 'contain' },
  flippedH: { transform: [{ scaleX: -1 }] },
  monthLabel: { fontSize: 15, fontWeight: '600', color: Colors.brandNavy },
  calendarCard: {
    backgroundColor: Colors.paper, borderRadius: 16, paddingHorizontal: Spacing.sm + 2, paddingVertical: Spacing.md,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.15,
    shadowRadius: 3, elevation: 3, marginBottom: Spacing.lg,
  },
  weekHeader: { flexDirection: 'row', marginBottom: 6 },
  weekHeaderText: { width: CELL, textAlign: 'center', fontSize: 11, color: Colors.textMuted, fontWeight: '600', textTransform: 'uppercase' },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  dayCell: { width: CELL, height: CELL, alignItems: 'center', justifyContent: 'center', borderRadius: 5 },
  dayCellSelected: { borderWidth: 2, borderColor: Colors.brandNavy },
  dayText: { fontSize: 13, fontWeight: '600', color: Colors.textSecondary, width: CELL, textAlign: 'center' },
  emptyCard: {
    backgroundColor: Colors.paper, borderRadius: 16, paddingVertical: Spacing.lg,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.15,
    shadowRadius: 3, elevation: 3,
  },
  emptyText: { fontSize: 13, fontWeight: '500', color: Colors.textSecondary, textAlign: 'center' },
  agendaList: { gap: Spacing.sm },
  agendaItem: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, padding: Spacing.md, borderRadius: 16 },
  agendaDot: { width: 8, height: 8, borderRadius: 4 },
  agendaTitle: { fontSize: 13, fontWeight: '600', color: Colors.textPrimary },
  agendaTime: { fontSize: 11, color: Colors.textSecondary },
});
