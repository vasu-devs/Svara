import {
  BufferAttribute,
  BufferGeometry,
  Color,
  OrthographicCamera,
  Points,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";

// The original plate's (3,5) mode first. Grains collect where the two
// standing waves cancel each other. All distances use half the short side.
const modes = [
  [3, 5, 1],
  [2, 4, -1],
  [2, 5, 1],
  [3, 6, -1],
];
export const patternCount = modes.length;
// Canvas 2D reads RGBA bytes. Pack one word per grain in native byte order.
function pixel(rgb: number) {
  return new Uint32Array(new Uint8Array([rgb >>> 16, rgb >>> 8, rgb, 255]).buffer)[0];
}
// One ordered screen for both drawing paths, anchored in device pixels.
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
// Low ranks take colour first. Overlapping grains fill in the rest of the screen.
const weights = bayer.map((v) => 2 ** (0.95 - 0.61 * (v + 0.5)));
const attributes = ["position", "second", "third", "fourth"];
const clamp = (x: number) => Math.max(0, Math.min(1, x));

function pattern(w: number, h: number, n: number, mode: number) {
  const half = Math.min(w, h) / 2,
    wide = w / h >= 1.15;
  const [m, k, sign] = modes[mode];
  const factor = (Math.PI / 2) * (wide ? 0.92 : 1.03);
  // Match grains by angle around the title and distance along the same ray.
  // Equal probability samples in each mode move together, without row seams.
  const rays = 1024, steps = 192;
  const turn = (2 * Math.PI) / rays;
  const angles = new Float64Array(rays + 1);
  const radii = new Float32Array(rays * (steps + 1));
  const limit = (theta: number) =>
    Math.min(w / Math.abs(Math.cos(theta)), h / Math.abs(Math.sin(theta))) / (2 * half);
  // The title scales with the short edge, but the download keeps a tap-sized footprint.
  const tx = wide ? Math.max(0.76, 350 / h) : 0.91;
  const ty = wide ? 0.35 + 94 / h : Math.max(0.5, 0.37 + 108 / w);
  const padding = Math.max(18, 0.03 * w);
  const topY = Math.max(30, h * 0.0165 + 23);
  function corner(distance: number, width: number, edge: number) {
    const u = (distance - padding - width / 2) / (width / 2 + 29);
    const v = (edge - topY) / 36;
    return clamp((u * u + v * v - 0.86) * 0.85);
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
      const title = clamp((r2 - 0.78) * 2.55);
      const left = corner(px, y > 0 ? 64 : 95, edge);
      const right = corner(w - px, y > 0 ? 104 : w <= 500 ? 139 : 175, edge);
      const center = y > 0 || w <= 630 ? 1 : corner(Math.abs(px - w / 2) + padding + 55, 110, edge);
      const ridge = 1 / (1 + 430 * amplitude * amplitude) + 0.085 / (1 + 25 * amplitude * amplitude);
      const density = 0.0038 + ridge + 0.105 * Math.exp(-20 * (r2 - 1.14) ** 2);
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
attribute vec3 second, third, fourth;
uniform vec4 blend;
uniform float clock;
uniform vec2 extent;
uniform float diameter, spread, gutter, travel, beat;
uniform vec3 trail[8], strokes[8];
uniform vec3 ripple;
varying float tone;
varying float opacity;
void main() {
  float r = position.z;
  float s = fract(r * 113.7);
  // A grain keeps its identity through the whole cycle, even when interrupted.
  vec2 p = position.xy*blend.x + second.xy*blend.y + third.xy*blend.z + fourth.xy*blend.w;
  vec2 dir = vec2(sin(53.*r),cos(53.*r));
  p += .036 * sin(5.*p.yx) * sin(clock*vec2(.94,-.71));
  p += .006 * dir * sin(clock*1.7) * cos(7.*p.x+4.*p.y+3.*s);

  // Part the same plate to make a reading column. Crop the far side
  // of each fold instead of squeezing every grain into a narrow margin.
  float side = sign(p.x);
  float bend = .12*sin(4.*p.y+side*travel) + .07*cos(p.y*8.-side*2.-travel);
  // Sample the outer lobes. The center of the opening has no grains and
  // would leave a long dead zone down both sides on a narrow screen.
  float offset = min(.76,extent.x*.72);
  float bank = gutter*(.78 + bend) - (abs(p.x)-offset)*clamp(gutter*1.25,.46,1.05);
  float lift = .09*sin(p.x*5.+side+travel) + .15*sin(travel+side);
  vec2 edge = vec2(side*(extent.x-bank), p.y*1.19+lift);
  float drift = 4.*spread*(1.-spread);
  // Vary the release time of individual grains along the parting line.
  float part = clamp(spread + drift*(r-.5)*.55, 0., 1.);
  p = mix(p,edge,part) + dir*drift*(.025+.12*s);
  p.y += 2.*extent.y*travel*(1.-smoothstep(.18,.68,travel));
  if (abs(p.x)>extent.x+.44 || abs(p.y)>extent.y+.44) {
    gl_Position=vec4(2.,2.,0.,1.);
    gl_PointSize=1.;
    return;
  }
  p += dir * beat * (.008 + .032*s);

  // The closest point on each recent stroke pushes grains along its entire
  // length, even when the browser delivers two far-apart pointer samples.
  float impulse = 0., total = 0.;
  vec2 normal = vec2(0.), sweep = vec2(0.);
  for(int i=0; i<8; i++){
    if (trail[i].z <= 0.) continue;
    vec2 d = p - trail[i].xy;
    vec2 delta = strokes[i].xy * strokes[i].z;
    float along = clamp(dot(d,delta)/max(dot(delta,delta),.00001),0.,1.);
    d -= delta*along;
    float q = dot(d,d);
    float force = trail[i].z * max(0.,1.-q*7.6);
    if (force <= 0.) continue;
    // Blend overlapping strokes so a change of direction doesn't flip the normal.
    float weight = force*force*force*force;
    impulse = max(impulse, force);
    total += weight;
    normal += weight*d*inversesqrt(q+.0012);
    sweep -= weight*delta*inversesqrt(dot(delta,delta)+.012);
  }
  vec2 push = (normal*(.14+.095*s) + sweep*(.085+.04*r))/max(total,.00001) + .021*dir;
  // Side strokes slide along the margin, leaving room for the reading column.
  push.x *= mix(1.,min(1.,gutter*1.35),spread);
  push.y *= 1.+.35*spread;
  p += impulse*impulse*push;
  if(ripple.z<1.) {
    vec2 d = p-ripple.xy;
    float dist = length(d);
    float wave = max(0.,1.-abs(dist-ripple.z*.78)*7.);
    p += (1.-ripple.z)*wave*wave*(.085*d/(dist+.001)+dir*.035);
  }
  if(spread==1. && impulse>0.) {
    float depth=extent.x-abs(p.x);
    if(depth<0. && depth>-.16*impulse) p.x=side*(extent.x+depth);
  }
  // A drag in the margins can't cover the instructions or download targets.
  float allowed = min(extent.x, gutter*(.87+bend*.34) + .009);
  float reveal = smoothstep(0., min(.235,allowed*.55), abs(p.x)-extent.x+allowed);
  gl_Position=vec4(p/extent,0.,1.);
  gl_PointSize=max(1., (2.55 + 1.13*s)*diameter*(1.-.14*spread));
  tone = clamp(.48 + .23*sin(p.x*2.+1.) + .20*cos(p.y*2.4-p.x) + (r-.5)*.18,0.,1.);
  opacity=mix(1.,reveal,smoothstep(.7,1.,spread));
}`;

// Accumulate soft, overlapping grains on the fixed Bayer grid in one pass.
// Empty space, text and controls never pass through the particle shader.
const fragmentShader = `
uniform float cell;
uniform vec3 lowInk, highInk;
varying float tone;
varying float opacity;
const mat4 screen4 = mat4(${weights.map((v) => v.toFixed(6)).join(",")});
void main() {
  vec2 d = gl_PointCoord - .5;
  float r = dot(d,d);
  if (r > .25) discard;
  ivec2 at = ivec2(gl_FragCoord.xy / cell) & ivec2(3);
  float weight = screen4[at.y][at.x];
  float falloff = 1. - 4.*r;
  float coverage = min(1., weight*opacity*falloff*falloff);
  vec3 ink = mix(lowInk, highInk, tone);
  gl_FragColor = vec4(ink,coverage);
}`;

export function attach(canvas: HTMLCanvasElement, select: (mode: number) => void) {
  const story = document.querySelector<HTMLElement>(".story")!;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power" });
  const renderer = gl && new WebGLRenderer({ canvas, context: gl, alpha: false, antialias: false });
  const fallback = gl ? null : canvas.getContext("2d");
  canvas.dataset.motion = renderer ? "webgl" : "2d";
  // WebGL and Canvas 2D use the same sRGB hex values as the page.
  const style = getComputedStyle(canvas);
  const swatch = (name: string) => new Color(style.getPropertyValue(name).trim());
  const ground = swatch("--ground").getHex();
  const low = swatch("--grain-low").convertLinearToSRGB();
  const high = swatch("--grain-high").convertLinearToSRGB();
  renderer?.setClearColor(ground);

  const trail = Array.from({ length: 8 }, () => new Vector3());
  const strokes = Array.from({ length: trail.length }, () => new Vector3());
  const touched = new Float64Array(trail.length).fill(-Infinity);
  const blend = new Float32Array([1, 0, 0, 0]);
  const uniforms = {
    extent: { value: new Vector2() },
    trail: { value: trail },
    strokes: { value: strokes },
    ripple: { value: new Vector3(0, 0, 1) },
    blend: { value: blend },
    clock: { value: 0 },
    diameter: { value: 1 },
    cell: { value: 1 },
    lowInk: { value: low },
    highInk: { value: high },
    travel: { value: 0 },
    spread: { value: 0 },
    gutter: { value: 0 },
    beat: { value: 0 },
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

  let w = 0,
    h = 0,
    half = 1,
    mode = 0,
    n = 0,
    frame = 0,
    resizing = 0;
  let rippleAt = -Infinity,
    wordAt = -Infinity;
  let movedAt = -Infinity;
  let tail = 0,
    hovering = false;
  let patterns: Float32Array[] = [];
  let playing = true;
  let manual = false;
  let next = 1;
  let elapsed = 0;
  let previous = 0;
  const start = blend.slice();

  function transition(index: number, byHand: boolean) {
    // Restart from the displayed mix, including after a second click mid-morph.
    start.set(blend);
    elapsed = 0;
    next = index;
    manual = byHand;
  }

  function advance(delta: number) {
    elapsed += delta;
    const time = clamp(elapsed / (manual ? 1100 : 6800));
    const f = time * time * (3 - 2 * time);
    for (let i = 0; i < patternCount; i++) blend[i] = start[i] * (1 - f);
    blend[next] += f;
    if (time === 1) {
      if (!manual) {
        mode = next;
        select(mode);
      }
      transition((mode + 1) % patternCount, false);
    }
  }

  // Reuse one image and blit once per frame. Thousands of individual fillRect
  // calls and fill style changes make the software path slow during a swipe.
  let image: ImageData | undefined;
  let pixels: Uint32Array | undefined;
  const background = pixel(ground);
  function drawFlat() {
    if (!fallback || !image || !pixels) return;
    const [a, b, c, d] = patterns;
    const spread = uniforms.spread.value;
    const swayX = 0.036 * Math.sin(uniforms.clock.value * 0.94);
    const swayY = 0.036 * Math.sin(uniforms.clock.value * -0.71);
    pixels.fill(background);
    const width = image.width,
      height = image.height;
    const rgba = image.data;
    const diameter = uniforms.diameter.value * (1 - 0.14 * spread);
    const border = uniforms.gutter.value * half;
    const finger = trail[tail];
    const sx = strokes[tail].x * strokes[tail].z,
      sy = strokes[tail].y * strokes[tail].z;
    const lengthSquared = Math.max(0.00001, sx * sx + sy * sy);
    for (let i = 0; i < a.length; i += 3) {
      const j = i + 1;
      let x = a[i] * blend[0] + b[i] * blend[1] + c[i] * blend[2] + d[i] * blend[3];
      let y = a[j] * blend[0] + b[j] * blend[1] + c[j] * blend[2] + d[j] * blend[3];
      const r = a[i + 2];
      x += swayX * Math.sin(5 * y);
      y += swayY * Math.sin(5 * x);
      y += (h / half) * Math.min(0.5, uniforms.travel.value) * (1 - spread);
      const margin =
        border * (0.78 + 0.15 * Math.sin(4 * y)) - (Math.abs(x) - Math.min(0.76, (w * 0.36) / half)) * half * 0.76;
      x += ((Math.sign(x) * (w * 0.5 - margin)) / half - x) * spread;
      if (Math.abs(x) * half > w * 0.5 + half * 0.3) continue;
      if (finger.z) {
        const along = clamp(((x - finger.x) * sx + (y - finger.y) * sy) / lengthSquared);
        const dx = x - finger.x - sx * along,
          dy = y - finger.y - sy * along;
        const q = dx * dx + dy * dy;
        const force = (Math.max(0, 1 - q * 8) ** 2 * finger.z * (0.14 + 0.09 * r)) / Math.sqrt(q + 0.0012);
        x += dx * force * (spread === 1 ? Math.min(1, (border / half) * 1.35) : 1);
        y += dy * force;
      }
      if (spread === 1 && Math.abs(x) * half < w * 0.5 - border) continue;
      const px = (0.5 + (x * half) / w) * width;
      const py = (0.5 - (y * half) / h) * height;
      const radius = diameter * (1.275 + 0.565 * r);
      if (px < -radius || py < -radius || px > width + radius || py > height + radius) continue;
      const tone = clamp(0.48 + 0.23 * Math.sin(x * 2 + 1) + 0.2 * Math.cos(y * 2.4 - x) + (r - 0.5) * 0.18);
      const red = 255 * (low.r + (high.r - low.r) * tone);
      const green = 255 * (low.g + (high.g - low.g) * tone);
      const blue = 255 * (low.b + (high.b - low.b) * tone);
      for (let row = Math.max(0, Math.floor(py - radius)); row < Math.min(height, py + radius); row++) {
        const band = ((height - 1 - row) & 3) * 4;
        const dy = (row + 0.5 - py) / radius;
        for (let col = Math.max(0, Math.floor(px - radius)); col < Math.min(width, px + radius); col++) {
          const dx = (col + 0.5 - px) / radius;
          const falloff = 1 - dx * dx - dy * dy;
          if (falloff <= 0) continue;
          const alpha = Math.min(1, weights[band + (col & 3)] * falloff * falloff);
          const k = (row * width + col) * 4;
          rgba[k] += (red - rgba[k]) * alpha;
          rgba[k + 1] += (green - rgba[k + 1]) * alpha;
          rgba[k + 2] += (blue - rgba[k + 2]) * alpha;
        }
      }
    }
    fallback.putImageData(image, 0, 0);
  }

  function schedule() {
    if (!frame && !document.hidden && !gl?.isContextLost()) frame = requestAnimationFrame(draw);
  }

  function draw(now: number) {
    frame = 0;
    if (document.hidden) return;
    const still = reduced.matches;
    const travel = Math.max(0, window.scrollY / h);
    const t = clamp(travel / 0.68);
    uniforms.spread.value = still ? Number(travel > 0.42) : t * t * (3 - 2 * t);
    uniforms.travel.value = still ? 0 : travel;
    // Time only advances on screen. A hidden tab cannot skip across patterns.
    const cycle = !still && playing && travel < 0.68;
    const delta = Math.min(90, Math.max(0, now - previous));
    previous = now;
    if (cycle) uniforms.clock.value += delta / 1000;
    if (cycle || manual) advance(delta);
    uniforms.ripple.value.z = still || !renderer ? 1 : clamp((now - rippleAt) / 700);
    const pulse = still || !renderer ? 1 : clamp((now - wordAt) / 440);
    uniforms.beat.value = Math.sin(pulse * Math.PI) * (1 - pulse);
    let active = false;
    for (let i = 0; i < trail.length; i++) {
      const held = i === tail && hovering;
      const age = now - touched[i];
      const t = clamp((age - 20) / 820);
      const fade = 1 - t * t * (3 - 2 * t);
      trail[i].z = still ? 0 : held ? 1 : fade;
      const shrink = clamp((now - (held ? movedAt : touched[i])) / 520);
      strokes[i].z = still ? 0 : 1 - shrink * shrink * (3 - 2 * shrink);
      if ((!held && trail[i].z > 0) || (held && strokes[i].z > 0)) active = true;
    }
    if (renderer) renderer.render(scene, camera);
    else drawFlat();
    if (cycle || manual || active || pulse < 1 || uniforms.ripple.value.z < 1) schedule();
  }

  function settle() {
    blend.fill(0);
    blend[mode] = 1;
    uniforms.clock.value = 0;
    transition((mode + 1) % patternCount, false);
    cancel();
  }

  function change(step: number) {
    mode = (mode + step + patternCount) % patternCount;
    select(mode);
    if (reduced.matches) return settle();
    transition(mode, true);
    schedule();
  }

  function play(value: boolean) {
    playing = value;
    previous = performance.now();
    schedule();
  }

  function resize() {
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    if (!width || !height) return;
    half = Math.min(width, height) / 2;
    uniforms.gutter.value = Math.max(12, story.getBoundingClientRect().left - 6) / half;
    if (w === width && h === height) return schedule();
    w = width;
    h = height;
    const cell = w < 600 ? 2.2 : 3.2;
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
    n = Math.min(renderer ? 202000 : 32000, Math.max(26000, Math.round(w * h * (w > h ? 0.153 : 0.26))));
    uniforms.cell.value = Math.max(1, Math.round(ratio * cell));
    uniforms.extent.value.set(w / (2 * half), h / (2 * half));
    uniforms.diameter.value = ratio * Math.sqrt((w * h) / n) * 0.84;
    patterns = modes.map((_, index) => pattern(w, h, n, index));
    points.geometry.dispose();
    points.geometry = new BufferGeometry();
    if (renderer) {
      patterns.forEach((data, index) => points.geometry.setAttribute(attributes[index], new BufferAttribute(data, 3)));
    }
    schedule();
  }

  let tap: PointerEvent | undefined;
  function control(e: PointerEvent) {
    return e.target instanceof Element && e.target.closest("a,button,input,textarea,pre,code");
  }
  function leave() {
    if (hovering) {
      touched[tail] = performance.now();
      strokes[tail].multiplyScalar(strokes[tail].z);
    }
    hovering = false;
    schedule();
  }
  function move(e: PointerEvent) {
    if (!e.isPrimary) return;
    if (tap && Math.hypot(e.clientX - tap.clientX, e.clientY - tap.clientY) > 7) tap = undefined;
    if (reduced.matches) return;
    if (control(e)) {
      if (hovering) leave();
      return;
    }
    const x = (e.clientX - w * 0.5) / half;
    const y = (h * 0.5 - e.clientY) / half;
    if (uniforms.spread.value === 1 && Math.abs(x) < uniforms.extent.value.x - uniforms.gutter.value - 0.38) {
      if (hovering) leave();
      return;
    }
    const current = trail[tail];
    if (hovering && x === current.x && y === current.y) return;
    const now = performance.now();
    const dx = current.x - x,
      dy = current.y - y;
    const sweeping = hovering && now - movedAt < 190;
    if (hovering) {
      touched[tail] = now;
      strokes[tail].multiplyScalar(strokes[tail].z);
    }
    tail = (tail + 1) % trail.length;
    strokes[tail].set(sweeping ? dx : 0, sweeping ? dy : 0, 1);
    hovering = true;
    trail[tail].set(x, y, 1);
    movedAt = touched[tail] = now;
    schedule();
  }
  function down(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0 || control(e)) return;
    if (e.target instanceof Element && e.target.closest("#intro")) tap = e;
    move(e);
    if (hovering) {
      rippleAt = performance.now();
      uniforms.ripple.value.copy(trail[tail]);
      schedule();
    }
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
  function word() {
    if (!renderer || window.scrollY > h * 1.7 || window.scrollY < h * 0.42 || reduced.matches) return;
    wordAt = performance.now();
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
  window.addEventListener("svara:word", word, options);
  document.documentElement.addEventListener("pointerleave", cancel, options);
  canvas.addEventListener("webglcontextrestored", schedule, options);
  reduced.addEventListener("change", settle, options);
  document.addEventListener("visibilitychange", cancel, options);
  resize();
  observe.observe(canvas);
  return {
    change,
    play,
    dispose() {
      events.abort();
      clearTimeout(resizing);
      cancelAnimationFrame(frame);
      observe.disconnect();
      points.geometry.dispose();
      material.dispose();
      renderer?.dispose();
      patterns = [];
    },
  };
}
