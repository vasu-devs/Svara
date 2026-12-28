import { screen4 } from "./dither";
import type { Sand, Surface } from "./engine";

// One persistent bitmap. Shade each grain once, then stamp its dithered
// footprint. This leaves room for a sharper backing store even without GL.
export function softwareRenderer(surface: Surface) {
  const context = surface.getContext("2d");
  if (!context) throw new Error("Canvas unavailable");
  function rgb(hex: string) {
    const value = Number.parseInt(hex.slice(1), 16);
    return [value >> 16, value >> 8 & 255, value & 255];
  }
  let image: ImageData, pixels: Uint32Array, sand: Sand;
  let low: number[], high: number[], colored = false, radius = 0, ratio = 1;
  return {
    palette(shade: string, highlight: string, multicolor: boolean) {
      low = rgb(shade);
      high = rgb(highlight);
      colored = multicolor;
    },
    resize(w: number, h: number, scale: number, _cell: number, diameter: number, _copies: number, data: Sand) {
      sand = data;
      ratio = scale;
      surface.width = Math.round(w * scale);
      surface.height = Math.round(h * scale);
      image = context.createImageData(surface.width, surface.height);
      pixels = new Uint32Array(image.data.buffer);
      radius = diameter / 2;
    },
    paint(count: number, focus: number) {
      const { width, height } = image;
      const { positions, lighting, colors } = sand;
      pixels.fill(0);
      for (let i = 0, j = 0; i < count; i++, j += 3) {
        const alpha = lighting[i * 2 + 1];
        if (!alpha) continue;
        const px = positions[j] * ratio, py = positions[j + 1] * ratio;
        const seed = positions[j + 2], tone = lighting[i * 2] / 255;
        const detail = i % 5 < 4 ? focus : 0;
        const r = Math.max(.8, radius * (.74 + .55 * seed) * (1 - .32 * detail));
        const tint = .88 + .39 * tone;
        const red = colored ? Math.min(255, colors[j] * tint) : low[0] + (high[0] - low[0]) * tone;
        const green = colored ? Math.min(255, colors[j + 1] * tint) : low[1] + (high[1] - low[1]) * tone;
        const blue = colored ? Math.min(255, colors[j + 2] * tint) : low[2] + (high[2] - low[2]) * tone;
        const ink = (alpha << 24) | (blue << 16) | (green << 8) | red;
        const threshold = .31 + .42 * tone + .2 * detail;
        for (let y = Math.max(0, Math.floor(py-r)); y < Math.min(py+r, height); y++) {
          const dy = y + .5 - py, band = ((height - 1 - y) & 3) * 4;
          for (let x = Math.max(0, Math.floor(px-r)); x < Math.min(px+r, width); x++) {
            const dx = x + .5 - px;
            if (dx * dx + dy * dy <= r * r && screen4[band + (x & 3)] <= threshold) pixels[y * width + x] = ink;
          }
        }
      }
      context.putImageData(image, 0, 0);
    },
    dispose() {},
  };
}
