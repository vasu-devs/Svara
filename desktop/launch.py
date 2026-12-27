"""Svara Live's desktop entry point. No Whisper setup wizard or legacy updater."""
import json
import logging
import os
from pathlib import Path
import sys
import time
import traceback
import wave


def configure():
    from mywhisper import config
    cfg = config.load(None)
    cfg["live_desktop"] = True
    cfg["asr"]["backend"] = "live"
    cfg["model"].update(backend="live", live=cfg["asr"]["live"], unload_after_min=240)
    cfg["streaming"]["mode"] = "live"
    cfg["recording"]["auto_stop"]["hands_free_silence_ms"] = 8000
    cfg["recording"]["double_tap_ms"] = 600
    cfg["recording"]["hotkey"] = "right option" if sys.platform == "darwin" else "right alt"
    cfg["injection"].update(method="type", inline_preview=False)
    cfg["shortcuts"] = {}
    cfg["update"]["check"] = False
    cfg["ui"].update(tray=True, overlay=sys.platform == "win32")
    cfg["history"]["retention_hours"] = 24
    cfg["scratchpad"]["enabled"] = False
    return cfg


def check(cfg, files):
    """Replay explicit test inputs at speech rate, without opening a mic or arming keys."""
    import numpy as np
    from mywhisper.app import MyWhisperApp
    from mywhisper.transcriber import Transcriber
    from mywhisper.tray import AVAILABLE
    from mywhisper.hotkey import create_listener
    if getattr(sys, "frozen", False) and not AVAILABLE:
        raise RuntimeError("Missing tray backend")
    if sys.platform in ("win32", "darwin"):
        listener = create_listener(cfg["recording"], None, None, None, None, None)
        if sys.platform == "darwin":
            import ApplicationServices
            import Quartz
            assert callable(ApplicationServices.AXIsProcessTrustedWithOptions)
            assert callable(Quartz.CGEventKeyboardSetUnicodeString)
        assert listener.spec == cfg["recording"]["hotkey"]
    assert callable(MyWhisperApp.run)
    # Reference recordings were measured with the CPU decoder on T3.
    cfg["model"]["live"]["device"] = "cpu"
    if os.environ.get("SVARA_VERIFY_SETUP") == "1":
        from desktop.prepare import prepare
        speech = prepare(cfg, verifying=True)
    else:
        speech = Transcriber(cfg["model"], required=True)
    results = {}
    try:
        for filename in files:
            with wave.open(filename, "rb") as src:
                if (src.getnchannels(), src.getsampwidth(), src.getframerate()) != (1, 2, 16000):
                    raise ValueError("Expected 16 kHz mono PCM16")
                data = np.frombuffer(src.readframes(src.getnframes()), "<i2").astype(np.float32) / 32768
            updates = []
            session = speech.backend.open(lambda settled, moving: updates.append(settled + moving))
            start = time.monotonic()
            for offset in range(0, len(data), 1600):
                session.feed(data[offset:offset + 1600])
                time.sleep(max(0, start + session.fed / 16000 - time.monotonic()))
            before = len([text for text in updates if text.strip()])
            stop = time.monotonic()
            final = session.finish()
            results[Path(filename).stem] = dict(final=final, live=before,
                                                finish_ms=round((time.monotonic() - stop) * 1000))
    finally:
        speech.unload()
    return results


def main():
    mac = sys.platform == "darwin"
    parent = Path.home() / "Library/Application Support" if mac else Path(
        os.environ.get("LOCALAPPDATA", Path.home() / ".local/share"))
    home = parent / "Svara Live"
    home.mkdir(parents=True, exist_ok=True)
    os.environ["SVARA_STATE_DIR"] = str(home)
    os.environ.setdefault("SVARA_ENGINE_DIR", str(home / "engine"))
    if mac:
        os.environ["XDG_RUNTIME_DIR"] = str(home)
    if sys.argv[1:2] == ["--check"]:
        report = Path(sys.argv[2])
        try:
            results = check(configure(), sys.argv[3:])
            report.write_text(json.dumps(results, indent=2), encoding="utf-8")
        except Exception:
            report.write_text(traceback.format_exc(), encoding="utf-8")
            return 1
        return 0

    from mywhisper.__main__ import _single_instance
    from desktop.prepare import already_running, prepare
    if not _single_instance():
        already_running()
        return 0
    logging.basicConfig(filename=home / "svara.log", level=logging.INFO, encoding="utf-8")
    if mac:
        import ApplicationServices as ax
        import Quartz
        ax.AXIsProcessTrustedWithOptions({ax.kAXTrustedCheckOptionPrompt: True})
        if not Quartz.CGPreflightListenEventAccess():
            Quartz.CGRequestListenEventAccess()
    from mywhisper.app import MyWhisperApp
    from mywhisper.tray import AVAILABLE
    if not AVAILABLE:
        raise RuntimeError("Missing system tray. Reinstall Svara.")
    cfg = configure()
    speech = prepare(cfg)
    app = MyWhisperApp(cfg, transcriber=speech, quiet_start=True)
    try:
        app.run()
    finally:
        app.shutdown()
        if app.transcriber.ready:
            app.transcriber.unload()
    return 0


if __name__ == "__main__":
    sys.exit(main())
