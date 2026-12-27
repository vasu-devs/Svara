# What this engine is made of

Svara is an independent project. It is **not affiliated with, endorsed by, or
maintained by T3 Tools, Inc.**, NVIDIA, Cohere or the authors below.

| Part | From | Licence |
|---|---|---|
| `vendor/t3code/` | the speech code of [T3 Code](https://github.com/pingdotgg/t3code), Copyright (c) 2026 T3 Tools Inc., copied unchanged from the commit in `vendor/t3code/COMMIT`. That commit is on a development branch by Svara's author: the live preview and spoken repairs in it are his, the pipeline they sit in is T3 Tools'. | MIT, `vendor/t3code/LICENSE` |
| cleanup rules (`speech/cleanup/`, T3 Code's TypeScript version of Hex's) and the cleanup model | [Hex](https://github.com/anomalyco/hex), Copyright (c) 2026 Christopher Langton; cleanup tagger 3 is fine-tuned from ModernBERT-base | code MIT, `vendor/hex/LICENSE`; weights Apache-2.0 |
| `src/`, `build.mjs`, `vendor.mjs` | Svara | AGPL-3.0-or-later |

Installed from npm: `transcribe-cpp` (MIT, with ggml, miniz and Silero VAD under
their own notices in its `licenses` folder), `onnxruntime-node` (MIT). Bundled
into `dist/` when it is built: `effect`, `@effect/platform-node`, `yauzl`, `pend` (MIT).

Downloaded on first use, never redistributed with Svara:

| Model | From | Licence |
|---|---|---|
| Parakeet Unified English 0.6B (default) | NVIDIA, GGUF by handy-computer on Hugging Face | NVIDIA Open Model License |
| Cohere Transcribe 2 Nano (`asr.live.model: nano`) | Cohere, GGUF by handy-computer on Hugging Face | Apache-2.0 |
| Silero VAD 6.2 | snakers4/silero-vad | MIT |

To refresh the vendored code: `node vendor.mjs <T3 Code checkout>`, then
`npm ci && npm run build`, then `tests/test_live_engine.py` with a real clip.
