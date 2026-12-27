// The "Alice, sorry, to Bob" recording, aligned with the Linux transcript.
// Measure the RMS of each 25 ms window after the quiet lead-in. Smooth with
// weights [1, 3, 1], subtract 470, then map peak-relative levels to
// 0–100 with a 0.65 exponent so softer syllables remain legible.
// The replay stores only loudness. Neither the voice nor a microphone is needed.
export const LEAD_IN = 700;
export const travelMs = 800;
const windowMs = 25;
const envelope = [
  0, 0, 26, 68, 90, 96, 91, 79, 65, 61, 66, 81, 98, 100, 75, 73, 72, 51,
  30, 18, 23, 53, 77, 86, 87, 82, 64, 42, 30, 34, 58, 69, 75, 81, 84, 77,
  69, 67, 64, 62, 62, 70, 78, 71, 42, 20, 16, 16, 17, 16, 10, 4, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 15, 43, 57, 66, 69, 56, 51, 46, 38, 33,
  38, 51, 65, 73, 66, 52, 41, 33, 28, 26, 18, 7, 15, 40, 54, 49, 39, 47,
  66, 75, 81, 79, 67, 59, 53, 43, 29, 19, 9, 2, 0, 0, 0, 0, 0, 14,
  45, 59, 53, 28, 9, 6, 23, 54, 66, 67, 61, 54, 51, 48, 45, 43, 42, 39,
  34, 31, 27, 22, 11, 0, 0, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0,
];
export const phraseMs = envelope.length * windowMs;

export function loudness(ms: number) {
  if (ms < 0 || ms >= phraseMs) return 0;
  const sample = ms / windowMs;
  const i = Math.floor(sample);
  const a = envelope[i], b = envelope[i + 1] ?? 0;
  return (a + (b - a) * (sample - i)) / 100;
}

// A slowed carrier makes the pressure fronts visible. Distant grains read
// earlier samples so the same pulse reaches them later.
export function pressure(ms: number) {
  const strength = loudness(ms);
  return strength * Math.sin(ms * (2 * Math.PI / 290));
}
