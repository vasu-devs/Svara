// Stand-in for T3 Code's settings service: the speech engine reads four values from it.
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";

export type EngineSettings = {
  readonly speechModelId: string;
  readonly speechAcceleration: string;
  readonly speechModelUnloadTimeout: string;
};

export class ServerSettingsService extends Context.Service<
  ServerSettingsService,
  {
    readonly getSettings: Effect.Effect<EngineSettings>;
    readonly updateSettings: (patch: Partial<EngineSettings>) => Effect.Effect<EngineSettings>;
  }
>()("svara/engine/Settings") {}
