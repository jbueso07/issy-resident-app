// app/create-exit-pass.js
// ISSY - Crear pase de salida (qr_type 'exit_pass', código SAL-). Mismo molde que create-event.js.
// Backend: POST /api/exit-passes/photos { location_id, photo } → { path } (cada foto se sube al elegirla)
//          POST /api/exit-passes { location_id, carrier_name, carrier_id_number?, vehicle_plate?,
//                                  valid_from, valid_until, items: [{ description, quantity, photo_paths }] }
// Al crear, abre el detalle del pase (/exit-pass/[id]) con la tarjeta para compartir.
// Los mensajes de error del backend se muestran tal cual.

import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Alert,
  Dimensions,
  Modal,
  Platform,
  KeyboardAvoidingView,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as ImagePicker from 'expo-image-picker';
import UnpaidLocationNotice from '../src/components/UnpaidLocationNotice';
import { useUserLocation } from '../src/context/UserLocationContext';
import { useTranslation } from '../src/hooks/useTranslation';
import { createExitPass, uploadExitPassPhoto } from '../src/services/api';
import { EXIT_PASS_LIMITS as L, buildExitPassPayload, windowFromPickers } from '../src/utils/exitPass';
import { neu } from '../src/theme/tokens';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const scale = (size) => (SCREEN_WIDTH / 375) * size;

const COLORS = {
  background: neu.bg,
  card: neu.raised,
  cardBorder: neu.border,
  teal: neu.teal,
  textPrimary: neu.text,
  textSecondary: neu.textLabel,
  textMuted: neu.textSoft,
  textDark: neu.onAccent,
  red: neu.coral,
};

// La foto se manda en base64; el backend acepta hasta 4 MB ya decodificada
const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

let keySeq = 0;
const newKey = () => `k${Date.now()}_${keySeq++}`;
const newItem = () => ({ key: newKey(), description: '', quantity: '1', photos: [] });

// Inicio: la próxima media hora; fin: 3 horas después
const defaultStart = () => {
  const d = new Date();
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60);
  return d;
};

const formatDateDisplay = (date, locale) =>
  date.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
const formatTimeDisplay = (date, locale) =>
  date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', hour12: true });

export default function CreateExitPassScreen() {
  const router = useRouter();
  const { t, language } = useTranslation();
  const locale = language === 'en' ? 'en-US' : 'es-HN';
  const { selectedLocationId, locationName, selectedRestricted } = useUserLocation();

  const [items, setItems] = useState([newItem()]);
  const [carrierName, setCarrierName] = useState('');
  const [carrierId, setCarrierId] = useState('');
  const [plate, setPlate] = useState('');
  const [day, setDay] = useState(() => defaultStart());
  const [startTime, setStartTime] = useState(() => defaultStart());
  const [endTime, setEndTime] = useState(() => new Date(defaultStart().getTime() + 3 * 60 * 60 * 1000));
  const [picker, setPicker] = useState(null); // 'date' | 'start' | 'end'
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const submittingRef = useRef(false);

  const { from, until } = windowFromPickers(day, startTime, endTime);
  const endsNextDay = until.toDateString() !== from.toDateString();
  const maxDate = new Date(Date.now() + L.maxDaysAhead * 24 * 60 * 60 * 1000);

  // ── Artículos ──
  const updateItem = (key, patch) =>
    setItems((prev) => prev.map((i) => (i.key === key ? { ...i, ...(typeof patch === 'function' ? patch(i) : patch) } : i)));

  const addItem = () => setItems((prev) => (prev.length >= L.maxItems ? prev : [...prev, newItem()]));

  const removeItem = (key) => setItems((prev) => (prev.length > 1 ? prev.filter((i) => i.key !== key) : prev));

  const removePhoto = (itemKey, photoKey) =>
    updateItem(itemKey, (i) => ({ photos: i.photos.filter((p) => p.key !== photoKey) }));

  const uploadPhoto = async (itemKey, asset) => {
    const photoKey = newKey();
    const approxBytes = asset.base64 ? Math.floor(asset.base64.length * 0.75) : 0;
    if (!asset.base64) return;
    if (approxBytes > MAX_PHOTO_BYTES) {
      Alert.alert(t('exitPass.photos.tooBigTitle', 'Foto muy grande'), t('exitPass.photos.tooBig', 'Prueba con otra foto o tómala de nuevo.'));
      return;
    }
    updateItem(itemKey, (i) => ({ photos: [...i.photos, { key: photoKey, uri: asset.uri, uploading: true }] }));
    const result = await uploadExitPassPhoto(selectedLocationId, `data:image/jpeg;base64,${asset.base64}`);
    updateItem(itemKey, (i) => ({
      photos: i.photos.map((p) =>
        p.key === photoKey
          ? { ...p, uploading: false, path: result.success ? result.path : null, error: result.success ? null : result.error }
          : p
      ),
    }));
    if (!result.success) {
      Alert.alert(t('exitPass.photos.uploadFailed', 'No se pudo subir la foto'), result.error || '');
    }
  };

  const pickPhoto = async (itemKey, source) => {
    try {
      const perm = source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (perm.status !== 'granted') {
        Alert.alert(
          t('exitPass.photos.permissionTitle', 'Permiso requerido'),
          source === 'camera'
            ? t('exitPass.photos.cameraPermission', 'Necesitamos acceso a la cámara.')
            : t('exitPass.photos.galleryPermission', 'Necesitamos acceso a tus fotos.')
        );
        return;
      }
      const options = { mediaTypes: ['images'], quality: 0.5, base64: true, allowsEditing: false };
      const result = source === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
      if (!result.canceled && result.assets?.[0]) await uploadPhoto(itemKey, result.assets[0]);
    } catch (error) {
      console.error('Exit pass photo error:', error);
    }
  };

  const askPhoto = (itemKey) => {
    Alert.alert(t('exitPass.photos.add', 'Agregar foto'), null, [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('exitPass.photos.gallery', 'Galería'), onPress: () => pickPhoto(itemKey, 'gallery') },
      { text: t('exitPass.photos.camera', 'Cámara'), onPress: () => pickPhoto(itemKey, 'camera') },
    ]);
  };

  // ── Crear ──
  const handleCreate = async () => {
    if (submittingRef.current) return;
    if (!selectedLocationId) {
      Alert.alert('Error', t('visits.events.errors.noLocation', 'No se pudo determinar tu comunidad'));
      return;
    }
    const { errors: found, payload } = buildExitPassPayload(
      { locationId: selectedLocationId, carrierName, carrierId, plate, from, until, items },
      t
    );
    setErrors(found);
    if (!payload) return;
    submittingRef.current = true;
    setLoading(true);
    try {
      const result = await createExitPass(payload);
      if (result.success && result.data?.id) {
        router.replace({ pathname: '/exit-pass/[id]', params: { id: result.data.id, created: '1' } });
        return;
      }
      Alert.alert(
        t('exitPass.errors.createTitle', 'No se pudo crear el pase'),
        result.error || t('exitPass.errors.createFailed', 'Intenta de nuevo.')
      );
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  // ── Render ──
  const header = (
    <View style={styles.header}>
      <TouchableOpacity style={styles.headerBack} onPress={() => router.back()} accessibilityLabel={t('common.back', 'Atrás')}>
        <Ionicons name="arrow-back" size={22} color={COLORS.textPrimary} />
      </TouchableOpacity>
      <Text style={styles.headerTitle} maxFontSizeMultiplier={1.2}>
        {t('exitPass.create.title', 'Pase de salida')}
      </Text>
      <View style={{ width: scale(40) }} />
    </View>
  );

  if (selectedRestricted) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        {header}
        <View style={{ padding: scale(20) }}>
          <UnpaidLocationNotice name={locationName} message="visitorsPaused" />
        </View>
      </SafeAreaView>
    );
  }

  const pickerValue = picker === 'date' ? day : picker === 'start' ? startTime : endTime;
  const onPickerChange = (value) => {
    if (!value) return;
    if (picker === 'date') setDay(value);
    else if (picker === 'start') setStartTime(value);
    else setEndTime(value);
  };

  const fieldError = (key) =>
    errors[key] ? (
      <Text style={styles.errorText} maxFontSizeMultiplier={1.2}>{errors[key]}</Text>
    ) : null;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {header}
        <ScrollView style={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <Text style={styles.intro} maxFontSizeMultiplier={1.2}>
            {t('exitPass.create.intro', 'El guardia revisa los artículos y el código antes de dejar salir. El pase sirve una sola vez.')}
          </Text>

          {/* Artículos */}
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle} maxFontSizeMultiplier={1.2}>
              {t('exitPass.create.items', 'Artículos')}
            </Text>
            <Text style={styles.sectionCount} maxFontSizeMultiplier={1.2}>
              {items.length}/{L.maxItems}
            </Text>
          </View>
          {fieldError('items')}

          {items.map((item, index) => (
            <View key={item.key} style={styles.itemCard}>
              <View style={styles.itemRow}>
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  placeholder={t('exitPass.create.itemPlaceholder', 'Ej: Lavadora')}
                  placeholderTextColor={COLORS.textMuted}
                  value={item.description}
                  maxLength={L.maxDescription}
                  onChangeText={(v) => updateItem(item.key, { description: v })}
                  maxFontSizeMultiplier={1.2}
                  accessibilityLabel={t('exitPass.create.itemDescription', 'Artículo')}
                />
                <TextInput
                  style={[styles.input, styles.qtyInput]}
                  value={item.quantity}
                  keyboardType="number-pad"
                  maxLength={3}
                  onChangeText={(v) => updateItem(item.key, { quantity: v.replace(/[^0-9]/g, '') })}
                  maxFontSizeMultiplier={1.2}
                  accessibilityLabel={t('exitPass.create.quantity', 'Cantidad')}
                />
                <TouchableOpacity
                  style={styles.removeBtn}
                  onPress={() => removeItem(item.key)}
                  disabled={items.length === 1}
                  accessibilityLabel={t('exitPass.create.removeItem', 'Quitar artículo')}
                >
                  <Ionicons name="close-circle" size={22} color={items.length === 1 ? COLORS.textMuted : COLORS.red} />
                </TouchableOpacity>
              </View>

              <View style={styles.photosRow}>
                {item.photos.map((photo) => (
                  <View key={photo.key} style={styles.thumbWrap}>
                    <Image source={{ uri: photo.uri }} style={styles.thumb} />
                    {photo.uploading && (
                      <View style={styles.thumbOverlay}>
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      </View>
                    )}
                    {!!photo.error && (
                      <View style={styles.thumbOverlay}>
                        <Ionicons name="alert-circle" size={22} color={COLORS.red} />
                      </View>
                    )}
                    {!photo.uploading && (
                      <TouchableOpacity
                        style={styles.thumbRemove}
                        onPress={() => removePhoto(item.key, photo.key)}
                        accessibilityLabel={t('exitPass.photos.remove', 'Quitar foto')}
                      >
                        <Ionicons name="close" size={14} color="#FFFFFF" />
                      </TouchableOpacity>
                    )}
                  </View>
                ))}
                {item.photos.length < L.maxPhotosPerItem && (
                  <TouchableOpacity style={styles.addPhoto} onPress={() => askPhoto(item.key)} activeOpacity={0.7}>
                    <Ionicons name="camera-outline" size={20} color={COLORS.teal} />
                    <Text style={styles.addPhotoText} maxFontSizeMultiplier={1.2}>
                      {t('exitPass.photos.short', 'Foto')}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
              {errors.itemErrors?.[index] ? (
                <Text style={styles.errorText} maxFontSizeMultiplier={1.2}>{errors.itemErrors[index]}</Text>
              ) : null}
            </View>
          ))}

          {items.length < L.maxItems && (
            <TouchableOpacity style={styles.addBtn} onPress={addItem} activeOpacity={0.7}>
              <Ionicons name="add-circle-outline" size={20} color={COLORS.teal} style={{ marginRight: scale(8) }} />
              <Text style={styles.addBtnText} maxFontSizeMultiplier={1.2}>
                {t('exitPass.create.addItem', 'Agregar artículo')}
              </Text>
            </TouchableOpacity>
          )}

          {/* Quién los lleva */}
          <Text style={[styles.sectionTitle, styles.sectionSpacing]} maxFontSizeMultiplier={1.2}>
            {t('exitPass.create.carrier', 'Quién los lleva')}
          </Text>
          <Text style={styles.inputLabel} maxFontSizeMultiplier={1.2}>
            {t('exitPass.create.carrierName', 'Nombre')} *
          </Text>
          <TextInput
            style={styles.input}
            placeholder={t('exitPass.create.carrierPlaceholder', 'Ej: Mudanzas López')}
            placeholderTextColor={COLORS.textMuted}
            value={carrierName}
            maxLength={L.maxName}
            onChangeText={setCarrierName}
            maxFontSizeMultiplier={1.2}
          />
          {fieldError('carrierName')}
          <View style={styles.twoCols}>
            <View style={{ flex: 1, marginRight: scale(8) }}>
              <Text style={styles.inputLabel} maxFontSizeMultiplier={1.2}>
                {t('exitPass.create.carrierId', 'Identidad (opcional)')}
              </Text>
              <TextInput
                style={styles.input}
                value={carrierId}
                maxLength={L.maxIdNumber}
                onChangeText={setCarrierId}
                maxFontSizeMultiplier={1.2}
              />
              {fieldError('carrierId')}
            </View>
            <View style={{ flex: 1, marginLeft: scale(8) }}>
              <Text style={styles.inputLabel} maxFontSizeMultiplier={1.2}>
                {t('exitPass.create.plate', 'Placa (opcional)')}
              </Text>
              <TextInput
                style={styles.input}
                value={plate}
                maxLength={L.maxPlate}
                autoCapitalize="characters"
                onChangeText={setPlate}
                maxFontSizeMultiplier={1.2}
              />
              {fieldError('plate')}
            </View>
          </View>

          {/* Cuándo */}
          <Text style={[styles.sectionTitle, styles.sectionSpacing]} maxFontSizeMultiplier={1.2}>
            {t('exitPass.create.when', 'Cuándo sale')}
          </Text>
          <Text style={styles.inputLabel} maxFontSizeMultiplier={1.2}>
            {t('exitPass.create.date', 'Fecha')}
          </Text>
          <TouchableOpacity style={styles.dateInput} onPress={() => setPicker('date')}>
            <Ionicons name="calendar-outline" size={18} color={COLORS.teal} style={{ marginRight: scale(8) }} />
            <Text style={[styles.dateInputText, { textTransform: 'capitalize' }]} maxFontSizeMultiplier={1.2}>
              {formatDateDisplay(day, locale)}
            </Text>
          </TouchableOpacity>
          <View style={styles.twoCols}>
            <View style={{ flex: 1, marginRight: scale(8) }}>
              <Text style={styles.inputLabel} maxFontSizeMultiplier={1.2}>
                {t('exitPass.create.from', 'Desde')}
              </Text>
              <TouchableOpacity style={styles.dateInput} onPress={() => setPicker('start')}>
                <Ionicons name="time-outline" size={18} color={COLORS.teal} style={{ marginRight: scale(8) }} />
                <Text style={styles.dateInputText} maxFontSizeMultiplier={1.2}>{formatTimeDisplay(startTime, locale)}</Text>
              </TouchableOpacity>
            </View>
            <View style={{ flex: 1, marginLeft: scale(8) }}>
              <Text style={styles.inputLabel} maxFontSizeMultiplier={1.2}>
                {t('exitPass.create.until', 'Hasta')}
              </Text>
              <TouchableOpacity style={styles.dateInput} onPress={() => setPicker('end')}>
                <Ionicons name="time-outline" size={18} color={COLORS.teal} style={{ marginRight: scale(8) }} />
                <Text style={styles.dateInputText} maxFontSizeMultiplier={1.2}>{formatTimeDisplay(endTime, locale)}</Text>
              </TouchableOpacity>
            </View>
          </View>
          {endsNextDay && (
            <View style={styles.hintRow}>
              <Ionicons name="moon-outline" size={14} color={COLORS.textSecondary} style={{ marginRight: scale(6) }} />
              <Text style={styles.hintText} maxFontSizeMultiplier={1.2}>
                {t('exitPass.create.endsNextDay', 'Termina al día siguiente')}
              </Text>
            </View>
          )}
          {fieldError('window')}

          <TouchableOpacity
            style={[styles.primaryButton, loading && { opacity: 0.6 }]}
            onPress={handleCreate}
            disabled={loading}
            activeOpacity={0.8}
          >
            {loading ? (
              <ActivityIndicator size="small" color={COLORS.textDark} />
            ) : (
              <>
                <Ionicons name="qr-code-outline" size={20} color={COLORS.textDark} style={{ marginRight: scale(8) }} />
                <Text style={styles.primaryButtonText} maxFontSizeMultiplier={1.2}>
                  {t('exitPass.create.submit', 'Crear pase')}
                </Text>
              </>
            )}
          </TouchableOpacity>

          <View style={{ height: scale(60) }} />
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Pickers: modal con spinner en iOS, diálogo del sistema en Android (como create-event.js) */}
      {Platform.OS === 'ios' ? (
        <Modal visible={!!picker} transparent animationType="slide">
          <View style={styles.pickerModalOverlay}>
            <View style={styles.pickerModalContent}>
              <View style={styles.pickerModalHeader}>
                <TouchableOpacity onPress={() => setPicker(null)}>
                  <Text style={styles.pickerModalCancel} maxFontSizeMultiplier={1.2}>{t('common.cancel')}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setPicker(null)}>
                  <Text style={styles.pickerModalDone} maxFontSizeMultiplier={1.2}>{t('common.done') || 'Listo'}</Text>
                </TouchableOpacity>
              </View>
              {!!picker && (
                <DateTimePicker
                  value={pickerValue}
                  mode={picker === 'date' ? 'date' : 'time'}
                  display="spinner"
                  themeVariant="dark"
                  textColor={neu.text}
                  minimumDate={picker === 'date' ? new Date() : undefined}
                  maximumDate={picker === 'date' ? maxDate : undefined}
                  onChange={(event, value) => onPickerChange(value)}
                />
              )}
            </View>
          </View>
        </Modal>
      ) : (
        !!picker && (
          <DateTimePicker
            value={pickerValue}
            mode={picker === 'date' ? 'date' : 'time'}
            display="default"
            minimumDate={picker === 'date' ? new Date() : undefined}
            maximumDate={picker === 'date' ? maxDate : undefined}
            onChange={(event, value) => {
              setPicker(null);
              if (event?.type !== 'dismissed') onPickerChange(value);
            }}
          />
        )
      )}
    </SafeAreaView>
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
  headerTitle: { fontSize: scale(17), fontWeight: '600', color: COLORS.textPrimary },
  content: { flex: 1, paddingHorizontal: scale(16) },
  intro: { fontSize: scale(13), color: COLORS.textSecondary, marginTop: scale(16), lineHeight: scale(19) },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: scale(20) },
  sectionTitle: { fontSize: scale(18), fontWeight: '700', color: COLORS.textPrimary },
  sectionSpacing: { marginTop: scale(28) },
  sectionCount: { fontSize: scale(12), color: COLORS.textMuted },
  itemCard: {
    backgroundColor: COLORS.card,
    borderRadius: scale(14),
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: scale(10),
    marginTop: scale(10),
  },
  itemRow: { flexDirection: 'row', alignItems: 'center' },
  qtyInput: { width: scale(56), marginLeft: scale(8), textAlign: 'center' },
  removeBtn: { marginLeft: scale(6), padding: scale(4) },
  photosRow: { flexDirection: 'row', flexWrap: 'wrap', gap: scale(8), marginTop: scale(10) },
  thumbWrap: { width: scale(56), height: scale(56), borderRadius: scale(10), overflow: 'hidden' },
  thumb: { width: '100%', height: '100%' },
  thumbOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbRemove: {
    position: 'absolute',
    top: scale(3),
    right: scale(3),
    width: scale(20),
    height: scale(20),
    borderRadius: scale(10),
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addPhoto: {
    width: scale(56),
    height: scale(56),
    borderRadius: scale(10),
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.teal + '80',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addPhotoText: { fontSize: scale(10), color: COLORS.teal, marginTop: scale(2) },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: scale(12),
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.teal + '60',
    paddingVertical: scale(12),
    marginTop: scale(10),
  },
  addBtnText: { fontSize: scale(14), fontWeight: '600', color: COLORS.teal },
  inputLabel: { fontSize: scale(13), color: COLORS.textSecondary, marginBottom: scale(6), marginTop: scale(12) },
  input: {
    backgroundColor: COLORS.card,
    borderRadius: scale(12),
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    paddingHorizontal: scale(14),
    paddingVertical: scale(12),
    fontSize: scale(15),
    color: COLORS.textPrimary,
  },
  twoCols: { flexDirection: 'row' },
  dateInput: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: scale(12),
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    paddingHorizontal: scale(14),
    paddingVertical: scale(12),
  },
  dateInputText: { fontSize: scale(14), color: COLORS.textPrimary, flex: 1 },
  hintRow: { flexDirection: 'row', alignItems: 'center', marginTop: scale(10) },
  hintText: { fontSize: scale(12), color: COLORS.textSecondary },
  errorText: { fontSize: scale(12), color: COLORS.red, marginTop: scale(6) },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.teal,
    borderRadius: scale(14),
    paddingVertical: scale(15),
    marginTop: scale(28),
  },
  primaryButtonText: { fontSize: scale(16), fontWeight: '700', color: COLORS.textDark },
  pickerModalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: neu.overlay },
  pickerModalContent: {
    backgroundColor: neu.raised,
    borderTopLeftRadius: scale(20),
    borderTopRightRadius: scale(20),
    paddingBottom: scale(30),
  },
  pickerModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: scale(20),
    paddingVertical: scale(14),
    borderBottomWidth: 1,
    borderBottomColor: neu.border,
  },
  pickerModalCancel: { fontSize: scale(15), color: neu.textLabel, fontWeight: '500' },
  pickerModalDone: { fontSize: scale(15), color: neu.teal, fontWeight: '600' },
});
