import { phraseMs, pressure, travelMs } from "../../components/voice";

// Distances are in CSS pixels and time is in seconds on both rendering paths.
export type Stroke = { x: number; y: number; dx: number; dy: number };
export type Frame = {
  blend: Float32Array;
  usePage?: boolean;
  seconds: number;
  travel: number;
  spread: number;
  gutter: number;
  replayMs: number;
  dt: number;
  stroke: Stroke | null;
  moving: boolean;
};

type Kernel = {
  memory: WebAssembly.Memory;
  __wasm_call_ctors(): void;
  blood_alloc(bytes: number, alignment: number): number;
  sand_generate(...args: number[]): void;
  sand_step(...args: number[]): number;
};

export type SandFactory = (width: number, height: number, count: number) => {
  modes: Float32Array[];
  page: Float32Array;
  colors: Uint8Array;
  positions: Float32Array;
  lighting: Uint8Array;
  step(frame: Frame): number;
  reset(): void;
  sleep(): void;
};

type Simulation = { createSand: SandFactory; engine: "blood" | "typescript" };
let pending: Promise<Simulation> | undefined;

async function load(): Promise<Simulation> {
  try {
    const response = await fetch((process.env.NEXT_PUBLIC_BASE_PATH || "") + "/sand.wasm");
    if (!response.ok) throw new Error("Sand module unavailable");
    const module = await WebAssembly.compile(await response.arrayBuffer());
    return { createSand: bloodSand(module), engine: "blood" };
  } catch {
    // Keep the same interaction when WebAssembly is blocked or unavailable.
    const { fallbackSand } = await import("./fallback");
    return { createSand: fallbackSand, engine: "typescript" };
  }
}

export function loadSimulation() {
  return pending ??= load();
}

export function bloodSand(module: WebAssembly.Module): SandFactory {
  return (width, height, count) => {
    // A fresh instance owns the entire plate. On resize the renderer drops
    // its previous attributes and that instance can be collected with them.
    const api = new WebAssembly.Instance(module).exports as unknown as Kernel;
    api.__wasm_call_ctors();
    const cell = Math.fround(Math.max(5, Math.min(12, Math.min(width, height) / 110)));
    const cols = Math.ceil(width / cell) + 6;
    const cells = cols * (Math.ceil(height / cell) + 6);
    // Blood exports slices as (byte address, element count). Allocate every
    // region before exposing any views, since memory.grow detaches old ones.
    function buffer(size: number, bytes = 4) {
      const address = api.blood_alloc(size * bytes, 16);
      if (!address) throw new Error("Could not allocate the sand plate");
      return [address, size] as const;
    }
    // Reserve a fifth pose before the four generated modes. During scroll
    // the kernel reads the window [page, A, B, C] with weights [1,0,0,0].
    // Its velocities, pressure grid and pointer impulses survive the switch.
    const [page] = buffer(15 * count);
    const modes = [page + 3 * count * Float32Array.BYTES_PER_ELEMENT, 12 * count] as const;
    const rgb = buffer(3 * count, 1);
    const pos = buffer(3 * count);
    const light = buffer(2 * count, 1);
    const state = buffer(4 * count);
    const awake = buffer(count, 1);
    const density = buffer(cells), slopeX = buffer(cells), slopeY = buffer(cells), reflection = buffer(cells);
    const inputs = buffer(15), pulses = buffer(256);
    api.sand_generate(...modes, ...rgb, width, height);
    const memory = api.memory.buffer;
    const motion = new Float32Array(memory, ...state);
    const disturbed = new Uint8Array(memory, ...awake);
    const frame = new Float32Array(memory, ...inputs);
    const arrivals = new Float32Array(memory, ...pulses);
    const args = [
      ...pos, ...light, ...state, ...awake, ...density, ...slopeX, ...slopeY, ...reflection,
      ...inputs, ...pulses, cols, cell, width, height,
    ];
    let sounding = false;

    return {
      // Three.js and Canvas 2D both read directly from Wasm memory.
      modes: Array.from({ length: 4 }, (_, i) =>
        new Float32Array(memory, modes[0] + i * count * 3 * Float32Array.BYTES_PER_ELEMENT, 3 * count)),
      page: new Float32Array(memory, page, 3 * count),
      positions: new Float32Array(memory, ...pos),
      colors: new Uint8Array(memory, ...rgb),
      lighting: new Uint8Array(memory, ...light),
      reset: () => motion.fill(0),
      sleep: () => disturbed.fill(0),
      step({ usePage, blend, seconds, travel, spread, gutter, replayMs, dt, stroke, moving }) {
        frame.set(blend);
        frame[4] = seconds;
        frame[5] = travel;
        frame[6] = spread;
        frame[7] = gutter;
        frame[8] = dt;
        frame[9] = Number(moving);
        frame[10] = Number(!!stroke);
        frame[11] = stroke?.x ?? 0;
        frame[12] = stroke?.y ?? 0;
        frame[13] = stroke?.dx ?? 0;
        frame[14] = stroke?.dy ?? 0;
        // The replay and the side dunes share the same recorded envelope.
        if (travel > 0.5 && replayMs < phraseMs + travelMs) {
          sounding = true;
          for (let i = 0; i < arrivals.length; i++) {
            arrivals[i] = pressure(replayMs - travelMs * i / (arrivals.length - 1));
          }
        } else if (sounding) {
          arrivals.fill(0);
          sounding = false;
        }
        return api.sand_step(usePage ? page : modes[0], modes[1], ...args);
      },
    };
  };
}
