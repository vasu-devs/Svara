import {
  BufferAttribute,
  InstancedBufferGeometry,
  Color,
  DynamicDrawUsage,
  OrthographicCamera,
  Points,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderer,
} from "three";
import { ambientSpeed, patternCycle } from "./resonance";
import { pageFlow } from "./flow";
import { screen4 } from "./dither";
import type { SandFactory, Stroke } from "./simulation";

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
  // Nearby grains share a pressure sample. Give each its own stable
  // offset, size and facet on the GPU, without extra per-frame uploads.
  vec2 xy = position.xy;
  float seed = position.z;
  if (gl_InstanceID > 0) {
    vec3 offsets = fract(vec3(113.1, 79.3, 231.7) * seed + float(gl_InstanceID) * vec3(.319, .673, .513));
    offsets += dot(offsets, offsets.yzx + 27.1);
    offsets = fract((offsets.xxy + offsets.yzz) * offsets.zyx);
    seed = offsets.z;
    xy += (offsets.xy - .5) * min(14., min(size.x, size.y) * .019);
  }
  gl_Position = vec4(2.*xy.x/size.x - 1., 1. - 2.*xy.y/size.y, 0., 1.);
  float grit = fract(seed * 113.7) * fract(seed * 91.);
  gl_PointSize = max(1., (.67 + .81*grit)*diameter);
  ink = pigment;
  tone = lighting.x + .24 * (fract(seed*41.) - .5);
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

export function attach(canvas: HTMLCanvasElement, createSand: SandFactory, software = false, onPaint?: () => void) {
  const story = document.querySelector<HTMLElement>(".story")!;
  const first = new Float32Array([1, 0, 0, 0]);
  let flow: ReturnType<typeof pageFlow>;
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

  const patterns = patternCycle();
  const { blend } = patterns;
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
  const points = new Points(new InstancedBufferGeometry(), material);
  points.frustumCulled = false;
  scene.add(points);

  let w = 0, h = 0;
  let frame = 0, resizing = 0;
  let clock = 0, startedAt = -Infinity, movedAt = -Infinity;
  let sand: ReturnType<typeof createSand>;
  let stroke: Stroke | null = null;
  let settleUntil = 0;
  let touchRelease = false;
  let playing = true;
  let stepWhilePaused = false;
  let previous = 0, lastTravel = -1;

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
  // During a hold, tick the pattern timer without repainting the entire bed.
  // Input, layout and theme changes can still request a paint.
  let needsPaint = true;
  function schedule() {
    needsPaint = true;
    tick();
  }
  function tick() {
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
    const interval = dictating ? (now < easeUntil ? 80 : 48) : window.scrollY >= h ? 48 : 31;
    const still = reduced.matches;
    // The same trial can open from the cover or the microphone below it.
    // Restore the opening behind the dialog without changing scroll position.
    const travel = dictating ? 0 : Math.max(0, window.scrollY / h);
    const cycle = !still && playing;
    const advancing = cycle || (!still && stepWhilePaused);
    const settling = !still && now < settleUntil;
    // Keep the banks moving while reading. Cap idle drawing at about 30 fps,
    // but never throttle a scroll, stroke, or a requested pattern change.
    if (cycle && !patterns.manual && !settling && now - previous < interval && travel === lastTravel) return tick();
    lastTravel = travel;
    const delta = Math.min(90, Math.max(0, now - previous));
    previous = now;
    if (advancing) {
      patterns.advance(delta);
      if (!patterns.manual) stepWhilePaused = false;
    }
    const holding = patterns.holding && travel === 0 && !dictating;
    if (holding && !needsPaint) return tick();
    needsPaint = false;
    const moving = advancing && !holding;
    if (cycle && !holding) clock += delta * ambientSpeed / 1000;
    const replayMs = cycle ? now - startedAt : Infinity;
    // Bound the integrator step after a slow frame or a tab switch.
    const dt = moving || settling ? Math.min(0.04, delta / 1000) : 0;
    const repaintInk = flow.place(travel * h, blend, stroke, still, clock);
    if (repaintInk && renderer) points.geometry.getAttribute("pigment").needsUpdate = true;
    const count = sand.step({
      blend: first, usePage: true, seconds: clock, travel: 0, spread: 0,
      gutter: 0, replayMs, dt, stroke, moving,
    });
    flow.finish();
    if (stroke) {
      stroke.x += stroke.dx;
      stroke.y += stroke.dy;
      stroke.dx = stroke.dy = 0;
      if (touchRelease) leave();
    }
    if (renderer) {
      points.geometry.setDrawRange(0, count);
      for (const name of ["position", "lighting"]) {
        const attribute = points.geometry.getAttribute(name) as BufferAttribute;
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, count * attribute.itemSize);
        attribute.needsUpdate = true;
      }
      renderer.render(scene, camera);
    } else drawFlat(count);
    if (onPaint) {
      onPaint();
      onPaint = undefined;
    }
    if (moving || settling || flow.turning) schedule();
    else {
      // A stationary hover must stay awake until the pointer leaves.
      if (!stroke) sand.sleep();
      if (cycle) tick();
    }
  }

  function settle() {
    patterns.change(0, true);
    stepWhilePaused = false;
    clock = 0;
    startedAt = -Infinity;
    sand?.reset();
    cancel();
    settleUntil = 0;
  }

  function change(step: number) {
    patterns.change(step, reduced.matches);
    stepWhilePaused = !playing && !reduced.matches;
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
    if (w === width && h === height) {
      flow.measure();
      return schedule();
    }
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
    const grains = Math.min(renderer ? 202000 : 40000, Math.max(26000, Math.round(w * h * (w > h ? 0.19 : 0.26))));
    const copies = renderer ? Math.ceil(grains / 36000) : 1;
    const n = Math.floor(grains / copies);
    uniforms.cell.value = Math.max(1, Math.round(ratio * cell));
    uniforms.size.value.set(w, h);
    uniforms.diameter.value = ratio * Math.min(renderer ? 3.1 : 5, 1.1 * Math.sqrt((w * h) / grains));
    sand = createSand(w, h, n);
    colors = sand.colors;
    flow = pageFlow(story, sand, w, h);
    points.geometry.dispose();
    points.geometry = new InstancedBufferGeometry();
    points.geometry.instanceCount = copies;
    if (renderer) {
      points.geometry.setAttribute("pigment", new BufferAttribute(colors, 3, true));
      points.geometry.setAttribute("position", new BufferAttribute(sand.positions, 3).setUsage(DynamicDrawUsage));
      points.geometry.setAttribute("lighting", new BufferAttribute(sand.lighting, 2, true).setUsage(DynamicDrawUsage));
    }
    cancel();
  }

  let tap: PointerEvent | undefined;
  function control(e: PointerEvent) {
    return e.target instanceof Element && !e.target.closest(".instrument") &&
      e.target.closest("a,button,input,textarea,pre,code,summary,.trial-body");
  }
  function leave() {
    if (stroke) settleUntil = performance.now() + 1250;
    touchRelease = false;
    stroke = null;
    schedule();
  }
  function move(e: PointerEvent) {
    if (!e.isPrimary) return;
    const x = e.clientX, y = e.clientY;
    if (tap && Math.hypot(x - tap.clientX, y - tap.clientY) > 7) tap = undefined;
    if (reduced.matches) return;
    if (control(e)) {
      if (stroke) leave();
      return;
    }
    if (stroke && x === stroke.x + stroke.dx && y === stroke.y + stroke.dy) return;
    touchRelease = false;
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
    if (control(e)) leave();
    // A quick tap can begin and end between paints. Give the last segment
    // one simulation step before lifting the finger.
    else if (e.pointerType !== "mouse" && stroke) {
      touchRelease = true;
      settleUntil = performance.now() + 1050;
      schedule();
    }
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
  function repaint() {
    clearTimeout(resizing);
    resizing = window.setTimeout(resize, 100);
  }
  const observe = new ResizeObserver(repaint);
  const events = new AbortController();
  const options = { signal: events.signal, passive: true };
  window.addEventListener("pointerdown", down, options);
  window.addEventListener("pointermove", move, options);
  window.addEventListener("pointerup", up, options);
  window.addEventListener("pointercancel", cancel, options);
  window.addEventListener("scroll", () => {
    // Scroll moves the targets under the pointer. Keep its position in
    // viewport coordinates, but never count a vertical swipe as a tap.
    tap = undefined;
    schedule();
  }, options);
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
  observe.observe(story);
  observe.observe(story.querySelector(".instrument")!);
  if (document.fonts.status === "loading") {
    document.fonts.ready.then(() => {
      if (events.signal.aborted || !flow) return;
      flow.refreshFont();
      schedule();
    });
  }
  return {
    change,
    recolor,
    toggleMotion,
    dispose() {
      events.abort();
      delete story.dataset.sand;
      clearTimeout(resizing);
      cancelAnimationFrame(frame);
      observe.disconnect();
      points.geometry.dispose();
      material.dispose();
      renderer?.dispose();
    },
  };
}
