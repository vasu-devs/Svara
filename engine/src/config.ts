// Stand-in for T3 Code's server configuration: the speech engine only asks where to keep models.
import * as Context from "effect/Context";

export class ServerConfig extends Context.Service<ServerConfig, { readonly stateDir: string }>()(
  "svara/engine/Config",
) {}
