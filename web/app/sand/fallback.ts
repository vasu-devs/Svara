// Compatibility path for browsers that block Wasm or lack SIMD support.
// The main WebGL and Canvas 2D paths use the same Blood kernel.
import { phraseMs, pressure, travelMs } from "../../components/voice";

import type { Frame } from "./simulation";

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => x * x * (3 - 2 * x);
const mix = (a: number, b: number, f: number) => a + (b - a) * f;

// The original plate's (3,5) mode first. Grains collect where the two
// standing waves cancel each other. All distances use half the short side.
const modes = [
  [3, 5, 1],
  [2, 7, -1],
  [4, 7, 1],
  [5, 8, -1],
];

// Paint the initial plate once. Pigment belongs to the grain, so a stroke
// or a change of mode carries colour with it. Both renderers use these bytes.
function pigments(plate: Float32Array) {
  const rgb = new Uint8Array(plate.length);
  const inks = [0xffd410, 0xff5b19, 0xff3486, 0x1adca0, 0xfaf8eb];
  for (let i = 0; i < plate.length; i += 3) {
    const x = plate[i], y = plate[i + 1], seed = plate[i + 2];
    const band = Math.sin(x * 1.9 + 1) + Math.cos(y * 2.4 - x) + (seed - 0.5) * 1.65;
    const index = band > 1.15 ? 0 : band > 0.3 ? 1 : band > -0.6 ? 2 : band > -1.25 ? 3 : 4;
    const ink = inks[(seed * 71) % 1 < 0.054 ? 4 : index];
    rgb[i] = ink >> 16;
    rgb[i + 1] = ink >> 8;
    rgb[i + 2] = ink;
  }
  return rgb;
}

function pattern(w: number, h: number, n: number, mode: number) {
  const half = Math.min(w, h) / 2,
    wide = w / h >= 1.15;
  const [m, k, sign] = modes[mode];
  const factor = (Math.PI / 2) * (wide ? 1 : 1.25);
  // Match grains by angle around the title and distance along the same ray.
  // Equal probability samples in each mode move together, without row seams.
  const rays = 1024, steps = 192;
  const turn = (2 * Math.PI) / rays;
  const angles = new Float64Array(rays + 1);
  const radii = new Float32Array(rays * (steps + 1));
  const limit = (theta: number) =>
    Math.min(w / Math.abs(Math.cos(theta)), h / Math.abs(Math.sin(theta))) / (2 * half);
  // The title scales with the short edge, but the download keeps a tap-sized footprint.
  const tx = wide ? Math.max(1.04, 512 / h) : 0.96;
  const ty = wide ? 0.27 + 108 / h : Math.max(0.52, 0.31 + 165 / w);
  const padding = Math.max(18, 0.03 * w);
  const topY = Math.max(30, h * 0.0165 + 22);
  function corner(distance: number, width: number, edge: number) {
    const u = (distance - padding - width / 2) / (width / 2 + 16);
    const v = (edge - topY) / 24;
    return clamp((u * u + v * v - 0.45) * 0.75);
  }
  for (let i = 0; i < rays; i++) {
    const theta = (i + 0.5) * turn;
    const dx = Math.cos(theta), dy = Math.sin(theta);
    const step = limit(theta) / steps;
    const offset = i * (steps + 1);
    let sum = 0;
    for (let j = 0; j < steps; j++) {
      const radius = (j + 0.5) * step;
      const x = radius * dx, y = radius * dy;
      const px = w / 2 + x * half;
      const edge = h / 2 - Math.abs(y) * half;
      const amplitude = Math.cos(x * factor * m) * Math.cos(y * factor * k)
        + sign * Math.cos(x * factor * k) * Math.cos(y * factor * m);
      const r2 = (x / tx) ** 2 + (y / ty) ** 2;
      // Let the same vibration that draws the outer lines cut into the
      // clearing. Grains pile up where the plate goes quiet near the type.
      const rim = r2 - 0.2 * amplitude;
      const title = clamp((rim - 0.86) * 3.8);
      const left = y > 0 ? corner(px, 48, edge) : 1;
      const right = y > 0 ? corner(w - px, w > 630 ? 285 : 166, edge) : 1;
      const center = y > 0 || w <= 630 ? 1 : corner(Math.abs(px - w / 2) + padding + 55, 110, edge);
      const ridge = 1 / (1 + 620 * amplitude * amplitude) + 0.1 / (1 + 26 * amplitude * amplitude);
      const density = 0.014 + ridge + 0.23 * Math.exp(-17 * (rim - 1.17) ** 2);
      // The outer rings span more area than the inner rings.
      sum += radius * density * title * title * Math.min(left, right, center);
      radii[offset + j + 1] = sum;
    }
    angles[i + 1] = angles[i] + sum * step;
  }

  const out = new Float32Array(n * 3);
  let seed = 7421;
  function random() {
    return (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  }
  let ray = 0;
  for (let i = 0; i < n; i++) {
    const angleSample = (angles[rays] * (i + random())) / n;
    while (ray < rays - 1 && angles[ray + 1] <= angleSample) ray++;
    const theta = (ray + (angleSample - angles[ray]) / (angles[ray + 1] - angles[ray])) * turn;
    const offset = ray * (steps + 1);
    const radialSample = random() * radii[offset + steps];
    let lo = offset, hi = offset + steps;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (radii[mid] <= radialSample) lo = mid;
      else hi = mid;
    }
    const fraction = (radialSample - radii[lo]) / (radii[hi] - radii[lo]);
    const radius = ((lo - offset + fraction) * limit(theta)) / steps;
    out[3 * i] = radius * Math.cos(theta);
    out[3 * i + 1] = radius * Math.sin(theta);
    out[3 * i + 2] = random();
  }
  return out;
}

function sample(grid: Float32Array, i: number, stride: number, u: number, v: number) {
  const top = mix(grid[i], grid[i + 1], u);
  const bottom = mix(grid[i + stride], grid[i + stride + 1], u);
  return mix(top, bottom, v);
}

// The modes describe the moving bed. Each grain has a displacement and velocity
// relative to it, so a stroke can push grains into a pile while the bed moves.
export function fallbackSand(w: number, h: number, n: number) {
  const plates = modes.map((_, index) => pattern(w, h, n, index));
  const [a, b, c, d] = plates;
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
    colors: pigments(a), positions, lighting, step,
    reset: () => state.fill(0),
    sleep: () => disturbed.fill(0),
  };
}
