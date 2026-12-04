// src/components/christmas/HomeCardDecor.js
// ISSY - Casa con luces, árbol con estrella y nieve para la tarjeta de residencial del Home (temporada
// navideña). Va detrás de todo lo de la tarjeta, sin toques y oculta al lector de pantalla.
// Ocupa una caja entre el botón QR y el chip "X de Y"; el dibujo se ajusta a esa caja sin deformarse
// ("meet"), así que en pantallas angostas o con letra grande se achica, nunca empuja el texto.

import { memo } from 'react';
import { View, StyleSheet } from 'react-native';
import Svg, { Defs, RadialGradient, Stop, Ellipse, G, Path, Rect, Circle, Line } from 'react-native-svg';
import { Flakes, Dots, XMAS } from './shapes';

const STROKE = '#4FD3B8';
const LIGHT_COLORS = [XMAS.red, XMAS.amber, XMAS.lime, XMAS.teal];

// Puntos sobre las dos aguas del techo: (14,74) → (72,30) → (130,74)
const ROOF_LIGHTS = [];
for (let i = 0; i <= 10; i += 1) {
  const t = i / 10;
  const left = i <= 5;
  const k = left ? t * 2 : (t - 0.5) * 2;
  const x = left ? 14 + (72 - 14) * k : 72 + (130 - 72) * k;
  const y = left ? 74 - 44 * k : 30 + 44 * k;
  if (i !== 5) ROOF_LIGHTS.push([x, y + 3.2, LIGHT_COLORS[i % 4]]);
}

const TREE_BALLS = [
  [184, 70, XMAS.red], [197, 88, XMAS.lime], [172, 96, XMAS.amber],
  [204, 108, XMAS.amber], [164, 114, XMAS.red], [190, 118, XMAS.teal],
];

const FLAKES = [[96, 10, 4], [150, 16, 3.5], [226, 40, 3.5], [6, 104, 3.5], [234, 112, 3.5], [44, 18, 3]];
const DOTS = [[118, 14, 1.4], [208, 18, 1.2], [232, 70, 1.6], [236, 134, 1.6], [24, 40, 1.2]];

function HomeCardDecor({ style }) {
  return (
    <View
      style={[styles.box, style]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width="100%" height="100%" viewBox="0 0 240 140" preserveAspectRatio="xMaxYMax meet">
        <Defs>
          <RadialGradient id="glow" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor="#4FD3B8" stopOpacity="0.16" />
            <Stop offset="1" stopColor="#4FD3B8" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Ellipse cx="112" cy="92" rx="118" ry="56" fill="url(#glow)" />

        {/* Casa */}
        <G stroke={STROKE} strokeWidth={2} fill="none" strokeLinejoin="round">
          <Path d="M10 76L72 28L134 76" />
          <Rect x="22" y="74" width="100" height="58" />
          <Rect x="58" y="94" width="24" height="38" />
        </G>
        <Circle cx="70" cy="106" r="5" stroke={XMAS.lime} strokeWidth={1.8} fill="none" />
        <G>
          <Rect x="31" y="86" width="20" height="18" fill={XMAS.window} />
          <Rect x="91" y="86" width="20" height="18" fill={XMAS.window} />
          <Path d="M41 86v18M31 95h20M101 86v18M91 95h20" stroke={STROKE} strokeWidth={1.6} />
        </G>
        {/* Cable y luces del techo */}
        <Path d="M14 77Q43 62 72 33Q101 62 130 77" stroke="#3E5A57" strokeWidth={1} fill="none" />
        <G>
          {ROOF_LIGHTS.map(([x, y, c], i) => (
            <Circle key={i} cx={x} cy={y} r={3.4} fill={c} />
          ))}
        </G>

        {/* Árbol */}
        <G stroke={STROKE} strokeWidth={2} fill="#1F3B38" strokeLinejoin="round">
          <Path d="M184 40L162 80H206Z" />
          <Path d="M184 62L156 104H212Z" />
          <Path d="M184 84L150 124H218Z" />
        </G>
        <Rect x="178" y="124" width="12" height="9" stroke={XMAS.amber} strokeWidth={1.6} fill="none" />
        <Path
          d="M184 26l2.9 6 6.6.8-4.9 4.5 1.3 6.5-5.9-3.3-5.9 3.3 1.3-6.5-4.9-4.5 6.6-.8z"
          fill={XMAS.amber}
        />
        <G>
          {TREE_BALLS.map(([x, y, c], i) => (
            <Circle key={i} cx={x} cy={y} r={3.8} fill={c} />
          ))}
        </G>

        {/* Suelo, copos y puntos */}
        <Line x1="2" y1="134" x2="228" y2="134" stroke={STROKE} strokeWidth={1.6} strokeLinecap="round" />
        <Flakes items={FLAKES} color="#C9D1D0" strokeWidth={1.1} opacity={0.75} />
        <Dots items={DOTS} color="#C9D1D0" opacity={0.6} />
      </Svg>
    </View>
  );
}

export default memo(HomeCardDecor);

const styles = StyleSheet.create({
  box: {
    position: 'absolute',
  },
});
