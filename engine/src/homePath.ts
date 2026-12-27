// Stand-in for T3 Code's os-jank.ts, of which the model store uses this one function.
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as HostProcess from "@t3tools/shared/HostProcess";

export const expandHomePath = Effect.fn(function* (input: string) {
  const { join } = yield* Path.Path;
  const home = yield* HostProcess.HomeDirectory;
  if (input === "~") return home;
  return /^~[/\\]/.test(input) ? join(home, input.slice(2)) : input;
});
