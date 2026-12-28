const TAU = Math.PI * 2;
const clamp = (x: number) => Math.min(1, Math.max(0, x));

function instrument() {
  // One xyz position and a lighting value per sample. Skip the back-facing surfaces and the grille slots.
  const data = new Float32Array((43500 + 6750 + 2950 + 3000 + 6625) * 4);
  let at = 0;
  let state = 7261;
  const random = () => ((state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296);
  const sample = () => random() * 2 - 1;
  function grain(x: number, y: number, z: number, nx: number, ny: number, nz: number, metal = 1) {
    if (nz < -0.12) return;
    const s = random();
    const haze = .16 + 14 * s ** 75;
    const light = clamp(0.38 + 0.46 * nz - 0.24 * ny - 0.29 * nx + 0.23 * Math.cos(9 * nx + 1.8 * ny + 0.1)) * metal;
    data[at++] = x + haze * sample();
    data[at++] = y - 70 + haze * sample();
    data[at++] = z + haze * sample();
    data[at++] = light;
  }

  // An elliptical grille with a solid centre rib, fluted cap and horizontal slots.
  for (let i = 0; i < 43500; i++) {
    // Uniform angular and vertical coverage preserves the grille bars.
    const a = TAU * ((.754877666 * i) % 1), b = 2 * ((.569840291 * i) % 1) - 1;
    let y = b * 165;
    const theta = Math.max(0, Math.abs(y) - 91) / 74 * Math.PI / 2;
    const r = Math.cos(theta);
    const nx = Math.sin(a) * r, nz = Math.cos(a) * r, ny = Math.sign(b) * Math.sin(theta);
    const x = 94 * nx;
    let z = 73 * nz;
    y = Math.sign(b) * (Math.min(Math.abs(y), 91) + 51 * Math.sin(theta));
    const slot = Math.abs(Math.abs(y) % 21 - 10.5);
    const side = Math.abs(nz) > 0.27 && Math.abs(x) > 11;
    const vent = (Math.abs(y) < 104 ? side && slot < 6.5 :
      Math.abs(y) > 112 && Math.abs(x) < 70 && Math.abs(Math.abs(x) % 19 - 9.5) < 4.4);
    if (vent) continue;
    const band = Math.abs(x) < 11 && Math.abs(y) < 104;
    if (band) z += 3;
    const tilt = -0.045;
    const c = Math.cos(tilt), s = Math.sin(tilt);
    grain(x, y * c - z * s, z * c + y * s, nx, ny, nz, band ? 1.18 : 1);
  }

  // The support and the screws are round tubes.
  for (let i = 0; i < 6750; i++) {
    const angle = TAU * random(), u = random() * (Math.PI + 1.23) - 0.615;
    const v = Math.min(Math.PI, Math.max(0, u));
    const nx = Math.cos(v) * Math.cos(angle), ny = Math.sin(v) * Math.cos(angle), nz = Math.sin(angle);
    grain(125 * Math.cos(v) + nx * 9, 63 + 125 * Math.sin(v) - 125 * Math.abs(u - v) + ny * 9, nz * 15, nx, ny, nz);
  }
  for (let i = 0; i < 2950; i++) {
    const a = TAU * random(), x = 94 + 52 * random(), sign = sample() < 0 ? -1 : 1;
    const r = x < 119 ? 10 : x < 139 ? 19 : 13;
    grain(sign * x, Math.cos(a) * r, Math.sin(a) * r, 0, Math.cos(a), Math.sin(a));
  }
  // Stem and weighted base.
  for (let i = 0; i < 3000; i++) {
    const a = TAU * random(), y = 190 + 80 * random();
    const r = y < 205 ? 20 : y < 212 ? 17 : y < 251 ? 12 : 20;
    grain(r * Math.sin(a), y, r * Math.cos(a), Math.sin(a), 0, Math.cos(a));
  }
  for (let i = 0; i < 6625; i++) {
    const a = TAU * random(), r = 107 * Math.sqrt(random());
    const y = 259 + 0.0013 * r * r + (r > 99 ? 6 : 0);
    grain(r * Math.cos(a), y, r * Math.sin(a), 0.65 * Math.cos(a), -0.55, 0.74 * Math.sin(a));
  }
  return data.subarray(0, at);
}

// Keep angular neighbours together as the standing waves turn into the mic.
// Bucket sort once rather than comparing angles while the user scrolls.
let microphone: Float32Array | undefined;
export function sculpture() {
  if (microphone) return microphone;
  const cloud = instrument();
  const counts = new Uint32Array(1024);
  const bin = (i: number) => (Math.atan2(-cloud[i + 1], cloud[i]) * (512 / Math.PI) + 1024) & 1023;
  for (let i = 0; i < cloud.length; i += 4) counts[bin(i)]++;
  for (let i = 1; i < counts.length; i++) counts[i] += counts[i - 1];
  microphone = new Float32Array(cloud.length);
  for (let i = 0; i < cloud.length; i += 4) {
    const offset = --counts[bin(i)] * 4;
    for (let j = 0; j < 4; j++) microphone[offset + j] = cloud[i + j];
  }
  return microphone;
}
