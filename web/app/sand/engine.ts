import { pageFlow, type Arrangement } from "./flow";
import { loadSimulation, type SandFactory, type Stroke } from "./simulation";
import { softwareRenderer } from "./software";

export type Sand = ReturnType<SandFactory>;
export type Surface = HTMLCanvasElement | OffscreenCanvas;
export type Layout = { width: number; height: number; ratio: number; arrangement: Arrangement };
export type Paint = {
  layout?: Layout;
  letters?: Float32Array;
  palette?: { low: string; high: string; multicolor: boolean; light: boolean };
  blend: Float32Array;
  stroke: Stroke | null;
  scroll: number;
  still: boolean;
  seconds: number;
  moving: boolean;
  sleep: boolean;
  reset: boolean;
  dt: number;
  replayMs: number;
};

export type Request = { surface: OffscreenCanvas } | Paint;
export type Reply = { type: "ready"; motion: "webgl" | "2d"; simulation: string } |
  { type: "painted"; turning: boolean } | { type: "failed" };

export async function createEngine(surface: Surface, software: boolean) {
  const loading = loadSimulation();
  const gl = software ? null : surface.getContext("webgl2", {
    alpha: true, depth: false, stencil: false, antialias: false,
    powerPreference: "low-power", failIfMajorPerformanceCaveat: true,
  });
  // Keep Three out of the main thread and skip it on software devices.
  const renderer = gl ? (await import("./webgl")).webgl(gl) : softwareRenderer(surface);
  const { createSand, engine } = await loading;
  const first = new Float32Array([1, 0, 0, 0]);
  let layout: Layout, sand: Sand, flow: ReturnType<typeof pageFlow>;
  let letters: Float32Array | undefined;
  let light = false;

  function resize(next: Layout) {
    const previous = layout;
    layout = next;
    const { width: w, height: h } = layout;
    if (previous?.width === w && previous.height === h && previous.ratio === layout.ratio) return;
    const ratio = Math.min(layout.ratio, 2, Math.sqrt((gl ? 2800000 : 960000) / (w * h)));
    const grains = Math.min(gl ? 185000 : 24000, Math.max(22000, Math.round(w * h * (w > h ? .19 : .26))));
    const copies = gl ? Math.ceil(grains / 24000) : 1;
    const diameter = ratio * Math.min(gl ? 3.1 : 6, 1.1 * Math.sqrt((w * h) / grains));
    sand = createSand(w, h, Math.floor(grains / copies));
    flow = pageFlow(sand, w, h);
    renderer.resize(w, h, ratio, w < 600 ? 1.25 : 2, diameter, copies, sand);
  }

  function paint(frame: Paint) {
    if (frame.layout) resize(frame.layout);
    if (frame.letters) letters = frame.letters;
    if (frame.palette) {
      const { low, high, multicolor } = frame.palette;
      light = frame.palette.light;
      renderer.palette(low, high, multicolor);
    }
    if (frame.reset) sand.reset();
    const { stroke, scroll, still, seconds, dt, moving, replayMs } = frame;
    const ink = flow.place(layout.arrangement, letters, light, scroll, frame.blend, stroke, still, seconds);
    const count = sand.step({ blend: first, usePage: true, seconds, travel: 0, spread: 0,
      gutter: 0, replayMs, dt, stroke, moving });
    flow.finish();
    renderer.paint(count, flow.focus, ink);
    if (frame.sleep) sand.sleep();
    return flow.turning;
  }

  const ready: Reply = { type: "ready", motion: gl ? "webgl" : "2d", simulation: engine };
  return { paint, ready, dispose: renderer.dispose };
}
