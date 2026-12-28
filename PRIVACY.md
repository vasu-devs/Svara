# Privacy in Svara

**Desktop app.** Your dictation is processed on your device. After the models
are installed, you can dictate offline.

**Website trial.** Check the notice before speaking. Older versions of the
[website](https://svara.siddhvasudev.com/) say that audio streams to Svara’s
servers. Avoid those versions for private speech.

The WebGPU version runs recognition on your device. It does not send your
voice or transcript to Svara or a speech provider. Opening the page fetches
site files. **Load model** downloads English weights from
`parakeet-wgsl-models.narcotic.sh` while the microphone is closed. The hosts
can receive request metadata including your IP address. The browser can
cache the model and may need to download it again after eviction.

**Start dictating** requests microphone access. Audio stays in memory.
Stop, cancel, close or leave the tab to release the microphone. The result
stays in the dialog until you close it or start over. **Copy text** uses
your device’s clipboard. **See example** replays text without a microphone.
If WebGPU is unavailable, the site offers the example and desktop downloads.

The sections below describe the desktop app.

---

## What leaves your computer

The [desktop preview](desktop/README.md) and [stable Windows edition](WINDOWS.md) use different models. These are the default download sources and optional integrations.

| Connection | When | What is sent | Turn it off |
|---|---|---|---|
| **huggingface.co** | first run only, and when you switch models | a model download request. No audio, no text. | pre-download the model, or run offline after the first launch |
| **github.com** | desktop preview setup, when the cleanup model is missing | a download request for the live engine's cleanup model. No audio, no text. | stay offline after the first launch |
| **registry.npmjs.org, pypi.org** | first `./run.sh` on Linux only | download requests for the engine's and Svara's own libraries. No audio, no text. | the desktop packages include dependencies |
| **api.github.com** | every 24 h in the stable Windows edition | a version check. No audio, no text, no identifier. | `update.check: false` |
| **localhost:11434 / :1234** | only if you enabled LLM cleanup | your transcript, to **your own** Ollama / LM Studio, on **your own** machine | `cleanup.level` below `high` and `cleanup.llm.enabled: false` |

The last one is not "the internet" — it is a loopback socket to a server you
started yourself. If you have not installed Ollama or LM Studio, Svara never
opens it.

There is no analytics endpoint, no crash reporter, and no account system. Not
disabled by default — **absent**.

---

## What Svara writes to your disk

The desktop preview uses `%LOCALAPPDATA%\Svara Live` on Windows and
`~/Library/Application Support/Svara Live` on macOS. The Linux packages
use `~/.local/share/svara` and `~/.config/svara` by default, respecting XDG
overrides. The stable Windows edition uses `%LOCALAPPDATA%\Svara`.

Global dictation keeps a short microphone buffer and defaults to 24 hours
of history. The Linux recording window opens the microphone only while
recording. The following files depend on the edition and settings.

| File | Contains | Controlled by |
|---|---|---|
| `history.db` | every dictation, its timestamp, and the app it went into | `history.enabled`, `history.retention_hours` |
| `scratchpad.db` | your notes and their version log | `scratchpad.enabled` |
| `dictionary.yaml` | words, replacements, snippets you added | you |
| `learned.yaml` | pending auto-learn suggestions (only if enabled) | `dictionary.auto_learn` |
| `config.yaml`, `state.json` | settings | you |
| `logs/mywhisper.log` | **diagnostics only — no transcript content** | see below |
| `logs/recovery.raw` | audio of an *in-progress* dictation, deleted the moment it is transcribed | `recording` |
| `logs/last-test.wav` | the clip you record with `--test`, kept until the next one | only `--test` writes it |

Audio is otherwise never written to disk. It lives in RAM, and outside a
recording only ~1 second of it exists at a time (the pre-roll ring buffer that
stops your first word being clipped).

On all three platforms the [live engine](engine/NOTICE.md) runs locally in a
separate Node.js process. Svara passes it audio and receives text through a pipe.

### The log file

Up to v0.4.1, Svara wrote an 80-character preview of every dictation into
`logs/mywhisper.log`. That was wrong, and it is fixed in 0.5.0.

The log now records the *shape* of an utterance and never its content:

```
✓ 4.2s audio → 68 chars in 0.31s stt + 0.02s cleanup | «redacted» 12w/68c
```

Word count and timings are enough to debug "did the pipeline eat my text?"
without knowing what the text was. Errors carry stable codes (`SVARA-STT-002`,
`SVARA-INJ-003`) so you can paste a log into a GitHub issue after reading it.

`logging.debug_transcripts: true` turns transcript logging back on for
debugging. When you do, Svara logs a warning at startup telling you it is on.
There is a test (`tests/test_redact.py`) that runs real text through the real
pipeline with logging captured and fails if any of it appears.

---

## The three features that read more than your voice

Everything above is on by default because it only involves audio you chose to
dictate. These three read something else, so all three are **off by default**
and each needs a deliberate change to `config.yaml`.

### 1. `context.read_caret_text` — the text around your cursor

**What it does.** Reads up to 200 characters immediately before your caret via
UI Automation, so dictating mid-sentence isn't capitalised: with "and then we "
already typed, "Went to the shop" becomes "went to the shop".

**What it reads.** Text *you* typed, that Svara did not produce, in the field
you are focused on. Only in the focused field, only at the moment a dictation
starts, hard-capped at `context.caret_chars`.

**What happens to it.** Held in memory for the length of one utterance, then
dropped. Never logged, never written to disk, never sent anywhere.

### 2. `dictionary.auto_learn` — noticing your corrections

**What it does.** If Svara writes "cuban" where you meant "Kubernetes" and you
fix it three times across two sessions, it offers to learn the word.

**What it reads.** Requires `read_caret_text` above — it re-reads the field a
few seconds after typing into it and diffs the result. It only ever considers
single-word substitutions between similar-sounding words; a rewritten sentence
teaches it nothing and is discarded.

**It never writes to your dictionary.** Observations go into a review queue
(`learned.yaml`) and appear under tray ▸ Dictionary ▸ Suggestions. An entry
becomes real when you click accept, and not before. A dictation tool that
silently rewrote your words based on inferred intent would be worse than one
that occasionally gets a word wrong.

### 3. `context.enabled` — the focused app (on by default)

This one *is* on by default, so it is described here in full: Svara reads the
**executable name and window title** of the app you are dictating into. It uses
them to pick per-app rules (chat apps lose the trailing period; terminals get
line-safe insertion) and to mine proper nouns from the title as a per-utterance
recognition boost — "PR #142 — Svara streaming fix" boosts "Svara".

It does not read the window's contents, take screenshots, or record which apps
you use over time. The app name is stored alongside each entry in `history.db`
so you can find "that thing I dictated into Slack"; `history.enabled: false`
turns that off, and `context.enabled: false` turns the whole thing off.

For comparison: this is the same capability cloud dictation tools implement by
uploading screenshots of your screen to their servers.

---

## Checking the processing location

To check the desktop app, install its models and dictate while offline.
In the WebGPU trial, wait for **Start dictating**, disconnect the network
and speak. The browser’s network inspector should show no requests or
WebSocket connections during capture or transcription. The [browser test](web/trial/check_site.py)
does this with a public sample. Neither mode makes a compliance certification claim.

---

## Clearing local data

Close the browser dialog to discard its transcript. Clearing site data for
the Svara website also removes its cached model. If you used **Copy text**,
your system clipboard may still contain the result.

On desktop, clear transcripts from **History** where available. To remove all
local data, quit Svara and remove the folders for your edition listed
[above](#what-svara-writes-to-your-disk). This also removes your settings
and personal dictionary. The stable edition can cache models separately in
`~/.cache/huggingface`, which other applications may also use.
