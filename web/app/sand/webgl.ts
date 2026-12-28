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
import { screen4 } from "./dither";
import type { Sand } from "./engine";

const vertexShader = `
attribute vec2 lighting;
attribute vec3 pigment;
varying vec3 ink;
uniform vec2 size;
uniform float diameter;
uniform float focus;
varying float detail;
varying float tone;
varying float opacity;
void main() {
  // Nearby grains share a pressure sample. Give each its own stable
  // offset, size and facet on the GPU, without extra per-frame uploads.
  if (lighting.y <= 0.) {
    gl_Position = vec4(2., 2., 0., 1.);
    gl_PointSize = 1.;
    return;
  }
  // Five interleaved groups follow flow.ts. Tighten the footprint only
  // on the grille and type, keeping the wider scatter on the banks.
  int slot = gl_VertexID % 5;
  detail = slot < 4 ? focus : 0.;
  vec2 xy = position.xy;
  float seed = position.z;
  if (gl_InstanceID > 0) {
    vec3 offsets = fract(vec3(113.1, 79.3, 231.7) * seed + float(gl_InstanceID) * vec3(.319, .673, .513));
    offsets += dot(offsets, offsets.yzx + 27.1);
    offsets = fract((offsets.xxy + offsets.yzz) * offsets.zyx);
    seed = offsets.z;
    vec2 spread = vec2(min(14., min(size.x, size.y) * .019));
    vec2 fine = slot < 2 ? vec2(5., 2.45) : vec2(3.65);
    xy += (offsets.xy - .5) * mix(spread, fine, detail);
  }
  gl_Position = vec4(2.*xy.x/size.x - 1., 1. - 2.*xy.y/size.y, 0., 1.);
  float grit = fract(seed * 113.7) * fract(seed * 91.);
  gl_PointSize = max(1., (.67 + .81*grit)*diameter*mix(1., slot < 2 ? .87 : .95, detail));
  ink = pigment;
  tone = lighting.x + .24 * (fract(seed*41.) - .5);
  opacity = lighting.y;
}`;

// Dither only the grains. Each grain has a lit shoulder and a shaded edge.
const fragmentShader = `
uniform float cell;
varying float detail;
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
  ivec2 at = ivec2(gl_FragCoord.xy / max(1., round(mix(cell, 1., detail)))) & ivec2(3);

  float lit = clamp(tone - dot(d,vec2(.16,.24)), 0., 1.);
  // Keep gaps even under many overlapping grains. Bright facets
  // expose more of the 4×4 screen than the shaded side of each grain.
  if (screen4[at.y][at.x] > .31 + .42*lit + .22*detail) discard;
  vec3 color = multicolor ? ink * (.88 + .39*lit) : mix(lowInk, highInk, lit);
  gl_FragColor = vec4(color, min(1., 3.2*falloff)*opacity);
}`;


export function webgl(gl: WebGL2RenderingContext) {
  const renderer = new WebGLRenderer({ canvas: gl.canvas, context: gl, alpha: true, antialias: false });
  renderer.setClearAlpha(0);
  const uniforms = {
    size: { value: new Vector2() },
    multicolor: { value: false },
    diameter: { value: 1 },
    focus: { value: 0 },
    cell: { value: 1 },
    lowInk: { value: new Color() },
    highInk: { value: new Color() },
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

  return {
    palette(low: string, high: string, multicolor: boolean) {
      uniforms.multicolor.value = multicolor;
      uniforms.lowInk.value.set(low).convertLinearToSRGB();
      uniforms.highInk.value.set(high).convertLinearToSRGB();
    },
    resize(w: number, h: number, ratio: number, cell: number, diameter: number, copies: number, sand: Sand) {
      renderer.setSize(Math.round(w * ratio), Math.round(h * ratio), false);
      uniforms.cell.value = Math.max(1, Math.round(ratio * cell));
      uniforms.size.value.set(w, h);
      uniforms.diameter.value = diameter;
      points.geometry.dispose();
      points.geometry = new InstancedBufferGeometry();
      points.geometry.instanceCount = copies;
      points.geometry.setAttribute("pigment", new BufferAttribute(sand.colors, 3, true));
      points.geometry.setAttribute("position", new BufferAttribute(sand.positions, 3).setUsage(DynamicDrawUsage));
      points.geometry.setAttribute("lighting", new BufferAttribute(sand.lighting, 2, true).setUsage(DynamicDrawUsage));
    },
    paint(count: number, focus: number, repaintInk: boolean) {
      if (repaintInk) points.geometry.getAttribute("pigment").needsUpdate = true;
      points.geometry.setDrawRange(0, count);
      for (const name of ["position", "lighting"]) points.geometry.getAttribute(name).needsUpdate = true;
      uniforms.focus.value = focus;
      renderer.render(scene, camera);
    },
    dispose() {
      points.geometry.dispose();
      material.dispose();
      renderer.dispose();
    },
  };
}
