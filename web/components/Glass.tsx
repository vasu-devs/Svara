"use client";

import { useEffect, useRef, type RefObject } from "react";
import { Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, WebGLRenderer } from "three";
import { loudness, phraseMs } from "./voice";

// The second launch study. Each vertical rib refracts a slightly different
// part of the spectrum. A new voice sample pushes the light up from below.
const fragmentShader = `
uniform vec2 size;
uniform float time;
uniform float energy[44];
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x*p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.-2.*f);
  return mix(mix(hash(i), hash(i+vec2(1.,0.)), f.x),
             mix(hash(i+vec2(0.,1.)), hash(i+1.), f.x), f.y);
}
float cloud(vec2 p) {
  float a = .5, s = 0.;
  for(int i=0; i<4; i++) {
    s += a*noise(p);
    p = mat2(1.6,1.2,-1.2,1.6)*p;
    a *= .5;
  }
  return s;
}
vec3 spectrum(float t) {
  vec3 a=vec3(1.,.93,.72), b=vec3(1.,.66,.05), c=vec3(1.,.27,.10),
       d=vec3(1.,.22,.55), e=vec3(.45,.20,.98), f=vec3(.08,.25,.98), k=vec3(.03,.07,.42);
  t = clamp(t,0.,1.)*6.;
  return t<1. ? mix(a,b,t) : t<2. ? mix(b,c,t-1.) : t<3. ? mix(c,d,t-2.) :
         t<4. ? mix(d,e,t-3.) : t<5. ? mix(e,f,t-4.) : mix(f,k,t-5.);
}
void main() {
  vec2 uv = gl_FragCoord.xy / size;
  float aspect = size.x / size.y;
  float ribs = aspect > 1. ? 44. : 18.;
  float x = uv.x*ribs, i = floor(x), f = fract(x);
  vec2 p = vec2((i+.5+(f-.5)*2.6)*aspect/ribs, uv.y);
  float w = cloud(p*1.1 + vec2(time*.05,-time*.04));
  float w2 = cloud(p*1.7 + 3. + w*1.6 - time*.05);
  float y = uv.y+.27+(w-.5)*.42 - energy[int(i)]*.40*exp(-pow(abs(uv.y-.12)*1.55,2.));
  vec3 color = spectrum(-.04+y*.93+(w2-.5)*.34);
  float edge = smoothstep(0.,.16,f) * (1.-smoothstep(.80,1.,f));
  color *= mix(.74,1.,edge);
  color += pow(max(0.,1.-abs(f-.23)*6.),2.)*.13*(1.-uv.y*.6);
  gl_FragColor = vec4(color + (hash(gl_FragCoord.xy)-.5)*.055,1.);
}`;

export function Glass({ meter }: { meter: RefObject<AnalyserNode | null> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const context = canvas.getContext("webgl2", { powerPreference: "low-power" });
    if (!context) return; // CSS gives software-only devices a still glass background.
    const renderer = new WebGLRenderer({ canvas, context });
    const scene = new Scene();
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const plane = new PlaneGeometry(2, 2);
    const size = new Vector2();
    const energy = new Float32Array(44);
    const wave = new Float32Array(1024);
    const material = new ShaderMaterial({
      uniforms: { time: { value: 0 }, size: { value: size }, energy: { value: energy } },
      vertexShader: "void main(){gl_Position=vec4(position,1.);}",
      fragmentShader,
    });
    scene.add(new Mesh(plane, material));
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0, last = -Infinity;
    function draw(now: number) {
      if (document.hidden) return;
      if (!reduced.matches) frame = requestAnimationFrame(draw);
      if (now - last < 49) return;
      last = now;
      const time = reduced.matches ? 0 : now * 0.001;
      material.uniforms.time.value = time;
      if (meter.current && !reduced.matches) {
        meter.current.getFloatTimeDomainData(wave);
        const rms = Math.sqrt(wave.reduce((s, v) => s + v * v, 0) / wave.length);
        energy.copyWithin(1, 0);
        energy[0] = Math.min(1, rms * 9);
      } else {
        for (let i = 0; i < energy.length; i++) energy[i] = loudness((i * 83 + time * 148) % phraseMs);
      }
      renderer.render(scene, camera);
    }
    function reset() {
      cancelAnimationFrame(frame);
      const w = canvas.clientWidth, h = canvas.clientHeight;
      const scale = Math.min(devicePixelRatio, Math.sqrt(1200000 / (w * h)));
      size.set(Math.round(w * scale), Math.round(h * scale));
      renderer.setSize(size.x, size.y, false);
      last = -Infinity;
      frame = requestAnimationFrame(draw);
    }
    const observer = new ResizeObserver(reset);
    observer.observe(canvas);
    reduced.addEventListener("change", reset);
    document.addEventListener("visibilitychange", reset);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      reduced.removeEventListener("change", reset);
      document.removeEventListener("visibilitychange", reset);
      plane.dispose();
      material.dispose();
      renderer.dispose();
    };
  }, [meter]);
  return <canvas aria-hidden="true" ref={ref} />;
}
