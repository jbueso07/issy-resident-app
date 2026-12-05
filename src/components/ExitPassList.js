// src/components/ExitPassList.js
// ISSY - Mis QR > "Salidas": pases de salida de mi casa (GET /api/exit-passes, sin fotos).
// Toca un pase → /exit-pass/[id]. Se recarga al volver a la pantalla y con `refreshKey`.

import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Dimensions } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import PressableScale from './home/PressableScale';
import { getExitPasses } from '../services/api';
import { exitPassStatusColor, exitPassStatusLabel, formatExitWindow, itemsSummary } from '../utils/exitPass';
import { neu } from '../theme/tokens';
import { useHomeFont } from '../theme/homeFont';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const scale = (size) => (SCREEN_WIDTH / 375) * size;

const COLORS = {
  teal: neu.teal,
  amber: neu.amber,
  coral: neu.coral,
  text: neu.text,
  textSecondary: neu.textLabel,
  textMuted: neu.textSoft,
  border: neu.border,
};

export default function ExitPassList({ locationId, refreshKey, t, language }) {
  const router = useRouter();
  const font = useHomeFont();
  const [passes, setPasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (!locationId) {
        setPasses([]);
        setLoading(false);
        return undefined;
      }
      getExitPasses(locationId).then((result) => {
        if (!active) return;
        setPasses(result.data || []);
        setError(result.success ? null : result.error);
        setLoading(false);
      });
      return () => {
        active = false;
      };
    }, [locationId, refreshKey])
  );

  return (
    <View>
      {loading ? (
        <ActivityIndicator color={COLORS.teal} style={{ marginVertical: scale(20) }} />
      ) : error && passes.length === 0 ? (
        <Text style={[styles.empty, font(400)]} maxFontSizeMultiplier={1.2}>{error}</Text>
      ) : passes.length === 0 ? (
        <Text style={[styles.empty, font(400)]} maxFontSizeMultiplier={1.2}>
          {t('exitPass.list.empty', 'Aún no hay pases de salida')}
        </Text>
      ) : (
        passes.map((pass) => {
          const color = exitPassStatusColor(pass.status, COLORS);
          return (
            <PressableScale
              key={pass.id}
              variant="neu"
              style={styles.card}
              onPress={() => router.push({ pathname: '/exit-pass/[id]', params: { id: pass.id } })}
              accessibilityLabel={`${t('exitPass.create.title', 'Pase de salida')}. ${exitPassStatusLabel(pass.status, t)}`}
            >
              <View style={styles.icon}>
                <Ionicons name="cube-outline" size={20} color={COLORS.teal} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, font(600)]} numberOfLines={1} maxFontSizeMultiplier={1.2}>
                  {itemsSummary(pass.items, 2)}
                </Text>
                <Text style={[styles.sub, font(400)]} numberOfLines={1} maxFontSizeMultiplier={1.2}>
                  {pass.carrier_name}
                </Text>
                <Text style={[styles.sub, font(400)]} numberOfLines={1} maxFontSizeMultiplier={1.2}>
                  {formatExitWindow(pass.valid_from, pass.valid_until, language)}
                </Text>
              </View>
              <View style={[styles.badge, { backgroundColor: color + '22' }]}>
                <Text style={[styles.badgeText, { color }, font(600)]} maxFontSizeMultiplier={1.2}>
                  {exitPassStatusLabel(pass.status, t)}
                </Text>
              </View>
            </PressableScale>
          );
        })
      )}

      <PressableScale variant="neu" style={styles.createBtn} onPress={() => router.push('/create-exit-pass')}>
        <Ionicons name="add-circle-outline" size={18} color={COLORS.teal} style={{ marginRight: scale(6) }} />
        <Text style={[styles.createText, font(600)]} maxFontSizeMultiplier={1.2}>
          {t('exitPass.list.create', 'Crear pase de salida')}
        </Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { fontSize: scale(14), color: COLORS.textSecondary, textAlign: 'center', marginVertical: scale(20) },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scale(12),
    padding: scale(14),
    borderRadius: scale(16),
    backgroundColor: neu.raised,
    marginBottom: scale(10),
  },
  icon: {
    width: scale(40),
    height: scale(40),
    borderRadius: scale(12),
    backgroundColor: neu.sunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: scale(15), color: COLORS.text },
  sub: { fontSize: scale(12), color: COLORS.textSecondary, marginTop: scale(2) },
  badge: { borderRadius: scale(10), paddingHorizontal: scale(8), paddingVertical: scale(4) },
  badgeText: { fontSize: scale(11) },
  createBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: scale(14),
    borderRadius: scale(14),
    backgroundColor: neu.raised,
    marginTop: scale(6),
  },
  createText: { fontSize: scale(14), color: COLORS.teal },
});
