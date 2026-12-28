import { resonance, sample } from "./resonance";
import { sculpture } from "./microphone";
import type { SandFactory, Stroke } from "./simulation";

type Sand = ReturnType<SandFactory>;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
function ease(x: number) {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
}

export type Arrangement = {
  mx: number; my: number; scale: number;
  left: number; right: number; top: number; floor: number;
  logo: { x: number; top: number; width: number; height: number };
  stacked: boolean; navY: number; creditsY: number;
};

export function pageFlow(sand: Sand, w: number, h: number) {
  const { modes: [a, b, c, d], page, colors, lighting } = sand;
  const n = colors.length / 3;
  const half = Math.min(w, h) / 2;
  const waves = resonance(w, h);
  const highlights = new Int8Array(n);
  // Match the clear ellipse in sand/lib.blood. Keep its inner edge calm
  // so a moving crest can frame the headline without crossing a button.
  const wide = w / h >= 1.15;
  const safeX = half * (wide ? Math.max(1.04, 512 / h) : .96);
  const safeY = half * (wide ? .27 + 108 / h : Math.max(.52, .31 + 165 / w));
  // The title and buttons need vertical space. Across a wide plate let
  // the sand reach in from either side, following each moving contour.
  const middleX = safeX * (wide ? .84 : .91);
  const middleY = safeY * (wide ? 1.34 : 1.22);
  const aspect = Math.min(1, Math.max(.55, h / w));
  let rippling = false;
  const hero = colors.slice();
  const inks = colors.slice();
  const paper = colors.slice();
  let prevInk = inks;
  const alpha = new Float32Array(n);
  const delay = new Float32Array(n);
  let fixedShapes = false;
  const cloud = sculpture();
  // Distribute each pair across its whole slice of the glyph. Choosing
  // two arbitrary pixels left thin strokes ragged and broke the serifs.
  const glyphSamples = new Float32Array(n);
  let lastLayout: Arrangement | undefined;
  let turn = .32, turning = false;
  let fade = 0;
  const lastBlend = new Float32Array(4);
  let lastScroll = -1, lastAngle = 0, lastTime = -1;
  const metal = [0xb640ec,0xff407e,0xff672c,0xffaf1d,0xffe145,0xfff8bb,0xfffce5,0xfffeef];

  // Interleave the three destinations across the entire angle-sorted bed.
  // A grain keeps its original seed, velocity and index through every pose.
  for (let i = 0, k = 0; i < n; i++, k += 3) {
    const seed = a[k + 2];
    page[k + 2] = seed;
    let tint;
    if (i % 5 < 2) {
      const j = Math.floor(i / n * (cloud.length / 4)) * 4;
      delay[i] = .57 * Math.sin(i / n * 6 * Math.PI) + .28 * (seed - .5);
      const light = cloud[j + 3] + (seed - .5) * .35;
      tint = metal[Math.floor(clamp(light) * (metal.length - 1))];
    } else if (i % 5 < 4) {
      const pair = Math.floor(i / 5) * 2 + (i % 5 - 2);
      glyphSamples[i] = (pair + seed) / Math.ceil(n * .4);
      // The scan runs top to bottom. Break up the warm edge with noise.
      const heat = .65 * glyphSamples[i] + .35 * ((seed * 141) % 1);
      tint = heat < .59 ? 0xfffce6 : heat < .76 ? 0xffdc46 : heat < .88 ? 0xff9348 : 0xff5384;
    } else continue;
    inks[k] = tint >> 16;
    inks[k + 1] = tint >> 8;
    inks[k + 2] = tint;
    // Replace pale highlights with the page's blue ink on light paper.
    const dark = inks[k + 1] > 230 ? 0x1b2bce : inks[k + 1] > 160 ? 0xcd3557 : tint;
    paper[k] = dark >> 16;
    paper[k + 1] = dark >> 8;
    paper[k + 2] = dark;
  }

  function place(layout: Arrangement, letters: Float32Array | undefined, light: boolean,
    scroll: number, blend: Float32Array, stroke: Stroke | null, still: boolean, seconds: number) {
    const { mx, my, scale, left, right, floor, top, logo, stacked, navY, creditsY } = layout;
    if (layout !== lastLayout) {
      lastLayout = layout;
      lastScroll = -1;
    }
    const travel = scroll / h;
    const t = ease((travel - .22) / (stacked ? .46 : .56));
    const color = ease((t - .42) / .54);
    const palette = light ? paper : inks;
    const colorsChanged = color !== fade || palette !== prevInk;
    if (colorsChanged) {
      for (let i = 0; i < hero.length; i++) colors[i] = hero[i] + (palette[i] - hero[i]) * color;
      prevInk = palette;
      fade = color;
    }
    turning = false;
    rippling = !still && t < 1;
    const waveTime = rippling ? seconds : -1;
    const cy = my - scroll;
    const near = stroke && Math.abs(stroke.x - mx) < 250 * scale && Math.abs(stroke.y - cy) < scale * 280;
    const target = still ? .32 : near ? (stroke.x - mx) / (scale * 315) : .32 - .66 * (cy / h - .5);
    turn = still || !t ? target : turn + (target - turn) * .17;
    turning = Math.abs(turn - target) > .002 && Math.abs(cy - h / 2) < h / 2 + 400 * scale;
    if (!turning) turn = target;
    // The kernel still advances pressure, gusts and pointer impulses on
    // every paint. Rebuild the targets only if their geometry has changed.
    if (lastTime === waveTime && lastScroll === scroll && lastAngle === turn && blend[0] === lastBlend[0] &&
      blend[1] === lastBlend[1] && blend[2] === lastBlend[2] && blend[3] === lastBlend[3]) {
      return colorsChanged;
    }
    // Only the side banks follow the pattern once the objects have landed.
    // Keep pressure and brushing live on all grains in the next physics step.
    const banksOnly = t === 1 && fixedShapes && lastScroll === scroll && lastAngle === turn;
    fixedShapes = t === 1;
    lastTime = waveTime;
    if (rippling) waves.update(seconds, 1 - t, blend);
    lastScroll = scroll;
    lastAngle = turn;
    lastBlend.set(blend);
    const cosine = Math.cos(turn), sine = Math.sin(turn);
    const wordTop = logo.top - scroll;
    const form = ease((h - wordTop) / Math.min(h * .45, logo.height + 100));
    const margin = Math.max(14, w - right);
    const nLetters = letters ? letters.length / 2 : 0;
    const edge = Math.min(44, margin * .64);
    const crest = wordTop + logo.height / 2;
    const behind = ease((travel - .2) / .53);
    const shoulder = Math.min(h * .63, 440 * scale);
    const arc = t * (1 - t);
    const mid = w / 2;
    const gap = edge + (stacked ? 0 : 464 * arc);
    const hideMic = Math.abs(cy - h / 2) > h / 2 + scale * 400;
    const hideMark = !form || wordTop + logo.height < -100;

    const stride = banksOnly ? 5 : 1;
    for (let i = stride - 1, k = i * 3; i < n; i += stride, k += stride * 3) {
      const seed = a[k + 2];
      const slot = i % 5;
      if (t === 1 && slot < 4 && (slot < 2 ? hideMic : hideMark)) {
        // Do not add hidden grains to the pressure grid.
        page[k] = page[k + 1] = -16;
        alpha[i] = 0;
        continue;
      }
      let x = (a[k] * blend[0] + b[k] * blend[1] + c[k] * blend[2] + d[k] * blend[3]) * half + mid;
      let y = h / 2 - (a[k+1] * blend[0] + b[k+1] * blend[1] + c[k+1] * blend[2] + d[k+1] * blend[3]) * half;
      if (rippling) {
        // Bend the targets before the physics step so collisions, light and
        // pointer forces all follow the moving ridges. Anchor the outer rim.
        const u = (x - mid) * aspect, v = y - h / 2;
        const r = Math.round(Math.sqrt(u * u + v * v));
        const tx = (x - mid) / safeX, ty = v / safeY;
        const clearance = .22 + .78 * ease((tx * tx + ty * ty - .94) / .52);
        const rim = clearance * clamp(Math.min(x, w - x, y, h - y) / (half * .21));
        const mass = (.73 + .39 * seed) * rim;
        const drift = waves.shear[r] * Math.max(-1, Math.min(1, u / (half * .45)));
        const gx = x / waves.cell + 1, gy = y / waves.cell + 1;
        const ix = Math.floor(gx), iy = Math.floor(gy);
        const j = iy * waves.cols + ix;
        const shiftX = sample(waves.dx, j, waves.cols, gx - ix, gy - iy);
        const shiftY = sample(waves.dy, j, waves.cols, gx - ix, gy - iy);
        x += (u * waves.push[r] - v * drift) * mass + shiftX * rim;
        y += (v * waves.push[r] + u * drift) * mass + shiftY * rim;
        highlights[i] = waves.shine[r];
      }
      let visibility = 1;
      if (t < 1) {
        const u = (x - mid) / safeX, v = (y - h / 2) / safeY;
        const r2 = u * u + v * v;
        if (r2 < 3.2) {
          // A stable spread per grain breaks the dense lip around the
          // clearing. Thin out gradually before reaching the type.
          const taper = (1 - t) * ease((2.5 - r2) / 1.54);
          const scatter = (seed * 173) % 1;
          x -= (x - mid) * (wide ? .41 : .18) * scatter * taper;
          y += (y - h / 2) * (.22 - .35 * scatter) * taper;
          const dx = (x - mid) / middleX, dy = (y - h / 2) / middleY;
          const distance2 = dx * dx + dy * dy;
          const density = ease((distance2 - .48) / 1.24) * ease((r2 - .78) / .66);
          const coverage = ease((density - .86 * ((seed * 97) % 1)) / .14);
          visibility = 1 - (1 - coverage) * (1 - t);
        }
      }
      if (!scroll) {
        page[k] = (x - mid) / half;
        page[k + 1] = (h / 2 - y) / half;
        alpha[i] = visibility;
        continue;
      }
      // Stagger the flight so neither a rectangular crop nor an entire
      // row of the plate crosses the text at once.
      const progress = t + arc * delay[i];
      const flight = progress * (1 - progress);
      let px = x, py = y - scroll, opacity = 1;
      if (slot < 2) {
        // 3D projection of the grille, stand and weighted base.
        const j = Math.floor(i / n * (cloud.length / 4)) * 4;
        const ax = cloud[j] * cosine + cloud[j + 2] * sine;
        const az = cloud[j + 2] * cosine - cloud[j] * sine;
        const ay = cloud[j + 1] * .999 + az * .045;
        const zoom = scale * (1 + .00053 * (.999 * az - .045 * cloud[j + 1]));
        px += (mx + zoom * ax - x) * progress + flight * (y - h / 2) * .72;
        py += (cy + zoom * ay - py) * progress - flight * (x - mid) * .55;
        opacity = 1 - 2.25 * flight;
      } else if (slot < 4) {
        // This part of the plate follows the headline off screen. It
        // gathers again locally as the bottom edge of the page arrives.
        if (form && letters) {
          const j = Math.min(nLetters - 1, Math.floor(glyphSamples[i] * nLetters)) * 2;
          const u = letters[j], v = letters[j + 1];
          const s = (seed * 751) % 1;
          const scatter = 7 * s ** 95 + (1 - form) * 125;
          px = logo.x + u * logo.width + scatter * ((seed * 49) % 1 - .5);
          py = wordTop + v * logo.height + scatter * ((seed * 73) % 1 - .5);
          opacity = (1 - .34 * v) * ease(form * 3);
        } else {
          opacity = (1 - behind) * ease((h-y) / (scroll * .5));
        }
      } else {
        // Bend the outside lobes of the original pattern around the mic
        // and the lettering. Leave space where the native links sit.
        const side = x < mid;
        const depth = (side ? x : w - x) / mid;
        const open = ease(1 - Math.abs(y - crest) / (logo.height + 90));
        const micSpace = ease(1 - Math.abs(y - cy) / (shoulder * 1.52));
        const rim = margin * 1.6 + (logo.x * 1.48 - margin * 1.6) * open;
        const sweep = stacked ? w * .33 : side ? left * .81 : margin * .45;
        const span = rim + sweep * micSpace;
        const extent = depth * span + .17 * margin * Math.sin(9 * y / h + (side ? 1 : 0));
        px += ((side ? extent : w - extent) - x) * progress;
        // Follow the rim up the page, with a soft lower edge even on a
        // slow scroll where the bottom row would otherwise form a seam.
        py += scroll * progress + arc * (seed - .5) * h * .54;
        const dx = (px - mx) / (scale * 218), dy = (py - cy) / (scale * 292);
        const clear = ease((dx * dx + dy * dy - .58) * 1.3);
        const quiet = ease((Math.abs(py + scroll - navY) - 11) / 51) * ease((creditsY - py - scroll + 15) / 48);
        const inset = ease((margin * 1.08 - Math.min(px, w - px)) / (margin * .75));
        const mist = clear * ease((1 - depth) / .44) * (.62 + .18 * open) * (.07 + .93 * Math.max(inset, quiet));
        opacity = 1 + (mist - 1) * progress;
      }
      page[k] = (px - mid) / half;
      page[k + 1] = (h / 2 - py) / half;
      const avoidText = ease((py + scroll - top + gap + 34) / (gap + 24)) * ease((floor - py - scroll + 36) / 36) *
        ease((px - left + gap) / gap) * ease((right + edge - px) / edge);
      alpha[i] = visibility * opacity * (1 - avoidText);
    }
    return colorsChanged;
  }

  return {
    place,
    get focus() { return fade; },
    get turning() { return turning; },
    finish() {
      // Keep fine details registered to the surface while preserving
      // larger pointer displacements. Only the side banks drift freely.
      const { positions } = sand;
      for (let i = 0; i < n; i++) {
        if (rippling) lighting[2 * i] = Math.max(0, Math.min(255, lighting[2 * i] + highlights[i]));
        lighting[2 * i + 1] *= alpha[i];
        if (fade && i % 5 !== 4 && alpha[i]) {
          const j = i * 3;
          const dx = positions[j] - (page[j] * half + w / 2);
          const dy = positions[j + 1] - (h / 2 - page[j + 1] * half);
          const lock = .9 * fade * (1 - ease((dx * dx + dy * dy - 50) / 200));
          positions[j] -= lock * dx;
          positions[j + 1] -= lock * dy;
        }
      }
    }
  };
}
