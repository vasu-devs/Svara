// Preserve the runtime's relative worker and Wasm URLs on both site roots.
// Only the pinned npm distribution ships here. Model weights load on demand.
import { cp, copyFile, mkdir, readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const source = dirname(fileURLToPath(import.meta.resolve("parakeet.wgsl/package.json")));
const output = fileURLToPath(new URL("../public/parakeet/", import.meta.url));
await mkdir(output, { recursive: true });
await cp(join(source, "dist"), output, { recursive: true, filter: path => !path.endsWith(".d.ts") });
for (const name of ["LICENSE", "THIRD_PARTY_LICENSES"]) {
  await copyFile(join(source, name), join(output, name + ".txt"));
}

// Keep the upstream distribution intact. Register the local WAV adapter
// before the inference worker receives its first message.
const entries = (await readdir(join(source, "dist/assets"))).filter(name => /^worker-entry-.*\.js$/.test(name));
if (entries.length !== 1) throw new Error("Check the Parakeet worker entry point");
await writeFile(join(output, "mic.js"), `import "../mic-input.js";\nimport "./assets/${entries[0]}";\n`);
