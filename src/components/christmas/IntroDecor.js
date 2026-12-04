// src/components/christmas/IntroDecor.js
// ISSY - Capas navideñas de la animación de apertura (app/index.js): esferas que bajan colgando desde
// arriba y un campo de nieve que aparece y baja despacio. Solo Animated + react-native-svg (ya están en
// la build publicada); sin video ni módulos nuevos. Los valores animados los maneja app/index.js.

import { memo } from 'react';
import { View, Animated, StyleSheet, Dimensions } from 'react-native';
import Svg, { G } from 'react-native-svg';
import { Flakes, Dots, Ornament, XMAS } from './shapes';

const { width: SW, height: SH } = Dimensions.get('window');

// Esferas: x (fracción del ancho), largo del hilo (fracción del alto), color
export const INTRO_ORNAMENTS = [
  { x: 0.08, len: 0.07, color: XMAS.teal },
  { x: 0.22, len: 0.13, color: XMAS.red },
  { x: 0.4, len: 0.09, color: XMAS.amber },
  { x: 0.6, len: 0.15, color: XMAS.lime },
  { x: 0.77, len: 0.08, color: XMAS.teal },
  { x: 0.92, len: 0.12, color: XMAS.red },
];
const R = 9;
const ORN_W = 28;

// Nieve fija y repartida (determinista: el mismo dibujo en cada apertura). Pocos nodos.
const rnd = (seed) => {
  const v = Math.sin(seed * 12.9898) * 43758.5453;
  return v - Math.floor(v);
};
const SNOW_COLORS = ['#4FD3B8', '#B7E33A', '#C9D1D0'];
const SNOW = SNOW_COLORS.map((_, c) => {
  const dots = [];
  const flakes = [];
  for (let i = 0; i < 12; i += 1) {
    const s = c * 100 + i;
    const x = rnd(s + 1) * SW;
    const y = rnd(s + 7) * SH;
    if (i % 3 === 0) flakes.push([x, y, 3 + rnd(s + 3) * 2]);
    else dots.push([x, y, 1 + rnd(s + 5) * 1.4]);
  }
  return { dots, flakes };
});

export const IntroSnow = memo(function IntroSnow({ opacity, translateY }) {
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity, transform: [{ translateY }] }]}>
      <Svg width={SW} height={SH}>
        {SNOW.map((layer, i) => (
          <G key={i}>
            <Dots items={layer.dots} color={SNOW_COLORS[i]} opacity={0.7} />
            <Flakes items={layer.flakes} color={SNOW_COLORS[i]} strokeWidth={1} opacity={0.6} />
          </G>
        ))}
      </Svg>
    </Animated.View>
  );
});

// Cada esfera en su propia vista para bajarla con translateY (native driver)
export const IntroOrnaments = memo(function IntroOrnaments({ offsets }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {INTRO_ORNAMENTS.map((o, i) => {
        const length = o.len * SH;
        const height = length + R * 2 + 4;
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              top: 0,
              left: o.x * SW - ORN_W / 2,
              width: ORN_W,
              height,
              transform: [{ translateY: offsets[i] }],
            }}
          >
            <Svg width={ORN_W} height={height}>
              <Ornament x={ORN_W / 2} length={length} r={R} color={o.color} />
            </Svg>
          </Animated.View>
        );
      })}
    </View>
  );
});

// Cuánto arriba empieza cada esfera (fuera de la pantalla)
export const ornamentStart = (i) => -(INTRO_ORNAMENTS[i].len * SH + R * 2 + 8);
