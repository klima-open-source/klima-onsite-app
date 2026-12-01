import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Dimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Feather from 'react-native-vector-icons/Feather';
import { Colors, Shadows, Spacing, Radii } from '../../constants/theme';
import { databaseService } from '../../services/DatabaseService';
import { getDayStyle } from '../../components/WeekStrip';
import type { DayStatus } from '../../components/WeekStrip';
import { getDaysInMonth, getDayOfWeek, getMonthStart, getMonthEnd } from '../../utils/dateUtils';
import type { RegistroAsistencia } from '../../types';
import type { AppScreenProps } from '../../navigation/types';

const DAY_NAMES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const MONTH_NAMES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const SCREEN_W = Dimensions.get('window').width;
const CELL = (SCREEN_W - Spacing.xl * 2 - 16) / 7;

export default function CalendarScreen({ route, navigation }: AppScreenProps<'Calendar'>) {
  const { persona_id } = route.params;
  const insets = useSafeAreaInsets();
  const todayDate = new Date();
  const [year, setYear] = useState(todayDate.getFullYear());
  const [month, setMonth] = useState(todayDate.getMonth() + 1);
  const [selectedDay, setSelectedDay] = useState(todayDate.getDate());
  const [registros, setRegistros] = useState<RegistroAsistencia[]>([]);
  const today = { y: todayDate.getFullYear(), m: todayDate.getMonth() + 1, d: todayDate.getDate() };

  useEffect(() => {
    const start = getMonthStart(year, month);
    const end = getMonthEnd(year, month);
    setRegistros(databaseService.getRegistros({ persona_id, fecha_inicio: start, fecha_fin: end }));
  }, [year, month]);

  const minDate = new Date(todayDate.getFullYear(), todayDate.getMonth() - 1, 1);

  function changeMonth(delta: number) {
    let m = month + delta; let y = year;
    if (m > 12) { m = 1; y++; }
    if (m < 1) { m = 12; y--; }
    // Block navigation beyond 1 month back
    if (y < minDate.getFullYear() || (y === minDate.getFullYear() && m < minDate.getMonth() + 1)) return;
    // Block navigation into the future
    if (y > today.y || (y === today.y && m > today.m)) return;
    setMonth(m); setYear(y);
    setSelectedDay(1);
  }

  function getDayStatus(day: number): DayStatus {
    const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const isToday = year === today.y && month === today.m && day === today.d;
    const todayIso = `${today.y}-${String(today.m).padStart(2, '0')}-${String(today.d).padStart(2, '0')}`;
    const isPast = iso < todayIso;
    const dow = getDayOfWeek(iso);
    if (dow === 0 || dow === 6) return 'upcoming';
    const dayRegs = registros.filter(r => r.fecha === iso);
    const hasE = dayRegs.some(r => r.tipo === 'Entrada');
    const hasS = dayRegs.some(r => r.tipo === 'Salida');
    if (isToday || isPast) {
      if (hasE && hasS) return 'completed';
      if (hasE) return 'incomplete';
      return 'missing';
    }
    return 'upcoming';
  }

  // Stats
  const workedDays = Array.from({ length: getDaysInMonth(year, month) }, (_, i) => i + 1)
    .filter(d => getDayStatus(d) === 'completed').length;

  function calcHours(): number {
    let total = 0;
    const entries = registros.filter(r => r.tipo === 'Entrada');
    for (const e of entries) {
      const exit = registros.find(r => r.tipo === 'Salida' && r.fecha === e.fecha);
      if (exit) {
        const [eh, em] = e.hora.split(':').map(Number);
        const [sh, sm] = exit.hora.split(':').map(Number);
        total += (sh * 60 + sm - (eh * 60 + em));
      }
    }
    return Math.round(total / 60);
  }

  const daysInMonth = getDaysInMonth(year, month);
  const firstDow = getDayOfWeek(getMonthStart(year, month));
  const selectedIso = `${year}-${String(month).padStart(2, '0')}-${String(selectedDay).padStart(2, '0')}`;
  const selectedAgenda = registros.filter(r => r.fecha === selectedIso);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.goBack()}>
          <Feather name="arrow-left" size={24} color={Colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Mi Registro Mensual</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
        <View style={styles.inner}>
        {/* Month nav */}
        <View style={styles.monthNav}>
          <TouchableOpacity onPress={() => changeMonth(-1)}>
            <Feather name="chevron-left" size={24} color={Colors.textSecondary} />
          </TouchableOpacity>
          <Text style={styles.monthLabel} numberOfLines={1} adjustsFontSizeToFit>{MONTH_NAMES[month - 1]} {year}</Text>
          <TouchableOpacity onPress={() => changeMonth(1)}>
            <Feather name="chevron-right" size={24} color={Colors.textSecondary} />
          </TouchableOpacity>
        </View>

        {/* Stats */}
        <View style={styles.statsCard}>
          <View style={styles.statCol}>
            <Text style={styles.statNum} numberOfLines={1} adjustsFontSizeToFit>{workedDays}</Text>
            <Text style={styles.statLabel} numberOfLines={1} adjustsFontSizeToFit>Días Trabajados</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statCol}>
            <Text style={styles.statNum} numberOfLines={1} adjustsFontSizeToFit>{calcHours()}h</Text>
            <Text style={styles.statLabel} numberOfLines={1} adjustsFontSizeToFit>Horas Registradas</Text>
          </View>
        </View>

        {/* Calendar */}
        <View style={styles.calendarCard}>
          <View style={styles.weekHeader}>
            {DAY_NAMES.map(n => <Text key={n} style={styles.weekHeaderText} numberOfLines={1} adjustsFontSizeToFit>{n}</Text>)}
          </View>
          <View style={styles.grid}>
            {Array.from({ length: firstDow }).map((_, i) => <View key={`e${i}`} style={styles.cell} />)}
            {Array.from({ length: daysInMonth }).map((_, i) => {
              const day = i + 1;
              const isToday = year === today.y && month === today.m && day === today.d;
              const status = getDayStatus(day);
              const { bg, text } = getDayStyle(status, isToday);
              return (
                <TouchableOpacity
                  key={day}
                  style={[styles.cell, { backgroundColor: bg }, day === selectedDay && !isToday && styles.cellSelected]}
                  onPress={() => setSelectedDay(day)}
                >
                  <Text style={[styles.cellText, { color: text }]} numberOfLines={1} adjustsFontSizeToFit>{day}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Agenda */}
        <Text style={styles.agendaTitle} numberOfLines={1} adjustsFontSizeToFit>Agenda del {selectedDay} de {MONTH_NAMES[month - 1]}</Text>
        {selectedAgenda.length === 0
          ? <Text style={styles.emptyText} numberOfLines={1} adjustsFontSizeToFit>Sin registros.</Text>
          : selectedAgenda.map(r => (
              <View key={r.id} style={[styles.agendaRow, { backgroundColor: r.tipo === 'Entrada' ? Colors.successLight : Colors.primaryLight }]}>
                <View style={[styles.agendaDot, { backgroundColor: r.tipo === 'Entrada' ? Colors.success : Colors.primary }]} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.agendaLabel} numberOfLines={1} adjustsFontSizeToFit>{r.tipo === 'Entrada' ? 'Check-In Facial' : 'Check-Out Salida'}</Text>
                  <Text style={styles.agendaTime} numberOfLines={1} adjustsFontSizeToFit>{r.hora}</Text>
                </View>
              </View>
            ))
        }
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  inner: { paddingHorizontal: Spacing.ph, alignSelf: 'stretch' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.ph, paddingVertical: Spacing.lg },
  headerTitle: { fontSize: 18, fontWeight: '800', color: Colors.textPrimary },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  monthNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.lg, marginBottom: Spacing.md },
  monthLabel: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary },
  statsCard: { flexDirection: 'row', backgroundColor: Colors.paper, borderRadius: Radii.md, padding: Spacing.lg, ...Shadows.sm, marginBottom: Spacing.md, justifyContent: 'space-around' },
  statCol: { alignItems: 'center' },
  statNum: { fontSize: 28, fontWeight: '900', color: Colors.primary },
  statLabel: { fontSize: 11, color: Colors.textSecondary, marginTop: 2 },
  statDivider: { width: 1, backgroundColor: Colors.divider },
  calendarCard: { backgroundColor: Colors.paper, borderRadius: Radii.md, padding: Spacing.md, ...Shadows.sm, marginBottom: Spacing.lg },
  weekHeader: { flexDirection: 'row', marginBottom: 4 },
  weekHeaderText: { width: CELL, textAlign: 'center', fontSize: 10, color: Colors.textMuted, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: CELL, height: CELL, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  cellSelected: { borderWidth: 2, borderColor: Colors.primary },
  cellText: { fontSize: 12, fontWeight: '600' },
  agendaTitle: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary, marginBottom: Spacing.sm },
  emptyText: { fontSize: 13, color: Colors.textMuted, textAlign: 'center', paddingVertical: Spacing.md },
  agendaRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, padding: Spacing.md, borderRadius: Radii.md, marginBottom: Spacing.sm },
  agendaDot: { width: 8, height: 8, borderRadius: 4 },
  agendaLabel: { fontSize: 13, fontWeight: '600', color: Colors.textPrimary },
  agendaTime: { fontSize: 11, color: Colors.textSecondary },
});
