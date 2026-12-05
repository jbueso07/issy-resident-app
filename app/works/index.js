// app/works/index.js
// ISSY - "Mis obras": obras de mi casa (y las que creé) con estado, fechas, horario y conteos.
// Backend: GET /api/works?location_id= (sin fotos; `paused` solo viene en el detalle).
// Se recarga al volver a la pantalla. "Registrar obra" → /works/new. Tocar una obra → /works/[id].

import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Dimensions,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import PressableScale from '../../src/components/home/PressableScale';
import { useUserLocation } from '../../src/context/UserLocationContext';
import { useTranslation } from '../../src/hooks/useTranslation';
import { useHomeFont } from '../../src/theme/homeFont';
import { getWorks } from '../../src/services/api';
import {
  workDisplayStatus,
  workStatusColor,
  workStatusLabel,
  formatWorkDates,
  formatSchedule,
  formatWorkDays,
  dayShortLabels,
} from '../../src/utils/works';
import { neu } from '../../src/theme/tokens';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const scale = (size) => (SCREEN_WIDTH / 375) * size;

const COLORS = {
  background: neu.bg,
  card: neu.raised,
  border: neu.border,
  teal: neu.teal,
  amber: neu.amber,
  coral: neu.coral,
  text: neu.text,
  textSecondary: neu.textLabel,
  textMuted: neu.textSoft,
  textDark: neu.onAccent,
};

export default function WorksListScreen() {
  const router = useRouter();
  const { t, language } = useTranslation();
  const font = useHomeFont();
  const { selectedLocationId } = useUserLocation();

  const [works, setWorks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    if (!selectedLocationId) {
      setWorks([]);
      return;
    }
    const result = await getWorks(selectedLocationId);
    setWorks(result.data || []);
    setError(result.success ? null : result.error || t('works.list.loadFailed', 'No se pudieron cargar las obras'));
  }, [selectedLocationId, t]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        await load();
        if (active) setLoading(false);
      })();
      return () => {
        active = false;
      };
    }, [load])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const labels = dayShortLabels(t);
  const everyDay = t('works.everyDay', 'Todos los días');

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.headerBack} onPress={() => router.back()} accessibilityLabel={t('common.back', 'Atrás')}>
          <Ionicons name="arrow-back" size={26} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, font(600)]} maxFontSizeMultiplier={1.3}>
          {t('works.list.title', 'Mis obras')}
        </Text>
        <View style={{ width: scale(44) }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.teal} />}
      >
        <Text style={[styles.intro, font(400)]} maxFontSizeMultiplier={1.3}>
          {t('works.list.intro', 'Registra la obra y a cada trabajador con su foto. El guardia los deja entrar solo en los días y el horario de la obra.')}
        </Text>

        <TouchableOpacity
          style={styles.primaryButton}
          onPress={() => router.push('/works/new')}
          activeOpacity={0.8}
          accessibilityRole="button"
        >
          <Ionicons name="add-circle-outline" size={26} color={COLORS.textDark} style={{ marginRight: scale(8) }} />
          <Text style={[styles.primaryButtonText, font(700)]} maxFontSizeMultiplier={1.3}>
            {t('works.list.create', 'Registrar obra')}
          </Text>
        </TouchableOpacity>

        {loading ? (
          <ActivityIndicator color={COLORS.teal} size="large" style={{ marginVertical: scale(30) }} />
        ) : error && works.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="alert-circle-outline" size={40} color={COLORS.textMuted} />
            <Text style={[styles.empty, font(400)]} maxFontSizeMultiplier={1.3}>{error}</Text>
            <TouchableOpacity style={styles.secondaryButton} onPress={() => { setLoading(true); load().finally(() => setLoading(false)); }}>
              <Text style={[styles.secondaryButtonText, font(600)]} maxFontSizeMultiplier={1.3}>{t('common.retry', 'Reintentar')}</Text>
            </TouchableOpacity>
          </View>
        ) : works.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="hammer-outline" size={44} color={COLORS.textMuted} />
            <Text style={[styles.empty, font(400)]} maxFontSizeMultiplier={1.3}>
              {t('works.list.empty', 'Aún no hay obras registradas')}
            </Text>
          </View>
        ) : (
          works.map((work) => {
            const status = workDisplayStatus(work);
            const color = workStatusColor(status, COLORS);
            const counts = work.counts || {};
            const days = formatWorkDays(work.work_days, labels, everyDay);
            return (
              <PressableScale
                key={work.id}
                variant="neu"
                style={styles.card}
                onPress={() => router.push({ pathname: '/works/[id]', params: { id: work.id } })}
                accessibilityLabel={`${work.title}. ${workStatusLabel(status, t)}`}
              >
                <View style={styles.cardTop}>
                  <Text style={[styles.cardTitle, font(700)]} numberOfLines={2} maxFontSizeMultiplier={1.3}>
                    {work.title}
                  </Text>
                  <View style={[styles.pill, { backgroundColor: color + '22', borderColor: color + '66' }]}>
                    <Text style={[styles.pillText, { color }, font(700)]} maxFontSizeMultiplier={1.2}>
                      {workStatusLabel(status, t)}
                    </Text>
                  </View>
                </View>
                {!!work.place && (
                  <Text style={[styles.cardLine, font(400)]} maxFontSizeMultiplier={1.3}>{work.place}</Text>
                )}
                <View style={styles.row}>
                  <Ionicons name="calendar-outline" size={20} color={COLORS.teal} />
                  <Text style={[styles.cardLine, styles.rowText, font(500)]} maxFontSizeMultiplier={1.3}>
                    {formatWorkDates(work.start_date, work.end_date, language)}
                  </Text>
                </View>
                <View style={styles.row}>
                  <Ionicons name="time-outline" size={20} color={COLORS.teal} />
                  <Text style={[styles.cardLine, styles.rowText, font(500)]} maxFontSizeMultiplier={1.3}>
                    {days}{days ? ' · ' : ''}{formatSchedule(work.time_start, work.time_end, language)}
                  </Text>
                </View>
                <View style={styles.countsRow}>
                  <Count value={counts.workers || 0} label={t('works.counts.workers', 'Trabajadores')} color={COLORS.text} font={font} />
                  <Count value={counts.pending || 0} label={t('works.counts.pending', 'Pendientes')} color={counts.pending ? COLORS.amber : COLORS.text} font={font} />
                  <Count value={counts.inside || 0} label={t('works.counts.inside', 'Dentro ahora')} color={counts.inside ? COLORS.teal : COLORS.text} font={font} />
                </View>
              </PressableScale>
            );
          })
        )}
        <View style={{ height: scale(40) }} />
      </ScrollView>
    </SafeAreaView>
  );
}

function Count({ value, label, color, font }) {
  return (
    <View style={styles.count}>
      <Text style={[styles.countValue, { color }, font(700)]} maxFontSizeMultiplier={1.3}>{value}</Text>
      <Text style={[styles.countLabel, font(400)]} maxFontSizeMultiplier={1.3}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: scale(16),
    paddingVertical: scale(12),
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerBack: { width: scale(44), height: scale(44), alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { fontSize: scale(20), fontWeight: '600', color: COLORS.text },
  scroll: { paddingHorizontal: scale(16), paddingTop: scale(14) },
  intro: { fontSize: scale(15), color: COLORS.textSecondary, lineHeight: scale(22) },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.teal,
    borderRadius: scale(16),
    minHeight: scale(58),
    marginTop: scale(16),
    marginBottom: scale(6),
  },
  primaryButtonText: { fontSize: scale(18), fontWeight: '700', color: COLORS.textDark },
  secondaryButton: {
    borderRadius: scale(14),
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: scale(12),
    paddingHorizontal: scale(24),
    marginTop: scale(16),
  },
  secondaryButtonText: { fontSize: scale(16), fontWeight: '600', color: COLORS.text },
  emptyBox: { alignItems: 'center', paddingVertical: scale(30) },
  empty: { fontSize: scale(16), color: COLORS.textSecondary, textAlign: 'center', marginTop: scale(10) },
  card: { borderRadius: scale(18), padding: scale(16), marginTop: scale(14) },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start' },
  cardTitle: { flex: 1, fontSize: scale(18), fontWeight: '700', color: COLORS.text, marginRight: scale(10) },
  pill: { borderWidth: 1, borderRadius: scale(14), paddingHorizontal: scale(12), paddingVertical: scale(5) },
  pillText: { fontSize: scale(14), fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', marginTop: scale(8) },
  rowText: { flex: 1, marginLeft: scale(8), marginTop: 0 },
  cardLine: { fontSize: scale(16), color: COLORS.textSecondary, marginTop: scale(4) },
  countsRow: {
    flexDirection: 'row',
    marginTop: scale(14),
    paddingTop: scale(12),
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  count: { flex: 1, alignItems: 'center' },
  countValue: { fontSize: scale(22), fontWeight: '700' },
  countLabel: { fontSize: scale(13), color: COLORS.textSecondary, marginTop: scale(2), textAlign: 'center' },
});
