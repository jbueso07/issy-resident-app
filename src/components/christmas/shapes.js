// src/components/christmas/shapes.js
// ISSY - Formas comunes de la decoración navideña (solo dibujo, sin lógica).
// Los copos van en UN solo <Path> y los puntos en pocos <Circle>: pocos nodos SVG para que no pese en
// un Android económico.

import { Path, Circle, G, Line } from 'react-native-svg';

// Copo tipo asterisco de 6 puntas: [x, y, radio]
const flakePath = ([x, y, r]) => {
  const d = [];
  for (let k = 0; k < 3; k += 1) {
    const a = (Math.PI / 3) * k + Math.PI / 2;
    const dx = Math.cos(a) * r;
    const dy = Math.sin(a) * r;
    d.push(`M${(x - dx).toFixed(1)} ${(y - dy).toFixed(1)}L${(x + dx).toFixed(1)} ${(y + dy).toFixed(1)}`);
  }
  return d.join('');
};

export function Flakes({ items, color, strokeWidth = 1, opacity = 1 }) {
  return (
    <Path
      d={items.map(flakePath).join('')}
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      opacity={opacity}
      fill="none"
    />
  );
}

export function Dots({ items, color, opacity = 1 }) {
  return (
    <G opacity={opacity}>
      {items.map(([x, y, r], i) => (
        <Circle key={i} cx={x} cy={y} r={r} fill={color} />
      ))}
    </G>
  );
}

// Esfera colgante: hilo, tapita y bola con brillo
export function Ornament({ x, top = 0, length, r, color }) {
  const cy = top + length + r;
  return (
    <G>
      <Line x1={x} y1={top} x2={x} y2={top + length - 2} stroke="#9AA6A4" strokeWidth={0.8} />
      <Path d={`M${x - r * 0.35} ${top + length - 2.5}h${r * 0.7}v${r * 0.45}h${-r * 0.7}z`} fill="#C9A44A" />
      <Circle cx={x} cy={cy} r={r} fill={color} />
      <Path
        d={`M${x - r * 0.95} ${cy + r * 0.05}Q${x} ${cy + r * 0.55} ${x + r * 0.95} ${cy + r * 0.05}`}
        stroke="#FFFFFF"
        strokeOpacity={0.75}
        strokeWidth={r * 0.28}
        fill="none"
      />
      <Circle cx={x - r * 0.38} cy={cy - r * 0.4} r={r * 0.2} fill="#FFFFFF" opacity={0.55} />
    </G>
  );
}

export const XMAS = {
  red: '#E5534B',
  amber: '#F2BE55',
  lime: '#B7E33A',
  teal: '#4FD3B8',
  window: '#F5D77A',
};
