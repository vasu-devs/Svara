// Refreshes engine/vendor/t3code from a T3 Code checkout: node vendor.mjs <checkout>
// Files are copied unchanged, at their original paths. What they import and Svara does
// not need is replaced by the stand-ins in src/ (see build.mjs).
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { VENDOR } from "./build.mjs";

const files = [
  "LICENSE",
  ..."SpeechService.ts SpeechModelStore.ts native.ts audio.ts liveTranscript.ts customWords.ts fillerWords.ts model.ts nativeLanguage.ts platform.ts silero.ts catalog.json dictation.raw.mjs loadSpeech.raw.mjs discoverSpeech.raw.mjs cleanup/atoms.ts cleanup/bpe.ts cleanup/CleanupTagger.ts cleanup/clock.ts cleanup/config.ts cleanup/crf.ts cleanup/decode.ts cleanup/inference.raw.cjs cleanup/itn.ts cleanup/itnCode.ts cleanup/livePreview.ts cleanup/runtime.ts cleanup/safety.ts cleanup/spokenRepairs.ts cleanup/text.ts"
    .split(" ")
    .map((name) => `apps/server/src/speech/${name}`),
  "apps/server/src/zipArchive.ts",
  "apps/server/src/httpClientErrors.ts",
  "apps/server/src/rawAsset.ts",
  "packages/contracts/src/speech.ts",
  "packages/contracts/src/baseSchemas.ts",
  "packages/shared/src/speech.ts",
  "packages/shared/src/speechRecommendationPolicy.json",
  "packages/shared/src/HostProcess.ts",
];

if (!process.argv[2]) throw new Error("Usage: node vendor.mjs <T3 Code checkout>");
const checkout = resolve(process.argv[2]);
rmSync(VENDOR, { recursive: true, force: true });
for (const file of files) {
  mkdirSync(dirname(join(VENDOR, file)), { recursive: true });
  cpSync(join(checkout, file), join(VENDOR, file));
}
const git = (...args) => execFileSync("git", ["-C", checkout, ...args], { encoding: "utf8" }).trim();
const dirty = git("status", "--porcelain", "--", ...files) ? " (with uncommitted changes)" : "";
writeFileSync(join(VENDOR, "COMMIT"), `${git("rev-parse", "HEAD")}${dirty}\n`);
console.log("vendored", files.length, "files");
