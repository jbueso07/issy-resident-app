// app/works/[id].js
// ISSY - Detalle de una obra: estado (+ motivo), fechas, días, horario, trabajadores con foto
// (tocar → foto grande), Encargado, estado de cada uno y "Dentro ahora"; asistencia de hoy.
// Acciones solo con can_manage: Agregar trabajador, Quitar trabajador, Editar obra, Terminar obra.
// La aprobación es solo en la web de administración (v1): aquí no hay botones de aprobar.
// Backend: GET /api/works/:id (fotos firmadas 1 h, paused, can_manage) · GET /api/works/:id/attendance
//          POST /api/works/:id/finish · DELETE /api/works/:id/workers/:workerId
// Se llega desde Mis obras, al registrar (?notice= mensaje del backend) o desde los avisos work_*.

import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
  Dimensions,
  Modal,
  Image,
  RefreshControl,
  Pressable,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from '../../src/hooks/useTranslation';
import { useHomeFont } from '../../src/theme/homeFont';
import { getWork, getWorkAttendance, finishWork, removeWorkWorker } from '../../src/services/api';
import {
  EDITABLE_STATUSES,
  OPEN_STATUSES,
  WORK_LIMITS,
  workDisplayStatus,
  workStatusColor,
  workStatusLabel,
  workerStatusColor,
  workerStatusLabel,
  formatWorkDates,
  formatWorkDays,
  formatSchedule,
  formatClock,
  dayShortLabels,
  needsForeman,
} from '../../src/utils/works';
import { neu } from '../../src/theme/tokens';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const scale = (size) => (SCREEN_WIDTH / 375) * size;

const COLORS = {
  background: neu.bg,
  card: neu.raised,
  cardBorder: neu.border,
  teal: neu.teal,
  amber: neu.amber,
  coral: neu.coral,
  text: neu.text,
  textSecondary: neu.textLabel,
  textMuted: neu.textSoft,
  textDark: neu.onAccent,
};

export default function WorkDetailScreen() {
  const router = useRouter();
  const { id, notice } = useLocalSearchParams();
  const { t, language } = useTranslation();
  const font = useHomeFont();

  const [work, setWork] = useState(null);
  const [attendance, setAttendance] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null); // 'finish' | workerId
  const [viewer, setViewer] = useState(null); // { url, name }
  const [showNotice, setShowNotice] = useState(!!notice);

  const load = useCallback(async () => {
    if (!id) return;
    const [result, att] = await Promise.all([getWork(id), getWorkAttendance(id)]);
    if (result.success && result.data) {
      setWork(result.data);
      setError(null);
    } else {
      setError(result.error || t('works.detail.loadFailed', 'No se pudo cargar la obra'));
    }
    setAttendance(att.success ? att.data : null);
  }, [id, t]);

  // Al volver se recarga: fotos firmadas que vencen en 1 h y trabajadores agregados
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

  const doFinish = async () => {
    setBusy('finish');
    const result = await finishWork(work.id);
    setBusy(null);
    if (!result.success) Alert.alert(t('works.detail.finishFailed', 'No se pudo terminar la obra'), result.error || '');
    await load();
  };

  const handleFinish = () => {
    Alert.alert(
      t('works.detail.finishTitle', '¿Terminar esta obra?'),
      t('works.detail.finishMessage', 'Los trabajadores ya no podrán entrar. Quien siga dentro puede salir. Esto no se puede deshacer.'),
      [
        { text: t('works.detail.keep', 'No'), style: 'cancel' },
        { text: t('works.detail.finishConfirm', 'Sí, terminar'), style: 'destructive', onPress: doFinish },
      ]
    );
  };

  const doRemove = async (worker) => {
    setBusy(worker.id);
    const result = await removeWorkWorker(work.id, worker.id);
    setBusy(null);
    if (!result.success) Alert.alert(t('works.detail.removeFailed', 'No se pudo quitar al trabajador'), result.error || '');
    await load();
  };

  const handleRemove = (worker) => {
    Alert.alert(
      t('works.detail.removeTitle', '¿Quitar a este trabajador?'),
      `${worker.full_name}\n\n${t('works.detail.removeMessage', 'Ya no podrá entrar a la obra. Si está dentro, igual puede salir.')}`,
      [
        { text: t('works.detail.keep', 'No'), style: 'cancel' },
        { text: t('works.detail.removeConfirm', 'Sí, quitar'), style: 'destructive', onPress: () => doRemove(worker) },
      ]
    );
  };

  const header = (
    <View style={styles.header}>
      <TouchableOpacity style={styles.headerBack} onPress={() => router.back()} accessibilityLabel={t('common.back', 'Atrás')}>
        <Ionicons name="arrow-back" size={26} color={COLORS.text} />
      </TouchableOpacity>
      <Text style={[styles.headerTitle, font(600)]} maxFontSizeMultiplier={1.3} numberOfLines={1}>
        {t('works.detail.title', 'Obra')}
      </Text>
      <View style={{ width: scale(44) }} />
    </View>
  );

  if (loading || (!work && !error)) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        {header}
        <View style={styles.center}>
          <ActivityIndicator color={COLORS.teal} size="large" />
        </View>
      </SafeAreaView>
    );
  }

  if (!work) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        {header}
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={44} color={COLORS.textMuted} />
          <Text style={[styles.emptyText, font(400)]} maxFontSizeMultiplier={1.3}>{error}</Text>
          <TouchableOpacity style={styles.secondaryButton} onPress={() => { setLoading(true); load().finally(() => setLoading(false)); }}>
            <Text style={[styles.secondaryButtonText, font(600)]} maxFontSizeMultiplier={1.3}>{t('common.retry', 'Reintentar')}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const status = workDisplayStatus(work);
  const statusColor = workStatusColor(status, COLORS);
  const workers = (work.workers || []).filter((w) => w.is_active !== false);
  const canManage = work.can_manage === true;
  const editable = canManage && EDITABLE_STATUSES.includes(work.status);
  const open = OPEN_STATUSES.includes(work.status);
  const days = formatWorkDays(work.work_days, dayShortLabels(t), t('works.everyDay', 'Todos los días'));
  const missingForeman = needsForeman(work);
  const canAddMore = workers.length < WORK_LIMITS.maxWorkers;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {header}
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.teal} />}
      >
        {/* Mensaje del backend al registrar (tal cual) */}
        {showNotice && !!notice && (
          <View style={[styles.banner, { borderColor: COLORS.teal + '66', backgroundColor: COLORS.teal + '18' }]}>
            <Ionicons name="checkmark-circle" size={26} color={COLORS.teal} />
            <Text style={[styles.bannerText, font(500)]} maxFontSizeMultiplier={1.3}>{notice}</Text>
            <TouchableOpacity onPress={() => setShowNotice(false)} accessibilityLabel={t('common.close', 'Cerrar')} style={{ padding: scale(4) }}>
              <Ionicons name="close" size={22} color={COLORS.textSecondary} />
            </TouchableOpacity>
          </View>
        )}

        <Text style={[styles.title, font(700)]} maxFontSizeMultiplier={1.3}>{work.title}</Text>
        {!!work.place && <Text style={[styles.place, font(400)]} maxFontSizeMultiplier={1.3}>{work.place}</Text>}

        <View style={[styles.statusChip, { backgroundColor: statusColor + '22', borderColor: statusColor + '66' }]}>
          <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
          <Text style={[styles.statusText, { color: statusColor }, font(700)]} maxFontSizeMultiplier={1.3}>
            {workStatusLabel(status, t)}
          </Text>
        </View>
        {!!work.status_reason && (
          <Text style={[styles.reason, font(400)]} maxFontSizeMultiplier={1.3}>
            {t('works.detail.reason', 'Motivo')}: {work.status_reason}
          </Text>
        )}
        {status === 'paused' && (
          <Notice color={COLORS.amber} icon="pause-circle-outline" font={font}
            text={t('works.detail.pausedNotice', 'La obra está en pausa mientras la casa no esté al día. Los trabajadores no pueden entrar. Contacta a la administración.')} />
        )}
        {work.status === 'pending' && !missingForeman && (
          <Notice color={COLORS.amber} icon="hourglass-outline" font={font}
            text={t('works.detail.pendingNotice', 'La administración debe aprobar la obra antes de que los trabajadores puedan entrar.')} />
        )}
        {missingForeman && (
          <Notice color={COLORS.amber} icon="person-add-outline" font={font} strong
            text={t('works.detail.foremanNotice', 'Agrega al encargado para que la administración pueda aprobar')} />
        )}

        {/* Datos */}
        <View style={styles.block}>
          <InfoRow icon="calendar-outline" label={t('works.detail.dates', 'Fechas')} value={formatWorkDates(work.start_date, work.end_date, language)} font={font} />
          <InfoRow icon="repeat-outline" label={t('works.detail.days', 'Días')} value={days} font={font} />
          <InfoRow icon="time-outline" label={t('works.detail.hours', 'Horario')} value={formatSchedule(work.time_start, work.time_end, language)} font={font} />
          <InfoRow icon="briefcase-outline" label={t('works.detail.contractor', 'Contratista')} value={work.contractor_name} font={font} />
          {!!work.contractor_phone && (
            <TouchableOpacity onPress={() => Linking.openURL(`tel:${String(work.contractor_phone).replace(/[^0-9+]/g, '')}`)} accessibilityRole="link">
              <InfoRow icon="call-outline" label={t('works.detail.phone', 'Teléfono')} value={work.contractor_phone} font={font} link />
            </TouchableOpacity>
          )}
        </View>

        {/* Acciones de la obra */}
        {editable && (
          <View style={styles.actionsRow}>
            <TouchableOpacity
              style={[styles.secondaryButton, styles.actionHalf]}
              onPress={() => router.push({ pathname: '/works/new', params: { id: work.id } })}
              accessibilityRole="button"
            >
              <Ionicons name="create-outline" size={22} color={COLORS.text} style={{ marginRight: scale(6) }} />
              <Text style={[styles.secondaryButtonText, font(600)]} maxFontSizeMultiplier={1.3}>{t('works.detail.edit', 'Editar obra')}</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Trabajadores */}
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, font(700)]} maxFontSizeMultiplier={1.3}>
            {t('works.detail.workers', 'Trabajadores')} · {workers.length}
          </Text>
        </View>

        {editable && canAddMore && (
          <TouchableOpacity
            style={styles.primaryButton}
            onPress={() => router.push({ pathname: '/works/add-worker', params: { workId: work.id, locationId: work.location_id, foreman: missingForeman ? '1' : '0' } })}
            activeOpacity={0.8}
            accessibilityRole="button"
          >
            <Ionicons name="person-add-outline" size={24} color={COLORS.textDark} style={{ marginRight: scale(8) }} />
            <Text style={[styles.primaryButtonText, font(700)]} maxFontSizeMultiplier={1.3}>
              {missingForeman ? t('works.detail.addForeman', 'Agregar encargado') : t('works.detail.addWorker', 'Agregar trabajador')}
            </Text>
          </TouchableOpacity>
        )}

        {workers.length === 0 ? (
          <Text style={[styles.emptyText, font(400)]} maxFontSizeMultiplier={1.3}>
            {t('works.detail.noWorkers', 'Aún no hay trabajadores en la lista')}
          </Text>
        ) : (
          workers.map((w) => {
            const wColor = workerStatusColor(w.status, COLORS);
            return (
              <View key={w.id} style={styles.workerCard}>
                <View style={styles.workerTop}>
                  <Pressable
                    onPress={() => w.photo_url && setViewer({ url: w.photo_url, name: w.full_name })}
                    accessibilityLabel={`${t('works.detail.photoOf', 'Foto de')} ${w.full_name}`}
                  >
                    {w.photo_url ? (
                      <Image source={{ uri: w.photo_url }} style={styles.workerPhoto} />
                    ) : (
                      <View style={[styles.workerPhoto, styles.photoPlaceholder]}>
                        <Ionicons name="person" size={40} color={COLORS.textMuted} />
                      </View>
                    )}
                  </Pressable>
                  <View style={{ flex: 1, marginLeft: scale(12) }}>
                    <Text style={[styles.workerName, font(700)]} maxFontSizeMultiplier={1.3}>{w.full_name}</Text>
                    {!!w.trade && <Text style={[styles.workerLine, font(400)]} maxFontSizeMultiplier={1.3}>{w.trade}</Text>}
                    <View style={styles.badgesRow}>
                      {w.is_foreman && (
                        <View style={[styles.badge, { borderColor: COLORS.teal + '88', backgroundColor: COLORS.teal + '22' }]}>
                          <Text style={[styles.badgeText, { color: COLORS.teal }, font(700)]} maxFontSizeMultiplier={1.2}>
                            {t('works.detail.foreman', 'Encargado')}
                          </Text>
                        </View>
                      )}
                      <View style={[styles.badge, { borderColor: wColor + '88', backgroundColor: wColor + '22' }]}>
                        <Text style={[styles.badgeText, { color: wColor }, font(700)]} maxFontSizeMultiplier={1.2}>
                          {workerStatusLabel(w.status, t)}
                        </Text>
                      </View>
                      {w.inside && (
                        <View style={[styles.badge, { borderColor: COLORS.teal, backgroundColor: COLORS.teal }]}>
                          <Text style={[styles.badgeText, { color: COLORS.textDark }, font(700)]} maxFontSizeMultiplier={1.2}>
                            {t('works.detail.insideNow', 'Dentro ahora')}
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>
                </View>
                {!!w.status_reason && w.status === 'rejected' && (
                  <Text style={[styles.workerLine, font(400)]} maxFontSizeMultiplier={1.3}>
                    {t('works.detail.reason', 'Motivo')}: {w.status_reason}
                  </Text>
                )}
                {canManage && open && (
                  <TouchableOpacity
                    style={[styles.removeButton, busy === w.id && { opacity: 0.6 }]}
                    onPress={() => handleRemove(w)}
                    disabled={!!busy}
                    accessibilityRole="button"
                    accessibilityLabel={`${t('works.detail.remove', 'Quitar de la lista')}: ${w.full_name}`}
                  >
                    {busy === w.id ? (
                      <ActivityIndicator size="small" color={COLORS.coral} />
                    ) : (
                      <Text style={[styles.removeButtonText, font(600)]} maxFontSizeMultiplier={1.3}>
                        {t('works.detail.remove', 'Quitar de la lista')}
                      </Text>
                    )}
                  </TouchableOpacity>
                )}
              </View>
            );
          })
        )}

        {/* Asistencia de hoy */}
        <Text style={[styles.sectionTitle, styles.sectionSpacing, font(700)]} maxFontSizeMultiplier={1.3}>
          {t('works.detail.attendanceToday', 'Asistencia de hoy')}
          {attendance ? ` · ${attendance.total_people || 0} ${t('works.detail.people', 'personas')}` : ''}
        </Text>
        <View style={styles.block}>
          {!attendance || (attendance.workers || []).length === 0 ? (
            <Text style={[styles.blockEmpty, font(400)]} maxFontSizeMultiplier={1.3}>
              {t('works.detail.noAttendance', 'Hoy nadie ha entrado')}
            </Text>
          ) : (
            attendance.workers.map((row, index) => (
              <View key={row.worker_id || `${row.full_name}-${index}`} style={[styles.attRow, index > 0 && styles.separator]}>
                <Text style={[styles.attName, font(700)]} maxFontSizeMultiplier={1.3}>
                  {row.full_name}{row.is_foreman ? ` · ${t('works.detail.foreman', 'Encargado')}` : ''}
                </Text>
                {(row.visits || []).map((v, i) => (
                  <View key={`${v.entry_at}-${i}`} style={styles.visitRow}>
                    <Ionicons name="enter-outline" size={20} color={COLORS.teal} />
                    <Text style={[styles.visitText, font(500)]} maxFontSizeMultiplier={1.3}>
                      {formatClock(v.entry_at, language)}
                    </Text>
                    <Ionicons name="exit-outline" size={20} color={v.exit_at ? COLORS.amber : COLORS.textMuted} style={{ marginLeft: scale(14) }} />
                    <Text style={[styles.visitText, font(500), !v.exit_at && { color: COLORS.teal }]} maxFontSizeMultiplier={1.3}>
                      {v.exit_at ? formatClock(v.exit_at, language) : t('works.detail.stillInside', 'Sigue dentro')}
                    </Text>
                  </View>
                ))}
              </View>
            ))
          )}
        </View>

        {canManage && open && (
          <TouchableOpacity
            style={[styles.finishButton, busy === 'finish' && { opacity: 0.6 }]}
            onPress={handleFinish}
            disabled={!!busy}
            activeOpacity={0.8}
            accessibilityRole="button"
          >
            {busy === 'finish' ? (
              <ActivityIndicator size="small" color={COLORS.coral} />
            ) : (
              <Text style={[styles.finishButtonText, font(600)]} maxFontSizeMultiplier={1.3}>
                {t('works.detail.finish', 'Terminar obra')}
              </Text>
            )}
          </TouchableOpacity>
        )}

        <View style={{ height: scale(40) }} />
      </ScrollView>

      {/* Foto grande */}
      <Modal visible={!!viewer} transparent animationType="fade" onRequestClose={() => setViewer(null)}>
        <Pressable style={styles.viewer} onPress={() => setViewer(null)} accessibilityLabel={t('common.close', 'Cerrar')}>
          {!!viewer && (
            <>
              <Image source={{ uri: viewer.url }} style={styles.viewerImage} resizeMode="contain" />
              <Text style={[styles.viewerName, font(700)]} maxFontSizeMultiplier={1.3}>{viewer.name}</Text>
            </>
          )}
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

function Notice({ color, icon, text, font, strong = false }) {
  return (
    <View style={[styles.banner, { borderColor: color + '88', backgroundColor: color + (strong ? '26' : '14') }]}>
      <Ionicons name={icon} size={26} color={color} />
      <Text style={[styles.bannerText, font(strong ? 700 : 500)]} maxFontSizeMultiplier={1.3}>{text}</Text>
    </View>
  );
}

function InfoRow({ icon, label, value, font, link = false }) {
  if (!value) return null;
  return (
    <View style={styles.infoRow}>
      <Ionicons name={icon} size={22} color={COLORS.teal} />
      <Text style={[styles.infoLabel, font(400)]} maxFontSizeMultiplier={1.3}>{label}</Text>
      <Text style={[styles.infoValue, font(600), link && { color: COLORS.teal }]} maxFontSizeMultiplier={1.3}>{value}</Text>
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
    borderBottomColor: COLORS.cardBorder,
  },
  headerBack: { width: scale(44), height: scale(44), alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { fontSize: scale(20), fontWeight: '600', color: COLORS.text },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: scale(24) },
  emptyText: { fontSize: scale(16), color: COLORS.textSecondary, textAlign: 'center', marginTop: scale(12) },
  scroll: { paddingHorizontal: scale(16), paddingTop: scale(14) },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: scale(14),
    padding: scale(12),
    marginTop: scale(12),
    gap: scale(10),
  },
  bannerText: { flex: 1, fontSize: scale(16), color: COLORS.text, lineHeight: scale(22) },
  title: { fontSize: scale(24), fontWeight: '700', color: COLORS.text, marginTop: scale(12) },
  place: { fontSize: scale(16), color: COLORS.textSecondary, marginTop: scale(2) },
  statusChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: scale(16),
    paddingHorizontal: scale(14),
    paddingVertical: scale(6),
    marginTop: scale(12),
  },
  statusDot: { width: scale(10), height: scale(10), borderRadius: scale(5), marginRight: scale(8) },
  statusText: { fontSize: scale(16), fontWeight: '700' },
  reason: { fontSize: scale(16), color: COLORS.textSecondary, marginTop: scale(8) },
  block: {
    backgroundColor: COLORS.card,
    borderRadius: scale(16),
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: scale(14),
    marginTop: scale(16),
  },
  blockEmpty: { fontSize: scale(16), color: COLORS.textSecondary },
  infoRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: scale(8), gap: scale(10) },
  infoLabel: { fontSize: scale(15), color: COLORS.textSecondary },
  infoValue: { flex: 1, fontSize: scale(16), fontWeight: '600', color: COLORS.text, textAlign: 'right' },
  actionsRow: { flexDirection: 'row', marginTop: scale(4) },
  actionHalf: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', marginTop: scale(26) },
  sectionTitle: { fontSize: scale(20), fontWeight: '700', color: COLORS.text },
  sectionSpacing: { marginTop: scale(28) },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.teal,
    borderRadius: scale(16),
    minHeight: scale(58),
    marginTop: scale(14),
  },
  primaryButtonText: { fontSize: scale(18), fontWeight: '700', color: COLORS.textDark },
  secondaryButton: {
    borderRadius: scale(14),
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: COLORS.card,
    minHeight: scale(52),
    paddingHorizontal: scale(20),
    marginTop: scale(14),
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: { fontSize: scale(17), fontWeight: '600', color: COLORS.text },
  workerCard: {
    backgroundColor: COLORS.card,
    borderRadius: scale(16),
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: scale(12),
    marginTop: scale(12),
  },
  workerTop: { flexDirection: 'row', alignItems: 'center' },
  workerPhoto: { width: scale(84), height: scale(84), borderRadius: scale(14), backgroundColor: COLORS.cardBorder },
  photoPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  workerName: { fontSize: scale(18), fontWeight: '700', color: COLORS.text },
  workerLine: { fontSize: scale(15), color: COLORS.textSecondary, marginTop: scale(4) },
  badgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: scale(6), marginTop: scale(8) },
  badge: { borderWidth: 1, borderRadius: scale(12), paddingHorizontal: scale(10), paddingVertical: scale(4) },
  badgeText: { fontSize: scale(14), fontWeight: '700' },
  removeButton: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: scale(12),
    borderWidth: 1,
    borderColor: COLORS.coral + '80',
    minHeight: scale(46),
    marginTop: scale(12),
  },
  removeButtonText: { fontSize: scale(16), fontWeight: '600', color: COLORS.coral },
  attRow: { paddingVertical: scale(10) },
  separator: { borderTopWidth: 1, borderTopColor: COLORS.cardBorder },
  attName: { fontSize: scale(17), fontWeight: '700', color: COLORS.text },
  visitRow: { flexDirection: 'row', alignItems: 'center', marginTop: scale(6) },
  visitText: { fontSize: scale(16), color: COLORS.text, marginLeft: scale(6) },
  finishButton: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: scale(16),
    borderWidth: 1,
    borderColor: COLORS.coral + '80',
    minHeight: scale(56),
    marginTop: scale(28),
  },
  finishButtonText: { fontSize: scale(17), fontWeight: '600', color: COLORS.coral },
  viewer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.94)', alignItems: 'center', justifyContent: 'center', padding: scale(16) },
  viewerImage: { width: '100%', height: '75%' },
  viewerName: { fontSize: scale(20), color: '#FFFFFF', marginTop: scale(16), textAlign: 'center' },
});
