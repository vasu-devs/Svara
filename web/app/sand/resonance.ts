// The original plate's (3,5) mode first. Grains collect where the two
// standing waves cancel each other. All distances use half the short side.
export const modes = [
  [3, 5, 1],
  [2, 7, -1],
  [4, 7, 1],
  [5, 8, -1],
];

// Share one rate for automatic morphs, travelling ripples and wind.
// Pointer physics and deliberate pattern changes use real time.
export const ambientSpeed = 0.5;
const holdMs = 12_000;
const morphMs = 16_000 / ambientSpeed;

// Four vibrational modes. Keep the displayed mixture when a click
// interrupts a transition, so a second click cannot snap grains backwards.
export function patternCycle() {
  const blend = new Float32Array([1, 0, 0, 0]);
  const start = blend.slice();
  // Enter in motion. Only a completed pattern gets the full pause.
  let mode = 0, next = 1, elapsed = 0, delay = 0;
  let manual = false;

  function transition(index: number, byHand: boolean) {
    start.set(blend);
    elapsed = 0;
    next = index;
    manual = byHand;
    delay = manual ? 0 : holdMs;
  }

  return {
    blend,
    get manual() { return manual; },
    get holding() { return delay > 0 && elapsed <= delay; },
    change(step: number, instant: boolean) {
      mode = (mode + step + blend.length) % blend.length;
      if (instant) {
        blend.fill(0);
        blend[mode] = 1;
        transition((mode + 1) % blend.length, false);
      } else transition(mode, true);
    },
    advance(deltaMs: number) {
      elapsed += deltaMs;
      if (elapsed <= delay) return;
      const t = Math.min(1, (elapsed - delay) / (manual ? 3200 : morphMs));
      const mix = t * t * (3 - 2 * t);
      for (let i = 0; i < blend.length; i++) blend[i] = start[i] * (1 - mix);
      blend[next] += mix;
      if (t === 1) {
        mode = next;
        transition((mode + 1) % blend.length, false);
      }
    },
  };
}

// A travelling pressure crest and a weaker returning ripple. Sample each
// radius once per frame instead of evaluating trig for every grain.
export function resonance(w: number, h: number) {
  const half = Math.min(w, h) / 2;
  // The in-between modes have their own nodal lines. Interpolating
  // positions alone dissolves those lines halfway through the morph.
  // Cache each of Blood's four standing waves on a coarse lattice.
  const cell = Math.max(4, half / 64);
  const cols = Math.ceil(w / cell) + 4, rows = Math.ceil(h / cell) + 4;
  const factor = Math.PI * (w / h >= 1.15 ? .5 : .625) / half;
  const [a, b, c, d] = modes.map(([m, k, sign]) => {
    const field = new Float32Array(cols * rows);
    for (let row = 0; row < rows; row++) {
      const y = ((row - 1) * cell - h / 2) * factor;
      for (let col = 0; col < cols; col++) {
        const x = ((col - 1) * cell - w / 2) * factor;
        field[row * cols + col] = Math.cos(m * x) * Math.cos(k * y) + sign * Math.cos(k * x) * Math.cos(m * y);
      }
    }
    return field;
  });
  const field = new Float32Array(a.length);
  const dx = new Float32Array(a.length), dy = new Float32Array(a.length);
  const reach = Math.ceil(Math.hypot(w, h) / 2) + 2;
  const push = new Float32Array(reach);
  const shear = new Float32Array(reach);
  const shine = new Float32Array(reach);
  return {
    push, shear, shine, cell, cols, dx, dy,
    update(seconds: number, strength: number, blend: Float32Array) {
      const [p, q, s, t] = blend;
      // Strongest halfway between modes. A pure mode already has sharp lines.
      const focus = strength * cell * Math.min(1, 2.45 * (1 - p * p - q * q - s * s - t * t));
      for (let j = 0; j < field.length; j++) {
        field[j] = a[j] * p + b[j] * q + c[j] * s + d[j] * t;
      }
      // One bounded step towards the nearest zero of the current wave.
      // Damping keeps grains from jumping at a peak or a crossing.
      for (let j = cols; j < field.length - cols; j++) {
        const x = (field[j + 1] - field[j - 1]) * .5;
        const y = (field[j + cols] - field[j - cols]) * .5;
        const z = field[j];
        const pull = -focus * z / (x * x + y * y + .016 * z * z + .0012);
        dx[j] = x * pull;
        dy[j] = y * pull;
      }

      const amplitude = Math.min(23, half * .056) * strength;
      for (let r = 1; r < reach; r++) {
        const phase = 7.2 * r / half - 1.58 * seconds;
        const echo = 11.8 * r / half + .94 * seconds;
        push[r] = amplitude / r * (Math.sin(phase) + .23 * Math.sin(echo));
        shear[r] = amplitude / r * .48 * Math.cos(echo * .61);
        // A passing ridge exposes more of the fixed Bayer screen. The
        // screen itself never jitters or switches phase between frames.
        shine[r] = strength * (43 * Math.cos(phase) + 14 * Math.cos(echo));
      }
    },
  };
}

export function sample(grid: Float32Array, j: number, stride: number, u: number, v: number) {
  const a = grid[j] + (grid[j + 1] - grid[j]) * u;
  const b = grid[j + stride] + (grid[j + stride + 1] - grid[j + stride]) * u;
  return a + (b - a) * v;
}
