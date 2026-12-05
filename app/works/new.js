// app/works/new.js
// ISSY - Registrar obra (o editarla con ?id=). Mismo molde que create-exit-pass.js.
// Backend: POST /api/works { location_id, title, contractor_name?, contractor_phone?, start_date, end_date,
//                            work_days, time_start, time_end }  → nace 'pending' si la residencial pide aprobación
//          PATCH /api/works/:id (mismos campos) → si la obra estaba activa y cambian fechas/días/horario,
//                            vuelve a 'pending' (si la residencial pide aprobación): se avisa antes de guardar.
// Fechas en hora de Honduras; v1 no cruza medianoche. Mensajes del backend tal cual.

import React, { useCallback, useRef, useState } from 'react';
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
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useUserLocation } from '../../src/context/UserLocationContext';
import { useTranslation } from '../../src/hooks/useTranslation';
import { useHomeFont } from '../../src/theme/homeFont';
import { createWork, updateWork, getWork } from '../../src/services/api';
import {
  WORK_LIMITS as L,
  DAY_ORDER,
  EDITABLE_STATUSES,
  hondurasToday,
  addDays,
  dateToYmd,
  ymdToDate,
  timeToHHMM,
  hhmmToDate,
  formatWorkDate,
  formatTime12,
  validateWorkForm,
  scheduleChanged,
  mapFieldErrors,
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
  textPrimary: neu.text,
  textSecondary: neu.textLabel,
  textMuted: neu.textSoft,
  textDark: neu.onAccent,
  red: neu.coral,
};

const DEFAULT_DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];

export default function WorkFormScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams();
  const editing = !!id;
  const { t, language } = useTranslation();
  const font = useHomeFont();
  const { selectedLocationId } = useUserLocation();

  const today = hondurasToday();
  const [current, setCurrent] = useState(null); // obra que se edita
  const [loadingWork, setLoadingWork] = useState(editing);
  const [loadError, setLoadError] = useState(null);

  const [title, setTitle] = useState('');
  const [contractorName, setContractorName] = useState('');
  const [contractorPhone, setContractorPhone] = useState('');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(addDays(today, 7));
  const [workDays, setWorkDays] = useState(DEFAULT_DAYS);
  const [timeStart, setTimeStart] = useState('07:00');
  const [timeEnd, setTimeEnd] = useState('17:00');
  const [picker, setPicker] = useState(null); // 'startDate' | 'endDate' | 'timeStart' | 'timeEnd'
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);
  const filledRef = useRef(false);

  // Editar: carga la obra una vez (no se pisa lo que el usuario ya cambió al volver a la pantalla)
  useFocusEffect(
    useCallback(() => {
      if (!editing || filledRef.current) return undefined;
      let active = true;
      (async () => {
        const result = await getWork(id);
        if (!active) return;
        if (result.success && result.data) {
          const w = result.data;
          filledRef.current = true;
          setCurrent(w);
          setTitle(w.title || '');
          setContractorName(w.contractor_name || '');
          setContractorPhone(w.contractor_phone || '');
          setStartDate(w.start_date);
          setEndDate(w.end_date);
          setWorkDays(Array.isArray(w.work_days) ? w.work_days : []);
          setTimeStart(w.time_start || '07:00');
          setTimeEnd(w.time_end || '17:00');
          setLoadError(null);
        } else {
          setLoadError(result.error || t('works.detail.loadFailed', 'No se pudo cargar la obra'));
        }
        setLoadingWork(false);
      })();
      return () => {
        active = false;
      };
    }, [editing, id, t])
  );

  const toggleDay = (day) =>
    setWorkDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : DAY_ORDER.filter((d) => d === day || prev.includes(d))));

  const save = async (payload) => {
    submittingRef.current = true;
    setSaving(true);
    try {
      const result = editing
        ? await updateWork(id, payload)
        : await createWork({ location_id: selectedLocationId, ...payload });
      if (result.success && result.data?.id) {
        if (editing) {
          if (result.message) Alert.alert(t('works.form.savedTitle', 'Obra guardada'), result.message);
          router.back();
        } else {
          router.replace({ pathname: '/works/[id]', params: { id: result.data.id, notice: result.message || '' } });
        }
        return;
      }
      const fieldErrors = mapFieldErrors(result.fieldErrors);
      if (Object.keys(fieldErrors).length) setErrors(fieldErrors);
      Alert.alert(
        editing ? t('works.errors.saveTitle', 'No se pudo guardar la obra') : t('works.errors.createTitle', 'No se pudo registrar la obra'),
        result.error || t('works.errors.tryAgain', 'Intenta de nuevo.')
      );
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  const handleSave = () => {
    if (submittingRef.current) return;
    if (!editing && !selectedLocationId) {
      Alert.alert('Error', t('visits.events.errors.noLocation', 'No se pudo determinar tu comunidad'));
      return;
    }
    const { errors: found, payload } = validateWorkForm(
      { title, contractorName, contractorPhone, startDate, endDate, workDays, timeStart, timeEnd },
      t,
      { current }
    );
    setErrors(found);
    if (!payload) return;
    // Obra activa que cambia fechas, días u horario: puede volver a esperar aprobación
    if (editing && current?.status === 'active' && scheduleChanged(current, payload)) {
      Alert.alert(
        t('works.form.reapprovalTitle', '¿Guardar los cambios?'),
        t('works.form.reapprovalMessage', 'Si la residencial pide aprobación, la obra volverá a esperar la aprobación de la administración antes de que los trabajadores puedan entrar.'),
        [
          { text: t('common.cancel', 'Cancelar'), style: 'cancel' },
          { text: t('works.form.saveAnyway', 'Sí, guardar'), onPress: () => save(payload) },
        ]
      );
      return;
    }
    save(payload);
  };

  // ── Render ──
  const header = (
    <View style={styles.header}>
      <TouchableOpacity style={styles.headerBack} onPress={() => router.back()} accessibilityLabel={t('common.back', 'Atrás')}>
        <Ionicons name="arrow-back" size={26} color={COLORS.textPrimary} />
      </TouchableOpacity>
      <Text style={[styles.headerTitle, font(600)]} maxFontSizeMultiplier={1.3}>
        {editing ? t('works.form.editTitle', 'Editar obra') : t('works.form.title', 'Registrar obra')}
      </Text>
      <View style={{ width: scale(44) }} />
    </View>
  );

  if (editing && (loadingWork || !current)) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        {header}
        <View style={styles.center}>
          {loadingWork ? (
            <ActivityIndicator color={COLORS.teal} size="large" />
          ) : (
            <Text style={[styles.centerText, font(400)]} maxFontSizeMultiplier={1.3}>{loadError}</Text>
          )}
        </View>
      </SafeAreaView>
    );
  }

  if (editing && !EDITABLE_STATUSES.includes(current.status)) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        {header}
        <View style={styles.center}>
          <Text style={[styles.centerText, font(400)]} maxFontSizeMultiplier={1.3}>
            {t('works.form.notEditable', 'Esta obra ya no se puede editar')}
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  const fieldError = (key) =>
    errors[key] ? (
      <Text style={[styles.errorText, font(500)]} maxFontSizeMultiplier={1.3}>{errors[key]}</Text>
    ) : null;

  const pickerMode = picker === 'startDate' || picker === 'endDate' ? 'date' : 'time';
  const pickerValue =
    picker === 'startDate' ? ymdToDate(startDate)
      : picker === 'endDate' ? ymdToDate(endDate)
        : picker === 'timeStart' ? hhmmToDate(timeStart)
          : hhmmToDate(timeEnd);
  const keepsPastStart = editing && current?.start_date && current.start_date < today;
  const minDate = picker === 'startDate'
    ? (keepsPastStart ? undefined : ymdToDate(today))
    : picker === 'endDate' ? ymdToDate(startDate > today ? startDate : today) : undefined;
  const maxDate = picker === 'startDate'
    ? ymdToDate(addDays(today, L.maxDaysAhead))
    : picker === 'endDate' ? ymdToDate(addDays(startDate, L.maxDurationDays)) : undefined;

  const onPickerChange = (value) => {
    if (!value) return;
    if (picker === 'startDate') {
      const ymd = dateToYmd(value);
      setStartDate(ymd);
      if (endDate < ymd) setEndDate(ymd);
    } else if (picker === 'endDate') setEndDate(dateToYmd(value));
    else if (picker === 'timeStart') setTimeStart(timeToHHMM(value));
    else setTimeEnd(timeToHHMM(value));
  };

  const PickerField = ({ icon, label, value, which, style }) => (
    <View style={style}>
      <Text style={[styles.inputLabel, font(500)]} maxFontSizeMultiplier={1.3}>{label}</Text>
      <TouchableOpacity style={styles.dateInput} onPress={() => setPicker(which)} accessibilityRole="button" accessibilityLabel={`${label}: ${value}`}>
        <Ionicons name={icon} size={22} color={COLORS.teal} style={{ marginRight: scale(8) }} />
        <Text style={[styles.dateInputText, font(500)]} maxFontSizeMultiplier={1.3}>{value}</Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {header}
        <ScrollView style={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {!editing && (
            <Text style={[styles.intro, font(400)]} maxFontSizeMultiplier={1.3}>
              {t('works.form.intro', 'La administración revisa la obra. Después agrega a cada trabajador con su foto, empezando por el encargado.')}
            </Text>
          )}

          {/* Qué obra */}
          <Text style={[styles.inputLabel, font(500)]} maxFontSizeMultiplier={1.3}>
            {t('works.form.workTitle', 'Qué obra es')} *
          </Text>
          <TextInput
            style={[styles.input, font(400)]}
            placeholder={t('works.form.workTitlePlaceholder', 'Ej: Ampliación de cocina')}
            placeholderTextColor={COLORS.textMuted}
            value={title}
            maxLength={L.maxTitle}
            onChangeText={setTitle}
            maxFontSizeMultiplier={1.3}
          />
          {fieldError('title')}

          <Text style={[styles.inputLabel, font(500)]} maxFontSizeMultiplier={1.3}>
            {t('works.form.contractor', 'Contratista (opcional)')}
          </Text>
          <TextInput
            style={[styles.input, font(400)]}
            placeholder={t('works.form.contractorPlaceholder', 'Nombre o empresa')}
            placeholderTextColor={COLORS.textMuted}
            value={contractorName}
            maxLength={L.maxContractor}
            onChangeText={setContractorName}
            maxFontSizeMultiplier={1.3}
          />
          {fieldError('contractorName')}

          <Text style={[styles.inputLabel, font(500)]} maxFontSizeMultiplier={1.3}>
            {t('works.form.contractorPhone', 'Teléfono del contratista (opcional)')}
          </Text>
          <TextInput
            style={[styles.input, font(400)]}
            value={contractorPhone}
            maxLength={L.maxPhone}
            keyboardType="phone-pad"
            onChangeText={setContractorPhone}
            maxFontSizeMultiplier={1.3}
          />
          {fieldError('contractorPhone')}

          {/* Fechas */}
          <Text style={[styles.sectionTitle, font(700)]} maxFontSizeMultiplier={1.3}>
            {t('works.form.when', 'Fechas')}
          </Text>
          <PickerField icon="calendar-outline" label={t('works.form.startDate', 'Empieza')} value={formatWorkDate(startDate, language)} which="startDate" />
          {fieldError('startDate')}
          <PickerField icon="calendar-outline" label={t('works.form.endDate', 'Termina')} value={formatWorkDate(endDate, language)} which="endDate" />
          {fieldError('endDate')}

          {/* Días */}
          <Text style={[styles.sectionTitle, font(700)]} maxFontSizeMultiplier={1.3}>
            {t('works.form.days', 'Días de trabajo')}
          </Text>
          <View style={styles.daysRow}>
            {DAY_ORDER.map((day) => {
              const on = workDays.includes(day);
              return (
                <TouchableOpacity
                  key={day}
                  style={[styles.dayPill, on && styles.dayPillOn]}
                  onPress={() => toggleDay(day)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={t(`works.daysLong.${day}`)}
                >
                  <Text style={[styles.dayPillText, on && styles.dayPillTextOn, font(700)]} maxFontSizeMultiplier={1.2}>
                    {t(`works.daysLetter.${day}`)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {fieldError('workDays')}

          {/* Horario */}
          <Text style={[styles.sectionTitle, font(700)]} maxFontSizeMultiplier={1.3}>
            {t('works.form.hours', 'Horario')}
          </Text>
          <View style={styles.twoCols}>
            <PickerField icon="time-outline" label={t('works.form.timeStart', 'Desde')} value={formatTime12(timeStart, language)} which="timeStart" style={{ flex: 1, marginRight: scale(8) }} />
            <PickerField icon="time-outline" label={t('works.form.timeEnd', 'Hasta')} value={formatTime12(timeEnd, language)} which="timeEnd" style={{ flex: 1, marginLeft: scale(8) }} />
          </View>
          <Text style={[styles.hintText, font(400)]} maxFontSizeMultiplier={1.3}>
            {t('works.form.hoursHint', 'Pueden entrar desde 30 minutos antes. La hora de fin debe ser el mismo día.')}
          </Text>
          {fieldError('time')}

          <TouchableOpacity
            style={[styles.primaryButton, saving && { opacity: 0.6 }]}
            onPress={handleSave}
            disabled={saving}
            activeOpacity={0.8}
          >
            {saving ? (
              <ActivityIndicator size="small" color={COLORS.textDark} />
            ) : (
              <Text style={[styles.primaryButtonText, font(700)]} maxFontSizeMultiplier={1.3}>
                {editing ? t('works.form.save', 'Guardar cambios') : t('works.form.submit', 'Registrar obra')}
              </Text>
            )}
          </TouchableOpacity>

          <View style={{ height: scale(60) }} />
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Pickers: modal con spinner en iOS, diálogo del sistema en Android (como create-exit-pass.js) */}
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
                  mode={pickerMode}
                  display="spinner"
                  themeVariant="dark"
                  textColor={neu.text}
                  minuteInterval={pickerMode === 'time' ? 5 : undefined}
                  minimumDate={minDate}
                  maximumDate={maxDate}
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
            mode={pickerMode}
            display="default"
            minimumDate={minDate}
            maximumDate={maxDate}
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
  headerBack: { width: scale(44), height: scale(44), alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { fontSize: scale(20), fontWeight: '600', color: COLORS.textPrimary },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: scale(24) },
  centerText: { fontSize: scale(16), color: COLORS.textSecondary, textAlign: 'center' },
  content: { flex: 1, paddingHorizontal: scale(16) },
  intro: { fontSize: scale(15), color: COLORS.textSecondary, marginTop: scale(16), lineHeight: scale(22) },
  sectionTitle: { fontSize: scale(19), fontWeight: '700', color: COLORS.textPrimary, marginTop: scale(28) },
  inputLabel: { fontSize: scale(15), color: COLORS.textSecondary, marginBottom: scale(6), marginTop: scale(14) },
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
  twoCols: { flexDirection: 'row' },
  dateInput: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: scale(14),
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    paddingHorizontal: scale(14),
    minHeight: scale(54),
  },
  dateInputText: { fontSize: scale(17), color: COLORS.textPrimary, flex: 1 },
  daysRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: scale(12) },
  dayPill: {
    width: scale(44),
    height: scale(44),
    borderRadius: scale(22),
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: COLORS.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayPillOn: { backgroundColor: COLORS.teal, borderColor: COLORS.teal },
  dayPillText: { fontSize: scale(17), fontWeight: '700', color: COLORS.textSecondary },
  dayPillTextOn: { color: COLORS.textDark },
  hintText: { fontSize: scale(14), color: COLORS.textSecondary, marginTop: scale(10), lineHeight: scale(20) },
  errorText: { fontSize: scale(15), color: COLORS.red, marginTop: scale(6) },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.teal,
    borderRadius: scale(16),
    minHeight: scale(58),
    marginTop: scale(32),
  },
  primaryButtonText: { fontSize: scale(18), fontWeight: '700', color: COLORS.textDark },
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
  pickerModalCancel: { fontSize: scale(17), color: neu.textLabel, fontWeight: '500' },
  pickerModalDone: { fontSize: scale(17), color: neu.teal, fontWeight: '600' },
});
