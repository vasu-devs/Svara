"""MyWhisper application — wires everything together.

Flow:  long-press hotkey ▶ Recorder (pre-roll + mic) ▶ queue ▶ worker thread
       worker: faster-whisper ▶ cleanup pipeline ▶ Win32 text injection
       UX:     on-screen pill overlay + tray icon + audio feedback
"""

import json
import logging
import os
import queue
import shutil
import subprocess
import sys
import threading
import time

import numpy as np

from .audio import PORTAUDIO_LOCK, Recorder
from .context import ContextProvider
from .endpoint import should_finish
from .history import History
from .hotkey import create_listener, create_mouse_listener
from .incremental import IncrementalFinalizer
from .injection import TextInjector
from .overlay import Overlay
from .pipeline import CleanupPipeline, UtteranceContext
from .pipeline.text_rules import apply_edit_commands, has_edit_command
from .quickkeys import QuickKeys
from .redact import E_STT_DECODE, E_STT_STREAM, redact, shape
from .scratchpad import Scratchpad
from .streaming import LiveScreen, StreamState, align_remainder, make_policy, same_words
from .transcriber import Transcriber
from .transforms import CommandMode, Transformer
from .voice_session import VoiceSession, matches as take_matches
from .tray import Tray
from .updater import Updater

log = logging.getLogger(__name__)

try:
    import math
    import struct
    import winsound

    _SR = 44100
    _TONE_CACHE: dict[tuple[float, int, float], bytes] = {}

    def _make_tone(freq: float, ms: int, vol: float) -> bytes:
        """A short, soft sine-wave chime — winsound.Beep is a raw square wave
        with hard on/off edges (a harsh click), so this shapes a sine with a
        smooth attack/release envelope instead: pleasant, not alarming."""
        n = int(_SR * ms / 1000)
        attack = max(1, int(_SR * 0.008))
        release = max(1, int(_SR * 0.05))
        samples = bytearray()
        for i in range(n):
            env = min(1.0, i / attack) * min(1.0, (n - i) / release)
            s = math.sin(2 * math.pi * freq * i / _SR) * vol * env
            samples += struct.pack("<h", int(max(-1.0, min(1.0, s)) * 32767))
        header = struct.pack(
            "<4sI4s4sIHHIIHH4sI",
            b"RIFF", 36 + len(samples), b"WAVE", b"fmt ", 16, 1, 1, _SR,
            _SR * 2, 2, 16, b"data", len(samples))
        return header + bytes(samples)

    def _chime(freq: float, ms: int = 130, vol: float = 0.3, to: float | None = None):
        key = (freq, ms, vol)
        wav = _TONE_CACHE.get(key)
        if wav is None:
            wav = _make_tone(freq, ms, vol)
            _TONE_CACHE[key] = wav

        def _play():
            try:
                winsound.PlaySound(wav, winsound.SND_MEMORY | winsound.SND_NODEFAULT)
            except Exception:  # noqa: BLE001
                pass

        threading.Thread(target=_play, daemon=True).start()
except ImportError:  # Linux: the mic library plays too
    def _chime(freq: float, ms: int = 130, vol: float = 0.3, to: float | None = None):
        """One short warm "bloop": a low-mid tone that dips slightly in pitch
        as it fades, rounded at both ends, with a quiet sub-octave so it sits
        in the chest rather than the ears. ~180 ms. Off-thread."""
        def _play():
            try:
                import sounddevice as sd
                sr = 44100
                n = int(sr * 0.18)
                t = np.arange(n) / sr
                f = freq * (0.86 ** (t / t[-1]))             # gentle dip, not a slide
                phase = 2 * np.pi * np.cumsum(f) / sr
                env = np.minimum(1.0, t / 0.008) * np.exp(-t / 0.07) \
                    * np.minimum(1.0, (n - np.arange(n)) / (sr * 0.02))
                wave = (np.sin(phase) + 0.5 * np.sin(phase / 2) + 0.08 * np.sin(2 * phase)) * env
                with PORTAUDIO_LOCK:  # sd.play is not thread-safe (double free)
                    sd.play((wave * vol * 0.55).astype(np.float32), sr, blocking=True)
            except Exception:  # noqa: BLE001 — a chime must never matter
                pass

        threading.Thread(target=_play, daemon=True).start()


class MyWhisperApp:
    # Defaults so a partially built app (tests, --test) behaves: no on-demand
    # unloading unless __init__ turned it on.
    _unload_after_s = 0.0
    _unload_timer = None
    voice = None          # the voice-onboarding session while one is running

    def __init__(self, cfg: dict, no_tray: bool = False, transcriber=None,
                 show_welcome: bool = False, quiet_start: bool = False):
        self.cfg = cfg
        self.show_welcome = show_welcome  # setup just finished → open You're-all-set
        self.quiet_start = quiet_start    # login autostart → no pill flash/toast
        self.paused = False
        self._stop_lock = threading.Lock()
        self._shutdown = threading.Event()
        self._queue: queue.Queue = queue.Queue()
        self._stream_ctx: dict | None = None
        self._stopping = False
        self._finalize_timer = None
        self._processing_pending = False
        self._voice_rms: float | None = None  # your speaking-loudness baseline

        self._model_switch = False
        self._active_app = ""      # exe about to receive the dictation
        self._active_title = ""
        # The per-utterance context (target app, locale, terminal/chat/elevated
        # flags, optional caret text). Captured once at recording start so the
        # rest of the run is a pure function of it.
        self.context_provider = ContextProvider(cfg)
        self._ctx: UtteranceContext = UtteranceContext()
        self._cap_warned = False   # one max-duration warning per recording
        self.recorder = Recorder(
            cfg["audio"], cfg["recording"],
            on_device_change=lambda name: self._notify(
                f"Microphone changed — now listening on: {name}"))
        from .paths import logs_dir
        self.recorder.set_spill_path(logs_dir() / "recovery.raw")
        self.injector = TextInjector(cfg["injection"], notify=self._notify)
        # Wayland: an inline preview at the caret where the app supports it
        # (text-input-v3), keystrokes elsewhere.
        self.ime = None
        if sys.platform.startswith("linux") and bool(cfg["injection"].get("inline_preview", True)):
            from .ime_wayland import ImePreview
            self.ime = ImePreview()
        self.cleanup = CleanupPipeline(cfg["cleanup"], cfg.get("dictionary"),
                                       locale_cfg=cfg.get("locale"),
                                       context_cfg=cfg.get("context"))
        self.history = History(cfg.get("history"))
        self.scratchpad = Scratchpad(
            bool((cfg.get("scratchpad") or {}).get("enabled", True)))
        self.whisper_mode = bool(cfg["audio"].get("whisper_mode", False))
        if self.whisper_mode:
            self.recorder.gain = self.WHISPER_GAIN
        self.updater = Updater(notify=self._notify)
        self.transformer = Transformer(self.cleanup.llm, cfg.get("transforms"),
                                       history=self.history,
                                       notify=self._notify, app=self)
        # Auto-learn needs BOTH opt-ins: it is built on reading text Svara did
        # not produce, so the caret permission gates the dictionary one.
        dict_cfg = cfg.get("dictionary") or {}
        ctx_cfg = cfg.get("context") or {}
        from .autolearn import AutoLearner
        from .dictionary_io import LearnQueue
        self.learn_queue = LearnQueue(
            threshold=int(dict_cfg.get("auto_learn_threshold", 3)))
        self.auto_learner = AutoLearner(
            self.learn_queue,
            enabled=bool(dict_cfg.get("auto_learn", False))
            and bool(ctx_cfg.get("read_caret_text", False)),
            notify=self._notify)
        if dict_cfg.get("auto_learn") and not ctx_cfg.get("read_caret_text"):
            log.info("dictionary.auto_learn is on but context.read_caret_text "
                     "is off — auto-learn needs to read the field it typed "
                     "into, so it stays disabled")

        shortcuts = dict(cfg.get("shortcuts") or {})
        actions = {
            "paste_last": self.paste_last,
            "copy_last": self.copy_last,
            "polish": self.transformer.polish,
            "scratchpad": self.show_scratchpad,
            "view_diff": self.transformer.view_last_diff,
            "dictionary": self.show_dictionary,
        }
        # Transform slots 1-9 bind through the same mechanism; the registry
        # already rejected duplicate combos, so a slot can never silently
        # shadow one of the built-ins above.
        for combo, run in self.transformer.registry.hotkey_map(
                self.transformer.run_slot).items():
            name = f"slot:{combo}"
            if combo in shortcuts.values():
                log.warning("transform hotkey %s is already a Svara shortcut — "
                            "the slot binding is skipped", combo)
                continue
            shortcuts[name] = combo
            actions[name] = run
        self.quickkeys = QuickKeys(shortcuts, actions)
        self.current_theme = cfg["ui"].get("theme", "minimal-dark")
        self.current_wave = cfg["ui"].get("wave", "strings")
        self.current_bg = cfg["ui"].get("bg", "gradient")
        self.session_words = 0
        self.overlay = Overlay(
            cfg["ui"],
            get_level=lambda: self.recorder.level,
            get_bands=lambda: self.recorder.bands(),
            on_click=self._pill_clicked,
            on_cycle=self.cycle_theme,
            on_cycle_wave=self.cycle_wave,
            on_cycle_bg=self.cycle_bg,
            get_stats=lambda: (
                self.recorder.elapsed(),
                self.session_words,
                f"{self.current_theme} · {self.current_wave} · {self.current_bg}",
            ),
            on_move=lambda x, y: self._save_state(pos=[x, y]),
        )
        # Reuse a transcriber already loaded during first-run setup, else load now
        # — or, with model.unload_after_min, on the first hotkey.
        self._unload_after_s = 60 * float(cfg["model"].get("unload_after_min", 0) or 0)
        self.transcriber = transcriber or Transcriber(
            cfg["model"], lazy=self._unload_after_s > 0)  # loads + warms up
        self._unload_timer: threading.Timer | None = None
        if self._unload_after_s:
            # Load now, in the background, so the first dictation is instant;
            # the idle timer frees everything after model.unload_after_min.
            def _preload():
                self.transcriber.ensure()
                if getattr(self, "tray", None):
                    self._refresh_tray()
                if not self._live_engine:   # it cleans its own text
                    self.cleanup.llm.warm(self.cleanup.level)
                self._schedule_unload()
            threading.Thread(target=_preload, daemon=True, name="preload").start()

        self.hotkey = create_listener(
            cfg["recording"],
            on_start=self.start_recording,
            on_commit=self.stop_recording,
            on_cancel=self.cancel_recording,
            on_lock=self.on_lock,
            is_recording=lambda: self.recorder.recording,
        )
        self.hotkey.on_onboard = self.toggle_onboarding   # FIFO `onboard` token (Linux)
        self.hotkey.on_skip = self.skip_line                # FIFO `skip` token: the page's Skip
        self.voice: VoiceSession | None = None             # the onboarding session, while on
        # Mouse-button push-to-talk (off unless recording.mouse_button is
        # set): same gestures on a side button, and live typing keeps
        # streaming while the button is held — a mouse hold eats no keystrokes.
        self.mouse_ptt = create_mouse_listener(
            cfg["recording"],
            on_start=self.start_recording,
            on_commit=self.stop_recording,
            on_cancel=self.cancel_recording,
            on_lock=self.on_lock,
            is_recording=lambda: self.recorder.recording,
        )
        self.meeting = None  # a MeetingSession while the tray toggle is on
        # Optional voice-command key (off unless shortcuts.command_key is set):
        # hold it, say "make this friendlier", release — applied to selection.
        self.command_mode = None
        cmd_key = (cfg.get("shortcuts") or {}).get("command_key")
        if cmd_key:
            try:
                self.command_mode = CommandMode(
                    cmd_key, cfg["recording"], self.recorder,
                    lambda: self.transcriber, self.transformer,
                    overlay=self.overlay, notify=self._notify)
            except Exception:  # noqa: BLE001 — a bad key must not kill the app
                log.warning("command mode disabled (bad key %r?)", cmd_key,
                            exc_info=True)
        self.tray = Tray(self) if (cfg["ui"]["tray"] and not no_tray) else None

    # -- properties for the tray -------------------------------------------

    @property
    def model_label(self) -> str:
        return (
            f"{self.cfg['model']['name']} on {self.transcriber.device_used} "
            f"({self.transcriber.compute_used})"
        )

    def toggle_paused(self):
        self.paused = not self.paused
        log.info("Paused" if self.paused else "Resumed")

    def _refresh_tray(self):
        """pystray only rebuilds its native menu after one of ITS OWN item
        clicks fires (or at startup) — a change made from the Svara window
        never runs through that path, so the tray would keep showing stale
        checked-state/text until the user happened to click some unrelated
        tray item. Call this after any out-of-band state change."""
        if self.tray and self.tray.icon:
            try:
                self.tray.icon.update_menu()
            except Exception:  # noqa: BLE001
                pass

    # -- model switching -------------------------------------------------------

    @property
    def is_multilingual(self) -> bool:
        """Whether the ACTIVE model understands non-English speech (gates the
        language picker — offering Hindi on an English-only model is a trap)."""
        try:
            return bool(self.transcriber.capabilities.multilingual)
        except Exception:  # noqa: BLE001
            return True

    def set_model(self, value: str):
        """Switch models live from the tray: download if needed (toast
        progress), load in a worker thread, swap atomically, persist.
        Dictation keeps working on the old model until the new one is ready."""
        if self._model_switch or value == self.cfg["model"]["name"]:
            return
        if self.recorder.recording:
            # A live switch mid-utterance would hand the streamer/worker a
            # different model than the one whose partial-word hypothesis
            # they're already mid-way through aligning against — garbled or
            # duplicated text, silently. Simplest safe rule: finish first.
            if self.tray:
                self.tray.notify("Finish this dictation first, then switch "
                                 "models — mid-recording switches can garble "
                                 "the live text.")
            return
        self._model_switch = True

        def work():
            try:
                from . import cuda_setup as cuda
                from .paths import ensure_config
                from .setup_ui import (_CPU_OK, _apply_config, _download_model,
                                       display_name)
                name = display_name(value)
                dev = self.transcriber.device_used
                comp = self.transcriber.compute_used
                # A GPU-tier model with no GPU present would otherwise load
                # silently on CPU (tens of seconds per utterance) — exactly
                # what the CPU-first default was chosen to avoid.
                if value not in _CPU_OK and not cuda.gpu_present():
                    if self.tray:
                        self.tray.notify(
                            f"{name} needs an NVIDIA GPU, which this machine "
                            "doesn't have — staying on the current model.")
                    return
                # Upgrading to a big model on a GPU machine still running CPU:
                # fetch the CUDA runtime so the upgrade actually delivers.
                if (value not in _CPU_OK and dev == "cpu"
                        and cuda.gpu_present() and not cuda.cuda_available()):
                    if self.tray:
                        self.tray.notify(
                            f"Downloading GPU support (~1.3 GB) for {name}— "
                            "one time, please wait…")
                    if cuda.download_cuda():
                        cuda.setup()
                        dev, comp = "cuda", "int8_float16"
                if self.tray:
                    self.tray.notify(f"Getting {name} ready — dictation keeps "
                                     "working on the current model meanwhile…")
                mcfg = dict(self.cfg["model"])
                mcfg.update(name=value, device=dev, compute_type=comp)
                _download_model(value, mcfg, {"done": 0, "total": 0})
                # required=True: a switch that fails must raise so the handler
                # below toasts and KEEPS the working model. Silently swapping
                # in a dead transcriber would take dictation down on purpose.
                new = Transcriber(mcfg, required=True)  # loads + warms up
                self.transcriber = new
                self.cfg["model"]["name"] = value
                self.cfg["model"]["device"] = new.device_used
                self.cfg["model"]["compute_type"] = new.compute_used
                _apply_config(ensure_config(), value, new.device_used,
                              new.compute_used)
                if self.tray:
                    self.tray.notify(f"✓ {name} is now active "
                                     f"(on {new.device_used})")
                log.info("model → %s on %s", value, new.device_used)
            except Exception:  # noqa: BLE001
                log.exception("model switch failed")
                if self.tray:
                    self.tray.notify("Model switch failed — still on "
                                     f"{self.cfg['model']['name']}. "
                                     "See logs/mywhisper.log")
            finally:
                self._model_switch = False
                self._refresh_tray()

        threading.Thread(target=work, daemon=True, name="model-switch").start()

    @property
    def gpu_available(self) -> bool:
        """Whether an NVIDIA GPU is present (gates the Device menu's GPU option)."""
        try:
            from . import cuda_setup as cuda
            return cuda.gpu_present()
        except Exception:  # noqa: BLE001
            return False

    def set_device(self, device: str):
        """Switch the CURRENT model to run on cpu or cuda, live from the tray.
        Downloads the CUDA runtime on first switch to GPU if needed."""
        if self._model_switch or device == self.transcriber.device_used:
            return
        if self.recorder.recording:
            if self.tray:
                self.tray.notify("Finish this dictation first, then switch "
                                 "devices — mid-recording switches can garble "
                                 "the live text.")
            return
        self._model_switch = True

        def work():
            try:
                from . import cuda_setup as cuda
                from .paths import ensure_config
                from .setup_ui import _apply_config

                if device == "cuda":
                    if not cuda.gpu_present():
                        if self.tray:
                            self.tray.notify("No NVIDIA GPU detected on this machine.")
                        return
                    if not cuda.cuda_available():
                        if self.tray:
                            self.tray.notify(
                                "Downloading GPU support (~1.3 GB) — one time, "
                                "please wait…")
                        if not cuda.download_cuda():
                            if self.tray:
                                self.tray.notify(
                                    "Couldn't download GPU support — staying on CPU.")
                            return
                    cuda.setup()
                    comp = "int8_float16"
                else:
                    comp = "int8"
                if self.tray:
                    self.tray.notify(f"Switching to {device.upper()} — dictation "
                                     "keeps working on the current device "
                                     "meanwhile…")
                mcfg = dict(self.cfg["model"])
                mcfg.update(device=device, compute_type=comp)
                # required=True: a switch that fails must raise so the handler
                # below toasts and KEEPS the working model. Silently swapping
                # in a dead transcriber would take dictation down on purpose.
                new = Transcriber(mcfg, required=True)  # loads + warms up
                self.transcriber = new
                self.cfg["model"]["device"] = new.device_used
                self.cfg["model"]["compute_type"] = new.compute_used
                _apply_config(ensure_config(), self.cfg["model"]["name"],
                              new.device_used, new.compute_used)
                if self.tray:
                    self.tray.notify(f"✓ Now running on {new.device_used.upper()}")
                log.info("device → %s (%s)", new.device_used, new.compute_used)
            except Exception:  # noqa: BLE001
                log.exception("device switch failed")
                if self.tray:
                    self.tray.notify("Device switch failed — still on "
                                     f"{self.transcriber.device_used.upper()}. "
                                     "See logs/mywhisper.log")
            finally:
                self._model_switch = False
                self._refresh_tray()

        threading.Thread(target=work, daemon=True, name="device-switch").start()

    # -- streaming ------------------------------------------------------------

    def set_streaming_mode(self, mode: str):
        """live = type as you speak · preview = show while speaking, type after
        · off = classic batch. Takes effect on the next recording, persists."""
        self.cfg["streaming"]["mode"] = mode
        self._save_state(streaming_mode=mode)
        self._refresh_tray()
        log.info("streaming → %s", mode)

    # -- language ------------------------------------------------------------

    @property
    def current_language(self):
        """Whisper language code in effect, or None for auto-detect."""
        return self.transcriber.cfg.get("language")

    def set_language(self, code):
        """Switch the transcription language live (None = auto-detect)."""
        # transcriber.cfg is its OWN dict (setup_ui builds a fresh copy of
        # cfg["model"] to construct it) — writing only there meant the next
        # set_model()/set_device() would rebuild from the original, still-
        # stale cfg["model"] and silently revert the language just picked.
        # cfg["model"] is the source of truth; keep the live transcriber in
        # sync too so the change takes effect immediately, not just later.
        self.cfg["model"]["language"] = code
        self.transcriber.cfg["language"] = code
        self._save_state(language=code or "auto")
        self._refresh_tray()
        log.info("language → %s", code or "auto-detect")

    # -- the Svara window (how-to + live test + language) ---------------------

    def show_howto(self, first_run: bool = False):
        from .howto_ui import show_howto

        show_howto(self, first_run=first_run)

    def _howto_signal_listener(self):
        """Launching Svara while it is already running — from the Start Menu,
        from Windows Search, by double-clicking the exe again — signals this
        named event, and the running copy answers by opening Settings.

        Settings, not the guide: someone who searched "Svara" and clicked it is
        looking for the application, and a click that appears to do nothing is
        how a tray app gets reported as broken. The guide is one button away
        inside it. (The event name is unchanged so an older running copy still
        understands a newer exe's signal during an upgrade.)
        """
        if os.name != "nt":
            return
        import ctypes

        k32 = ctypes.windll.kernel32
        handle = k32.CreateEventW(None, False, False, "Svara_ShowHowTo")
        if not handle:
            return
        try:
            while not self._shutdown.is_set():
                if k32.WaitForSingleObject(handle, 500) == 0:  # WAIT_OBJECT_0
                    log.info("launched while already running — opening Settings")
                    self.show_settings()
        finally:
            k32.CloseHandle(handle)

    # -- notifications / quick actions ---------------------------------------

    def _notify(self, message: str):
        if self.tray:
            self.tray.notify(message)
        elif os.name != "nt" and shutil.which("notify-send"):
            subprocess.Popen(["notify-send", "-a", "Svara", "Svara", message])
        else:
            log.info("notify: %s", message)

    def paste_last(self):
        """Win+Alt+Z (configurable): re-paste the last dictation at the
        cursor — the rescue for a chat that ate your message."""
        text = self.history.last()
        if not text:
            self._notify("No dictation in history yet.")
            return
        from .injector import paste_text, wait_modifiers_released
        wait_modifiers_released()
        paste_text(text, restore=self.cfg["injection"]["restore_clipboard"])

    def copy_last(self):
        text = self.history.last()
        if not text:
            self._notify("No dictation in history yet.")
            return
        from .injector import _clipboard_set
        if _clipboard_set(text):
            self._notify("Last dictation copied to the clipboard.")

    # -- whisper mode ---------------------------------------------------------

    WHISPER_GAIN = 3.0

    def toggle_whisper_mode(self):
        """Boost mic gain so speaking at a whisper still transcribes well
        (late-night dictation, open offices). Off restores the configured
        base gain, so a custom audio.gain survives the round-trip."""
        self.whisper_mode = not getattr(self, "whisper_mode", False)
        base = float(self.cfg["audio"].get("gain", 1.0) or 1.0)
        self.recorder.gain = self.WHISPER_GAIN if self.whisper_mode else base
        self._save_state(whisper_mode=self.whisper_mode)
        self._refresh_tray()
        log.info("whisper mode %s", "on" if self.whisper_mode else "off")
        self._notify("Whisper mode ON — speak softly, keep the mic close."
                     if self.whisper_mode else "Whisper mode off.")

    # -- cleanup level --------------------------------------------------------

    def set_cleanup_level(self, level: str):
        self.cleanup.set_level(level)
        self.cfg["cleanup"]["level"] = level
        self._save_state(cleanup_level=level)
        self._refresh_tray()

    def set_self_corrections(self, enabled: bool):
        self.cleanup.self_corrections_enabled = bool(enabled)
        self.cfg["cleanup"]["self_corrections"] = bool(enabled)
        self._save_state(self_corrections=bool(enabled))
        self._refresh_tray()

    def set_writing_style(self, style: str):
        from .pipeline.writing_style import STYLES
        if style not in STYLES:
            return
        self.cleanup.set_writing_style(style)
        self.cfg["context"]["writing_style"] = style
        self._save_state(writing_style=style)

    def set_developer_syntax(self, enabled: bool):
        self.cleanup.chain.get("developer_syntax").enabled = bool(enabled)
        self.cfg["cleanup"]["developer_syntax"] = bool(enabled)
        self._save_state(developer_syntax=bool(enabled))

    # -- hotkey rebind (live) -------------------------------------------------

    def set_hotkey(self, spec: str):
        """Switch the dictation key without a restart. The old listener stops
        first; if the new one can't start, the old one comes back."""
        if spec == self.cfg["recording"]["hotkey"]:
            return
        old = self.hotkey
        try:
            old.stop()
        except Exception:  # noqa: BLE001
            pass
        rec_cfg = dict(self.cfg["recording"])
        rec_cfg["hotkey"] = spec
        try:
            new = create_listener(
                rec_cfg,
                on_start=self.start_recording,
                on_commit=self.stop_recording,
                on_cancel=self.cancel_recording,
                on_lock=self.on_lock,
                is_recording=lambda: self.recorder.recording,
            )
            new.start()
        except Exception:  # noqa: BLE001
            log.exception("hotkey %r failed — keeping the old one", spec)
            self._notify(f"Couldn't use '{spec}' as the hotkey — keeping "
                         f"{self.cfg['recording']['hotkey']}.")
            try:
                old.start()
            except Exception:  # noqa: BLE001
                pass
            return
        self.hotkey = new
        self.cfg["recording"]["hotkey"] = spec
        self._save_state(hotkey=spec)
        self._refresh_tray()
        self._notify(f"Hotkey changed — double-tap {spec} to dictate.")

    def set_mouse_button(self, button: str | None):
        """Bind/unbind a mouse side button as a second dictation key, live."""
        current = self.cfg["recording"].get("mouse_button")
        if button == current:
            return
        if self.mouse_ptt:
            self.mouse_ptt.stop()
            self.mouse_ptt = None
        self.cfg["recording"]["mouse_button"] = button
        if button:
            self.mouse_ptt = create_mouse_listener(
                self.cfg["recording"],
                on_start=self.start_recording,
                on_commit=self.stop_recording,
                on_cancel=self.cancel_recording,
                on_lock=self.on_lock,
                is_recording=lambda: self.recorder.recording,
            )
            if self.mouse_ptt is None:  # bad name — reflect reality in config
                self.cfg["recording"]["mouse_button"] = None
                button = None
            else:
                self.mouse_ptt.start()
        self._save_state(mouse_button=button)
        self._refresh_tray()
        self._notify(f"Mouse dictation on the {button} button — hold it and "
                     "speak." if button else "Mouse dictation off.")

    # -- meeting mode ---------------------------------------------------------

    @property
    def meeting_active(self) -> bool:
        return self.meeting is not None and self.meeting.active

    def toggle_meeting(self):
        """Tray ▸ Meeting mode: start/stop noting both sides of the call."""
        if self.meeting_active:
            m, self.meeting = self.meeting, None
            threading.Thread(target=m.stop, daemon=True,
                             name="meeting-stop").start()
            return
        try:
            import soundcard  # noqa: F401 — fail here, not mid-capture
        except Exception:  # noqa: BLE001
            self._notify("Meeting mode needs the 'soundcard' package — "
                         "pip install soundcard (source runs only).")
            return
        from .meeting import MeetingSession
        self.meeting = MeetingSession(
            get_transcriber=lambda: self.transcriber,
            llm=self.cleanup.llm,
            mcfg=self.cfg.get("meeting"),
            notify=self._notify)
        try:
            self.meeting.start()
        except Exception:  # noqa: BLE001
            log.exception("meeting mode failed to start")
            self._notify("Couldn't start meeting mode — see the log.")
            self.meeting = None
        self._refresh_tray()

    # -- updates --------------------------------------------------------------

    def check_updates_now(self):
        threading.Thread(target=lambda: self.updater.check_and_stage(quiet=False),
                         daemon=True, name="update-check").start()

    def apply_update(self):
        self.updater.apply(self.shutdown)

    # -- windows (history / scratchpad) --------------------------------------

    def show_history(self):
        from .howto_ui import show_history
        show_history(self)

    def show_scratchpad(self):
        from .howto_ui import show_scratchpad
        show_scratchpad(self)

    def show_dictionary(self):
        from .howto_ui import show_dictionary
        show_dictionary(self)

    def show_settings(self):
        from .settings_ui import show_settings
        show_settings(self)

    # -- locale (live) --------------------------------------------------------

    def set_english_variant(self, variant: str):
        """en-US / en-GB / en-CA … — spelling conventions for English output."""
        self.cfg.setdefault("locale", {})["english_variant"] = variant
        self.cleanup.set_locale_option("english_variant", variant)
        self.context_provider.cfg = self.cfg
        self._save_state(english_variant=variant)
        self._refresh_tray()
        log.info("english variant → %s", variant)

    def set_romanize(self, mode: str):
        self.cfg.setdefault("locale", {})["romanize"] = mode
        self.cleanup.set_locale_option("romanize", mode)
        self._save_state(romanize=mode)
        self._refresh_tray()
        log.info("romanize → %s", mode)

    @property
    def english_variant(self) -> str:
        return str((self.cfg.get("locale") or {}).get("english_variant", "en-US"))

    @property
    def romanize_mode(self) -> str:
        return str((self.cfg.get("locale") or {}).get("romanize", "never"))

    # -- start at login ------------------------------------------------------

    @property
    def autostart_enabled(self) -> bool:
        """The registry is the source of truth — state.json only records the
        user's intent so a self-heal on the next launch knows what to do."""
        from .install import autostart_registered
        return autostart_registered()

    def toggle_autostart(self):
        from .install import set_autostart
        enable = not self.autostart_enabled
        ok = set_autostart(enable)
        self._save_state(autostart=enable if ok else not enable)
        self._refresh_tray()
        if ok and self.tray:
            self.tray.notify(
                "Svara will start with Windows — dictation is always ready."
                if enable else
                "Svara won't start with Windows. You'll need to launch it "
                "yourself after each restart.")

    def toggle_fillers(self):
        self.cleanup.strip_fillers_enabled = not self.cleanup.strip_fillers_enabled

    def toggle_llm(self):
        self.cleanup.llm.cfg["enabled"] = not self.cleanup.llm.cfg["enabled"]

    # -- personal dictionary (words, replacements, snippets) -----------------

    def edit_dictionary(self):
        """Open dictionary.yaml in the user's editor (seeded on first use).
        The table editor (tray ▸ Dictionary ▸ Edit words…) is the friendlier
        route; this stays for people who'd rather edit YAML."""
        from .dictionary_io import seed_dictionary_file
        try:
            os.startfile(str(seed_dictionary_file()))  # noqa: S606 — user-initiated
        except OSError:
            log.exception("could not open dictionary.yaml")

    def add_dictionary_word(self, word: str):
        """Quick-add from the Svara window: one word/phrase → dictionary.yaml
        → live reload. The retention loop that makes Svara learn your words."""
        from .dictionary_io import load_dictionary, save_dictionary

        word = (word or "").strip().strip(",")
        if not word:
            return
        data = load_dictionary()
        words = list(data.get("words") or [])
        if word.lower() in (str(w).lower() for w in words):
            self._notify(f"'{word}' is already in your dictionary.")
            return
        words.append(word)
        data["words"] = words
        if not save_dictionary(data):
            self._notify("Couldn't save the dictionary — see logs/mywhisper.log")
            return
        self.reload_dictionary(quiet=True)
        self._notify(f"Added '{word}' — Svara will recognize it from now on.")

    def reload_dictionary(self, quiet: bool = False):
        """Re-read config.yaml + dictionary.yaml and apply live — no restart.
        Covers: recognition boost (hotwords), replacements, snippets, spoken
        punctuation."""
        from . import config as config_mod
        from .paths import ensure_config
        try:
            fresh = config_mod.load(ensure_config())
            dcfg = config_mod.merged_dictionary(fresh)
        except Exception:  # noqa: BLE001
            log.exception("dictionary reload failed")
            return
        self.cfg["dictionary"] = dcfg
        self.cleanup.personalizer.reload(dcfg)
        hot = self.cleanup.personalizer.hotwords
        self.cfg["model"]["hotwords"] = hot
        self.transcriber.cfg["hotwords"] = hot  # live transcriber, immediately
        n_words = len(dcfg.get("words") or [])
        n_rules = (len(dcfg.get("replacements") or {})
                   + len(dcfg.get("snippets") or {}))
        log.info("dictionary reloaded — %d words boosted, %d text rules",
                 n_words, n_rules)
        if not quiet:
            self._notify(f"Dictionary reloaded — {n_words} words boosted, "
                         f"{n_rules} replacement/snippet rules active.")

    def _save_state(self, **kv):
        from .paths import state_path

        sp = state_path()
        try:
            state = {}
            if sp.is_file():
                state = json.loads(sp.read_text(encoding="utf-8"))
            state.update(kv)
            sp.write_text(json.dumps(state), encoding="utf-8")
        except (OSError, ValueError):
            pass

    def cycle_theme(self):
        """◐ button on the pill: next color theme, live. Persists."""
        from .themes import theme_names

        names = theme_names()
        idx = names.index(self.current_theme) if self.current_theme in names else -1
        self.set_theme(names[(idx + 1) % len(names)])

    def cycle_wave(self):
        """✦ button on the pill: next visualizer style, live. Persists."""
        from .overlay import WAVES

        idx = WAVES.index(self.current_wave) if self.current_wave in WAVES else -1
        self.set_wave_named(WAVES[(idx + 1) % len(WAVES)])

    def cycle_bg(self):
        """▦ button / right-click the pill: next background style. Persists."""
        from .overlay import BGS

        idx = BGS.index(self.current_bg) if self.current_bg in BGS else -1
        self.set_bg_named(BGS[(idx + 1) % len(BGS)])

    def set_wave_named(self, name: str):
        self.current_wave = name
        self.overlay.set_wave(name)
        self._save_state(wave=name)
        log.info("visualizer → %s", name)

    def set_bg_named(self, name: str):
        self.current_bg = name
        self.overlay.set_bg(name)
        self._save_state(bg=name)
        log.info("background → %s", name)

    def set_reduced_motion(self, enabled: bool):
        self.cfg["ui"]["reduced_motion"] = bool(enabled)
        self.overlay.set_reduced_motion(bool(enabled))
        self._save_state(reduced_motion=bool(enabled))

    def set_theme(self, name: str):
        """Switch the overlay theme live and remember it across restarts."""
        self.current_theme = name
        self.overlay.set_theme(name)
        if not self.recorder.recording:  # brief preview of the new look
            self.overlay.show("listening")
            threading.Timer(1.4, lambda: (
                self.overlay.hide() if not self.recorder.recording else None
            )).start()
        self._save_state(theme=name)
        log.info("theme → %s", name)

    # -- recording control ----------------------------------------------------

    def start_recording(self):
        if self.paused or self.recorder.recording:
            return
        if self._processing_pending or self._stopping:
            self._notify("Finishing your previous dictation — try again in a moment.")
            return
        if not self.recorder.available:
            self._notify("No microphone is available — reconnect it or check Windows microphone access. Svara will retry automatically.")
            return
        # Say why nothing is going to happen, rather than opening the pill and
        # swallowing the utterance. The monitor thread is retrying the load.
        if not self.transcriber.ready and not self._unload_after_s:
            self._notify("Still loading the speech model — try again in a "
                         "moment. (Check logs/mywhisper.log if this persists.)")
            return
        # On-demand engine: load while the mic already records (the streamer
        # and the worker wait for `ensure`); the LLM warms alongside.
        if self._unload_timer is not None:
            self._unload_timer.cancel()
            self._unload_timer = None
        if self._unload_after_s:
            threading.Thread(target=self.transcriber.ensure, daemon=True,
                             name="model-load").start()
            if not self._live_engine:
                threading.Thread(target=self.cleanup.llm.warm, args=(self.cleanup.level,),
                                 daemon=True, name="llm-warm").start()
        self._cap_warned = False
        # Context snapshot: which app gets this dictation (per-app rules,
        # injection strategy, locale), and its window title's proper nouns →
        # recognition boost. Taken once, here, so the streamer and the worker
        # both see the same target even if focus moves while we transcribe.
        self._ctx, hotwords = self.context_provider.capture()
        self._active_app, self._active_title = self._ctx.app, self._ctx.title
        self.transcriber.cfg["context_hotwords"] = (
            ", ".join(hotwords) if hotwords else None)
        self.recorder.start()
        if self.voice is not None:
            # Onboarding take: the island keeps showing the line; no streaming.
            self._stream_ctx = {"typed_total": 0, "mode": "off", "utterance": self._ctx,
                                "take": True}
            log.info("● recording a take…")
            return
        self.overlay.show("listening")
        # No sound on a push-to-talk start by design — the pill is the cue and
        # a tone on every start got old fast. A deliberate double-tap gets one.
        if self.cfg["ui"]["sounds"] and int(self.cfg["recording"].get("toggle_taps", 1)) > 1:
            _chime(300, 180, 0.34)   # one warm bloop: "listening"
        if self.tray:
            self.tray.set_recording(True)
        mode = self.cfg["streaming"]["mode"]
        # Whole-utterance cleanup no longer forces preview: live typing puts
        # raw words down and the finalizer rewrites each sentence in place as
        # it is polished. An elevated window discards synthetic input, so it
        # gets one clean insertion at the end instead.
        if mode == "live" and not self.injector.streams_into(self._ctx):
            mode = "preview"
            log.info("live typing disabled for %s (elevated) — text is inserted "
                     "when you finish", self._ctx.app or "this window")
        self._stream_ctx = {"typed_total": 0, "mode": mode,
                            "utterance": self._ctx, "live_lock": threading.Lock()}
        if mode in ("preview", "live"):
            target = self._live_streamer if self._live_engine else self._streamer
            threading.Thread(target=target, args=(self._stream_ctx,),
                             daemon=True, name="streamer").start()
        log.info("● recording…")

    # -- voice onboarding -------------------------------------------------------

    def _voice_root(self):
        from pathlib import Path
        if os.name == "nt":
            from .paths import base_dir
            return base_dir() / "voice"
        return Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local/share") / "svara" / "voice"

    def toggle_onboarding(self):
        """Start or pause the voice session: the island shows the line to
        read, each hold of the key records one take, release saves it."""
        if self.voice is not None:
            self._notify(f"Voice onboarding paused at {self.voice.done}/{self.voice.total} lines. "
                         "Run it again to continue.")
            self.voice = None
            if self.recorder.recording:
                self.cancel_recording()   # the half-read line is not a take
            self.overlay.hide()
            return
        self.voice = VoiceSession(self._voice_root())
        log.info("voice onboarding: %d/%d lines done — listening hands-free",
                 self.voice.done, self.voice.total)
        threading.Thread(target=self.transcriber.ensure, daemon=True,
                         name="model-load").start()   # the take check needs the live engine
        self._show_prompt(announce=True)

    def skip_line(self):
        if self.voice is not None and not self.recorder.recording:
            self.voice.skip()
            self._show_prompt()

    def _show_prompt(self, announce: bool = False, retry: bool = False):
        cur = self.voice.current if self.voice else None
        if cur is None:
            self._notify("Voice onboarding complete — every line is recorded. "
                         "Run bench/voice_measure.py to see the results.")
            self.overlay.prompt("", "", state="complete", done=self.voice.total if self.voice else 0,
                                total=self.voice.total if self.voice else 0,
                                minutes=round(self.voice.seconds / 60, 1) if self.voice else 0,
                                styles=self.voice.progress() if self.voice else [])
            self.voice = None
            threading.Timer(6.0, self.overlay.hide).start()
            return
        line_id, text, style = cur
        if (announce or self.voice.block_start()) and not self.overlay._island:
            self._notify(f"Hold the key and read each line. {self.voice.style_hint(style)}")
        styles = [k for k, _h in self.voice.styles]
        per_style = len(self.voice._order[style])
        in_style = sum(1 for i in self.voice._order[style] if (i, style) in self.voice._done)
        self.overlay.prompt(
            text, f"{self.voice.done + 1}/{self.voice.total} · {style}",
            hint=self.voice.style_hint(style), style=style, style_index=styles.index(style),
            style_count=len(styles), line_done=in_style, line_total=per_style,
            done=self.voice.done, total=self.voice.total, key=self.cfg["recording"]["hotkey"],
            next=self.voice.upcoming() or "", styles=self.voice.progress(),
            last="" if retry else self.voice.last_text, retry=retry,
            minutes=round(self.voice.seconds / 60, 1))

    def on_lock(self):
        """Double-tap: hands-free mode — recording continues until next tap."""
        if not self.recorder.recording:
            return
        self.overlay.show("locked")
        if self.cfg["ui"]["sounds"]:
            _chime(784, 130, 0.3)  # G5 — soft, bright: "now hands-free"
        log.info("🔒 locked (hands-free) — tap %s to finish",
                 self.cfg["recording"]["hotkey"])

    def _pill_clicked(self):
        """Clicking the pill finishes the recording (same as the hotkey)."""
        if self.recorder.recording:
            self.stop_recording()

    # -- loudness → CAPS (expressive formatting) --------------------------------

    def _seg_caps_flags(self, segs, window, update: bool = False) -> list[bool]:
        """Per-segment CAPS flags, judged against the MEDIAN loudness of the
        utterance itself (blended with a slow global baseline).

        The median is shout-proof and seed-proof: one loud segment can't drag
        it, and a quiet first segment can't poison it — the failure mode that
        made everything type in caps.
        """
        exp = self.cfg["cleanup"]["expressive"]
        sr = self.recorder.sr
        rms: list[float] = []
        for _text, start, end in segs:
            seg = window[int(start * sr):int(end * sr)]
            rms.append(float(np.sqrt(np.mean(seg * seg)))
                       if len(seg) >= sr // 10 else 0.0)
        vals = [r for r in rms if r > 1e-6]
        med = float(np.median(vals)) if vals else 0.0
        if med > 1e-6:
            if self._voice_rms is None:
                self._voice_rms = med
            elif update:
                self._voice_rms = 0.9 * self._voice_rms + 0.1 * med
        base = self._voice_rms or med
        out: list[bool] = []
        for (_text, start, end), r in zip(segs, rms):
            out.append(bool(
                exp["enabled"] and base > 1e-6
                and (end - start) >= 0.35          # sustained, not a pop
                and r >= exp["caps_ratio"] * base
            ))
        return out

    def _word_caps_flags(self, segs, window, update: bool = False) -> list[bool]:
        """Per-word CAPS flags (aligned with the joined word list of segs)."""
        seg_flags = self._seg_caps_flags(segs, window, update=update)
        flags: list[bool] = []
        for (text, _s, _e), f in zip(segs, seg_flags):
            flags.extend([f] * len(text.split()))
        return flags

    @staticmethod
    def _apply_caps(words: list[str], flags: list[bool]) -> list[str]:
        return [w.upper() if i < len(flags) and flags[i] else w
                for i, w in enumerate(words)]

    def cancel_recording(self, quiet: bool = False):
        """Quick tap: discard whatever was captured, inject nothing."""
        with self._stop_lock:
            if not self.recorder.recording:
                return
            if self._finalize_timer is not None:
                self._finalize_timer.cancel()
                self._finalize_timer = None
            self._stopping = False
            # keep_tail: a cancel is usually tap 1 of a double-tap — hand its
            # audio to the pre-roll so the locked recording hears everything
            audio = self.recorder.stop(keep_tail=True)
            self.recorder.discard_recovery()  # cancelled — nothing to recover
            fin = (self._stream_ctx or {}).get("finalizer")
            if fin is not None:
                fin.cancel()
            if (self._stream_ctx or {}).get("ime") and self.ime is not None:
                self.ime.clear()
            dropped, self._stream_ctx = self._stream_ctx, None  # stops the streamer thread
        if dropped and self._live_engine:
            threading.Thread(target=self._drop_live, args=(dropped,), daemon=True,
                             name="live-cancel").start()
        self.overlay.hide()
        self._schedule_unload()
        if self.tray:
            self.tray.set_recording(False)
        if audio is not None:
            if self.cfg["ui"]["sounds"] and not quiet:
                _chime(440, 90, 0.2)  # A4 — soft, brief: "discarded, no big deal"
            log.info("✕ cancelled (%s)", "silence, listening again" if quiet else "tap")

    def stop_recording(self):
        """Stop with a ~0.4s tail-grace: the mic keeps capturing briefly so the
        word you were finishing when you tapped never gets cut off."""
        if self._stopping or not self.recorder.recording:
            return
        self._stopping = True
        if self.voice is None:   # a take keeps the prompt on screen
            self.overlay.hide()   # your words are already on screen: the pill goes at the tap
        if self.cfg["ui"]["sounds"] and self.voice is None:   # a take: the next line is the confirmation
            _chime(240, 180, 0.3)   # a lower bloop: "done"
        self._finalize_timer = threading.Timer(0.4, self._finalize_stop,
                                               args=(self._stream_ctx,))
        self._finalize_timer.daemon = True
        self._finalize_timer.start()

    def _finalize_stop(self, expected_ctx=None):
        try:
            with self._stop_lock:
                if expected_ctx is not None and expected_ctx is not self._stream_ctx:
                    return
                if not self._stopping or self._shutdown.is_set():
                    return
                audio = self.recorder.stop()  # clears pre-roll: no tail leaks
                ctx, self._stream_ctx = self._stream_ctx, None
                self._processing_pending = audio is not None
            if self.tray:
                self.tray.set_recording(False)
            if audio is None:
                self.overlay.hide()
                self.recorder.discard_recovery()
                return
            self._queue.put((audio, ctx))
        finally:
            if expected_ctx is None or self._stream_ctx is None or expected_ctx is self._stream_ctx:
                self._stopping = False

    # -- background threads -----------------------------------------------------

    def _committed_so_far(self) -> str:
        """Latest preview or typed words for semantic endpointing.
        Empty when streaming is off, in which case
        `should_finish` degrades to the plain silence timer."""
        ctx = self._stream_ctx or {}
        return ctx.get("preview_text") or " ".join(ctx.get("all_typed") or [])

    def _monitor(self):
        """Auto-stop on silence, max-duration cap, and mic health (always-on)."""
        rec_cfg = self.cfg["recording"]
        auto = rec_cfg["auto_stop"]
        last_health = time.monotonic()
        while not self._shutdown.is_set():
            time.sleep(0.05)
            if not self.recorder.recording:
                # Voice onboarding listens on its own: the moment a take has
                # been saved, the mic opens for the next line.
                if (self.voice is not None and not self._processing_pending
                        and not self._stopping and not self.paused):
                    self.start_recording()
                    continue
                # Every 3s while idle: revive the mic stream if it died
                # (headset unplug, sleep/resume, device switch).
                now = time.monotonic()
                if now - last_health >= 3.0:
                    last_health = now
                    self.recorder.ensure_alive()
                    # Hyprland forgets runtime binds on every config reload.
                    rearm = getattr(self.hotkey, "ensure_bound", None)
                    if rearm is not None:
                        rearm()
                    # audio.device_policy: external_first moves to a headset or
                    # dock mic the moment one appears — only while idle, never
                    # mid-utterance.
                    self.recorder.reevaluate_device()
                    # A model that failed to load at login (no network yet,
                    # half-written cache) gets picked up here rather than
                    # leaving the app permanently mute.
                    if not self.transcriber.ready and self.transcriber.retry():
                        self._notify("Speech model loaded — Svara is ready. "
                                     f"Double-tap {self.cfg['recording']['hotkey']} "
                                     "and speak.")
                        self._refresh_tray()
                continue
            if self.recorder.elapsed() > rec_cfg["max_seconds"]:
                log.info("max duration reached — stopping")
                self._notify("Time limit reached — typing what you said.")
                self.stop_recording()
                continue
            if self.voice is not None:
                # A take ends itself: you read the line, you pause, it is saved.
                # (Nothing heard for a long while: keep listening, it costs nothing.)
                if self.recorder.speech_ms() >= 350 and self.recorder.silence_ms() >= 1000:
                    self.stop_recording()
                elif self.recorder.elapsed() > 30:
                    # half a minute without a word: not a take, listen afresh (silently)
                    self.cancel_recording(quiet=True)
                continue
            hands_free_ms = float(auto.get("hands_free_silence_ms", 0) or 0)
            hands_free = self.hotkey.locked or rec_cfg["mode"] == "press_to_toggle"
            if (hands_free_ms and hands_free
                    and self.recorder.speech_ms() > 0
                    and self.recorder.silence_ms() >= hands_free_ms):
                log.info("hands-free: %.0fs of silence — stopping", hands_free_ms / 1000)
                self.stop_recording()
                continue
            elif (not self._cap_warned
                    and rec_cfg["max_seconds"] > 90
                    and self.recorder.elapsed()
                    > rec_cfg["max_seconds"] - 60):
                self._cap_warned = True
                self._notify("One minute of recording time left — Svara will "
                             "finish and type automatically at the limit.")
            elif (
                rec_cfg["mode"] == "press_to_toggle"
                and auto["enabled"]
                and not self.hotkey.locked
                and self.recorder.speech_ms() >= auto["min_speech_ms"]
                and should_finish(
                    self._committed_so_far(),
                    self.recorder.silence_ms(),
                    auto["silence_ms"],
                    max_silence_ms=float(auto.get("max_silence_ms", 0) or 0),
                    semantic=bool(auto.get("semantic", False)))
            ):
                log.info("end of utterance — stopping")
                self.stop_recording()

    def _streamer(self, ctx: dict):
        """While recording: re-transcribe the rolling buffer every interval.

        preview → live words shown inside the pill (nothing typed until stop).
        live    → words typed at the cursor once two consecutive passes agree
                  on them (LocalAgreement); the final pass appends the rest.

        Latency control: audio whose words are fully committed gets TRIMMED at
        segment (silence) boundaries, so each pass only re-transcribes a small
        recent window — the pass time stays ~constant however long you talk.
        """
        scfg = self.cfg["streaming"]
        interval = scfg["interval_ms"] / 1000.0
        sr = self.recorder.sr
        min_samples = int(scfg["min_audio_s"] * sr)
        # The mode the app resolved for THIS target, not the configured one —
        # start_recording downgrades live→preview for terminals and elevated
        # windows.
        live = ctx.get("mode", scfg["mode"]) == "live"
        # The commit/trim policy lives in streaming.py as a pure state machine,
        # so the benchmark can replay exactly what the app does instead of
        # approximating it. `t0` and `committed` are mirrored into ctx because
        # the finalising worker decodes the SAME trimmed window — that is what
        # keeps the stream/tail boundary from duplicating or dropping words.
        state = StreamState(
            policy=make_policy(scfg.get("commit_policy", "local_agreement"),
                               hold_back=int(scfg.get("hold_back", 1)),
                               confident_after=int(scfg.get("confident_after", 12))),
            sr=sr,
            max_window_s=float(scfg.get("max_window_s", 0) or 0))
        context_words = int(scfg.get("context_prompt_words", 0) or 0)
        ctx.setdefault("t0", 0)          # samples trimmed (their words are typed)
        ctx.setdefault("committed", [])  # words typed since t0
        # Trimmed audio is final — decode and polish it NOW, in the background,
        # so release only pays for the tail. In live mode the polished spans
        # also replace their raw run on screen as they arrive.
        utt = ctx.get("utterance", self._ctx)
        fin = ctx["finalizer"] = IncrementalFinalizer(
            lambda audio, prompt: self.transcriber.transcribe(audio, prompt=prompt),
            lambda text: self.cleanup.run(
                " ".join(apply_edit_commands(text.split())), ctx=utt),
            sr=sr)
        screen = ctx["screen"] = LiveScreen()
        ctx["raw"] = []                  # every committed word, styled, in order
        ctx["shown_done"] = []           # words of trimmed audio, for the preview
        retype = bool(scfg.get("retype_on_finish", True))
        while (self.recorder.recording and ctx is self._stream_ctx
               and not self._shutdown.is_set()):
            t_start = time.perf_counter()
            if not self.transcriber.ready:   # on-demand engine still loading
                time.sleep(0.05)
                continue
            audio = self.recorder.snapshot()
            if audio is not None and len(audio) - state.t0 >= min_samples:
                try:
                    window = audio[state.t0:]
                    # Optional rolling context: hand the decoder the words we
                    # already typed, so a partial window is not decoded as if
                    # the speaker had just started talking. Off by default —
                    # it can also induce repetition, so it needs a --bench
                    # number before it earns being on.
                    prompt = None
                    if context_words and state.committed:
                        prompt = " ".join(state.committed[-context_words:])
                    segs = self.transcriber.transcribe_partial(window,
                                                               prompt=prompt)
                    if not (self.recorder.recording and ctx is self._stream_ctx):
                        break
                    hyp = " ".join(t for t, _s, _e in segs).split()
                    if len(hyp) >= 6 and len(set(w.lower() for w in hyp)) <= 2:
                        continue   # "code code code": a hallucination loop, not speech
                    # Commit on agreement whatever the mode and whether the key
                    # is held: committed audio is trimmed and finalized in the
                    # background. Whether anything is TYPED is decided below.
                    prior, old_t0 = list(state.committed), state.t0
                    step = state.step(segs, len(window), can_type=True)
                    if step.has_new:
                        # loudness → CAPS on the way out; `committed` stays
                        # raw so hypothesis alignment is never disturbed
                        flags = self._word_caps_flags(segs, window)
                        ctx["raw"].extend(self._apply_caps(step.words, flags)[
                            step.commit_from:step.commit_to])
                    if step.trimmed_samples:
                        gone = (prior + step.words[step.commit_from:step.commit_to]
                                )[:step.trimmed_words]
                        ctx["shown_done"].extend(gone)
                        fin.push(audio[old_t0:old_t0 + step.trimmed_samples], gone)
                    with self._stop_lock:
                        if ctx is not self._stream_ctx or not self.recorder.recording:
                            break
                        ctx["t0"] = state.t0
                        ctx["committed"] = list(state.committed)
                        # Live typing — never while the dictation key (Alt!) is
                        # physically held, synthetic keystrokes would arrive as
                        # Alt+char and be eaten; the backlog is typed on release.
                        # Inline preview wins whenever the focused field speaks
                        # text-input: no keystrokes, no held-modifier problem,
                        # the app draws the preview in its own style.
                        # Inline only in the field the dictation started in: after a
                        # focus change the preview must not follow you to another chat.
                        inline = (self.ime is not None and self.ime.active
                                  and ctx.get("ime_gen", self.ime.generation) == self.ime.generation)
                        typing = (live and not inline and not self.hotkey.held
                                  and self.injector.streams_into(utt))
                        if inline:
                            ctx["ime"] = True
                            ctx.setdefault("ime_gen", self.ime.generation)
                            covered = fin.covered
                            rest = [] if covered is None else ctx["raw"][covered:]
                            unstable = step.words[len(state.committed):]
                            preview = " ".join(
                                apply_edit_commands((fin.text.split() if fin.text else [])
                                                    + rest + unstable))
                            self.ime.preedit(preview + (" " if preview else ""))
                        if typing:
                            before = screen.text
                            raw = ctx["raw"]
                            backlog = raw[len(screen.marks):]
                            if backlog:
                                screen.append(backlog)
                                self.session_words += len(backlog)
                            # "remove the last five words" / "scrap that":
                            # erase on screen right now; the finalizer applies
                            # the same rule to the text it polishes.
                            if has_edit_command(raw[ctx.get("edit_from", 0):]):
                                edited = apply_edit_commands(raw)
                                a = len(os.path.commonprefix([raw, edited]))
                                screen.rewrite(a, None, " ".join(edited[a:]))
                                ctx["edit_from"] = len(raw)
                            if retype:
                                for a, b, text in fin.take_ready():
                                    # Only a span that changes WORDS is rewritten
                                    # while you talk; case and punctuation wait
                                    # for the end, so the text stops jumping.
                                    if same_words(screen.raw(a, b), text):
                                        ctx.setdefault("deferred", []).append((a, b, text))
                                    else:
                                        for d in ctx.pop("deferred", []):
                                            self._apply_span(screen, *d, utt)
                                        self._apply_span(screen, a, b, text, utt)
                            self._sync_screen(screen, before, utt)
                    # The island shows the words only when they are not already
                    # landing at the cursor; otherwise just the listening dot.
                    draft = ("" if typing or inline else " ".join(
                        apply_edit_commands(ctx["shown_done"] + step.words)))
                    ctx["preview_text"] = draft or " ".join(ctx["raw"])
                    self.overlay.set_preview(self.cleanup.preview(draft, utt) if draft else "")
                except Exception:  # noqa: BLE001
                    # The first failure is loud: a streaming loop that fails
                    # every pass types nothing at all, and at DEBUG that looks
                    # exactly like "the user said nothing". Later ones drop to
                    # DEBUG so a flaky pass can't spam the log 5×/second.
                    if not ctx.get("stream_error_logged"):
                        ctx["stream_error_logged"] = True
                        log.warning("%s streaming pass failed — live typing may "
                                    "produce nothing this utterance",
                                    E_STT_STREAM, exc_info=True)
                    else:
                        log.debug("streaming pass failed", exc_info=True)
            time.sleep(max(0.05, interval - (time.perf_counter() - t_start)))

    @property
    def _live_engine(self) -> bool:
        return self.cfg["model"].get("backend") == "live"

    def _live_streamer(self, ctx: dict):
        """The live engine's path: hand audio over as it arrives and show what
        comes back. The engine revises its own text, so there is nothing to
        agree on, trim or polish here."""
        self.transcriber.ensure()
        backend = self.transcriber.backend
        if backend is None or ctx is not self._stream_ctx:
            return   # the load failed and said why, or this dictation is over
        if not backend.alive:
            log.warning("the live engine had stopped — starting it again")
            self.transcriber.unload()
            if not self.transcriber.ensure():
                return
            backend = self.transcriber.backend
        from .asr.live import TypedText, dictionary_words
        backend.words = dictionary_words(self.cfg.get("dictionary"))
        ctx["screen"], ctx["typed"] = LiveScreen(), TypedText()
        with ctx["live_lock"]:
            if ctx.get("ended"):
                return
            session = ctx["live"] = backend.open(
                lambda settled, moving: self._show_live(ctx, settled, moving))
        while (self.recorder.recording and ctx is self._stream_ctx
               and not self._shutdown.is_set()):
            audio = self.recorder.snapshot()
            if audio is not None and len(audio) > session.fed:
                with ctx["live_lock"]:
                    if ctx.get("ended"):
                        return
                    session.feed(audio[session.fed:])
            time.sleep(0.05)

    def _show_live(self, ctx: dict, settled: str, moving: str):
        """One update. Fields that take an inline preview get all of it; by
        keystroke only settled words are typed, so the cursor does not flicker
        over guesses, and the pill carries the rest."""
        utt = ctx.get("utterance", self._ctx)
        whole = (settled + moving).strip()
        with self._stop_lock:
            if ctx is not self._stream_ctx or not self.recorder.recording:
                return
            # Mid-correction the engine can lose most of the sentence for an update
            # or two. Half the text vanishing is shown once two updates agree on it.
            doubt, ctx["doubt"] = ctx.get("doubt"), None
            if len(whole) < len(ctx.get("preview_text") or "") / 2 and (
                    doubt is None or not whole.startswith(doubt)):
                ctx["doubt"] = whole
                return
            inline = (self.ime is not None and self.ime.active
                      and ctx.get("ime_gen", self.ime.generation) == self.ime.generation)
            typing = (ctx["mode"] == "live" and not inline and not self.hotkey.held
                      and self.injector.streams_into(utt))
            ctx["preview_text"] = whole
            if inline:
                ctx["ime"] = True
                ctx.setdefault("ime_gen", self.ime.generation)
                self.ime.preedit(whole + (" " if whole else ""))
            elif typing:
                self._type_live(ctx, ctx["typed"].update(settled, moving), utt)
        self.overlay.set_preview("" if inline else whole)

    def _type_live(self, ctx: dict, text: str, utt) -> None:
        if utt is not None and utt.is_terminal:
            text = text.replace("\n", " ")   # Enter at a prompt is a submit
        screen, before = ctx["screen"], ctx["screen"].text
        screen.text = text + " " if text else ""
        if screen.text != before:
            self._sync_screen(screen, before, utt)

    def _drop_live(self, ctx: dict):
        with ctx["live_lock"]:
            ctx["ended"] = True
        if ctx.get("live") is not None:
            try:
                ctx["live"].cancel()
            except Exception:  # noqa: BLE001 — the next dictation restarts a dead engine
                log.warning("cancelling the live engine failed", exc_info=True)

    def _finish_live(self, audio, ctx: dict) -> tuple[str, int]:
        """The rest of the audio, then the engine's final text, delivered once."""
        utt = ctx.get("utterance", self._ctx)
        with ctx["live_lock"]:
            ctx["ended"] = True
        session = ctx.get("live")
        if session is None:      # released before the engine was up
            self.transcriber.ensure()
            text = " ".join(t for t, _s, _e in self.transcriber.transcribe(audio))
        else:
            session.feed(audio[session.fed:])
            text = session.finish()
        text = text.strip()
        screen = ctx.get("screen")
        if ctx.get("ime"):
            text = self._auto_transform(text) if text else text
            return text, self._commit_inline(text, ctx.get("ime_gen"))
        if screen is not None and screen.text:
            self._type_live(ctx, text, utt)
            return text, len(screen.text)
        if not text:
            return "", 0
        text = self._auto_transform(text)
        return text, self.injector.inject(text, utt)

    def _commit_inline(self, text: str, gen) -> int:
        """Turn the inline preview into text, in the field it started in and
        nowhere else. If that field lost focus the app has already kept the
        preview as text; delivering again anywhere would duplicate it, so the
        final wording only goes to the clipboard."""
        if self.ime is not None and self.ime.active and self.ime.generation == gen:
            if text:
                self.ime.commit(text + " ")
                return len(text) + 1
            self.ime.clear()
            return 0
        if text:
            from .injector import _clipboard_set
            _clipboard_set(text)
            self._notify("You switched fields while dictating: the text stayed where you "
                         "started, and the final wording is on the clipboard.")
        return 0

    def _apply_span(self, screen: LiveScreen, a: int, b: int | None, text: str,
                    utt) -> None:
        """A polished span replaces its raw run in the screen model: the
        correction the user spoke ("no, I meant 3+3") lands in the text field
        at the next `_sync_screen`."""
        if utt is not None and utt.is_terminal:
            text = text.replace("\n", " ")   # Enter at a prompt is a submit
        screen.rewrite(a, b, text)

    def _sync_screen(self, screen: LiveScreen, before: str, utt) -> None:
        """Send the fewest keystrokes that turn `before` into what the screen
        model now holds: backspace over the differing tail, type the rest.
        One pass's appends, edits and polished rewrites become one edit."""
        after = screen.text
        common = len(os.path.commonprefix([before, after]))
        retract, new = len(before) - common, after[common:]
        if retract:
            self.injector.retract(retract)
        if new:
            self.injector.inject_stream(new, utt)

    def _record_history(self, text: str):
        self.history.record(text, app=self._active_app)
        self.recorder.discard_recovery()  # typed successfully — crash file obsolete
        # Watch for the user correcting what we typed (opt-in, suggest-only).
        self.auto_learner.watch(text)

    def _auto_transform(self, text: str) -> str:
        """`transforms.auto_after_dictation` — run a slot over every finished
        dictation. Silent no-op when no slot is set or no LLM is reachable;
        this runs on the hot path and must never toast or block."""
        slot = self.transformer.registry.auto_slot()
        if slot is None:
            return text
        try:
            out = self.transformer.apply_to_text(text, slot)
        except Exception:  # noqa: BLE001
            log.debug("auto-transform failed — using the raw dictation",
                      exc_info=True)
            return text
        if out:
            log.info("auto-transform %r applied (%s)", slot.name, shape(out))
            return out
        return text

    def _worker(self):
        """Transcribe → clean → inject, in arrival order."""
        while not self._shutdown.is_set():
            try:
                audio, ctx = self._queue.get(timeout=0.25)
            except queue.Empty:
                continue
            try:
                utterance = (ctx or {}).get("utterance", self._ctx)
                dur = len(audio) / self.recorder.sr
                if (ctx or {}).get("take") and self.voice is not None:
                    self.recorder.discard_recovery()
                    cur = self.voice.current
                    # Does this sound like the line? A quick pass with the live
                    # engine; a conversation or a cough must not become a take.
                    self.transcriber.ensure()
                    heard = " ".join(t for t, _s, _e in self.transcriber.transcribe_partial(audio))
                    if cur is None or not take_matches(cur[1], heard):
                        log.info("take rejected (%.1fs): not the line", dur)
                        self._show_prompt(retry=True)
                        continue
                    path = self.voice.save_take(audio)
                    log.info("take %s: %.1fs", "saved" if path else "too short, read it again", dur)
                    self._show_prompt()
                    continue
                if self._live_engine:
                    t0 = time.perf_counter()
                    text, n = self._finish_live(audio, ctx or {"live_lock": threading.Lock()})
                    self.overlay.hide()
                    if not text:
                        self.recorder.discard_recovery()
                        log.info("(no speech detected — %.1fs of audio)", dur)
                        continue
                    self.session_words += len(text.split())
                    self._record_history(text)
                    log.info("✓ %.1fs audio → %d chars, %.2fs after release | %s",
                             dur, n, time.perf_counter() - t0, redact(text))
                    continue
                self.transcriber.ensure()   # on-demand engine: wait for the load
                fin = (ctx or {}).get("finalizer")
                if fin is not None:
                    t0 = time.perf_counter()
                    screen: LiveScreen = ctx["screen"]
                    # The last span is cleaned without the LLM: it costs ~1 s
                    # per call and the words are already on screen.
                    # The chain directly: CleanupPipeline.run() would reset the level
                    # to the configured "high" and call the LLM after all.
                    quick = lambda t: self.cleanup.chain.run(   # noqa: E731
                        " ".join(apply_edit_commands(t.split())),
                        (utterance or self.cleanup.context()).with_level("medium")) if t.strip() else ""
                    # Release is instant: keep what is already polished, take the
                    # rest as it stands, and decode only the window since the last
                    # trim (~0.3 s on the GPU) so the word being finished is not lost.
                    # shortcut: the last sentence skips the LLM polish, upgrade by
                    # polishing it after the commit if users miss it.
                    polished, covered = fin.stop_now()
                    window = audio[ctx.get("t0", 0):]
                    heard = (" ".join(t for t, _s, _e in self.transcriber.transcribe_partial(window))
                             if len(window) >= int(0.3 * self.recorder.sr) else "")
                    rest = align_remainder(ctx.get("committed", []), heard.split())
                    tail = quick(" ".join(ctx.get("raw", [])[covered:] + rest))
                    text = " ".join(p for p in (polished, tail) if p).strip()
                    if ctx.get("ime"):
                        # The preview becomes the text: one commit, no keystrokes.
                        text = self._auto_transform(text) if text else text
                        n = self._commit_inline(text, ctx.get("ime_gen"))
                        self.session_words += len(text.split())
                    elif screen.marks:
                        # Live-typed: converge the screen on the polished text.
                        before = screen.text
                        if self.cfg["streaming"].get("retype_on_finish", True):
                            for a, b, span in ctx.pop("deferred", []) + fin.take_ready():
                                self._apply_span(screen, a, b, span, utterance)
                        # the unpolished stretch gets the instant cleanup (dictionary,
                        # punctuation, edit commands) — one short rewrite at the very end
                        if covered < len(ctx["raw"]) or rest:
                            screen.rewrite(covered, None, tail)
                        self._sync_screen(screen, before, utterance)
                        text = screen.text.strip()
                        n = len(screen.text)
                    elif text:
                        text = self._auto_transform(text)
                        n = self.injector.inject(text, utterance)
                        self.session_words += len(text.split())
                    if not text:
                        self.overlay.hide()
                        self.recorder.discard_recovery()
                        log.info("(no speech detected — %.1fs of audio)", dur)
                        continue
                    self.overlay.hide()
                    self._record_history(text)
                    log.info("✓ %.1fs audio → %d chars%s, %.2fs after release "
                             "(%d chunks finalized while speaking: %.2fs decode "
                             "+ %.2fs polish) | %s", dur, n,
                             " live-typed" if screen.marks else "",
                             time.perf_counter() - t0, fin.chunks, fin.decode_s,
                             fin.polish_s, redact(text))
                    continue
                t0 = time.perf_counter()
                segs = self.transcriber.transcribe(audio)
                t_stt = time.perf_counter() - t0
                if not segs:
                    self.overlay.hide()
                    self.recorder.discard_recovery()
                    log.info("(no speech detected — %.1fs of audio)", dur)
                    continue
                # loudness → CAPS per segment, then the cleanup pipeline
                seg_flags = self._seg_caps_flags(segs, audio, update=True)
                text = " ".join(
                    (seg_text.upper() if loud else seg_text)
                    for (seg_text, _s, _e), loud in zip(segs, seg_flags))
                t0 = time.perf_counter()
                text = self.cleanup.run(text, ctx=utterance)
                if not text.strip():
                    self.overlay.hide()
                    self.recorder.discard_recovery()
                    log.info("(no text after removing speech hesitations)")
                    continue
                text = self._auto_transform(text)
                t_clean = time.perf_counter() - t0
                n = self.injector.inject(text, utterance)
                self.session_words += len(text.split())
                self.overlay.flash_done(text)
                self._record_history(text)
                # NEVER log the transcript itself — see redact.py. `redact()`
                # yields a word/char shape unless the user explicitly turned on
                # logging.debug_transcripts.
                log.info(
                    "✓ %.1fs audio → %d chars in %.2fs stt + %.2fs cleanup | %s",
                    dur, n, t_stt, t_clean, redact(text),
                )
            except Exception:  # noqa: BLE001 — one bad utterance must not kill the app
                self.overlay.hide()
                log.exception("%s failed to process utterance", E_STT_DECODE)
                self._notify("Could not finish dictation. Recovery audio has been kept; check the local log for details.")
            finally:
                self._processing_pending = False
                self._queue.task_done()
                self._schedule_unload()

    def _schedule_unload(self):
        """model.unload_after_min: free the engine after a quiet spell."""
        if not self._unload_after_s:
            return
        if self._unload_timer is not None:
            self._unload_timer.cancel()
        self._unload_timer = threading.Timer(self._unload_after_s, self._unload_if_idle)
        self._unload_timer.daemon = True
        self._unload_timer.start()

    def _unload_if_idle(self):
        if self.recorder.recording or self._processing_pending:
            return
        self.transcriber.unload()

    # -- lifecycle -------------------------------------------------------------------

    def _recover_lost_dictation(self):
        """A recovery file at boot = the last session died mid-dictation.
        Read+delete synchronously (before any new recording can overwrite
        it), transcribe in the background, deliver via clipboard + history."""
        from .paths import logs_dir
        path = logs_dir() / "recovery.raw"
        try:
            if not path.is_file() or path.stat().st_size < self.recorder.sr * 4:
                return  # nothing, or under ~1s of audio — not worth recovering
            raw = path.read_bytes()
            path.unlink()
        except OSError:
            return

        def work():
            try:
                audio = np.frombuffer(raw, dtype=np.float32)
                self.transcriber.ensure()
                segs = self.transcriber.transcribe(audio)
                text = " ".join(t for t, _, _ in segs).strip()
                if not text:
                    return
                text = self.cleanup.run(text)
                self.history.record(text, kind="recovered")
                log.debug("recovered dictation (%s)", shape(text))
                from .injector import _clipboard_set
                _clipboard_set(text)
                self._notify(f"Recovered your interrupted dictation "
                             f"({len(text.split())} words) — it's on your "
                             "clipboard and in History.")
                log.info("recovered %.1fs of crashed dictation",
                         len(audio) / self.recorder.sr)
            except Exception:  # noqa: BLE001
                log.debug("dictation recovery failed", exc_info=True)

        threading.Thread(target=work, daemon=True, name="recovery").start()

    def run(self):
        self._recover_lost_dictation()
        # The hotkey arms whether or not a microphone answered. At login the
        # Run entry fires before the audio stack is always ready, and an app
        # that refuses to start because of that is an app the user finds dead
        # after every reboot. The monitor thread reopens the mic within a few
        # seconds; until then the tray, the shortcuts and the window all work.
        if not self.recorder.open():
            self._notify("Starting up — your microphone isn't ready yet. "
                         "Svara will pick it up automatically in a moment.")
        self.hotkey.start()
        if getattr(self, "mouse_ptt", None):
            self.mouse_ptt.start()
        self.quickkeys.start()
        if self.command_mode:
            self.command_mode.start()
        upd = self.cfg.get("update") or {}
        if getattr(sys, "frozen", False) and upd.get("check", True):
            self.updater.start_background_checks(float(upd.get("hours", 24)))
        threading.Thread(target=self._monitor, daemon=True, name="monitor").start()
        threading.Thread(target=self._worker, daemon=True, name="worker").start()
        threading.Thread(target=self._howto_signal_listener, daemon=True,
                         name="howto-signal").start()

        hk = self.cfg["recording"]["hotkey"]
        mode = self.cfg["recording"]["mode"]
        if mode == "press_to_toggle":
            log.info("MyWhisper ready — press %s to start, press again "
                     "(or click the pill) to stop.", hk)
        elif "+" in hk:
            log.info("MyWhisper ready — hold %s and speak.", hk)
        else:
            log.info("MyWhisper ready — long-press [%s] and speak "
                     "(tap = cancel, double-tap = hands-free lock).", hk)

        # Setup just completed: open the "You're all set" window — its live
        # test runs THIS pipeline (pill overlay + streaming words), so what
        # the user tries is exactly what they get everywhere else.
        if self.show_welcome:
            threading.Timer(0.8, lambda: self.show_howto(first_run=True)).start()

        # Packaged app: a double-click must never look like "nothing happened".
        # Flash the pill briefly and toast from the tray once the icon is up.
        # (Skipped at login autostart — booting your PC isn't a double-click,
        # and a daily "I'm here!" toast becomes noise users disable.)
        if getattr(sys, "frozen", False) and not self.quiet_start:
            self.overlay.show("listening")
            threading.Timer(1.8, lambda: (
                self.overlay.hide() if not self.recorder.recording else None
            )).start()
            if self.tray and not self.show_welcome:
                threading.Timer(1.2, lambda: self.tray.notify(
                    f"Ready — double-tap {hk} in any text field and speak. "
                    "I live in the system tray (near the clock).")).start()

        try:
            if self.tray and self.tray.icon:
                self.tray.run()  # blocks until tray Quit
            else:
                while not self._shutdown.is_set():
                    time.sleep(0.5)
        except KeyboardInterrupt:
            pass
        finally:
            self.shutdown()

    def shutdown(self):
        if self._shutdown.is_set():
            return
        log.info("shutting down…")
        self._shutdown.set()
        if self._finalize_timer is not None:
            self._finalize_timer.cancel()
        try:
            self.hotkey.stop()
        except Exception:  # noqa: BLE001
            pass
        if getattr(self, "mouse_ptt", None):
            self.mouse_ptt.stop()
        if getattr(self, "meeting", None) and self.meeting.active:
            # Quit mid-meeting: finish properly — the transcript and summary
            # are exactly what the user would lose. Worst case a few seconds.
            try:
                self.meeting.stop()
            except Exception:  # noqa: BLE001
                log.exception("meeting shutdown failed")
        self.quickkeys.stop()
        if self.command_mode:
            self.command_mode.stop()
        self.auto_learner.stop()
        self.recorder.close()
        self.overlay.stop()
        self.history.close()
        self.scratchpad.close()
        if self.tray:
            self.tray.stop()


def run_mic_test(cfg: dict, seconds: int):
    """`--test N`: record N seconds from the mic and print the transcription."""
    transcriber = Transcriber(cfg["model"], required=True)
    print(f"Loaded {transcriber.backend.model if cfg['model'].get('backend') == 'live' else cfg['model']['name']}")
    recorder = Recorder(cfg["audio"], cfg["recording"])
    recorder.open()
    time.sleep(0.5)  # let the stream + pre-roll settle
    print(f"\n🎙  SPEAK NOW — recording {seconds}s…")
    recorder.start()
    for i in range(seconds, 0, -1):
        print(f"   …{i}", flush=True)
        time.sleep(1)
    audio = recorder.stop()
    recorder.close()
    if audio is None:
        print("No audio captured — check your microphone (--list-devices).")
        return
    # Keep the clip: it is the only way to compare engines on a real voice.
    import wave
    from .paths import logs_dir
    wav_path = logs_dir() / "last-test.wav"
    with wave.open(str(wav_path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(recorder.sr)
        w.writeframes((np.clip(audio, -1, 1) * 32767).astype(np.int16).tobytes())
    print(f"(saved to {wav_path})")
    t0 = time.perf_counter()
    segs = transcriber.transcribe(audio)
    text = " ".join(t for t, _, _ in segs)
    dt = time.perf_counter() - t0
    print(f"\nTranscribed {len(audio) / recorder.sr:.1f}s of audio in {dt:.2f}s "
          f"on {transcriber.device_used} ({transcriber.compute_used}):")
    print(f"\n  ➜ {text or '(no speech detected)'}\n")
