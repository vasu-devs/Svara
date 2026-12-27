"""Entry point: python -m mywhisper [options]"""

import argparse
import ctypes
import logging
import os
import sys
from pathlib import Path


def _single_instance() -> bool:
    """Named-mutex guard so two copies never fight over the hotkey/mic."""
    if getattr(sys, "_mywhisper_mutex", None):
        return True  # already held by this process (supervisor restart)
    if os.name != "nt":
        # flock on a runtime-dir file: released by the kernel when we die, so
        # a crash never leaves a stale lock behind.
        import fcntl
        lock = Path(os.environ.get("XDG_RUNTIME_DIR", "/tmp")) / "svara.lock"
        try:
            fd = os.open(lock, os.O_RDWR | os.O_CREAT, 0o600)
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            return False
        sys._mywhisper_mutex = fd  # keep the descriptor (and the lock) alive
        return True
    handle = ctypes.windll.kernel32.CreateMutexW(None, False, "MyWhisper_SingleInstance")
    if ctypes.windll.kernel32.GetLastError() == 183:  # ERROR_ALREADY_EXISTS
        return False
    sys._mywhisper_mutex = handle  # keep the handle alive for process lifetime
    return True


def _exe_stamp() -> str:
    """Identity of the running exe (app version + size + mtime). The
    setup-done flag stores this, so a newly downloaded or updated Svara.exe
    re-runs first-run setup instead of silently inheriting a stale flag next
    to it. The version is included as a belt-and-suspenders check: size+mtime
    alone can coincidentally match if a stale/duplicate exe from an old
    download gets run again (multiple "Svara (2).exe"-style copies pile up in
    a Downloads folder) — a version bump always forces setup to re-run."""
    from . import __version__
    try:
        st = Path(sys.executable).stat()
        return f"{__version__}:{st.st_size}:{st.st_mtime_ns}"
    except OSError:
        return f"{__version__}:unknown"


def _splash(text: str | None = None, close: bool = False) -> None:
    """Drive the PyInstaller onefile splash screen (no-op in any other build)."""
    try:
        import pyi_splash

        if text is not None:
            pyi_splash.update_text(text)
        if close:
            pyi_splash.close()
    except Exception:  # noqa: BLE001
        pass


def _info_box(text: str, title: str = "Svara") -> None:
    """Topmost native message box — the windowed exe has no console, so this is
    the only way a headless launch can talk to the user."""
    if os.name != "nt":
        return
    try:
        MB_ICONINFORMATION, MB_TOPMOST, MB_SETFOREGROUND = 0x40, 0x40000, 0x10000
        ctypes.windll.user32.MessageBoxW(
            None, text, title, MB_ICONINFORMATION | MB_TOPMOST | MB_SETFOREGROUND)
    except Exception:  # noqa: BLE001
        pass


def main(*, prepare_model=None) -> int:
    # The keyboard hook thread shares the GIL with rendering/transcription —
    # a snappier switch interval keeps system-wide keyboard input responsive.
    sys.setswitchinterval(0.001)

    # Per-monitor DPI awareness: without this, Windows bitmap-stretches our
    # overlay on scaled displays and it looks blurry ("720p").
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(2)
    except Exception:  # noqa: BLE001
        pass

    parser = argparse.ArgumentParser(
        prog="mywhisper",
        description="Local, free, system-wide dictation (Wispr Flow replacement).",
    )
    parser.add_argument("--config", default=None,
                        help="path to config.yaml (default: alongside the package)")
    parser.add_argument("--model", default=None,
                        help="override model name (tiny/base/small/medium/large-v3/large-v3-turbo)")
    parser.add_argument("--cpu", action="store_true", help="force CPU (int8)")
    parser.add_argument("--no-tray", action="store_true", help="disable the tray icon")
    parser.add_argument("--test", type=int, nargs="?", const=5, default=None,
                        metavar="SECONDS",
                        help="record N seconds from the mic, print the transcription, exit")
    parser.add_argument("--doctor", action="store_true",
                        help="run environment diagnostics and exit")
    parser.add_argument("--bench", action="store_true",
                        help="measure latency (TTFW, p50/p95), WER and RTF on "
                             "this machine, then exit")
    parser.add_argument("--bench-repeats", type=int, default=3, metavar="N",
                        help="benchmark passes per clip (default 3)")
    parser.add_argument("--probe", action="store_true",
                        help="press keys to see their names/codes (find your Fn key)")
    parser.add_argument("--portable", action="store_true",
                        help="skip self-install: run from the current location "
                             "and register nothing")
    parser.add_argument("--autostart", action="store_true",
                        help="(internal) launched at Windows login — start quietly")
    parser.add_argument("--list-devices", action="store_true",
                        help="list audio input devices and exit")
    parser.add_argument("-v", "--verbose", action="store_true")
    args = parser.parse_args()

    # Windows consoles often default to cp1252, which can't print ● ✓ 🔒 etc.
    for stream in (sys.stdout, sys.stderr):
        if stream is not None:
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except Exception:  # noqa: BLE001
                pass

    handlers: list[logging.Handler] = []
    if sys.stderr is not None:  # absent when launched via pythonw.exe (silent mode)
        handlers.append(logging.StreamHandler())
    try:
        from logging.handlers import RotatingFileHandler

        from .paths import logs_dir

        handlers.append(RotatingFileHandler(
            logs_dir() / "mywhisper.log", maxBytes=1_000_000, backupCount=2,
            encoding="utf-8",
        ))
    except OSError:
        pass
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s %(levelname)-7s %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",  # full date: reboot gaps must be visible
        handlers=handlers,
    )
    # ctranslate2/faster_whisper are chatty at DEBUG
    logging.getLogger("faster_whisper").setLevel(logging.INFO)
    # Attach the transcript-redaction filter BEFORE anything can log. The
    # config isn't loaded yet, so this installs the safe default (no transcript
    # content); it is reconfigured from `logging:` once the config is read.
    from . import redact
    redact.install(None)

    if args.list_devices:
        import sounddevice as sd

        print(sd.query_devices())
        return 0

    if args.probe:
        from .hotkey import run_probe

        run_probe()
        return 0

    _splash("Starting Svara — preparing the audio engine…")

    # MUST happen before faster_whisper/ctranslate2 imports:
    from . import cuda_setup

    dll_dirs = cuda_setup.setup()

    from . import config as config_mod

    from .paths import ensure_config, state_path

    cfg_path = args.config or ensure_config()
    cfg = config_mod.load(cfg_path)

    # Upgrades never touch the user's config.yaml, so someone coming from an
    # older build has no way to discover options added since. Keep this build's
    # fully-commented config alongside it as a reference.
    from .paths import write_reference_config
    reference = write_reference_config()
    if reference is not None:
        try:
            import yaml
            raw = yaml.safe_load(Path(cfg_path).read_text(encoding="utf-8")) or {}
            # The RAW file, not the merged config — load() fills in every
            # default, so a merged view can never look out of date.
            missing = [k for k in config_mod.DEFAULTS if k not in raw]
        except Exception:  # noqa: BLE001 — this is a hint, never a failure
            missing = []
        if missing:
            logging.getLogger(__name__).info(
                "your config.yaml predates these sections: %s — they are "
                "running on defaults. See %s for the documented settings.",
                ", ".join(missing), reference.name)

    # Now that `logging:` is known, apply it (and warn loudly if the user has
    # turned transcript logging on — it writes everything they dictate to disk).
    redact.install(cfg.get("logging"))
    try:
        cap = int((cfg.get("logging") or {}).get("max_log_mb", 10))
        for handler in logging.getLogger().handlers:
            if hasattr(handler, "maxBytes"):
                handler.maxBytes = max(1, cap) * 1024 * 1024
    except (TypeError, ValueError):
        pass

    # Last theme/visualizer picked via tray or pill buttons wins over config.
    sp = state_path()
    if sp.is_file():
        try:
            import json

            saved = json.loads(sp.read_text(encoding="utf-8"))
            if not isinstance(saved, dict):
                raise ValueError("saved state must be a mapping")
            if isinstance(saved.get("reduced_motion"), bool):
                cfg["ui"]["reduced_motion"] = saved["reduced_motion"]
            if saved.get("theme"):
                cfg["ui"]["theme"] = saved["theme"]
            if saved.get("wave"):
                cfg["ui"]["wave"] = saved["wave"]
            if saved.get("bg"):
                cfg["ui"]["bg"] = saved["bg"]
            if saved.get("pos"):
                cfg["ui"]["pos"] = saved["pos"]
            if saved.get("language"):  # "auto" or a whisper language code
                cfg["model"]["language"] = (
                    None if saved["language"] == "auto" else saved["language"])
            if saved.get("streaming_mode"):
                cfg["streaming"]["mode"] = saved["streaming_mode"]
            if saved.get("cleanup_level"):
                cfg["cleanup"]["level"] = saved["cleanup_level"]
            if isinstance(saved.get("self_corrections"), bool):
                cfg["cleanup"]["self_corrections"] = saved["self_corrections"]
            if isinstance(saved.get("developer_syntax"), bool):
                cfg["cleanup"]["developer_syntax"] = saved["developer_syntax"]
            from .pipeline.writing_style import STYLES
            if isinstance(saved.get("writing_style"), str) and saved["writing_style"] in STYLES:
                cfg["context"]["writing_style"] = saved["writing_style"]
            if saved.get("whisper_mode"):
                cfg["audio"]["whisper_mode"] = True
            if saved.get("hotkey"):
                cfg["recording"]["hotkey"] = saved["hotkey"]
            if "mouse_button" in saved:  # None is a valid saved choice (off)
                cfg["recording"]["mouse_button"] = saved["mouse_button"]
            if saved.get("english_variant"):
                cfg.setdefault("locale", {})["english_variant"] = \
                    saved["english_variant"]
            if saved.get("romanize"):
                cfg.setdefault("locale", {})["romanize"] = saved["romanize"]
        except (OSError, ValueError):
            pass

    # Engine selection: asr.backend / asr.moonshine / asr.live are the documented keys;
    # they ride in the model cfg because that is the dict every Transcriber
    # construction receives (app, setup, model/device switches, --bench).
    # setdefault, so a hand-set model.backend override still wins.
    asr_cfg = cfg.get("asr") or {}
    cfg["model"].setdefault("backend", asr_cfg.get("backend", "faster-whisper"))
    cfg["model"].setdefault("moonshine", asr_cfg.get("moonshine", "tiny"))
    cfg["model"].setdefault("live", asr_cfg.get("live") or {})

    # Personal dictionary (config section + dictionary.yaml overlay) →
    # decode-time recognition boost (names, jargon).
    cfg["dictionary"] = config_mod.merged_dictionary(cfg)
    dict_words = cfg["dictionary"].get("words") or []
    if dict_words:
        cfg["model"]["hotwords"] = ", ".join(str(w) for w in dict_words)

    if args.model:
        cfg["model"]["name"] = args.model
    if args.cpu:
        cfg["model"]["device"] = "cpu"
        cfg["model"]["compute_type"] = "int8"

    if args.doctor:
        from .doctor import run_doctor

        return run_doctor(cfg, dll_dirs)

    if args.bench:
        from .bench import main as run_bench

        return run_bench(cfg, repeats=max(1, args.bench_repeats))

    if args.test is not None:
        from .app import run_mic_test

        run_mic_test(cfg, args.test)
        return 0

    if not _single_instance():
        _splash(close=True)
        if prepare_model is not None:
            from desktop.prepare import already_running
            already_running()
            return 0
        logging.getLogger(__name__).warning(
            "MyWhisper is already running — this copy will exit. "
            "(Check the tray for the mic icon.)"
        )
        # Ask the RUNNING instance to open its Svara window (how-to + test
        # area) — the user's double-click gets a real answer, from the app
        # itself, not a dialog from this doomed copy.
        signaled = False
        if os.name == "nt":
            try:
                EVENT_MODIFY_STATE = 0x0002
                k32 = ctypes.windll.kernel32
                h = k32.OpenEventW(EVENT_MODIFY_STATE, False, "Svara_ShowHowTo")
                if h:
                    signaled = bool(k32.SetEvent(h))
                    k32.CloseHandle(h)
            except Exception:  # noqa: BLE001
                pass
        if not signaled and getattr(sys, "frozen", False):
            # Fallback (an older build without the listener is running).
            hk = cfg["recording"].get("hotkey", "right alt")
            _info_box(
                "Svara is already running.\n\n"
                f"Double-tap  {hk}  in any text field and speak — your words "
                "type at the cursor.\n\n"
                "To change settings or quit, right-click the round mic icon "
                "in the system tray (bottom-right, near the clock — it may be "
                "hidden behind the ^ arrow)."
            )
        return 0

    if getattr(sys, "frozen", False) and not args.portable:
        # Self-install: a copy run from Downloads moves itself to
        # %LOCALAPPDATA%\Svara, registers autostart + Start Menu, launches
        # the installed copy and exits — so dictation survives every reboot.
        from .install import ensure_autostart, ensure_installed
        if ensure_installed(_splash):
            _splash(close=True)
            return 0  # the installed copy has taken over
        ensure_autostart()
        from .shortcuts import ensure_start_menu_shortcut
        ensure_start_menu_shortcut()

    # First run of the packaged app: show a setup window (welcome + how-to +
    # model chooser) and pre-load the chosen model so the app isn't a silent
    # mystery while the model downloads. Also re-shown to heal a config left
    # by an older build that pinned a big model to the CPU despite an NVIDIA
    # GPU being present (unusably slow — 20-30s per utterance).
    transcriber = prepare_model(cfg) if prepare_model is not None else None
    setup_completed = False
    from .paths import base_dir
    setup_flag = base_dir() / ".svara_ready"
    stamp = _exe_stamp()
    setup_done = False
    prev_stamp = None
    try:
        prev_stamp = setup_flag.read_text(encoding="utf-8").strip()
        setup_done = prev_stamp == stamp
    except OSError:
        pass
    logging.getLogger(__name__).debug(
        "setup check: this run=%s | flag on disk=%s | match=%s",
        stamp, prev_stamp, setup_done)
    # CPU-viable models: setup_ui._CPU_OK plus legacy ids from older installs
    # (not imported: that module pulls tkinter). The heal only targets big
    # models stranded on the CPU of a GPU machine.
    cpu_ok = ("tiny", "base", "small", "tiny.en", "base.en", "small.en",
              "Systran/faster-distil-whisper-small.en",
              "collabora/faster-whisper-small-hindi")
    stale_cpu_cfg = False
    try:
        from .cuda_setup import gpu_present
        stale_cpu_cfg = (cfg["model"].get("device") == "cpu"
                         and cfg["model"].get("name") not in cpu_ok
                         and gpu_present())
    except Exception:  # noqa: BLE001
        pass
    if (getattr(sys, "frozen", False)
            and (not setup_done or stale_cpu_cfg)
            and not args.no_tray and cfg["ui"].get("tray", True)):
        _splash(close=True)
        try:
            from .setup_ui import run_setup
            model, transcriber = run_setup(cfg, cfg_path)
            if model:
                setup_completed = True
                cfg["model"]["name"] = model
                if transcriber is not None:  # setup loaded it on this device
                    cfg["model"]["device"] = transcriber.device_used
                    cfg["model"]["compute_type"] = transcriber.compute_used
                try:
                    setup_flag.write_text(stamp, encoding="utf-8")
                except OSError:
                    pass
        except Exception:  # noqa: BLE001 — never let setup block the app
            logging.getLogger(__name__).debug("setup window failed", exc_info=True)

    from .app import MyWhisperApp

    _splash(f"Loading the {cfg['model']['name'].split('/')[-1]} speech model…")
    app = MyWhisperApp(cfg, no_tray=args.no_tray, transcriber=transcriber,
                       show_welcome=setup_completed, quiet_start=args.autostart)
    _splash(close=True)
    if os.name != "nt":
        # systemd stops the service with SIGTERM: leave the same way Ctrl+C
        # does, so the Hyprland binds and the FIFO are cleaned up instead of
        # left behind for the next instance (or a bare key) to trip over.
        import signal

        def _term(signum, frame):
            raise KeyboardInterrupt

        signal.signal(signal.SIGTERM, _term)
    app.run()
    return 0


if __name__ == "__main__":
    sys.exit(main())
