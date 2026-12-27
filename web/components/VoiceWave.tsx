"use client";

import { useEffect, useRef } from "react";
import { loudness, phraseMs, pressure, travelMs } from "./voice";

const duration = phraseMs + travelMs;

function paint(image: ImageData, elapsed: number) {
  const { width: w, height: h, data } = image;
  // The colour ramp stays in the buffer. Only coverage changes each frame.
  for (let i = 3; i < data.length; i += 4) data[i] = 0;
  const progress = Math.max(0, Math.min(1, (elapsed - duration + 850) / 850));
  const still = progress * progress * (3 - 2 * progress);
  // Keep each speck's offset stable, even if a frame is skipped.
  let seed = 128;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let x = 0; x < w; x++) {
    const u = x / w;
    const distance = Math.abs(2 * u - 1);
    const arrival = elapsed - distance * travelMs;
    const taper = Math.min(1, (1 - distance) * 5);
    // As the final pulse runs off the edges, leave the whole phrase in view.
    const sample = u * phraseMs;
    const wave = (delay: number) =>
      (1 - still) * pressure(arrival - delay) + still * pressure(sample - delay);
    const lead = wave(0), tail = wave(65);
    const level = (1 - still) * loudness(arrival) + still * loudness(sample);
    for (let j = 0; j < 10; j++) {
      const layer = j / 9;
      const displacement = lead * Math.cos(layer * Math.PI) + tail * Math.sin(layer * Math.PI) * 0.62;
      const scatter = (random() - 0.5) * (1.1 + random() * level * h * 0.3);
      const y = h * 0.5 + displacement * h * 0.39 * taper + scatter;
      const alpha = taper * (j === 0 || j === 9 ? 220 : 96) * (0.12 + 0.88 * Math.min(1, level * 5));
      const row = Math.floor(y);
      const k = (row * w + x) * 4 + 3;
      if (row < 0 || row >= h - 1) continue;
      data[k] += alpha * (1 - (y - row));
      data[k + 4 * w] += alpha * (y - row);
    }
  }
}

export function VoiceWave({ startedAt }: { startedAt: number | null }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0, visible = false, last = -Infinity;
    let image: ImageData | undefined;

    function schedule() {
      if (!frame && visible && !document.hidden) frame = requestAnimationFrame(draw);
    }
    function draw(now: number) {
      frame = 0;
      if (!visible || document.hidden || !ctx || !image) return;
      const elapsed = startedAt === null || reduced.matches ? duration : Math.max(0, now - startedAt);
      if (elapsed >= duration || now - last >= 32) {
        last = now;
        paint(image, elapsed);
        ctx.putImageData(image, 0, 0);
      }
      if (elapsed < duration) schedule();
    }
    function resize() {
      if (!ctx || !canvas.clientWidth || !canvas.clientHeight) return;
      const ratio = Math.min(devicePixelRatio, 2);
      const w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
      canvas.width = w;
      canvas.height = h;
      const style = getComputedStyle(canvas);
      const ink = ctx.createLinearGradient(0, 0, 0, h);
      ink.addColorStop(0, style.getPropertyValue("--grain-low"));
      ink.addColorStop(0.42, style.getPropertyValue("--grain-high"));
      ink.addColorStop(1, style.getPropertyValue("--grain-low"));
      ctx.fillStyle = ink;
      ctx.fillRect(0, 0, w, h);
      image = ctx.getImageData(0, 0, w, h);
      // Avoid displaying a solid rectangle before the first animation frame.
      ctx.clearRect(0, 0, w, h);
      last = -Infinity;
      schedule();
    }
    const size = new ResizeObserver(resize);
    size.observe(canvas);
    const theme = new MutationObserver(resize);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-palette", "data-tone"] });
    const view = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    });
    view.observe(canvas);
    reduced.addEventListener("change", schedule);
    document.addEventListener("visibilitychange", schedule);
    return () => {
      cancelAnimationFrame(frame);
      reduced.removeEventListener("change", schedule);
      document.removeEventListener("visibilitychange", schedule);
      view.disconnect();
      theme.disconnect();
      size.disconnect();
    };
  }, [startedAt]);

  return <canvas ref={ref} className="voice-wave" aria-hidden="true" />;
}
