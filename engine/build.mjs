// Bundles the engine into dist/svara-engine.mjs: npm ci && node build.mjs
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const here = import.meta.dirname;
export const VENDOR = join(here, "vendor/t3code");
const server = join(VENDOR, "apps/server/src");

// Imports of the vendored code that lead outside it, and what answers them here.
const standIns = [
  [/^@engine\/settings$|\/serverSettings\.ts$/, join(here, "src/serverSettings.ts")],
  [/^@engine\/config$|^(\.\.\/)+config\.ts$/, join(here, "src/config.ts")],
  [/\/os-jank\.ts$/, join(here, "src/homePath.ts")],
  [/^@t3tools\/shared\/m4a$/, join(here, "src/voiceDecoder.ts")],
  [/^@t3tools\/contracts$/, join(VENDOR, "packages/contracts/src/speech.ts")],
];

async function main() {
  const { build } = await import("esbuild");
  const raw = ["dictation.raw.mjs", "loadSpeech.raw.mjs", "discoverSpeech.raw.mjs", "cleanup/inference.raw.cjs"];
  const assets = Object.fromEntries(
    raw.map((name) => [`speech/${name}`, readFileSync(join(server, "speech", name), "utf8")]),
  );
  await build({
    entryPoints: [join(here, "src/main.ts")],
    outfile: join(here, "dist/svara-engine.mjs"),
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    external: ["transcribe-cpp", "onnxruntime-node", "koffi"],
    define: { __T3CODE_SERVER_ASSETS__: JSON.stringify(assets) },
    banner: {
      js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);',
    },
    plugins: [
      {
        name: "stand-ins",
        setup(b) {
          for (const [filter, path] of standIns) b.onResolve({ filter }, () => ({ path }));
          b.onResolve({ filter: /^@t3tools\/shared\// }, (a) => ({
            path: join(VENDOR, "packages/shared/src", `${a.path.slice("@t3tools/shared/".length)}.ts`),
          }));
          b.onResolve({ filter: /^@t3\// }, (a) => ({ path: join(server, a.path.slice(4)) }));
        },
      },
    ],
  });
  console.log("built dist/svara-engine.mjs");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
