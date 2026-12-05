// app/exit-pass/[id].js
// ISSY - Detalle de un pase de salida: tarjeta con el QR SAL- (si está pendiente), artículos con fotos,
// quién lo verificó y cuándo, foto de salida, y Cancelar (solo pendiente).
// Backend: GET /api/exit-passes/:id (fotos firmadas por 1 h) · POST /api/exit-passes/:id/cancel.
// Se llega al crear el pase (?created=1), desde Mis QR > Salidas o desde el aviso exit_pass_verified.

import React, { useCallback, useRef, useState } from 'react';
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
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import VisitPassCard from '../../src/components/VisitPassCard';
import { useUserLocation } from '../../src/context/UserLocationContext';
import { useTranslation } from '../../src/hooks/useTranslation';
import { getExitPass, cancelExitPass } from '../../src/services/api';
import {
  exitPassStatusColor,
  exitPassStatusLabel,
  formatDateTime,
  formatExitWindow,
  toPassCardQr,
} from '../../src/utils/exitPass';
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

export default function ExitPassDetailScreen() {
  const router = useRouter();
  const { id, created } = useLocalSearchParams();
  const { t, language } = useTranslation();
  const { userLocations } = useUserLocation();

  const [pass, setPass] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [viewer, setViewer] = useState(null); // URL de la foto ampliada
  const cardRef = useRef(null);

  const load = useCallback(async () => {
    if (!id) return;
    const result = await getExitPass(id);
    if (result.success && result.data) {
      setPass(result.data);
      setError(null);
    } else {
      setError(result.error || t('exitPass.detail.loadFailed', 'No se pudo cargar el pase'));
    }
  }, [id, t]);

  // Al volver a la pantalla se recarga: las fotos son URLs firmadas que vencen en 1 h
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

  const handleShare = async () => {
    try {
      if (!cardRef.current) return;
      const uri = await captureRef(cardRef, { format: 'png', quality: 1, result: 'tmpfile' });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: 'image/png',
          dialogTitle: t('exitPass.detail.share', 'Compartir pase'),
          UTI: 'public.png',
        });
      }
    } catch (e) {
      console.error('Error sharing exit pass:', e);
      Alert.alert('Error', t('visits.events.errors.shareFailed', 'No se pudo compartir el QR'));
    }
  };

  const doCancel = async () => {
    setCancelling(true);
    const result = await cancelExitPass(pass.id);
    setCancelling(false);
    if (result.success) {
      await load();
    } else {
      Alert.alert(t('exitPass.detail.cancelFailed', 'No se pudo cancelar'), result.error || '');
      await load();
    }
  };

  const handleCancel = () => {
    Alert.alert(
      t('exitPass.detail.cancelTitle', '¿Cancelar este pase?'),
      t('exitPass.detail.cancelMessage', 'El guardia ya no podrá usarlo. Esto no se puede deshacer.'),
      [
        { text: t('exitPass.detail.keep', 'No, mantener'), style: 'cancel' },
        { text: t('exitPass.detail.cancelConfirm', 'Sí, cancelar'), style: 'destructive', onPress: doCancel },
      ]
    );
  };

  const header = (
    <View style={styles.header}>
      <TouchableOpacity style={styles.headerBack} onPress={() => router.back()} accessibilityLabel={t('common.back', 'Atrás')}>
        <Ionicons name="arrow-back" size={22} color={COLORS.text} />
      </TouchableOpacity>
      <Text style={styles.headerTitle} maxFontSizeMultiplier={1.2}>
        {created === '1' ? t('exitPass.detail.createdTitle', '¡Pase creado!') : t('exitPass.create.title', 'Pase de salida')}
      </Text>
      <View style={{ width: scale(40) }} />
    </View>
  );

  if (loading || (!pass && !error)) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        {header}
        <View style={styles.center}>
          <ActivityIndicator color={COLORS.teal} />
        </View>
      </SafeAreaView>
    );
  }

  if (!pass) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        {header}
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={40} color={COLORS.textMuted} />
          <Text style={styles.emptyText} maxFontSizeMultiplier={1.2}>{error}</Text>
          <TouchableOpacity style={styles.secondaryButton} onPress={() => { setLoading(true); load().finally(() => setLoading(false)); }}>
            <Text style={styles.secondaryButtonText} maxFontSizeMultiplier={1.2}>{t('common.retry', 'Reintentar')}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const membership = (userLocations || []).find((ul) => (ul.location_id || ul.location?.id || ul.id) === pass.location_id);
  const communityName = membership?.location?.name || membership?.name || '';
  const statusColor = exitPassStatusColor(pass.status, COLORS);
  const windowText = formatExitWindow(pass.valid_from, pass.valid_until, language);
  const pending = pass.status === 'pending';

  const infoRows = [
    { key: 'carrier', icon: 'person-outline', label: t('exitPass.detail.carrier', 'Lo lleva'), value: pass.carrier_name },
    { key: 'id', icon: 'card-outline', label: t('exitPass.card.carrierId', 'Identidad'), value: pass.carrier_id_number },
    { key: 'plate', icon: 'car-outline', label: t('exitPass.card.plate', 'Placa'), value: pass.vehicle_plate },
    { key: 'window', icon: 'time-outline', label: t('exitPass.card.window', 'Salida'), value: windowText },
    { key: 'house', icon: 'home-outline', label: t('visits.house', 'Casa'), value: pass.house },
    { key: 'by', icon: 'create-outline', label: t('exitPass.detail.createdBy', 'Lo creó'), value: pass.authorized_by },
  ].filter((r) => r.value);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {header}
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.teal} />}
      >
        {/* Estado */}
        <View style={[styles.statusChip, { backgroundColor: statusColor + '22', borderColor: statusColor + '66' }]}>
          <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
          <Text style={[styles.statusText, { color: statusColor }]} maxFontSizeMultiplier={1.2}>
            {exitPassStatusLabel(pass.status, t)}
          </Text>
        </View>

        {/* Pendiente: la tarjeta con el QR para compartir */}
        {pending && (
          <>
            {created === '1' && (
              <Text style={styles.subtitle} maxFontSizeMultiplier={1.2}>
                {t('exitPass.detail.createdHint', 'Comparte este pase con quien lleva los artículos. El guardia lo escanea al salir.')}
              </Text>
            )}
            <View style={styles.cardWrap}>
              <VisitPassCard
                qr={toPassCardQr(pass)}
                cardRef={cardRef}
                communityName={communityName}
                hostName={pass.authorized_by || ''}
                houseNumber={pass.house || ''}
                typeLabel={t('exitPass.create.title', 'Pase de salida')}
                entryWindow={windowText}
                t={t}
                language={language}
              />
            </View>
            <TouchableOpacity style={styles.primaryButton} onPress={handleShare} activeOpacity={0.8}>
              <Ionicons name="share-outline" size={20} color={COLORS.textDark} style={{ marginRight: scale(8) }} />
              <Text style={styles.primaryButtonText} maxFontSizeMultiplier={1.2}>
                {t('exitPass.detail.share', 'Compartir pase')}
              </Text>
            </TouchableOpacity>
          </>
        )}

        {/* Usado: quién verificó y cuándo, con la foto de salida */}
        {pass.status === 'used' && (
          <View style={styles.block}>
            <Text style={styles.blockTitle} maxFontSizeMultiplier={1.2}>
              {t('exitPass.detail.verifiedTitle', 'Salida verificada')}
            </Text>
            <InfoRow icon="checkmark-done-outline" label={t('exitPass.detail.verifiedAt', 'Cuándo')} value={formatDateTime(pass.verified_at, language)} />
            <InfoRow icon="shield-checkmark-outline" label={t('exitPass.detail.verifiedBy', 'Guardia')} value={pass.verified_by_name} />
            <InfoRow icon="chatbox-outline" label={t('exitPass.detail.notes', 'Nota')} value={pass.verify_notes} />
            {!!pass.exit_photo && (
              <Pressable onPress={() => setViewer(pass.exit_photo)} accessibilityLabel={t('exitPass.detail.exitPhoto', 'Foto de salida')}>
                <Image source={{ uri: pass.exit_photo }} style={styles.exitPhoto} resizeMode="cover" />
              </Pressable>
            )}
          </View>
        )}

        {pass.status === 'cancelled' && (
          <View style={styles.block}>
            <Text style={styles.blockTitle} maxFontSizeMultiplier={1.2}>
              {t('exitPass.detail.cancelledTitle', 'Pase cancelado')}
            </Text>
            <InfoRow icon="close-circle-outline" label={t('exitPass.detail.verifiedAt', 'Cuándo')} value={formatDateTime(pass.cancelled_at, language)} />
            <InfoRow icon="person-outline" label={t('exitPass.detail.cancelledBy', 'Por')} value={pass.cancelled_by_name} />
          </View>
        )}

        {/* Artículos con fotos */}
        <View style={styles.block}>
          <Text style={styles.blockTitle} maxFontSizeMultiplier={1.2}>
            {t('exitPass.card.items', 'Artículos')} · {pass.total_quantity}
          </Text>
          {(pass.items || []).map((item, index) => (
            <View key={item.id || index} style={[styles.itemRow, index > 0 && styles.separator]}>
              <View style={styles.itemHeader}>
                <Text style={styles.itemName} maxFontSizeMultiplier={1.2}>{item.description}</Text>
                <Text style={styles.itemQty} maxFontSizeMultiplier={1.2}>×{item.quantity}</Text>
              </View>
              {Array.isArray(item.photos) && item.photos.length > 0 && (
                <View style={styles.photosRow}>
                  {item.photos.map((url, i) => (
                    <Pressable key={url + i} onPress={() => setViewer(url)}>
                      <Image source={{ uri: url }} style={styles.thumb} />
                    </Pressable>
                  ))}
                </View>
              )}
            </View>
          ))}
        </View>

        {/* Datos del pase (si no está pendiente, la tarjeta no sale y aquí va todo) */}
        {!pending && infoRows.length > 0 && (
          <View style={styles.block}>
            {infoRows.map((r) => (
              <InfoRow key={r.key} icon={r.icon} label={r.label} value={r.value} />
            ))}
          </View>
        )}

        {pending && (
          <TouchableOpacity
            style={[styles.cancelButton, cancelling && { opacity: 0.6 }]}
            onPress={handleCancel}
            disabled={cancelling}
            activeOpacity={0.8}
          >
            {cancelling ? (
              <ActivityIndicator size="small" color={COLORS.coral} />
            ) : (
              <Text style={styles.cancelButtonText} maxFontSizeMultiplier={1.2}>
                {t('exitPass.detail.cancel', 'Cancelar pase')}
              </Text>
            )}
          </TouchableOpacity>
        )}

        <View style={{ height: scale(40) }} />
      </ScrollView>

      {/* Foto ampliada */}
      <Modal visible={!!viewer} transparent animationType="fade" onRequestClose={() => setViewer(null)}>
        <Pressable style={styles.viewer} onPress={() => setViewer(null)} accessibilityLabel={t('common.close', 'Cerrar')}>
          {!!viewer && <Image source={{ uri: viewer }} style={styles.viewerImage} resizeMode="contain" />}
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

function InfoRow({ icon, label, value }) {
  if (!value) return null;
  return (
    <View style={styles.infoRow}>
      <Ionicons name={icon} size={16} color={COLORS.teal} />
      <Text style={styles.infoLabel} maxFontSizeMultiplier={1.2}>{label}</Text>
      <Text style={styles.infoValue} maxFontSizeMultiplier={1.2}>{value}</Text>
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
  headerBack: { width: scale(40), height: scale(40), alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { fontSize: scale(17), fontWeight: '600', color: COLORS.text },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: scale(24) },
  emptyText: { fontSize: scale(14), color: COLORS.textSecondary, textAlign: 'center', marginTop: scale(10) },
  scroll: { paddingHorizontal: scale(16), paddingTop: scale(14) },
  statusChip: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: scale(14),
    paddingHorizontal: scale(12),
    paddingVertical: scale(5),
  },
  statusDot: { width: scale(8), height: scale(8), borderRadius: scale(4), marginRight: scale(6) },
  statusText: { fontSize: scale(13), fontWeight: '700' },
  subtitle: { fontSize: scale(13), color: COLORS.textSecondary, textAlign: 'center', marginTop: scale(12) },
  cardWrap: { alignItems: 'center', marginTop: scale(14) },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.teal,
    borderRadius: scale(14),
    paddingVertical: scale(15),
    marginTop: scale(16),
  },
  primaryButtonText: { fontSize: scale(16), fontWeight: '700', color: COLORS.textDark },
  secondaryButton: {
    borderRadius: scale(14),
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    paddingVertical: scale(12),
    paddingHorizontal: scale(24),
    marginTop: scale(16),
  },
  secondaryButtonText: { fontSize: scale(15), fontWeight: '600', color: COLORS.text },
  block: {
    backgroundColor: COLORS.card,
    borderRadius: scale(16),
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: scale(14),
    marginTop: scale(16),
  },
  blockTitle: { fontSize: scale(15), fontWeight: '700', color: COLORS.text, marginBottom: scale(6) },
  infoRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: scale(6), gap: scale(8) },
  infoLabel: { fontSize: scale(13), color: COLORS.textSecondary },
  infoValue: { flex: 1, fontSize: scale(13), fontWeight: '600', color: COLORS.text, textAlign: 'right' },
  itemRow: { paddingVertical: scale(8) },
  separator: { borderTopWidth: 1, borderTopColor: COLORS.cardBorder },
  itemHeader: { flexDirection: 'row', alignItems: 'center' },
  itemName: { flex: 1, fontSize: scale(14), color: COLORS.text },
  itemQty: { fontSize: scale(14), fontWeight: '700', color: COLORS.teal, marginLeft: scale(8) },
  photosRow: { flexDirection: 'row', gap: scale(8), marginTop: scale(8) },
  thumb: { width: scale(64), height: scale(64), borderRadius: scale(10), backgroundColor: COLORS.cardBorder },
  exitPhoto: { width: '100%', height: scale(200), borderRadius: scale(12), marginTop: scale(10), backgroundColor: COLORS.cardBorder },
  cancelButton: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: scale(14),
    borderWidth: 1,
    borderColor: COLORS.coral + '80',
    paddingVertical: scale(14),
    marginTop: scale(20),
  },
  cancelButtonText: { fontSize: scale(15), fontWeight: '600', color: COLORS.coral },
  viewer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center' },
  viewerImage: { width: '100%', height: '80%' },
});
