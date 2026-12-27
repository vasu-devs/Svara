# Svara desktop preview

The [three downloads](https://github.com/vasu-devs/Svara/releases/tag/v0.9.0-desktop) use the same local English speech pipeline. Speech recognition, punctuation and spoken repairs come from the [vendored engine](../engine/NOTICE.md). Svara is independent of T3 Tools.

## First launch

- **Windows x64** — Quit any older copy, extract the entire ZIP and open `Svara.exe`. Keep the adjacent `engine` and `_internal` folders with the executable. The app is unsigned.
- **macOS on Apple silicon** — Extract the ZIP, move `Svara.app` to Applications and open it. Grant Microphone, Input Monitoring and Accessibility when prompted, then reopen the app. Its ad-hoc signature is checked during packaging. Apple has not notarized this preview.
- **Linux x64 with Hyprland** — Follow the [Linux setup guide](../LINUX.md). Extract the archive and run `./run.sh` from the Svara directory. The Linux archive builds the engine on first use. It needs a working Hyprland session, wl-clipboard, write access to `/dev/uinput`, PortAudio, uv, Python 3.13 and Node.js 22.15 or newer with npm.

Internet access is needed to download the speech model (about 730 MB) and supporting files. On Windows and Mac, the microphone icon in the tray or menu bar shows the model status. The menu also offers Pause, Copy last dictation and Quit. If the operating system blocks an unfamiliar download, review its provenance and the SHA-256 checksums on the release page.

## Dictate

Place the cursor in an empty field. Use **Right Alt** on Windows, **Right Option** on Mac and the **Copilot** key on Linux. To use Right Alt on Linux, edit `recording.hotkey` in `config-linux.yaml` before starting.

Hold the key, speak and release to insert a finished sentence. Double-tap to watch the text change while you speak. Tap again to stop. Keep focus in the same field until the final edit lands. Review sensitive details such as names before sending.

The microphone maintains a short buffer while Svara runs. Quit to close it. The Windows and Mac builds keep local dictation history with a 24-hour retention setting. Crash recovery can temporarily store audio under `logs`. Models, history and logs live under `%LOCALAPPDATA%\Svara Live` on Windows and `~/Library/Application Support/Svara Live` on Mac. Linux uses the extracted folder for history and the XDG data directory for the speech engine.

## Verification

The [package workflow](../.github/workflows/desktop.yml) builds on each target OS. It extracts each ZIP into a fresh directory and runs the executable on [three public clips](../bench/corpus) at speaking speed. The check requires a live update before release and an exact final match to [the custom T3 build](t3-reference.json), including punctuation. Both sides use CPU mode to compare like with like. Regular launches use automatic acceleration.

After a Linux build, run `.venv/bin/python desktop/verify.py`. On Windows or macOS run `python desktop/verify.py PATH_TO_EXECUTABLE` from a checkout with Python 3.12. On Mac, point to `Svara.app/Contents/MacOS/Svara` inside the bundle. These checks read WAV files, leave the microphone closed and never register a hotkey.

### Proven on a real run

All three extracted packages matched all three reference transcripts with live updates. See the [native build logs](https://github.com/vasu-devs/Svara/actions/runs/52095977012). On Linux the recorded “Alice, sorry, to Bob” example also ended with “Bob” in all three delivery modes with a simulated microphone and text field.

### Not proven

These checks do not grant microphone permissions, capture a physical shortcut or send text into a running editor. Real input latency, keyboard layouts and text entry vary across machines. Intel Macs and Linux desktops other than Hyprland are outside this preview.
