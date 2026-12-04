// src/components/christmas/PassDecor.js
// ISSY - Decoración navideña de los pases de QR (VisitPassCard y ReceivedQRPass).
// Reglas:
//   - Todo con pointerEvents="none" y oculto al lector de pantalla.
//   - Nunca encima del QR ni dentro de su margen blanco: la nieve se apoya en el borde de afuera del
//     pozo/caja del QR y sus carámbanos terminan antes del blanco (ver SNOW_REACH).
//   - Sin sombras (las tarjetas se capturan con captureRef) y pocos nodos SVG.
// Cada pieza va como primer hijo de su contenedor para quedar detrás del texto.

import { memo } from 'react';
import { View, StyleSheet } from 'react-native';
import Svg, { Path, G } from 'react-native-svg';
import { Flakes, Dots, Ornament, XMAS } from './shapes';

const hidden = {
  pointerEvents: 'none',
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants',
};

// ── Tira de nieve con carámbanos ──────────────────────────────────────────────────────────────
// Se coloca con top: -SNOW_ABOVE sobre el borde de arriba de su contenedor. Llega SNOW_REACH px por
// debajo de ese borde: el contenedor debe tener al menos ese espacio libre arriba antes del QR.
export const SNOW_ABOVE = 12;
export const SNOW_REACH = 9;
const SNOW_HEIGHT = SNOW_ABOVE + SNOW_REACH;
// Sobresale un poco a los lados del contenedor, como nieve acumulada en una repisa
const OVERHANG = 4;

const snowPath = (w) => {
  // Montículo de nieve: borde de arriba con bultos, base 2 px dentro del contenedor, extremos redondos
  const top = 2;
  const base = SNOW_ABOVE + 2;
  let d = `M5 ${base}Q0 ${base} 1 ${top + 6}Q2 ${top + 1} 8 ${top + 2}`;
  const steps = Math.max(8, Math.round(w / 20));
  for (let i = 1; i <= steps; i += 1) {
    const x = 8 + ((w - 16) * i) / steps;
    const cx = x - (w - 16) / steps / 2;
    const cy = top - 1 + ((i * 7) % 3);
    d += `Q${cx.toFixed(1)} ${cy} ${x.toFixed(1)} ${top + 2.5}`;
  }
  d += `Q${w - 2} ${top + 1} ${w - 1} ${top + 6}Q${w} ${base} ${w - 5} ${base}Z`;
  return d;
};

const iciclesPath = (w) => {
  // Carámbanos cortos repartidos; el más largo termina en SNOW_HEIGHT - 1
  const count = Math.max(5, Math.round(w / 55));
  const y0 = SNOW_ABOVE + 1;
  let d = '';
  for (let i = 0; i < count; i += 1) {
    const x = (w * (i + 0.55)) / (count + 0.1);
    const len = 3 + ((i * 3) % 4);
    d += `M${(x - 2.6).toFixed(1)} ${y0}L${(x + 2.6).toFixed(1)} ${y0}L${(x + 0.7).toFixed(1)} ${y0 + len}Q${x.toFixed(1)} ${y0 + len + 1.5} ${(x - 0.7).toFixed(1)} ${y0 + len}Z`;
  }
  return d;
};

export const SnowStrip = memo(function SnowStrip({ width, style }) {
  const w = width + OVERHANG * 2;
  return (
    <View {...hidden} style={[styles.snow, { width: w, height: SNOW_HEIGHT, top: -SNOW_ABOVE, left: -OVERHANG }, style]}>
      <Svg width={w} height={SNOW_HEIGHT}>
        <Path d={iciclesPath(w)} fill="#EAF2F3" stroke="#B9C7C7" strokeWidth={0.7} />
        <Path d={snowPath(w)} fill="#F8FBFB" stroke="#C3D0CF" strokeWidth={0.9} />
        <Path
          d={`M6 ${SNOW_ABOVE + 0.5}H${w - 6}`}
          stroke="#D6E0DF"
          strokeWidth={2}
          strokeLinecap="round"
        />
        <Dots
          items={[[w * 0.16, 6, 0.9], [w * 0.43, 5, 0.8], [w * 0.71, 6, 0.9], [w * 0.88, 5, 0.8]]}
          color="#B4CACA"
        />
      </Svg>
    </View>
  );
});

// ── Esferas colgantes ────────────────────────────────────────────────────────────────────────
// items: [{ x, length, r, color }], x en px desde la izquierda del contenedor
export const Ornaments = memo(function Ornaments({ width, height, items, style }) {
  return (
    <View {...hidden} style={[styles.abs, { top: 0, left: 0, width, height }, style]}>
      <Svg width={width} height={height}>
        <G>
          {items.map((o, i) => (
            <Ornament key={i} x={o.x} length={o.length} r={o.r} color={o.color} />
          ))}
        </G>
      </Svg>
    </View>
  );
});

// ── Copos y puntos sueltos ───────────────────────────────────────────────────────────────────
export const Sparkles = memo(function Sparkles({ width, height, flakes, dots, color, style }) {
  return (
    <View {...hidden} style={[styles.abs, { width, height }, style]}>
      <Svg width={width} height={height}>
        <Flakes items={flakes} color={color} strokeWidth={1.1} opacity={0.8} />
        {dots && <Dots items={dots} color={color} opacity={0.7} />}
      </Svg>
    </View>
  );
});

export const PASS_ORNAMENT_COLORS = XMAS;

const styles = StyleSheet.create({
  abs: { position: 'absolute' },
  snow: { position: 'absolute', zIndex: 1 },
});
