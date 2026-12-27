import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  OrthographicCamera,
  Points,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderer,
} from "three";
import { createSand, type Stroke } from "./simulation";

// The original plate's (3,5) mode first. Grains collect where the two
// standing waves cancel each other. All distances use half the short side.
const modes = [
  [3, 5, 1],
  [2, 7, -1],
  [4, 7, 1],
  [5, 8, -1],
];
const patternCount = modes.length;
// One ordered screen for both drawing paths, anchored in device pixels.
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
// A fixed screen lets the bright points stay sharp as grains cross its cells.
const weights = bayer.map((rank) => Math.min(1, 2 ** (2.32 - 0.55 * rank)));
const clamp = (x: number) => Math.max(0, Math.min(1, x));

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

const vertexShader = `
attribute vec2 lighting;
attribute vec3 pigment;
varying vec3 ink;
uniform vec2 size;
uniform float diameter;
varying float tone;
varying float opacity;
void main() {
  gl_Position = vec4(2.*position.x/size.x - 1., 1. - 2.*position.y/size.y, 0., 1.);
  float grit = fract(position.z * 113.7) * fract(position.z * 91.);
  gl_PointSize = max(1., (.67 + .81*grit)*diameter);
  ink = pigment;
  tone = lighting.x;
  opacity = lighting.y;
}`;

// Dither only the grains. Each grain has a lit shoulder and a shaded edge.
const fragmentShader = `
uniform float cell;
uniform bool multicolor;
varying vec3 ink;
uniform vec3 lowInk, highInk;
varying float tone;
varying float opacity;
const mat4 screen4 = mat4(${weights.map((v) => v.toFixed(6)).join(",")});
void main() {
  vec2 d = gl_PointCoord * 2. - 1.;
  float falloff = 1. - dot(d,d);
  if (falloff <= 0. || opacity <= 0.) discard;
  ivec2 at = ivec2(gl_FragCoord.xy / cell) & ivec2(3);
  float weight = screen4[at.y][at.x];
  float lit = clamp(tone - dot(d,vec2(.16,.24)), 0., 1.);
  // Only bright facets break through the dither. Multiple layers of
  // sand regain the original pigment while sparse edges keep their dots.
  if (multicolor) weight = max(weight, .64*lit*lit);
  vec3 color = multicolor ? ink * (.88 + .39*lit) : mix(lowInk, highInk, lit);
  gl_FragColor = vec4(color, min(1., 3.2*falloff)*weight*opacity);
}`;

export function attach(canvas: HTMLCanvasElement) {
  const story = document.querySelector<HTMLElement>(".story")!;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, powerPreference: "low-power" });
  const renderer = gl && new WebGLRenderer({ canvas, context: gl, alpha: true, antialias: false });
  const fallback = gl ? null : canvas.getContext("2d");
  canvas.dataset.motion = renderer ? "webgl" : "2d";
  // WebGL and Canvas 2D use the same sRGB hex values as the page.
  const low = new Color();
  const high = new Color();
  let colors: Uint8Array;
  renderer?.setClearAlpha(0);
  function recolor() {
    const style = getComputedStyle(canvas);
    uniforms.multicolor.value = style.getPropertyValue("--pigments").trim() === "1";
    low.set(style.getPropertyValue("--grain-low").trim()).convertLinearToSRGB();
    high.set(style.getPropertyValue("--grain-high").trim()).convertLinearToSRGB();
    schedule();
  }

  const blend = new Float32Array([1, 0, 0, 0]);
  const uniforms = {
    size: { value: new Vector2() },
    multicolor: { value: false },
    diameter: { value: 1 },
    cell: { value: 1 },
    lowInk: { value: low },
    highInk: { value: high },
  };
  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const scene = new Scene();
  const points = new Points(new BufferGeometry(), material);
  points.frustumCulled = false;
  scene.add(points);

  let w = 0, h = 0, gutter = 0, spread = 0;
  let mode = 0, frame = 0, resizing = 0;
  let clock = 0, startedAt = -Infinity, movedAt = -Infinity;
  let sand: ReturnType<typeof createSand>;
  let stroke: Stroke | null = null;
  let settleUntil = 0;
  let playing = true;
  let manual = false;
  let stepWhilePaused = false;
  let next = 1;
  let elapsed = 0;
  let previous = 0, lastTravel = -1;
  const start = blend.slice();

  function transition(index: number, byHand: boolean) {
    // Restart from the displayed mix, including after a second click mid-morph.
    start.set(blend);
    elapsed = 0;
    next = index;
    manual = byHand;
    stepWhilePaused = byHand && !playing;
  }

  function advance(delta: number) {
    elapsed += delta;
    // Give each full pattern a little time in focus before the next morph.
    const time = manual ? clamp(elapsed / 3200) : clamp((elapsed - 8500) / 24000);
    const f = time * time * (3 - 2 * time);
    for (let i = 0; i < patternCount; i++) blend[i] = start[i] * (1 - f);
    blend[next] += f;
    if (time === 1) {
      mode = next;
      transition((mode + 1) % patternCount, false);
    }
  }

  // Reuse one image and blit once per frame. Thousands of individual fillRect
  // calls and fill style changes make the software path slow during a swipe.
  let image: ImageData | undefined;
  let pixels: Uint32Array | undefined;
  function drawFlat(count: number) {
    if (!fallback || !image || !pixels) return;
    pixels.fill(0);
    const { width, height, data: rgba } = image;
    const { positions, lighting } = sand;
    for (let i = 0, j = 0; i < count * 3; i += 3, j += 2) {
      const opacity = lighting[j + 1] / 255;
      if (!opacity) continue;
      const px = positions[i] * width / w;
      const py = positions[i + 1] * height / h;
      const seed = positions[i + 2];
      const grit = ((seed * 113.7) % 1) * ((seed * 91) % 1);
      const radius = Math.max(0.5, uniforms.diameter.value * (0.67 + 0.81 * grit) / 2);
      for (let row = Math.max(0, Math.floor(py - radius)); row < Math.min(height, py + radius); row++) {
        const band = ((height - 1 - row) & 3) * 4;
        const dy = (row + 0.5 - py) / radius;
        for (let col = Math.max(0, Math.floor(px - radius)); col < Math.min(width, px + radius); col++) {
          const dx = (col + 0.5 - px) / radius;
          const falloff = 1 - dx * dx - dy * dy;
          if (falloff <= 0) continue;
          const tone = clamp(lighting[j] / 255 - 0.16 * dx - 0.24 * dy);
          const weightAtCell = weights[band + (col & 3)];
          const screen = uniforms.multicolor.value ? Math.max(weightAtCell, .64 * tone * tone) : weightAtCell;
          const alpha = Math.min(1, 3.2 * falloff) * screen * opacity;
          const tint = uniforms.multicolor.value ? 0.88 + 0.39 * tone : 0;
          const red = tint ? colors[i] * tint : 255 * (low.r + (high.r - low.r) * tone);
          const green = tint ? colors[i + 1] * tint : 255 * (low.g + (high.g - low.g) * tone);
          const blue = tint ? colors[i + 2] * tint : 255 * (low.b + (high.b - low.b) * tone);
          const k = (row * width + col) * 4;
          // ImageData stores straight alpha. Leave the paper between grains clear.
          const combined = alpha + (1 - alpha) * (rgba[k + 3] / 255);
          const weight = alpha / combined;
          rgba[k] += (red - rgba[k]) * weight;
          rgba[k + 1] += (green - rgba[k + 1]) * weight;
          rgba[k + 2] += (blue - rgba[k + 2]) * weight;
          rgba[k + 3] = combined * 255;
        }
      }
    }
    fallback.putImageData(image, 0, 0);
  }

  let dictating = false;
  let slowFrames = 0;
  function schedule() {
    if (!frame && !document.hidden && !gl?.isContextLost()) frame = requestAnimationFrame(draw);
  }

  function draw(now: number) {
    frame = 0;
    if (document.hidden || !w || !h) return;
    // Keep the last picture on slower GPUs during a trial. A backed-up
    // renderer otherwise blocks microphone controls and transcript paints.
    if (dictating && previous && now - previous > 95) slowFrames++;
    const still = reduced.matches || (dictating && slowFrames >= 2);
    const travel = Math.max(0, window.scrollY / h);
    // Finish fading the opening just before the first line reaches the top.
    const t = clamp(travel / 0.92);
    spread = t * t * (3 - 2 * t);
    const cycle = !still && playing;
    const moving = cycle || (!still && stepWhilePaused);
    const settling = !still && now < settleUntil;
    // Keep the banks moving while reading. Cap idle drawing at about 30 fps,
    // but never throttle a scroll, stroke, or a requested pattern change.
    if (cycle && !manual && !settling && now - previous < (dictating ? 48 : 31) && travel === lastTravel) return schedule();
    lastTravel = travel;
    const delta = Math.min(90, Math.max(0, now - previous));
    previous = now;
    if (cycle) clock += delta / 1000;
    if (moving) advance(delta);
    const replayMs = cycle ? now - startedAt : Infinity;
    // Bound the integrator step after a slow frame or a tab switch.
    const dt = moving || settling ? Math.min(0.04, delta / 1000) : 0;
    const count = sand.step({ blend, seconds: clock, travel, spread, gutter, replayMs, dt, stroke, moving });
    if (stroke) {
      stroke.x += stroke.dx;
      stroke.y += stroke.dy;
      stroke.dx = stroke.dy = 0;
    }
    if (renderer) {
      // Below the cover, upload and draw only the grains in the margins.
      points.geometry.setDrawRange(0, count);
      for (const name of ["position", "lighting"]) {
        const attribute = points.geometry.getAttribute(name) as BufferAttribute;
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, count * attribute.itemSize);
        attribute.needsUpdate = true;
      }
      renderer.render(scene, camera);
    } else drawFlat(count);
    if (moving || settling) schedule();
    // Keep the displaced grains awake across a long, stationary hover. They
    // need to finish settling when the pointer eventually leaves.
    else if (!stroke) sand.sleep();
  }

  function settle() {
    blend.fill(0);
    blend[mode] = 1;
    clock = 0;
    startedAt = -Infinity;
    sand?.reset();
    transition((mode + 1) % patternCount, false);
    cancel();
    settleUntil = 0;
  }

  function change(step: number) {
    mode = (mode + step + patternCount) % patternCount;
    if (reduced.matches) return settle();
    transition(mode, true);
    schedule();
  }

  function toggleMotion() {
    if (reduced.matches) return;
    playing = !playing;
    stepWhilePaused = false;
    previous = performance.now();
    schedule();
  }

  function resize() {
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    if (!width || !height) return;
    gutter = Math.max(12, story.getBoundingClientRect().left - 6);
    if (w === width && h === height) return schedule();
    w = width;
    h = height;
    const cell = w < 600 ? 1.25 : 2;
    // Software draws one sample per dither cell, regardless of pixel density.
    const ratio = renderer ? Math.min(devicePixelRatio || 1, 2, Math.sqrt(2800000 / (w * h))) : 1 / cell;
    const widthPx = Math.round(w * ratio),
      heightPx = Math.round(h * ratio);
    if (renderer) renderer.setSize(widthPx, heightPx, false);
    else if (fallback) {
      canvas.width = widthPx;
      canvas.height = heightPx;
      image = fallback.createImageData(widthPx, heightPx);
      pixels = new Uint32Array(image.data.buffer);
    }
    const n = Math.min(renderer ? 202000 : 48000, Math.max(26000, Math.round(w * h * (w > h ? 0.19 : 0.26))));
    uniforms.cell.value = Math.max(1, Math.round(ratio * cell));
    uniforms.size.value.set(w, h);
    uniforms.diameter.value = ratio * Math.min(renderer ? 3.1 : 5, 1.1 * Math.sqrt((w * h) / n));
    const plates = modes.map((_, index) => pattern(w, h, n, index));
    colors = pigments(plates[0]);
    sand = createSand(w, h, plates);
    points.geometry.dispose();
    points.geometry = new BufferGeometry();
    if (renderer) {
      points.geometry.setAttribute("pigment", new BufferAttribute(colors, 3, true));
      points.geometry.setAttribute("position", new BufferAttribute(sand.positions, 3).setUsage(DynamicDrawUsage));
      points.geometry.setAttribute("lighting", new BufferAttribute(sand.lighting, 2, true).setUsage(DynamicDrawUsage));
    }
    cancel();
  }

  let tap: PointerEvent | undefined;
  function control(e: PointerEvent) {
    return e.target instanceof Element && e.target.closest("a,button,input,textarea,pre,code,.trial-body");
  }
  function leave() {
    if (stroke) settleUntil = performance.now() + 1250;
    stroke = null;
    schedule();
  }
  function move(e: PointerEvent) {
    if (!e.isPrimary) return;
    const x = e.clientX, y = e.clientY;
    if (tap && Math.hypot(x - tap.clientX, y - tap.clientY) > 7) tap = undefined;
    if (reduced.matches || (dictating && slowFrames >= 2)) return;
    if (control(e) || (spread === 1 && Math.min(x, w - x) > gutter + 48)) {
      if (stroke) leave();
      return;
    }
    if (stroke && x === stroke.x + stroke.dx && y === stroke.y + stroke.dy) return;
    const now = performance.now();
    if (!stroke || now - movedAt > 190) stroke = { x, y, dx: 0, dy: 0 };
    stroke.dx = x - stroke.x;
    stroke.dy = y - stroke.y;
    movedAt = now;
    settleUntil = now + 1050;
    schedule();
  }
  function down(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0 || control(e)) return;
    if (e.target instanceof Element && e.target.closest("#intro")) tap = e;
    move(e);
  }
  function up(e: PointerEvent) {
    if (!e.isPrimary) return;
    if (
      tap?.pointerId === e.pointerId &&
      !control(e) &&
      Math.hypot(e.clientX - tap.clientX, e.clientY - tap.clientY) <= 7
    )
      change(1);
    tap = undefined;
    if (e.pointerType !== "mouse" || control(e)) leave();
  }
  function cancel() {
    tap = undefined;
    leave();
  }
  function replay(event: Event) {
    if (!playing || reduced.matches) return;
    startedAt = (event as CustomEvent<number>).detail;
    schedule();
  }
  const observe = new ResizeObserver(() => {
    clearTimeout(resizing);
    resizing = window.setTimeout(resize, 100);
  });
  const events = new AbortController();
  const options = { signal: events.signal, passive: true };
  window.addEventListener("pointerdown", down, options);
  window.addEventListener("pointermove", move, options);
  window.addEventListener("pointerup", up, options);
  window.addEventListener("pointercancel", cancel, options);
  window.addEventListener("scroll", cancel, options);
  window.addEventListener("blur", cancel, options);
  window.addEventListener("svara:play", replay, options);
  window.addEventListener("svara:trial", () => {
    dictating = !!document.querySelector("dialog[open]");
    slowFrames = 0;
    cancel();
  }, options);
  document.documentElement.addEventListener("pointerleave", cancel, options);
  canvas.addEventListener("webglcontextrestored", schedule, options);
  reduced.addEventListener("change", settle, options);
  document.addEventListener("visibilitychange", cancel, options);
  resize();
  observe.observe(canvas);
  return {
    change,
    recolor,
    toggleMotion,
    dispose() {
      events.abort();
      clearTimeout(resizing);
      cancelAnimationFrame(frame);
      observe.disconnect();
      points.geometry.dispose();
      material.dispose();
      renderer?.dispose();
    },
  };
}
