// Preserve the runtime's relative worker and Wasm URLs on both site roots.
// Only the pinned npm distribution ships here. Model weights load on demand.
import { createHash } from "node:crypto";
import { cp, copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const source = dirname(fileURLToPath(import.meta.resolve("parakeet.wgsl/package.json")));
const output = fileURLToPath(new URL("../public/parakeet/", import.meta.url));
await mkdir(output, { recursive: true });
await cp(join(source, "dist"), output, { recursive: true, filter: path => !path.endsWith(".d.ts") });
for (const name of ["LICENSE", "THIRD_PARTY_LICENSES"]) {
  await copyFile(join(source, name), join(output, name + ".txt"));
}

// Register the local WAV adapter before the inference worker starts.
const entries = (await readdir(join(source, "dist/assets"))).filter(name => /^worker-entry-.*\.js$/.test(name));
if (entries.length !== 1) throw new Error("Check the Parakeet worker entry point");
// The pinned worker has no public digest hook. Fail closed on an upgrade,
// keeping the original checks, streaming fallback and expected digests.
const worker = await readFile(join(source, "dist/assets", entries[0]), "utf8");
if (createHash("sha256").update(worker).digest("hex") !==
    "993dc4058f79597ae82f18cff38d21bb75b080276254dd636c129ab664eb4f7a") {
  throw new Error("Review the model reader integration for this Parakeet version");
}
const reader = await readFile(new URL("./model-integrity.mjs", import.meta.url), "utf8");
let adapted = worker;
for (const [name, file] of [["u", "r"], ["s", "r"], ["l", "a"]]) {
  const init = `${name} = new Ir();`;
  const finish = `${name}.digestHex()`;
  if (adapted.split(init).length !== 2 || adapted.split(finish).length !== 2) {
    throw new Error("Unexpected Parakeet digest calls");
  }
  adapted = adapted.replace(init, `${name} = shardDigest(${file}.byteLength);`)
    .replace(finish, `(await ${finish})`);
}
const adapter = `
function shardDigest(length) {
  return globalThis.crypto?.subtle && length <= 20 * 1024 * 1024
    ? new ShardDigest(length) : new Ir();
}`;
await writeFile(join(output, "assets", entries[0]), reader + adapter + "\n" + adapted);
await writeFile(join(output, "mic.js"), `import "../mic-input.js";\nimport "./assets/${entries[0]}";\n`);
