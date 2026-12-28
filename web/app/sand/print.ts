// Sample the actual display face. The SVG remains legible while the font
// loads or if canvas is unavailable. No text pixels are composited at runtime.
export function lettering(mark: Element) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 380;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.font = "465 370px " + getComputedStyle(mark.querySelector("text")!).fontFamily;
  ctx.letterSpacing = "-16px";
  ctx.fillText("Svara", 10, 330, 1000);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const samples = new Uint32Array(canvas.width * canvas.height);
  let n = 0, left = 1024, right = 0, top = 380, bottom = 0;
  for (let i = 0; i < samples.length; i++) {
    if (data[4 * i + 3] < 128) continue;
    const x = i % 1024, y = i >> 10;
    samples[n++] = i;
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  if (!n) return;
  const shape = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    shape[i * 2] = ((samples[i] % 1024) - left) / (right - left);
    shape[i * 2 + 1] = ((samples[i] >> 10) - top) / (bottom - top);
  }
  return shape;
}
