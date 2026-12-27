// Stand-in for T3 Code's phone-recording decoder: Svara only ever sends raw PCM.
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

export const makeVoiceDecoder = Effect.succeed((_audio: Uint8Array, _maxBytes: number) =>
  Effect.succeed(Option.none<Uint8Array>()),
);
