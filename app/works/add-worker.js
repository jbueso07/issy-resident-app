// app/works/add-worker.js
// ISSY - Agregar trabajador a una obra (?workId=&locationId=&foreman=1 si falta el encargado).
// Nombre, identidad y teléfono obligatorios; oficio opcional; "Es el encargado"; foto obligatoria
// (cámara o galería, recorte cuadrado). La foto se sube al elegirla y se puede quitar.
// Backend: POST /api/works/photos { location_id, photo } → { path }
//          POST /api/works/:id/workers { full_name, id_number, phone, trade?, is_foreman?, photo_path }
// Mensajes del backend tal cual (WORKER_BLOCKED, WORKER_DUPLICATE, FOREMAN_EXISTS, WORKERS_LIMIT...).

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
  Platform,
  KeyboardAvoidingView,
  Image,
  Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useTranslation } from '../../src/hooks/useTranslation';
import { useHomeFont } from '../../src/theme/homeFont';
import { uploadWorkPhoto, addWorkWorker } from '../../src/services/api';
import { WORK_LIMITS as L, validateWorkerForm, mapFieldErrors } from '../../src/utils/works';
import { neu } from '../../src/theme/tokens';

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
const PHOTO_SIZE = Math.min(SCREEN_WIDTH - 64, 260);

export default function AddWorkerScreen() {
  const router = useRouter();
  const { workId, locationId, foreman } = useLocalSearchParams();
  const { t } = useTranslation();
  const font = useHomeFont();

  const [fullName, setFullName] = useState('');
  const [idNumber, setIdNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [trade, setTrade] = useState('');
  const [isForeman, setIsForeman] = useState(foreman === '1');
  const [photo, setPhoto] = useState(null); // { key, uri, uploading, path, error }
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);
  const photoKeyRef = useRef(0);

  const uploadPhoto = async (asset) => {
    if (!asset?.base64) return;
    if (Math.floor(asset.base64.length * 0.75) > MAX_PHOTO_BYTES) {
      Alert.alert(t('works.photo.tooBigTitle', 'Foto muy grande'), t('works.photo.tooBig', 'Prueba con otra foto o tómala de nuevo.'));
      return;
    }
    photoKeyRef.current += 1;
    const key = photoKeyRef.current;
    setPhoto({ key, uri: asset.uri, uploading: true, path: null, error: null });
    setErrors((prev) => ({ ...prev, photo: undefined }));
    const result = await uploadWorkPhoto(String(locationId), `data:image/jpeg;base64,${asset.base64}`);
    // Si mientras subía la quitaron o eligieron otra, se ignora esta respuesta
    setPhoto((prev) => (prev && prev.key === key
      ? { ...prev, uploading: false, path: result.success ? result.path : null, error: result.success ? null : result.error }
      : prev));
    if (!result.success) {
      Alert.alert(t('works.photo.uploadFailed', 'No se pudo subir la foto'), result.error || '');
    }
  };

  const pickPhoto = async (source) => {
    try {
      const perm = source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (perm.status !== 'granted') {
        Alert.alert(
          t('works.photo.permissionTitle', 'Permiso requerido'),
          source === 'camera'
            ? t('works.photo.cameraPermission', 'Necesitamos acceso a la cámara.')
            : t('works.photo.galleryPermission', 'Necesitamos acceso a tus fotos.')
        );
        return;
      }
      const options = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.4, base64: true };
      const result = source === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
      if (!result.canceled && result.assets?.[0]) await uploadPhoto(result.assets[0]);
    } catch (error) {
      console.error('Work photo error:', error);
    }
  };

  const askPhoto = () => {
    Alert.alert(t('works.photo.add', 'Foto del trabajador'), t('works.photo.hint', 'Que se vea bien la cara.'), [
      { text: t('common.cancel', 'Cancelar'), style: 'cancel' },
      { text: t('works.photo.gallery', 'Galería'), onPress: () => pickPhoto('gallery') },
      { text: t('works.photo.camera', 'Cámara'), onPress: () => pickPhoto('camera') },
    ]);
  };

  const handleSave = async () => {
    if (submittingRef.current) return;
    const { errors: found, payload } = validateWorkerForm({ fullName, idNumber, phone, trade, isForeman, photo }, t);
    setErrors(found);
    if (!payload) return;
    submittingRef.current = true;
    setSaving(true);
    try {
      const result = await addWorkWorker(String(workId), payload);
      if (result.success) {
        if (result.message) Alert.alert(t('works.worker.addedTitle', 'Trabajador agregado'), result.message);
        router.back();
        return;
      }
      const fieldErrors = mapFieldErrors(result.fieldErrors);
      if (Object.keys(fieldErrors).length) setErrors(fieldErrors);
      Alert.alert(t('works.worker.addFailed', 'No se pudo agregar al trabajador'), result.error || t('works.errors.tryAgain', 'Intenta de nuevo.'));
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  const fieldError = (key) =>
    errors[key] ? (
      <Text style={[styles.errorText, font(500)]} maxFontSizeMultiplier={1.3}>{errors[key]}</Text>
    ) : null;

  const field = (key, label, value, onChange, extra = {}) => (
    <>
      <Text style={[styles.inputLabel, font(500)]} maxFontSizeMultiplier={1.3}>{label}</Text>
      <TextInput
        style={[styles.input, font(400)]}
        value={value}
        onChangeText={onChange}
        placeholderTextColor={COLORS.textMuted}
        maxFontSizeMultiplier={1.3}
        {...extra}
      />
      {fieldError(key)}
    </>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.header}>
          <TouchableOpacity style={styles.headerBack} onPress={() => router.back()} accessibilityLabel={t('common.back', 'Atrás')}>
            <Ionicons name="arrow-back" size={26} color={COLORS.textPrimary} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, font(600)]} maxFontSizeMultiplier={1.3}>
            {t('works.worker.title', 'Agregar trabajador')}
          </Text>
          <View style={{ width: scale(44) }} />
        </View>

        <ScrollView style={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {/* Foto */}
          <View style={styles.photoBox}>
            {photo ? (
              <View>
                <TouchableOpacity onPress={askPhoto} disabled={photo.uploading} accessibilityLabel={t('works.photo.change', 'Cambiar foto')}>
                  <Image source={{ uri: photo.uri }} style={styles.photo} />
                  {photo.uploading && (
                    <View style={styles.photoOverlay}>
                      <ActivityIndicator size="large" color="#FFFFFF" />
                      <Text style={[styles.overlayText, font(600)]} maxFontSizeMultiplier={1.3}>
                        {t('works.photo.uploading', 'Subiendo foto…')}
                      </Text>
                    </View>
                  )}
                  {!!photo.error && (
                    <View style={styles.photoOverlay}>
                      <Ionicons name="alert-circle" size={44} color={COLORS.red} />
                      <Text style={[styles.overlayText, font(600)]} maxFontSizeMultiplier={1.3}>
                        {t('works.photo.uploadFailed', 'No se pudo subir la foto')}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
                {!photo.uploading && !!photo.path && (
                  <View style={styles.photoOk}>
                    <Ionicons name="checkmark-circle" size={22} color={COLORS.teal} />
                    <Text style={[styles.photoOkText, font(600)]} maxFontSizeMultiplier={1.3}>{t('works.photo.ready', 'Foto lista')}</Text>
                  </View>
                )}
                <TouchableOpacity
                  style={styles.removePhoto}
                  onPress={() => setPhoto(null)}
                  accessibilityRole="button"
                >
                  <Ionicons name="trash-outline" size={20} color={COLORS.red} style={{ marginRight: scale(6) }} />
                  <Text style={[styles.removePhotoText, font(600)]} maxFontSizeMultiplier={1.3}>{t('works.photo.remove', 'Quitar foto')}</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity style={styles.addPhoto} onPress={askPhoto} activeOpacity={0.7} accessibilityRole="button">
                <Ionicons name="camera-outline" size={48} color={COLORS.teal} />
                <Text style={[styles.addPhotoText, font(600)]} maxFontSizeMultiplier={1.3}>
                  {t('works.photo.add', 'Foto del trabajador')} *
                </Text>
              </TouchableOpacity>
            )}
            {fieldError('photo')}
          </View>

          {field('fullName', `${t('works.worker.fullName', 'Nombre completo')} *`, fullName, setFullName, { maxLength: L.maxWorkerName, autoCapitalize: 'words' })}
          {field('idNumber', `${t('works.worker.idNumber', 'Número de identidad')} *`, idNumber, setIdNumber, { maxLength: L.maxIdNumber, keyboardType: Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'default', autoCapitalize: 'characters' })}
          {field('phone', `${t('works.worker.phone', 'Teléfono')} *`, phone, setPhone, { maxLength: L.maxWorkerPhone, keyboardType: 'phone-pad' })}
          {field('trade', t('works.worker.trade', 'Oficio (opcional)'), trade, setTrade, { maxLength: L.maxTrade, placeholder: t('works.worker.tradePlaceholder', 'Ej: Albañil, electricista') })}

          <View style={styles.switchRow}>
            <View style={{ flex: 1, marginRight: scale(12) }}>
              <Text style={[styles.switchLabel, font(600)]} maxFontSizeMultiplier={1.3}>{t('works.worker.isForeman', 'Es el encargado')}</Text>
              <Text style={[styles.switchHint, font(400)]} maxFontSizeMultiplier={1.3}>
                {t('works.worker.isForemanHint', 'La persona que responde por la obra. Solo uno por obra.')}
              </Text>
            </View>
            <Switch
              value={isForeman}
              onValueChange={setIsForeman}
              trackColor={{ false: COLORS.cardBorder, true: COLORS.teal }}
              thumbColor="#FFFFFF"
              accessibilityLabel={t('works.worker.isForeman', 'Es el encargado')}
            />
          </View>

          <TouchableOpacity
            style={[styles.primaryButton, (saving || photo?.uploading) && { opacity: 0.6 }]}
            onPress={handleSave}
            disabled={saving}
            activeOpacity={0.8}
          >
            {saving ? (
              <ActivityIndicator size="small" color={COLORS.textDark} />
            ) : (
              <Text style={[styles.primaryButtonText, font(700)]} maxFontSizeMultiplier={1.3}>
                {t('works.worker.submit', 'Agregar a la lista')}
              </Text>
            )}
          </TouchableOpacity>

          <View style={{ height: scale(60) }} />
        </ScrollView>
      </KeyboardAvoidingView>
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
  headerBack: { width: scale(44), height: scale(44), alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { fontSize: scale(20), fontWeight: '600', color: COLORS.textPrimary },
  content: { flex: 1, paddingHorizontal: scale(16) },
  photoBox: { alignItems: 'center', marginTop: scale(18) },
  photo: { width: PHOTO_SIZE, height: PHOTO_SIZE, borderRadius: scale(18), backgroundColor: COLORS.cardBorder },
  photoOverlay: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: scale(18),
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlayText: { fontSize: scale(16), color: '#FFFFFF', marginTop: scale(10), textAlign: 'center' },
  photoOk: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: scale(10) },
  photoOkText: { fontSize: scale(16), color: COLORS.teal, marginLeft: scale(6) },
  removePhoto: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: scale(12),
    borderWidth: 1,
    borderColor: COLORS.red + '80',
    minHeight: scale(46),
    marginTop: scale(10),
  },
  removePhotoText: { fontSize: scale(16), color: COLORS.red },
  addPhoto: {
    width: PHOTO_SIZE,
    height: PHOTO_SIZE,
    borderRadius: scale(18),
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: COLORS.teal + '90',
    alignItems: 'center',
    justifyContent: 'center',
    padding: scale(12),
  },
  addPhotoText: { fontSize: scale(17), color: COLORS.teal, marginTop: scale(8), textAlign: 'center' },
  inputLabel: { fontSize: scale(15), color: COLORS.textSecondary, marginBottom: scale(6), marginTop: scale(16) },
  input: {
    backgroundColor: COLORS.card,
    borderRadius: scale(14),
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    paddingHorizontal: scale(14),
    minHeight: scale(54),
    fontSize: scale(17),
    color: COLORS.textPrimary,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: scale(14),
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: scale(14),
    marginTop: scale(20),
  },
  switchLabel: { fontSize: scale(17), color: COLORS.textPrimary },
  switchHint: { fontSize: scale(14), color: COLORS.textSecondary, marginTop: scale(4), lineHeight: scale(20) },
  errorText: { fontSize: scale(15), color: COLORS.red, marginTop: scale(6) },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.teal,
    borderRadius: scale(16),
    minHeight: scale(58),
    marginTop: scale(28),
  },
  primaryButtonText: { fontSize: scale(18), fontWeight: '700', color: COLORS.textDark },
});
