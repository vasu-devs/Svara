// Only the browser distribution is served. Leave native binaries and model
// weights out of the client build and the source tree.
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";

const dist = "node_modules/@huggingface/transformers/dist";
const target = "public/speech-runtime";
await mkdir(target, { recursive: true });
for (const name of ["transformers.min.js", "ort-wasm-simd-threaded.jsep.mjs", "ort-wasm-simd-threaded.jsep.wasm"]) {
  await copyFile(`${dist}/${name}`, `${target}/${name}`);
}

const notices = [];
for (const source of ["../engine/vendor/t3code", "../engine/vendor/hex", "node_modules/@huggingface/transformers"]) {
  notices.push(source, await readFile(`${source}/LICENSE`, "utf8"));
}
notices.push("ONNX Runtime", await readFile("public/ONNXRuntime-LICENSE.txt", "utf8"));
await writeFile(`${target}/licenses.txt`, notices.join("\n\n"));
