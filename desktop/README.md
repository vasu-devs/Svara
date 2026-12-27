# Svara desktop preview

The [desktop packages](https://github.com/vasu-devs/Svara/releases/tag/v0.9.0-desktop) use the same local English speech pipeline. Speech recognition, punctuation and spoken repairs come from the [vendored engine](../engine/NOTICE.md). Svara is independent of T3 Tools.

## First launch

- **Windows x64** — Quit any older copy, extract the entire ZIP and open `Svara.exe`. Keep the adjacent `engine` and `_internal` folders with the executable. The app is unsigned.
- **macOS on Apple silicon** — Extract the ZIP, move `Svara.app` to Applications and open it. Grant Microphone, Input Monitoring and Accessibility when prompted, then reopen the app. Its ad-hoc signature is checked during packaging. Apple has not notarized this preview.
- **Linux x64** — [Download the AppImage](https://github.com/vasu-devs/Svara/releases/download/v0.9.0-desktop/Svara-Linux-x64.AppImage), make it executable and open it. Hyprland with writable `/dev/uinput` supports global dictation. On X11 or XWayland, use the recording window to dictate and copy text. The [Linux guide](../LINUX.md) covers permissions, the source archive and running without FUSE.

Internet access is needed to download the speech model (about 730 MB) and supporting files. On Windows and Mac, the microphone icon in the tray or menu bar shows the model status. The menu also offers Pause, Copy last dictation and Quit. If the operating system blocks an unfamiliar download, review its provenance and the SHA-256 checksums on the release page.

## Dictate

In the Linux recording window, press **Record**, **Stop**, then **Copy text**. Keep the window open until you paste.

For global dictation, place the cursor in an empty field. Use **Right Alt** on Windows, **Right Option** on Mac and the **Copilot** key on Hyprland. To use Right Alt on Linux, edit `recording.hotkey` in `config-linux.yaml` before starting.

Hold the key, speak and release to insert a finished sentence. Double-tap to watch the text change while you speak. Tap again to stop. Keep focus in the same field until the final edit lands. Review sensitive details such as names before sending.

Global dictation keeps a short microphone buffer open while running. Quit to close it. The Linux window uses the microphone only while recording. The Windows and Mac builds keep local dictation history with a 24-hour retention setting. Crash recovery can temporarily store audio under `logs`. Models, history and logs live under `%LOCALAPPDATA%\Svara Live` on Windows and `~/Library/Application Support/Svara Live` on Mac. The AppImage stores global dictation history (24 hours by default) and engine files in the XDG data directory. The Linux source archive stores its history in the extracted folder.

## Verification

The [package workflow](../.github/workflows/desktop.yml) builds the Windows and macOS versions. It extracts each ZIP into a fresh directory. The [Linux build](linux/README.md) creates and tests the AppImage. Both run the packaged executable on [three public clips](../bench/corpus) at speaking speed. The check requires a live update before release and an exact final match to [the custom T3 build](t3-reference.json), including punctuation. Both sides use CPU mode to compare like with like. Regular launches use automatic acceleration.

To check a Linux build, run `python3 desktop/verify.py dist/Svara-Linux-x64.AppImage`. On Windows or macOS run `python desktop/verify.py PATH_TO_EXECUTABLE` from a checkout with Python 3.12. On Mac, point to `Svara.app/Contents/MacOS/Svara` inside the bundle. These checks read WAV files, leave the microphone closed and never register a hotkey.

### Proven on a real run

All three extracted packages matched all three reference transcripts with live updates. See the [native build logs](https://github.com/vasu-devs/Svara/actions/runs/52095977012). On Linux the recorded “Alice, sorry, to Bob” example also ended with “Bob” in all three delivery modes with a simulated microphone and text field.

### Not proven

These checks do not grant microphone permissions, capture a physical shortcut or send text into a running editor. Real input latency, keyboard layouts and text entry vary across machines. Intel Macs and global input on Linux desktops other than Hyprland are outside this preview.
