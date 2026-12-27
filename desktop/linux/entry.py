"""Linux AppImage entry point. All writable state lives outside the mount."""
import os
from pathlib import Path
import shutil
import sys

HERE = Path(__file__).resolve().parent


def global_input():
    return bool(os.environ.get("HYPRLAND_INSTANCE_SIGNATURE") and os.environ.get("WAYLAND_DISPLAY")
                and shutil.which("hyprctl") and os.access("/dev/uinput", os.W_OK))


def main():
    # -I keeps the caller's working directory and user packages off sys.path.
    sys.path.insert(0, str(HERE))
    data = Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local/share") / "svara"
    state = data / "appimage"
    state.mkdir(exist_ok=True, parents=True, mode=0o700)
    os.environ["SVARA_STATE_DIR"] = str(state)
    os.environ.setdefault("SVARA_ENGINE_DIR", str(data / "engine"))
    args = sys.argv[1:]
    if args[:1] == ["--check"]:
        # No desktop, mic, clipboard access or global input in release checks.
        from desktop.launch import check
        from mywhisper import config
        import json
        import evdev
        import pywayland
        import sounddevice
        assert Path(sounddevice._libname).resolve().is_relative_to(HERE.parent)
        assert Path(shutil.which("node")).resolve() == HERE.parent / "bin/node"
        # Use the defaults distributed here, never an existing user's overrides.
        cfg = config.load(HERE / "config-linux.yaml")
        cfg["model"].update(backend=cfg["asr"]["backend"], live=cfg["asr"]["live"])
        result = check(cfg, args[2:])
        Path(args[1]).write_text(json.dumps(result, indent=2), encoding="utf-8")
        return 0
    if args[:1] in (["--help"], ["-h"]):
        print("Svara for Linux\n"
              "  No arguments   Dictate into the active app on Hyprland, or open a dictation window\n"
              "  --window       Record and copy text without a system shortcut\n"
              "  --doctor       Check the microphone and local model\n"
              "  --list-devices List audio inputs\n"
              "  --test 5       Record and transcribe five seconds")
        return 0

    config = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "svara/config-linux.yaml"
    config.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    try:
        with config.open("xb") as output:
            output.write((HERE / "config-linux.yaml").read_bytes())
    except FileExistsError:
        pass

    if args == ["--window"] or (not args and not global_input()):
        from window import run
        return run(config)
    from mywhisper.__main__ import main as run_global
    sys.argv[1:] = ["--no-tray", "--config", str(config), *args]
    if not args and os.environ.get("DISPLAY"):
        from desktop.prepare import prepare
        return run_global(prepare_model=prepare)
    return run_global()


if __name__ == "__main__":
    raise SystemExit(main())
