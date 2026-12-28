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
import { screen4 } from "./dither";
import type { SandFactory, Stroke } from "./simulation";

const patternCount = 4;
const clamp = (x: number) => Math.max(0, Math.min(1, x));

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
const mat4 screen4 = mat4(${screen4.map((v) => v.toFixed(6)).join(",")});
void main() {
  vec2 d = gl_PointCoord * 2. - 1.;
  float falloff = 1. - dot(d,d);
  if (falloff <= 0. || opacity <= 0.) discard;
  ivec2 at = ivec2(gl_FragCoord.xy / cell) & ivec2(3);

  float lit = clamp(tone - dot(d,vec2(.16,.24)), 0., 1.);
  // Keep gaps even under many overlapping grains. Bright facets
  // expose more of the 4×4 screen than the shaded side of each grain.
  if (screen4[at.y][at.x] > .31 + .42*lit) discard;
  vec3 color = multicolor ? ink * (.88 + .39*lit) : mix(lowInk, highInk, lit);
  gl_FragColor = vec4(color, min(1., 3.2*falloff)*opacity);
}`;

export function attach(canvas: HTMLCanvasElement, createSand: SandFactory, software = false) {
  const story = document.querySelector<HTMLElement>(".story")!;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const gl = software ? null : canvas.getContext("webgl2", { alpha: true, antialias: false, powerPreference: "low-power" });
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
          if (screen4[band + (col & 3)] > 0.31 + 0.42 * tone) continue;
          const alpha = Math.min(1, 3.2 * falloff) * opacity;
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

  let dictating = !!document.querySelector("dialog[open]");
  let easeUntil = 0;
  function schedule() {
    if (!frame && !document.hidden && !gl?.isContextLost()) frame = requestAnimationFrame(draw);
  }

  function draw(now: number) {
    frame = 0;
    if (document.hidden || !w || !h) return;
    // Two late paints used to freeze the plate until the dialog closed.
    // Give speech a short breather, then retry at normal speed. The slower
    // cadence itself must never extend the grace period.
    if (dictating && previous && now - previous > (now < easeUntil ? 145 : 95)) {
      easeUntil = now + 1500;
    }
    const interval = dictating ? (now < easeUntil ? 80 : 48) : 31;
    const still = reduced.matches;
    const travel = Math.max(0, window.scrollY / h);
    // Finish fading the opening just before the first line reaches the top.
    const t = clamp(travel / 0.92);
    spread = t * t * (3 - 2 * t);
    const cycle = !still && playing;
    const moving = cycle || (!still && stepWhilePaused);
    const settling = !still && now < settleUntil;
    // Keep the banks moving while reading. Cap idle drawing at about 30 fps,
    // but never throttle a scroll, stroke, or a requested pattern change.
    if (cycle && !manual && !settling && now - previous < interval && travel === lastTravel) return schedule();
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
    sand = createSand(w, h, n);
    colors = sand.colors;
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
    if (reduced.matches) return;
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
    easeUntil = 0;
    cancel();
  }, options);
  document.documentElement.addEventListener("pointerleave", cancel, options);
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
