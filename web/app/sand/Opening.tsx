import styles from "./sand.module.css";

// The server sends this small, synchronous first frame before React, Three
// and the simulation arrive. Sample the same (3,5) nodal lines as lib.blood
// at the actual aspect ratio. No image download or WebGL context is needed.
const draw = `(() => {
  const canvas = document.currentScript.previousElementSibling;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = innerWidth, H = innerHeight;
  const ratio = Math.min(1, Math.sqrt(550000 / (W * H)));
  const w = canvas.width = Math.round(W * ratio);
  const h = canvas.height = Math.round(H * ratio);
  const image = ctx.createImageData(w,h);
  const pixels = new Uint32Array(image.data.buffer);
  const half = Math.min(w,h) / 2, wide = w / h >= 1.15;
  const sx = wide ? Math.max(1.04, 512 / H) : .96;
  const sy = wide ? .27 + 108 / H : Math.max(.52, .31 + 165 / W);
  const f = Math.PI * (wide ? .5 : .625);
  const clamp = v => Math.max(0,Math.min(1,v));
  const grid = (n,k) => Float32Array.from({length:n},(_,i)=>Math.cos((i-n/2)/half*f*k));
  const x3=grid(w,3), x5=grid(w,5), y3=grid(h,3), y5=grid(h,5);
  let state = 7421;
  const random = () => (state = (Math.imul(state,1664525)+1013904223)>>>0) / 4294967296;
  for (let j=0; j<h; j++) {
    const y = (h/2-j)/half;
    for (let i=j&1; i<w; i+=2) {
      const x = (i-w/2)/half;
      const wave = x3[i]*y5[j]+x5[i]*y3[j];
      const rim = (x/sx)**2+(y/sy)**2-.2*wave;
      const clearance = clamp(((x/(sx*.82))**2+(y/(sy*1.32))**2-.5)/1.18);
      const density = .014 + 1/(1+620*wave*wave) + .1/(1+26*wave*wave) + .2/(1+28*(rim-1.17)**2);
      if (random() >= density*2.4*clamp((rim-.85)*3.8)*clearance) continue;
      const band = Math.sin(x*1.9+1)+Math.cos(y*2.4-x)+(random()-.5)*1.65;
      const ink = random()<.054 ? 0xffebf8fa : band>1.15 ? 0xff10d4ff :
        band>.3 ? 0xff195bff : band>-.6 ? 0xff8634ff : band>-1.25 ? 0xffa0dc1a : 0xffebf8fa;
      pixels[j*w+i]=ink;
      if (i+1<w && random()<.42) pixels[j*w+i+1]=ink;
    }
  }
  ctx.putImageData(image,0,0);
})();`;

export function Opening() {
  return (
    <>
      <canvas aria-hidden="true" className={styles.opening} suppressHydrationWarning />
      <script dangerouslySetInnerHTML={{ __html: draw }} />
    </>
  );
}
