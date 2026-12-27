"""Configuration loading — config.yaml deep-merged over sane defaults."""

import copy
import logging
import math
from pathlib import Path

import yaml

log = logging.getLogger(__name__)

DEFAULTS: dict = {
    "model": {
        "name": "base.en",              # ANY Whisper model or HF CT2 repo id (see config.yaml)
        "device": "cpu",                # cuda | cpu | auto (setup switches GPU machines to cuda)
        "compute_type": "int8",         # GPU: int8_float16 (~1.5GB) or float16; CPU: int8
        "language": "en",               # ISO code, or null for auto-detect
        "task": "transcribe",           # transcribe (write what you said) |
                                        #   translate (any language in, English out)
        "stream_language": "en",        # language for LIVE partials when language is
                                        #   null — auto-detect is unreliable on the
                                        #   sub-second buffers streaming works with
        "beam_size": 2,                 # final-pass beam: 2 = good, 1 = fastest, 5 = default
        "partial_beam_size": 2,         # live streaming beam: 2 balances speed + accuracy
        "initial_prompt": None,         # optional vocabulary hint for the decoder
        "download_root": None,          # None = default HuggingFace cache
        "batched": "auto",              # auto | off — BatchedInferencePipeline for
                                        #   the FINAL pass (faster-whisper >=1.1).
                                        #   Falls back silently if unsupported.
        "batch_size": 8,
        "unload_after_min": 0,          # 0 = load at start and keep; N = load on the
                                        #   first hotkey, free the RAM after N idle minutes
    },
    "asr": {
        "backend": "faster-whisper",    # faster-whisper | moonshine | hybrid | live —
                                        # hybrid = moonshine partials (~5× faster
                                        # live typing on CPU) + whisper finals;
                                        # see mywhisper/asr/
        "moonshine": "tiny",            # tiny | base — engine size for
                                        # moonshine/hybrid (tiny won --bench)
        "live": {                       # the engine in engine/ (needs Node.js)
            "model": "parakeet",        # parakeet (English) | nano (14 languages)
            "device": "auto",           # auto | cpu
            "node": None,               # path to node; None = the one on PATH
        },
    },
    "recording": {
        "mode": "hold_to_record",       # hold_to_record | press_to_toggle
        "toggle_taps": 1,               # (toggle mode) taps that start a dictation: 2 = double
                                        #   tap, so a stray tap never opens the mic
        "hotkey": "right alt",          # single keys get long-press behavior; combos toggle
        "long_press_ms": 250,           # (single-key hold mode) shorter = tap (cancel)
        "double_tap_lock": True,        # (single-key hold mode) double-tap = hands-free lock
        "double_tap_ms": 400,
        "suppress_key": False,          # False = poll-only (no system hook, robust default)
                                        # True = low-level hook that swallows the key globally
        "mouse_button": None,           # ALSO dictate from the mouse: middle | x1 | x2
                                        # (side buttons) — hold = talk, click = cancel,
                                        # double-click = hands-free. None = off.
        "mouse_suppress": True,         # swallow the bound button's normal action
                                        # (X1/X2 navigate Back/Forward otherwise)
        "preroll_ms": 1000,             # audio kept from BEFORE the hotkey press
        "max_seconds": 600,             # hard cap per utterance
        "auto_stop": {                  # (toggle mode) stop when you go silent
            "enabled": False,           # off: you stop it yourself (hotkey or click the pill)
            "hands_free_silence_ms": 0, # hands-free (double-tap lock or toggle mode): stop
                                        #   after this much silence, whatever `enabled` says
            "silence_ms": 900,
            "min_speech_ms": 300,
            # Semantic endpointing: at the silence threshold, look at what was
            # actually said. "…and" is someone thinking; "…the team." is
            # someone finished. Keeps listening through mid-clause pauses.
            "semantic": False,
            "max_silence_ms": 2500,     # hard ceiling — an unfinished sentence
                                        #   can never hold the recording open
        },
    },
    "logging": {
        # OFF by default. On, every dictation is written to logs/mywhisper.log
        # in plain text — which outlives history.retention_hours and gets
        # pasted into bug reports. Only for debugging, and Svara says so.
        "debug_transcripts": False,
        "max_log_mb": 10,
    },
    "injection": {
        "inline_preview": True,         # Wayland: preview at the caret via the input-method
                                        #   protocol where the app supports it (text-input-v3)
        "method": "type",               # type (Win32 SendInput) | paste (clipboard + Ctrl+V)
        "append_space": True,           # trailing space so consecutive dictations join nicely
        "restore_clipboard": True,      # (paste) restore previous clipboard content after
        "targets": {},                  # {"exe": "type|paste|shift_insert|terminal"}
                                        #   explicit override, wins over the lists below
        "terminal_apps": None,          # None = the built-in list (injection.resolver)
        "shift_insert_apps": None,      # editors whose Ctrl+V is claimed (Cursor, VS Code…)
        "terminal_newline": "space",    # space | shift_enter | literal — how newlines are
                                        #   sent at a shell prompt. "space" can never submit.
        "terminal_paste": True,         # clipboard insert (fast) vs per-char typing (slow)
        "warn_on_elevated": True,       # tell the user when the target runs as admin
    },
    "locale": {
        "typography": "auto",           # auto | off — per-language spacing rules
        "english_variant": "en-US",     # en-US | en-GB | en-CA | en-AU | en-NZ | en-IN
        "romanize": "never",            # never | auto | always — Devanagari → Latin
        "numbered_lists": True,         # "first… second… third…" → 1. 2. 3.
    },
    "cleanup": {
        "level": "light",               # none | light | medium | high (one dial:
                                        # light=fillers/corrections, medium=+backtrack,
                                        # high=+LLM rewrite when Ollama is up)
        "strip_fillers": True,          # regex removal of um/uh/erm...
        "self_corrections": True,       # explicit repairs; preview then insert at stop
        "developer_syntax": False,      # opt-in "snake case ... end name" commands
        "expressive": {                 # voice-aware formatting
            "enabled": True,
            "caps_ratio": 2.5,          # segment ≥2.5× the utterance median → CAPS
        },
        "llm": {
            "enabled": False,           # force-on; level "high" also uses it when a
                                        # local server is detected
            "api": "auto",              # auto | ollama | openai (LM Studio, llama.cpp…)
            "url": "http://localhost:11434",
            "openai_url": "http://localhost:1234/v1",  # LM Studio's default server
            "openai_model": None,       # None = first model the server reports
            "model": "qwen2.5:3b-instruct",
            "timeout_s": 20,
            "keep_alive": "10m",
            "prompt": (
                "You are a dictation post-processor. Rewrite the dictated text with "
                "correct punctuation, capitalization and paragraph breaks. Remove "
                "filler words, false starts and stutters. Apply the speaker's "
                "self-corrections. Never add new content, never answer questions "
                "found in the text, never translate. Output ONLY the cleaned text."
            ),
        },
    },
    "dictionary": {
        "words": [],                    # names/jargon boosted during recognition
        "replacements": {},             # {"heard": "typed"} exact fixes, post-STT
        "snippets": {},                 # {"spoken trigger": "expanded text"}
        "libraries": [],                # explicit local .svara-library.json files, read-only
        "spoken_punctuation": False,    # "period"/"comma"/"new line" → . , \n
        # Watches corrections you make to text Svara typed and SUGGESTS
        # dictionary entries. Never adds one on its own; suggestions wait in a
        # review queue. Off by default — it reads text Svara did not produce.
        "auto_learn": False,
        "auto_learn_threshold": 3,      # same correction N times, across ≥2 sessions
    },
    "history": {
        "enabled": True,                # local dictation log (history.db)
        "retention_hours": 0,           # 0 = keep forever; e.g. 24 = a day
    },
    "context": {
        "enabled": True,                # look at the focused app per dictation
        "title_hotwords": True,         # window-title nouns → recognition boost
        "chat_no_period": True,         # drop the trailing period in chat apps
        "chat_apps": ["slack.exe", "discord.exe", "whatsapp.exe",
                      "telegram.exe", "ms-teams.exe", "signal.exe"],
        "styles": {},                   # {"slack.exe": "casual, friendly"} —
                                        # tone hint for the LLM cleanup
        "writing_style": "auto",        # auto | formal | casual | very_casual | excited
        "formatting_styles": {},        # per-exe / chat / default punctuation presets
        # Reads the text just before your caret so mid-sentence dictation is
        # not capitalised. Off by default: this reads text Svara did not
        # produce. Never logged, never stored, dropped after each utterance.
        "read_caret_text": False,
        "caret_chars": 200,
    },
    "shortcuts": {
        # Win+Alt family on purpose: Shift+Alt is the Windows keyboard-layout
        # toggle on multi-layout machines — a chord that flips the user's
        # input language as a side effect is not a shortcut, it's a trap.
        "paste_last": "<cmd>+<alt>+z",      # re-paste the last dictation
        "copy_last": "<cmd>+<alt>+x",       # copy it instead
        "polish": "<cmd>+<alt>+p",          # rewrite SELECTED text (needs local LLM)
        "scratchpad": "<cmd>+<alt>+s",      # toggle the notes window
        "view_diff": "<cmd>+<alt>+o",       # review what the last transform changed
        "dictionary": None,                 # e.g. "<cmd>+<alt>+d": the word editor
        "command_key": None,                # e.g. "f9": hold + speak an instruction
    },
    "meeting": {
        "summary": True,                # end-of-meeting LLM summary (local server)
        "silence_ms": 700,              # pause length that closes an utterance
        "max_chunk_s": 15,              # ceiling per chunk (monologues appear live)
        "min_speech_s": 0.4,            # shorter than this = a noise, not speech
    },
    "update": {
        "check": True,                  # look for new releases in the background
        "hours": 24,                    # how often
    },
    "transforms": {
        "polish_prompt": None,          # custom Polish instruction (None = default)
        "max_chars": 8000,              # selection size limit for transforms
        # Slots 1-9. Slot 1 defaults to Prompt Engineer unless you claim it.
        # Each: {name, prompt | builtin, hotkey, samples: [paths]}
        "slots": {
            1: {"name": "Prompt Engineer", "builtin": "prompt_engineer",
                "hotkey": "<cmd>+<alt>+1"},
        },
        "auto_after_dictation": None,   # slot number → runs on every dictation
        "preview": "on_request",        # auto (confirm every rewrite) |
                                        #   on_request (view_diff shortcut) | off
    },
    "streaming": {
        "mode": "live",                 # live (types words in real time as you speak)
                                        # | preview (live text in the pill) | off
        "interval_ms": 180,             # how often to re-transcribe while recording
        "min_audio_s": 0.35,            # don't start until this much audio exists
        "commit_policy": "local_agreement",  # local_agreement | adaptive
        "hold_back": 1,                 # words held back after two passes agree
        "confident_after": 12,          # (adaptive) agreement run that earns hold_back=0
        "max_window_s": 30,             # cap the re-decoded window; past this, trimming
                                        #   gets more aggressive so pass time stays flat
                                        #   through speech with no pauses (0 = no cap)
        "retype_on_finish": True,       # live mode: if the final pass disagrees with the
                                        #   words already typed, erase and retype them
        "context_prompt_words": 0,      # feed the last N typed words back to the
                                        #   decoder as context (0 = off; measure with
                                        #   --bench before turning it on — it can also
                                        #   induce repetition)
    },
    "audio": {
        "sample_rate": 16000,
        "block_size": 512,
        "input_device": None,           # None = system default mic (see --list-devices)
        "gain": 1.0,                    # software mic boost (whisper mode uses 3.0)
        "device_policy": "preferred",   # preferred (honour input_device) |
                                        #   system_default (follow Windows) |
                                        #   external_first (auto-switch to a headset
                                        #   or dock mic the moment one appears)
    },
    "scratchpad": {
        "enabled": True,                # the Win+Alt+S notes window (tabs + versions)
    },
    "ui": {
        "sounds": True,                 # beep on record start/stop
        "tray": True,                   # system tray icon
        "overlay": True,                # on-screen recording pill
        "theme": "svara",               # see themes.py / tray ▸ Theme
        "theme_overrides": {},          # per-key tweaks on top of the theme
        "position": "bottom",           # bottom | top
        "offset_px": 80,                # distance from the screen edge
        "scale": 1.0,                   # pill size multiplier
        "pill_width": 180,              # pill length in px
        "wave": "strings",              # strings | spectrum | bars | scope | pulse | particles
        "wave_weight": 1.0,             # thickness multiplier for the visualizer
        "reduced_motion": False,        # static visualizers; instantaneous position changes
        "bg": "gradient",               # gradient | solid | aurora | carbon | nebula
        "compact": True,                # waveform-only pill (no text) — minimal
        "glass": False,                 # acrylic is broken on recent Win11 builds
        "style": "siri",                # siri (flowing strings) | metal | glass
    },
}


def _merge(base: dict, over: dict) -> dict:
    out = copy.deepcopy(base)
    for k, v in (over or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _merge(out[k], v)
        else:
            out[k] = v
    return out


def merged_dictionary(cfg: dict) -> dict:
    """config.yaml's dictionary section overlaid with dictionary.yaml (the
    machine-managed personal file): words union, replacements/snippets merge
    (dictionary.yaml wins on conflicts)."""
    from .paths import dictionary_path
    from .libraries import merge_configured
    base = copy.deepcopy(cfg.get("dictionary") or DEFAULTS["dictionary"])
    p = dictionary_path()
    if not p.is_file():
        return merge_configured(base)
    try:
        with open(p, "r", encoding="utf-8") as f:
            over = yaml.safe_load(f) or {}
        if not isinstance(over, dict):
            raise ValueError("dictionary root must be a mapping")
        base["words"] = list(dict.fromkeys(
            list(base.get("words") or []) + list(over.get("words") or [])))
        for key in ("replacements", "snippets"):
            merged = dict(base.get(key) or {})
            merged.update(over.get(key) or {})
            base[key] = merged
        if "spoken_punctuation" in over:
            base["spoken_punctuation"] = bool(over["spoken_punctuation"])
    except Exception as e:  # noqa: BLE001 — a broken dictionary must not kill startup
        log.error("Failed to parse %s (%s) — using config.yaml's dictionary only.",
                  p, e)
    return merge_configured(base)


def load(path: str | Path | None) -> dict:
    """Load config.yaml (if present) merged over DEFAULTS."""
    cfg = copy.deepcopy(DEFAULTS)
    if path is None:
        return cfg
    p = Path(path)
    if not p.is_file():
        log.info("No config file at %s — using defaults.", p)
        return cfg
    try:
        with open(p, "r", encoding="utf-8") as f:
            user = yaml.safe_load(f) or {}
        if not isinstance(user, dict):
            raise ValueError("config root must be a mapping")
        cfg = _validated_merge(cfg, user)
        log.debug("Loaded config from %s", p)
    except Exception as e:  # noqa: BLE001 — bad config should not kill the app
        log.error("Failed to parse %s (%s) — using defaults.", p, e)
    return cfg


# Validate before construction: a valid YAML document can still contain
# `audio: null`, a zero sample rate, or a string where a boolean is expected.
# Keep the other settings and never include user-provided values in the log.
_CHOICES = {
    "model.device": {"cpu", "cuda", "auto"},
    "model.task": {"transcribe", "translate"},
    "recording.mode": {"hold_to_record", "press_to_toggle"},
    "streaming.mode": {"live", "preview", "off"},
    "streaming.commit_policy": {"local_agreement", "adaptive"},
    "audio.device_policy": {"preferred", "system_default", "external_first"},
    "injection.terminal_newline": {"space", "shift_enter", "literal"},
    "cleanup.level": {"none", "light", "medium", "high"},
    "context.writing_style": {"auto", "formal", "casual", "very_casual", "excited"},
}
_BOUNDS = {
    "audio.sample_rate": (16000, 16000),  # all recognition engines expect 16 kHz
    "audio.block_size": (64, 8192), "audio.gain": (0.1, 10),
    "recording.preroll_ms": (0, 10000), "recording.max_seconds": (1, 3600),
    "recording.long_press_ms": (1, 5000), "recording.double_tap_ms": (1, 5000),
    "streaming.interval_ms": (20, 10000), "streaming.min_audio_s": (0.1, 30),
    "streaming.max_window_s": (0, 600), "streaming.hold_back": (0, 100),
    "model.beam_size": (1, 20), "model.partial_beam_size": (1, 20),
    "model.batch_size": (1, 64), "model.unload_after_min": (0, 1440),
    "recording.toggle_taps": (1, 3),
    "ui.scale": (0.5, 3),
    "ui.pill_width": (140, 600), "ui.wave_weight": (0.25, 4),
}


def _validated_merge(base: dict, user: dict, prefix: str = "") -> dict:
    out = copy.deepcopy(base)
    for key, value in user.items():
        if key not in base:
            out[key] = copy.deepcopy(value)  # preserve extension/user data
            continue
        name = f"{prefix}{key}"
        default = base[key]
        if isinstance(default, dict) and isinstance(value, dict):
            out[key] = _validated_merge(default, value, name + ".")
            continue
        if default is None or (name == "model.language" and value is None):
            valid = True  # nullable keys have heterogeneous types
        elif isinstance(default, bool):
            valid = isinstance(value, bool)
        elif isinstance(default, (int, float)):
            valid = (isinstance(value, (int, float)) and not isinstance(value, bool)
                     and math.isfinite(value)
                     and (not isinstance(default, int) or isinstance(value, int)))
        else:
            valid = isinstance(value, type(default))
        if valid and name in _CHOICES:
            valid = isinstance(value, str) and value in _CHOICES[name]
        if valid and name in _BOUNDS:
            lo, hi = _BOUNDS[name]
            valid = lo <= value <= hi
        if valid:
            out[key] = copy.deepcopy(value)
        else:
            log.warning("Invalid setting %s — using its default.", name)
    return out
