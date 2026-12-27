// Svara engine: live speech recognition as a child process.
//
// Input (stdin): frames of [1 byte kind][4 bytes little-endian length][payload].
//   J = JSON command, A = 16 kHz mono 16-bit PCM.
// Output (stdout): one JSON event per line. Text never goes to stderr or a log.
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeHttpClient from "@effect/platform-node/NodeHttpClient";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Scope from "effect/Scope";
import { ServerConfig } from "@engine/config";
import { type EngineSettings, ServerSettingsService } from "@engine/settings";
import * as Tagger from "@t3/speech/cleanup/CleanupTagger.ts";
import { getSpeechModel } from "@t3/speech/model.ts";
import * as ModelStore from "@t3/speech/SpeechModelStore.ts";
import * as Speech from "@t3/speech/SpeechService.ts";

const emit = (event: object) => process.stdout.write(JSON.stringify(event) + "\n");
const describe = (error: unknown) =>
  error && typeof error === "object" && "message" in error ? String(error.message) : String(error);

const stateDir = process.env.SVARA_ENGINE_DIR;
if (!stateDir) throw new Error("SVARA_ENGINE_DIR must name the folder for the models.");
let settings: EngineSettings = {
  speechModelId: process.env.SVARA_MODEL ?? "handy-computer/parakeet-unified-en-0.6b-gguf",
  speechAcceleration: process.env.SVARA_ACCELERATION ?? "auto",
  speechModelUnloadTimeout: "never", // Svara ends this process when it has been idle long enough
};

const Settings = Layer.succeed(ServerSettingsService, {
  getSettings: Effect.sync(() => settings),
  updateSettings: (patch: Partial<EngineSettings>) =>
    Effect.sync(() => (settings = { ...settings, ...patch })),
} as never);
const Base = Layer.mergeAll(
  Settings,
  Layer.succeed(ServerConfig, { stateDir }),
  NodeCrypto.layerSecureRandom,
  NodeHttpClient.layerFetch,
).pipe(Layer.provideMerge(NodeServices.layer));
const Engine = Speech.layer.pipe(
  Layer.provideMerge(Layer.mergeAll(ModelStore.layer, Tagger.layer)),
  Layer.provideMerge(Base),
);
const runtime = ManagedRuntime.make(Engine as never) as ManagedRuntime.ManagedRuntime<any, any>;
const run = (effect: any): Promise<any> => runtime.runPromise(effect);

let session: { stream: Speech.SpeechStream; scope: Scope.Closeable } | undefined;
// A finished recording handed over in one go: heard once, with no live text on the way.
let recording: { options: object; pcm: Uint8Array[] } | undefined;
// A dictation that failed on its audio has had its last word: the finish or cancel that
// follows gets no second answer, which the next dictation would take for its own.
let failed = false;
const close = async () => {
  recording = undefined;
  const current = session;
  session = undefined;
  if (current) await run(Scope.close(current.scope, Exit.void));
};

const defaults = {
  speechLanguage: "en",
  speechTranslateToEnglish: false,
  speechCustomWords: [],
  speechRemoveFillerWords: true,
  speechSilenceFiltering: true,
};

async function command(message: { type: string; [key: string]: any }) {
  const answered = failed;
  failed = false;
  if (answered && (message.type === "finish" || message.type === "cancel")) return;
  switch (message.type) {
    case "prepare": {
      const definition = getSpeechModel(settings.speechModelId);
      if (!definition) throw new Error(`Unknown speech model: ${settings.speechModelId}`);
      const ready = await run(
        Effect.gen(function* () {
          return yield* (yield* ModelStore.SpeechModelStore).isReady(definition as never);
        }),
      );
      if (!ready) {
        emit({ type: "downloading", model: definition.name, bytes: definition.size });
        await run(Speech.SpeechService.use((s: any) => s.downloadModel(settings.speechModelId)));
      }
      await run(Speech.SpeechService.use((s: any) => s.prepareModel));
      emit({ type: "prepared", model: definition.name });
      return;
    }
    case "start": {
      await close();
      if (message.recorded) {
        recording = { options: { ...defaults, ...message.options }, pcm: [] };
        emit({ type: "ready" });
        return;
      }
      const scope = await run(Scope.make());
      const stream = await run(
        Speech.SpeechService.use((s: any) =>
          s.startStream(
            { ...defaults, ...message.options },
            { audioEncoding: "pcm16", partialText: true },
          ),
        ).pipe(Scope.provide(scope)) as never,
      );
      session = { stream, scope };
      emit({ type: "ready" });
      return;
    }
    case "finish": {
      if (recording) {
        const { options, pcm } = recording;
        recording = undefined;
        const bytes = new Uint8Array(Buffer.concat(pcm));
        const text = bytes.length
          ? await run(Speech.SpeechService.use((s: any) => s.transcribe(bytes, options, "pcm16")))
          : "";
        emit({ type: "final", text });
        return;
      }
      if (!session) throw new Error("No dictation is running.");
      const text = await run(session.stream.finish);
      await close();
      emit({ type: "final", text });
      return;
    }
    case "cancel":
      await close();
      emit({ type: "cancelled" });
      return;
    default:
      throw new Error(`Unknown command: ${message.type}`);
  }
}

async function audio(pcm: Uint8Array) {
  if (recording) return void recording.pcm.push(pcm);
  if (!session) return;
  const update = await run(session.stream.feed(pcm));
  if (update.text) emit({ type: "update", ...update.text });
}

async function* frames() {
  let buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin) {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 5) {
      const length = buffer.readUInt32LE(1);
      if (length > 4_000_000) throw new Error("Frame too large.");
      if (buffer.length < 5 + length) break;
      yield { kind: String.fromCharCode(buffer[0]!), payload: buffer.subarray(5, 5 + length) };
      buffer = buffer.subarray(5 + length);
    }
  }
}

for await (const { kind, payload } of frames()) {
  try {
    if (kind === "A") await audio(new Uint8Array(payload));
    else await command(JSON.parse(payload.toString("utf8")));
  } catch (error) {
    await close().catch(() => undefined);
    failed = kind === "A";
    emit({ type: "error", message: describe(error) });
  }
}
await runtime.dispose();
process.exit(0);
