import { phraseMs, pressure, travelMs } from "../../components/voice";

// Distances are in CSS pixels and time is in seconds on both rendering paths.
export type Stroke = { x: number; y: number; dx: number; dy: number };
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => x * x * (3 - 2 * x);
const mix = (a: number, b: number, f: number) => a + (b - a) * f;

type Frame = {
  blend: Float32Array;
  seconds: number;
  travel: number;
  spread: number;
  gutter: number;
  replayMs: number;
  dt: number;
  stroke: Stroke | null;
  moving: boolean;
};

function sample(grid: Float32Array, i: number, stride: number, u: number, v: number) {
  const top = mix(grid[i], grid[i + 1], u);
  const bottom = mix(grid[i + stride], grid[i + stride + 1], u);
  return mix(top, bottom, v);
}

// The modes describe the moving bed. Each grain has a displacement and velocity
// relative to it, so a stroke can push grains into a pile while the bed moves.
export function createSand(w: number, h: number, modes: Float32Array[]) {
  const [a, b, c, d] = modes;
  const count = a.length / 3;
  const half = Math.min(w, h) / 2;
  const radius = Math.min(48, Math.max(23, half * 0.115));
  const positions = new Float32Array(3 * count);
  const lighting = new Uint8Array(2 * count);
  const state = new Float32Array(4 * count);
  const arrivals = new Float32Array(256);
  const disturbed = new Uint8Array(count);

  // A shared height field avoids comparing every grain with every other grain.
  // Reserve a border for the slope stencil and for points crossing the frame.
  const cell = Math.max(5, Math.min(12, half / 55));
  const cols = Math.ceil(w / cell) + 6;
  const rows = Math.ceil(h / cell) + 6;
  const density = new Float32Array(cols * rows);
  const slopeX = new Float32Array(cols * rows);
  const slopeY = new Float32Array(cols * rows);
  const reflection = new Float32Array(cols * rows);
  const mass = (w * h) / (count * cell * cell);

  function surface() {
    for (let j = 0; j < density.length; j++) density[j] = Math.sqrt(density[j] * mass);
    for (let j = cols + 1; j < density.length - cols - 1; j++) {
      const x = density[j + 1] - density[j - 1];
      const y = density[j + cols] - density[j - cols];
      const scale = 1 / Math.sqrt(1 + x * x + y * y);
      slopeX[j] = x * scale;
      slopeY[j] = y * scale;
      // Reflect a broad softbox and a thin rim in the surface normal. The
      // slope away from the upper-left light falls into a dark chrome band.
      const l = (x * 0.48 + y * 0.88) * scale;
      const key = 1 / (1 + 16 * (l - 0.46) ** 2);
      const rim = 1 / (1 + 75 * (l + 0.88) ** 2);
      const shadow = clamp((density[j - cols - 1] - density[j]) * 0.65);
      reflection[j] = 0.04 + 0.19 * scale + 0.94 * key + 0.5 * rim + 0.18 * l
        + 0.12 * clamp(density[j] - 0.85) - 0.2 * shadow;
    }
  }

  function step({ blend, seconds, travel, spread, gutter, replayMs, dt, stroke, moving }: Frame) {
    const scroll = h * travel;
    const drift = seconds * 0.21;
    const wind = Math.cos(seconds * 0.46);
    const gust = Math.min(11, half * 0.028) * clamp(seconds * 2);
    const bend = 0.014 * half * Math.sin(drift);
    const lift = 0.014 * half * Math.sin(drift * 0.79);
    const width = Math.min(gutter, 386);
    // Samples are ordered by angle. The first eighth is above the midline,
    // so those slots are free once the top half has scrolled off screen.
    const edges = travel > 0.5 ? Math.min(Math.floor(count / 8), Math.round(3 * h + width * h * 0.054)) : 0;
    const visible = spread === 1 ? edges : count;
    const bankPhase = 0.86 * travel + drift * 0.57;
    const reveal = smooth(clamp((travel - 0.5) / 0.42));
    density.fill(0);

    // Each margin carries the same pulse as the transcript. Sample the
    // propagation delay once per distance band instead of once per grain.
    const sounding = edges && replayMs < phraseMs + travelMs;
    if (sounding) {
      for (let i = 0; i < arrivals.length; i++) {
        arrivals[i] = pressure(replayMs - travelMs * i / (arrivals.length - 1));
      }
    }

    // A shallow dune on each side. Cluster grains at the crest and let a few
    // trail down the slope. The two crests turn at different heights.
    for (let i = 0, k = 0; i < edges; i++, k += 3) {
      const left = (i & 1) === 0;
      const seed = a[k + 2];
      const y = (i + seed) / edges;
      const u = (left ? y : 1 - y) * 5.6 + bankPhase * (left ? 1 : 0.78);
      const crest = 0.24 + 0.22 * Math.sin(u - 1.9) + 0.086 * Math.sin(2.1 * u + 0.6);
      const slope = 2 * seed - 1;
      const fan = 0.17 + 0.11 * Math.cos(1.7 * u - bankPhase);
      const beat = sounding ? arrivals[Math.floor(Math.abs(y * 2 - 1) * (arrivals.length - 1))] : 0;
      const depth = width * (crest + fan * slope * Math.abs(slope) + 0.068 * beat);
      const px = (left ? depth : w - depth) + state[i * 4];
      const py = y * h + 3.5 * Math.sin(4 * u + 13 * seed) + state[i * 4 + 1];
      const fade = smooth(clamp((width * 0.86 - Math.min(px, w - px)) / (width * 0.32)));
      place(i, px, py, seed, reveal * fade * (0.63 - 0.36 * slope * slope));
    }

    // Follow the title at native scroll speed and feather the bottom of the
    // pattern before the transcript comes into view.
    const feather = clamp(travel * 6);
    const scale = half * (1 + 0.15 * spread);
    for (let i = edges, k = 3 * edges, p = 4 * edges; i < visible; i++, k += 3, p += 4) {
      const x = a[k] * blend[0] + b[k] * blend[1] + c[k] * blend[2] + d[k] * blend[3];
      const y = -(a[k + 1] * blend[0] + b[k + 1] * blend[1] + c[k + 1] * blend[2] + d[k + 1] * blend[3]);
      const r = a[k + 2];
      // A few lighter grains lift, travel downwind, then settle. Keep flight
      // on the plate clock so a paused stroke returns to the exact frozen gust.
      let liftX = 0, liftY = 0;
      if (r < 0.46 && gust) {
        const cycle = seconds * (0.29 + r * 0.46) + 77 * r + (y + h / (2 * half)) / 3;
        const phase = (cycle - Math.floor(cycle)) * 5;
        if (phase < 1) {
          const arc = 4 * phase * (1 - phase);
          const hop = gust * (1 - 1.72 * r) * arc * arc;
          liftX = hop * wind * (0.35 + 1.4 * phase);
          liftY = hop * (1.6 * phase - 1.28);
        }
      }
      const px = w / 2 + scale * x + bend * Math.sin(5 * y) + state[p] + liftX;
      const py = h / 2 + half * y - scroll + lift * Math.sin(5 * x) + state[p + 1] + liftY;
      const fade = smooth(clamp((h - scroll - py) / (h * 0.22)));
      const opacity = 1 - smooth(clamp(spread * 1.55 - 0.55 * r));
      place(i, px, py, r, opacity * mix(1, fade, feather));
    }

    function place(i: number, px: number, py: number, seed: number, opacity: number) {
      const k = i * 3, p = i * 4;
      positions[k] = px;
      positions[k + 1] = py;
      positions[k + 2] = seed;
      if (px < -4 || px > w + 4 || py < -4 || py > h + 4 || opacity < 1 / 255) {
        lighting[2 * i + 1] = 0;
        // A grain pushed beyond the viewport must still be able to return.
        if (dt && (moving || disturbed[i])) {
          state[p] *= 1 - 8 * dt;
          state[p + 1] *= 1 - 8 * dt;
          state[p + 2] = state[p + 3] = 0;
        }
        return;
      }
      lighting[2 * i + 1] = 255 * opacity;
      // Split mass across the four surrounding cells to keep subpixel motion smooth.
      const gx = px / cell + 2, gy = py / cell + 2;
      const ix = Math.floor(gx), iy = Math.floor(gy);
      const u = gx - ix, v = gy - iy;
      const j = iy * cols + ix;
      density[j] += (1 - u) * (1 - v);
      density[j + 1] += u * (1 - v);
      density[j + cols] += (1 - u) * v;
      density[j + cols + 1] += u * v;
    }

    surface();
    const drag = Math.exp(-14 * dt);
    const impulse = (1 - drag) / 14;
    const dx = stroke?.dx ?? 0, dy = stroke?.dy ?? 0;
    const length2 = Math.max(1, dx * dx + dy * dy);
    const carry = 0.42 / Math.sqrt(length2 + 25);
    for (let i = 0, k = 0, p = 0; i < visible; i++, k += 3, p += 4) {
      if (!lighting[2 * i + 1]) continue;
      const x = positions[k], y = positions[k + 1], seed = positions[k + 2];
      const gx = x / cell + 2, gy = y / cell + 2;
      const ix = Math.floor(gx), iy = Math.floor(gy);
      const j = iy * cols + ix, u = gx - ix, v = gy - iy;
      const light = sample(reflection, j, cols, u, v);
      // Each grain keeps its own reflectivity as it rolls across a ridge.
      const facet = seed * 41 - Math.floor(seed * 41);
      lighting[2 * i] = 255 * clamp(0.18 + 0.78 * light + 0.72 * (facet - 0.5));
      if (!dt) continue;

      // Pressure sends grains downhill. Friction damps their inertia while
      // the vibrating bed draws them back towards the standing-wave nodes.
      let fx = 0, fy = 0;
      if (stroke) {
        // Sweep the segment since the previous frame, even on a fast drag.
        const ex = x - stroke.x, ey = y - stroke.y;
        const along = clamp((ex * dx + ey * dy) / length2);
        const sx = ex - dx * along, sy = ey - dy * along;
        const q = sx * sx + sy * sy;
        const reach = radius * (0.64 + 0.36 * seed);
        if (q < reach * reach) {
          disturbed[i] = 1;
          const falloff = 1 - q / (reach * reach);
          const force = reach * (72 + 87 * seed) * falloff * falloff;
          const inv = 1 / Math.sqrt(q + 1);
          const scatter = (facet - 0.5) * 0.7;
          fx = force * ((sx - scatter * sy) * inv + dx * carry);
          fy = force * ((sy + scatter * sx) * inv + dy * carry);
        }
      }
      // A stroke on a paused plate wakes up only the grains in its path.
      if (!moving && !disturbed[i]) continue;
      fx -= 115 * state[p] + 155 * sample(slopeX, j, cols, u, v);
      fy -= 115 * state[p + 1] + 155 * sample(slopeY, j, cols, u, v);
      state[p + 2] = state[p + 2] * drag + fx * impulse;
      state[p + 3] = state[p + 3] * drag + fy * impulse;
      state[p] += state[p + 2] * dt;
      state[p + 1] += state[p + 3] * dt;
    }
    return visible;
  }

  return {
    positions, lighting, step,
    reset: () => state.fill(0),
    sleep: () => disturbed.fill(0),
  };
}
