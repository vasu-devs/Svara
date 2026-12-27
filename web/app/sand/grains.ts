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
const pigment = ["fff6da", "29dfad", "ff3e81", "ff6020", "ffda26"];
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
  const ty = wide ? Math.max(0.34, 100 / h) : 0.49;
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
      // Feather around each label independently. On narrow phones there is
      // only one control at the bottom, so the rest of that edge stays full.
      const left = top ? 55 : w < 345 ? 0 : 90;
      const right = top ? 93 : 177;
      const corner = (distance: number, width: number) => {
        if (!width) return 1;
        const u = (distance - padding - width / 2) / (width / 2 + 29);
        const v = (edge - Math.max(30, h * 0.0165 + 23)) / 36;
        return clamp((u * u + v * v - 0.86) * 0.85);
      };
      const clear = Math.min(corner(px, left), corner(w - px, right));
      // A fine ridge at each node, a softer shoulder, and a few loose grains.
      const ridge = 1 / (1 + 430 * amplitude * amplitude) + 0.14 / (1 + 22 * amplitude * amplitude);
      sum += (0.014 + ridge + 0.16 * Math.exp(-20 * (r2 - 1.14) ** 2)) * title * title * clear;
      cdf[j * nx + i] = sum;
    }
  }
  const out = new Float32Array(n * 3);
  let seed = 7421 + mode;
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
      sorted[dst + 2] = out[3 * i + 2];
    }
  }
  return sorted;
}

const vertexShader = `
attribute vec3 target;
uniform vec2 extent;
uniform float phase, seconds, diameter, energy;
uniform vec3 trail[6];
varying vec3 dye;
void main() {
  float r = position.z;
  float s = fract(r * 113.7);
  float f = smoothstep(0., 1., (phase - .17*r) * 1.23);
  vec2 p = mix(position.xy, target.xy, f);
  vec2 dir = vec2(sin(53.*r),cos(53.*r));
  p += dir*(.016 + .21*s)*sin(f*3.14159);
  p += energy * dir * (.002 + s*.004)*sin(seconds*8.+55.*s);
  float impulse = 0.;
  vec2 normal = vec2(0.);
  for(int i=0; i<6; i++){
    vec2 d = p - trail[i].xy;
    float q = dot(d,d);
    float force = trail[i].z * max(0., 1.-q*8.);
    if(force > impulse) {
      impulse=force;
      normal=d*inversesqrt(q+.00008);
    }
  }
  p += impulse*impulse*(normal*(.16+.09*s) + .035*dir);
  gl_Position=vec4(p/extent,0.,1.);
  gl_PointSize=max(1., (.56 + 1.75*s*fract(91.*r))*diameter);
  float v=sin(p.x*1.9+1.)+cos(p.y*2.4-p.x)+(r-.5)*1.36;
  dye= (s<.085 || v< -1.25) ? vec3(1.,.965,.855) : v<-.6 ? vec3(.16,.875,.68) :
         v<.3 ? vec3(1.,.244,.51) : v<1.15 ? vec3(1.,.38,.125) : vec3(1.,.855,.149);
  dye *= .84 + .21*fract(r*37.);
}`;

const fragmentShader = `
varying vec3 dye;
void main() {
  vec2 d=gl_PointCoord-.5;
  float r=dot(d,d);
  if(r>.25) discard;
  gl_FragColor=vec4(dye*(1.09-.68*d.y-.32*d.x), 1.-smoothstep(.14,.25,r));
}`;

export function attach(canvas: HTMLCanvasElement, select: (mode: number) => void) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power" });
  const renderer = gl && new WebGLRenderer({ canvas, context: gl, alpha: false, antialias: false });
  const fallback = gl ? null : canvas.getContext("2d");
  canvas.dataset.motion = renderer ? "webgl" : "static";
  renderer?.setClearColor(0x1a29fa);
  const trail = Array.from({ length: 6 }, () => new Vector3());
  const uniforms = {
    extent: { value: new Vector2() },
    trail: { value: trail },
    phase: { value: 1 },
    seconds: { value: 0 },
    diameter: { value: 1 },
    energy: { value: 0 },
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
  let visible = true,
    switchAt = -2000,
    last = 0,
    wakeAt = 0,
    tail = 0;
  let destination: Float32Array = new Float32Array(0);
  const cache = new Map<number, Float32Array>();
  const duration = 1050;

  function drawFlat(data: Float32Array) {
    if (!fallback) return;
    fallback.fillStyle = "#1a29fa";
    fallback.fillRect(0, 0, canvas.width, canvas.height);
    const d = canvas.width / w;
    for (let i = 0; i < data.length; i += 3) {
      const x = data[i],
        y = data[i + 1],
        r = data[i + 2];
      const v = Math.sin(x * 1.9 + 1) + Math.cos(y * 2.4 - x) + (r - 0.5) * 1.36;
      fallback.fillStyle = "#" + pigment[v > 1.15 ? 4 : v > 0.3 ? 3 : v > -0.6 ? 2 : v > -1.25 ? 1 : 0];
      const size = d * (0.65 + 1.35 * r);
      fallback.fillRect((w / 2 + x * half) * d, (h / 2 - y * half) * d, size, size);
    }
  }

  function schedule() {
    if (renderer && !frame && visible && !document.hidden && !gl?.isContextLost()) {
      frame = requestAnimationFrame(draw);
    }
  }

  function draw(now: number) {
    frame = 0;
    if (!visible || document.hidden) return;
    const elapsed = Math.max(0, now - last);
    last = now;
    uniforms.phase.value = reduced.matches ? 1 : clamp((now - switchAt) / duration);
    uniforms.seconds.value = now * 0.001;
    uniforms.energy.value = reduced.matches ? 0 : clamp(1 - (now - wakeAt) / 1700);
    for (const item of trail) item.z = reduced.matches ? 0 : clamp(item.z - Math.min(65, elapsed) / 720);
    renderer?.render(scene, camera);
    if (uniforms.energy.value > 0 || uniforms.phase.value < 1) schedule();
  }

  function display(animate: boolean) {
    const start = destination;
    const values = cache.get(mode) ?? pattern(w, h, n, mode);
    cache.set(mode, values);
    destination = values;
    if (!renderer) return drawFlat(values);
    // Reuse the two buffers on repeated input. Nothing is uploaded per frame.
    const geometry = points.geometry;
    if (geometry.getAttribute("position")) {
      const from = geometry.getAttribute("position");
      const to = geometry.getAttribute("target");
      from.array.set(start);
      to.array.set(values);
      from.needsUpdate = to.needsUpdate = true;
    } else {
      geometry.setAttribute("position", new BufferAttribute(values.slice(), 3));
      geometry.setAttribute("target", new BufferAttribute(values.slice(), 3));
    }
    wakeAt = performance.now();
    switchAt = animate ? wakeAt : wakeAt - duration;
    schedule();
  }

  function change(step: number) {
    mode = (mode + step + modes.length) % modes.length;
    select(mode);
    display(true);
  }

  function resize() {
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    if (!width || !height || (w === width && h === height)) return;
    w = width;
    h = height;
    half = Math.min(w, h) / 2;
    const pixels = Math.min(devicePixelRatio || 1, 2, Math.sqrt(2800000 / (w * h)));
    const widthPx = Math.round(w * pixels),
      heightPx = Math.round(h * pixels);
    if (renderer) renderer.setSize(widthPx, heightPx, false);
    else {
      canvas.width = widthPx;
      canvas.height = heightPx;
    }
    n = Math.min(renderer ? 202000 : 43000, Math.max(32000, Math.round(w * h * (w > h ? 0.153 : 0.26))));
    uniforms.extent.value.set(w / (2 * half), h / (2 * half));
    uniforms.diameter.value = pixels * Math.sqrt((w * h) / n) * 0.88;
    cache.clear();
    points.geometry.dispose();
    points.geometry = new BufferGeometry();
    display(false);
  }

  let start: PointerEvent | undefined;
  function move(e: PointerEvent) {
    if (!renderer || reduced.matches || !e.isPrimary) return;
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left - w * 0.5) / half;
    const y = (h * 0.5 - e.clientY + rect.top) / half;
    const current = trail[tail];
    if (Math.hypot(x - current.x, y - current.y) > 0.055) tail = (tail + 1) % trail.length;
    trail[tail].set(x, y, e.buttons ? 1 : 0.82);
    wakeAt = performance.now();
    schedule();
  }
  function down(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0) return;
    start = e;
    canvas.setPointerCapture(e.pointerId);
    move(e);
  }
  function up(e: PointerEvent) {
    if (
      start &&
      start.pointerId === e.pointerId &&
      Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) < 7
    )
      change(1);
    start = undefined;
  }
  function cancel() {
    start = undefined;
  }
  const observe = new ResizeObserver(() => {
    clearTimeout(resizing);
    resizing = window.setTimeout(resize, 100);
  });
  const view = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) schedule();
  });
  const events = new AbortController();
  const options = { signal: events.signal };
  canvas.addEventListener("pointerdown", down, options);
  canvas.addEventListener("pointermove", move, options);
  canvas.addEventListener("pointerup", up, options);
  canvas.addEventListener("pointercancel", cancel, options);
  canvas.addEventListener("webglcontextrestored", schedule, options);
  reduced.addEventListener("change", schedule, options);
  document.addEventListener("visibilitychange", schedule, options);
  resize();
  observe.observe(canvas);
  view.observe(canvas);
  return {
    change,
    dispose() {
      events.abort();
      clearTimeout(resizing);
      cancelAnimationFrame(frame);
      observe.disconnect();
      view.disconnect();
      points.geometry.dispose();
      material.dispose();
      renderer?.dispose();
      cache.clear();
    },
  };
}
