// Never post audio to a service. Load only the pinned model weights, then run
// the recognizer on one WASM thread, including on non-isolated static hosts.
import { env, pipeline, TextStreamer } from "./speech-runtime/transformers.min.js";

env.allowLocalModels = false;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.wasmPaths = new URL("./speech-runtime/", import.meta.url).href;
let model;

async function transcribe(samples) {
  const downloads = new Map();
  let megabytes = 0;
  model ??= pipeline("automatic-speech-recognition", "Xenova/whisper-tiny.en", {
    device: "wasm",
    dtype: "q8",
    progress_callback(event) {
      if (event.status !== "progress" || !event.loaded) return;
      downloads.set(event.file, event.loaded);
      const mb = Math.floor([...downloads.values()].reduce((sum, size) => sum + size, 0) / 1e6);
      if (mb > megabytes) {
        megabytes = mb;
        self.postMessage({ type: "loading", megabytes });
      }
    },
    revision: "79fb389fc764e7c395bd330e9531d9d32ada7049",
  });
  const { tokenizer, processor, model: whisper } = await model;
  self.postMessage({ type: "decoding" });

  // Whisper tends to omit the very hesitations that signal a repair. Show
  // the expected verbatim style as prior context, outside the output tokens.
  const context = tokenizer.encode(" Um, well, actually, I mean, sorry, uh, yes.", { add_special_tokens: false });
  const prefix = [
    tokenizer.model.tokens_to_ids.get("<|startofprev|>"), ...context,
    tokenizer.model.tokens_to_ids.get("<|startoftranscript|>"),
    tokenizer.model.tokens_to_ids.get("<|notimestamps|>"),
  ];
  const { input_features } = await processor(samples);
  let partial = "";
  const streamer = new TextStreamer(tokenizer, {
    skip_prompt: true,
    callback_function(chunk) {
      partial += chunk;
      self.postMessage({ type: "partial", text: partial.trim() });
    },
  });
  const output = await whisper.generate({
    inputs: input_features,
    decoder_input_ids: prefix,
    max_new_tokens: 112,
    streamer,
  });
  const tokens = output.tolist()[0].slice(prefix.length);
  return tokenizer.decode(tokens, { skip_special_tokens: true }).trim();
}

self.onmessage = async ({ data }) => {
  try {
    const text = await transcribe(data);
    self.postMessage({ type: "result", text });
  } catch {
    model = undefined;
    self.postMessage({ type: "failed" });
  }
};
