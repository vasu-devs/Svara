import {
  BufferAttribute,
  BufferGeometry,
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
const blue = 0x172cc0;
// One ordered screen for both drawing paths, anchored in device pixels.
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const pigment = [0xffa645, 0xffcf71, 0xffefd1].map(pixel);
const clamp = (x: number) => Math.max(0, Math.min(1, x));

function pattern(w: number, h: number, n: number, mode: number) {
  const half = Math.min(w, h) / 2,
    wide = w / h >= 1.15;
  const [m, k, sign] = modes[mode];
  const factor = (Math.PI / 2) * (wide ? 0.92 : 1.03);
  const nx = Math.ceil((240 * w) / (2 * half)),
    ny = Math.ceil((240 * h) / (2 * half));
  // Sample the equilibrium density once. It replaces the original 170-frame
  // warm-up, so first paint and reduced motion both show a settled pattern.
  const cdf = new Float64Array(nx * ny);
  const a = new Float32Array(nx),
    b = new Float32Array(nx);
  const tx = wide ? Math.max(0.71, 0.45 * Math.min(w / h, 1.6)) : 0.86;
  const ty = wide ? Math.max(0.34, 122 / h) : 0.49;
  for (let x = 0; x < nx; x++) {
    const f = ((((x + 0.5) / nx - 0.5) * w) / half) * factor;
    a[x] = Math.cos(f * m);
    b[x] = Math.cos(f * k);
  }
  let sum = 0;
  for (let j = 0; j < ny; j++) {
    const py = ((j + 0.5) * h) / ny;
    const y = (h / 2 - py) / half;
    const fm = Math.cos(y * factor * m),
      fk = Math.cos(y * factor * k);
    const edge = Math.min(py, h - py);
    for (let i = 0; i < nx; i++) {
      const px = ((i + 0.5) * w) / nx;
      const x = (px - w / 2) / half;
      const amplitude = Math.abs(a[i] * fk + sign * b[i] * fm);
      const r2 = (x / tx) ** 2 + (y / ty) ** 2;
      const title = clamp((r2 - 0.78) * 2.55);
      const padding = Math.max(18, 0.03 * w);
      const top = py < h / 2;
      // Protect each control independently, including the centered demo link.
      const left = top ? 64 : 95;
      const right = top ? 104 : w <= 500 ? 110 : 180;
      const corner = (distance: number, width: number) => {
        if (!width) return 1;
        const u = (distance - padding - width / 2) / (width / 2 + 29);
        const v = (edge - Math.max(30, h * 0.0165 + 23)) / 36;
        return clamp((u * u + v * v - 0.86) * 0.85);
      };
      const center = top || w <= 630 ? 1 : corner(Math.abs(px - w / 2) + padding + 55, 110);
      const clear = Math.min(corner(px, left), corner(w - px, right), center);
      // A fine ridge at each node, a softer shoulder, and a few loose grains.
      const ridge = 1 / (1 + 430 * amplitude * amplitude) + 0.085 / (1 + 25 * amplitude * amplitude);
      sum += (0.0038 + ridge + 0.105 * Math.exp(-20 * (r2 - 1.14) ** 2)) * title * title * clear;
      cdf[j * nx + i] = sum;
    }
  }
  const out = new Float32Array(n * 3);
  let seed = 7421;
  function random() {
    return (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  }
  let cell = 0;
  for (let i = 0; i < n; i++) {
    const sample = (sum * (i + random())) / n;
    while (cell < cdf.length - 1 && cdf[cell] < sample) cell++;
    out[3 * i] = ((((cell % nx) + random()) / nx - 0.5) * w) / half;
    out[3 * i + 1] = ((0.5 - (Math.floor(cell / nx) + random()) / ny) * h) / half;
    out[3 * i + 2] = random();
  }
  // Keep movement local between patterns. Sorted strata across the plate
  // match left-to-left and right-to-right instead of sweeping across the text.
  const sorted = new Float32Array(n * 3);
  const bins = new Uint32Array(256);
  const column = (i: number) => Math.min(255, Math.floor((0.5 + (out[3 * i] * half) / w) * 256));
  for (let start = 0; start < n; start += 5000) {
    const end = Math.min(start + 5000, n);
    bins.fill(0);
    for (let i = start; i < end; i++) bins[column(i)]++;
    let offset = start;
    for (let i = 0; i < bins.length; i++) {
      const size = bins[i];
      bins[i] = offset;
      offset += size;
    }
    for (let i = start; i < end; i++) {
      const dst = 3 * bins[column(i)]++;
      sorted[dst] = out[3 * i];
      sorted[dst + 1] = out[3 * i + 1];
      // Keep each grain's size and scattering direction fixed across modes.
      sorted[dst + 2] = out[dst + 2];
    }
  }
  return sorted;
}

const vertexShader = `
attribute vec3 target;
uniform vec2 extent;
uniform float phase, diameter, spread, gutter, travel, beat;
uniform vec3 trail[8], strokes[8];
uniform vec3 ripple;
varying float tone;
varying float opacity;
void main() {
  float r = position.z;
  float s = fract(r * 113.7);
  float f = smoothstep(0., 1., (phase - .17*r) * 1.23);
  vec2 p = f >= 1. ? target.xy : mix(position.xy, target.xy, f);
  vec2 dir = vec2(sin(53.*r),cos(53.*r));
  p += dir*(.016 + .21*s)*sin(f*3.14159);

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
  float impulse = 0.;
  vec2 normal = vec2(0.), sweep = vec2(0.);
  for(int i=0; i<8; i++){
    if (trail[i].z <= 0.) continue;
    vec2 d = p - trail[i].xy;
    vec2 delta = strokes[i].xy * strokes[i].z;
    float along = clamp(dot(d,delta)/max(dot(delta,delta),.00001),0.,1.);
    d -= delta*along;
    float q = dot(d,d);
    float force = trail[i].z * max(0.,1.-q*7.6);
    if(force > impulse) {
      impulse=force;
      normal=d*inversesqrt(q+.00004);
      sweep=-delta*inversesqrt(dot(delta,delta)+.012);
    }
  }
  vec2 push = normal*(.14+.095*s) + .034*dir + sweep*(.085+.04*r);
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
  gl_PointSize=max(1., (.86 + 2.22*s*fract(91.*r))*diameter*(1.-.14*spread));
  tone = clamp(.48 + .23*sin(p.x*2.+1.) + .20*cos(p.y*2.4-p.x) + (r-.5)*.44,0.,1.);
  opacity=mix(1.,reveal,smoothstep(.7,1.,spread));
}`;

// Quantize ink coverage and colour against the same 4×4 Bayer threshold.
// Empty space, text and controls never pass through the particle shader.
const fragmentShader = `
uniform float cell;
varying float tone;
varying float opacity;
const mat4 screen4 = mat4(${bayer.map((v) => v + ".").join(",")});
void main() {
  vec2 d = gl_PointCoord - .5;
  float r = dot(d,d);
  if (r > .25) discard;
  ivec2 at = ivec2(gl_FragCoord.xy / cell) & ivec2(3);
  float rank = (screen4[at.y][at.x]+.5)/16.;
  float coverage = opacity * (.63+.24*tone) * (1.-smoothstep(.02,.25,r));
  if (coverage < rank) discard;
  float level = floor(2.*tone + rank);
  vec3 ink = level < 1. ? vec3(1.,.65,.27) : level < 2. ? vec3(1.,.81,.44) : vec3(1.,.94,.82);
  gl_FragColor = vec4(ink,1.);
}`;

export function attach(canvas: HTMLCanvasElement, select: (mode: number) => void) {
  const story = document.querySelector<HTMLElement>(".story")!;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power" });
  const renderer = gl && new WebGLRenderer({ canvas, context: gl, alpha: false, antialias: false });
  const fallback = gl ? null : canvas.getContext("2d");
  canvas.dataset.motion = renderer ? "webgl" : "2d";
  renderer?.setClearColor(blue);

  const trail = Array.from({ length: 8 }, () => new Vector3());
  const strokes = Array.from({ length: trail.length }, () => new Vector3());
  const touched = new Float64Array(trail.length).fill(-Infinity);
  const uniforms = {
    extent: { value: new Vector2() },
    trail: { value: trail },
    strokes: { value: strokes },
    ripple: { value: new Vector3(0, 0, 1) },
    phase: { value: 1 },
    diameter: { value: 1 },
    cell: { value: 1 },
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
  let switchAt = -Infinity,
    rippleAt = -Infinity,
    wordAt = -Infinity;
  let movedAt = -Infinity;
  let tail = 0,
    hovering = false;
  let destination: Float32Array = new Float32Array(0);
  const cache = new Map<number, Float32Array>();
  const duration = 1000;

  // Reuse one image and blit once per frame. Thousands of individual fillRect
  // calls and fill style changes make the software path slow during a swipe.
  let image: ImageData | undefined;
  let pixels: Uint32Array | undefined;
  const background = pixel(blue);
  function drawFlat() {
    if (!fallback || !image || !pixels) return;
    const data = destination,
      spread = uniforms.spread.value;
    pixels.fill(background);
    const width = image.width,
      height = image.height;
    const d = width / w;
    const cell = uniforms.cell.value;
    const border = uniforms.gutter.value * half;
    const finger = trail[tail];
    const sx = strokes[tail].x * strokes[tail].z,
      sy = strokes[tail].y * strokes[tail].z;
    const lengthSquared = Math.max(0.00001, sx * sx + sy * sy);
    for (let i = 0; i < data.length; i += 3) {
      let x = data[i],
        y = data[i + 1];
      const r = data[i + 2];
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
        const force = (Math.max(0, 1 - q * 8) ** 2 * finger.z * (0.14 + 0.09 * r)) / Math.sqrt(q + 0.00004);
        x += dx * force * (spread === 1 ? Math.min(1, (border / half) * 1.35) : 1);
        y += dy * force;
      }
      if (spread === 1 && Math.abs(x) * half < w * 0.5 - border) continue;
      const px = Math.floor((w / 2 + x * half) * d);
      const py = Math.floor((h / 2 - y * half) * d);
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const intensity = clamp(0.48 + 0.23 * Math.sin(x * 2 + 1) + 0.2 * Math.cos(y * 2.4 - x) + (r - 0.5) * 0.44);
      const size = Math.max(1, Math.round(d * (1.1 + 2.35 * r)));
      for (let row = py; row < Math.min(height, py + size); row++) {
        const band = (Math.floor((height - 1 - row) / cell) & 3) * 4;
        for (let col = px; col < Math.min(width, px + size); col++) {
          const rank = (bayer[band + (Math.floor(col / cell) & 3)] + 0.5) / 16;
          if (rank < 0.49 + r * 0.35) pixels[row * width + col] = pigment[Math.floor(2 * intensity + rank)];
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
    uniforms.phase.value = still || !renderer ? 1 : clamp((now - switchAt) / duration);
    uniforms.ripple.value.z = still || !renderer ? 1 : clamp((now - rippleAt) / 700);
    const pulse = still || !renderer ? 1 : clamp((now - wordAt) / 440);
    uniforms.beat.value = Math.sin(pulse * Math.PI) * (1 - pulse);
    let active = false;
    for (let i = 0; i < trail.length; i++) {
      const held = i === tail && hovering;
      const age = now - touched[i];
      const t = clamp((age - 40) / 720);
      const fade = 1 - t * t * (3 - 2 * t);
      trail[i].z = still ? 0 : held ? 1 : fade;
      strokes[i].z = still ? 0 : clamp(1 - (now - (held ? movedAt : touched[i])) / 430);
      if ((!held && trail[i].z > 0) || (held && strokes[i].z > 0)) active = true;
    }
    if (renderer) renderer.render(scene, camera);
    else drawFlat();
    if (active || pulse < 1 || uniforms.phase.value < 1 || uniforms.ripple.value.z < 1) schedule();
  }

  function display(animate: boolean) {
    const start = destination;
    const values = cache.get(mode) ?? pattern(w, h, n, mode);
    cache.set(mode, values);
    destination = values;
    if (renderer) {
      // Keep the buffers on the GPU. Only pattern changes upload new positions.
      const geometry = points.geometry;
      if (geometry.getAttribute("position")) {
        const from = geometry.getAttribute("position"),
          to = geometry.getAttribute("target");
        from.array.set(start);
        to.array.set(values);
        from.needsUpdate = to.needsUpdate = true;
      } else {
        geometry.setAttribute("position", new BufferAttribute(values.slice(), 3));
        geometry.setAttribute("target", new BufferAttribute(values.slice(), 3));
      }
    }
    switchAt = animate ? performance.now() : -Infinity;
    schedule();
  }

  function change(step: number) {
    mode = (mode + step + patternCount) % patternCount;
    select(mode);
    display(true);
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
    const ratio = Math.min(devicePixelRatio || 1, 2, Math.sqrt(2800000 / (w * h)));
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
    uniforms.cell.value = Math.max(1, Math.round(ratio * (w < 600 ? 1.35 : 1.85)));
    uniforms.extent.value.set(w / (2 * half), h / (2 * half));
    uniforms.diameter.value = ratio * Math.sqrt((w * h) / n) * 0.84;
    cache.clear();
    points.geometry.dispose();
    points.geometry = new BufferGeometry();
    display(false);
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
  reduced.addEventListener("change", cancel, options);
  document.addEventListener("visibilitychange", cancel, options);
  resize();
  observe.observe(canvas);
  return {
    change,
    dispose() {
      events.abort();
      clearTimeout(resizing);
      cancelAnimationFrame(frame);
      observe.disconnect();
      points.geometry.dispose();
      material.dispose();
      renderer?.dispose();
      cache.clear();
    },
  };
}
