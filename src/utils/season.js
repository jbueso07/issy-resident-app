// src/utils/season.js
// ISSY - Temporada navideña: solo decoración (Home, pases y animación de apertura).
// Del 1 de diciembre al 6 de enero inclusive, con la fecha local del teléfono. El 7 de enero todo
// vuelve solo al diseño normal, sin otro OTA. Nada de lógica depende de esto.

import { useState } from 'react';

// Solo en desarrollo: EXPO_PUBLIC_SEASON_DATE=2026-12-01 en .env simula la fecha para probar.
// En producción __DEV__ es false y se ignora.
const devDate = () => {
  if (!__DEV__) return null;
  const raw = process.env.EXPO_PUBLIC_SEASON_DATE;
  const m = raw && /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12) : null;
};

export function isChristmasSeason(date) {
  const d = date || devDate() || new Date();
  const month = d.getMonth(); // 0 = enero, 11 = diciembre
  const day = d.getDate();
  return month === 11 || (month === 0 && day <= 6);
}

// Se evalúa una vez por montaje del componente (al abrir la pantalla), no en cada render.
export function useChristmasSeason() {
  const [on] = useState(() => isChristmasSeason());
  return on;
}
