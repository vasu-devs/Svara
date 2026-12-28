import { createEngine, type Request, type Reply } from "./engine";

let engine: Awaited<ReturnType<typeof createEngine>>;
function send(message: Reply) {
  self.postMessage(message);
}

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    if ("surface" in data) {
      data.surface.addEventListener("webglcontextlost", () => send({ type: "failed" }));
      engine = await createEngine(data.surface, false);
      send(engine.ready);
    } else {
      send({ type: "painted", turning: engine.paint(data) });
    }
  } catch {
    send({ type: "failed" });
  }
};
