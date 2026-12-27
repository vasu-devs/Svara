# Building Svara for Linux

See [Linux installation](../../LINUX.md) to use the packaged app. The released x86-64 build requires glibc 2.38 or newer. The minimum can change with the toolchain used to compile PortAudio and wl-clipboard. It targets Hyprland for global dictation and X11 or XWayland for windowed recording. It uses the host’s ALSA libraries, display server and graphics drivers.

From the repository root, run

```sh
bash desktop/linux/build.sh
```

Use the official Node.js 22 distribution (22.15 or later, with npm and its LICENSE), uv, a C toolchain, ALSA and Wayland development headers, wayland-protocols, wayland-scanner, pkg-config, Ninja, Git, rsync, tar and curl. Set `SVARA_BUILD_DIR` to choose a staging directory. The build uses the clean Python distribution managed by uv, the pinned Linux Python dependencies and the engine lockfile. It verifies the hashes of the downloaded audio and clipboard sources, [AppImage tool](https://github.com/AppImage/appimagetool) and [runtime](https://github.com/AppImage/type2-runtime) before use. If either upstream continuous release changes, verify the new upstream asset and digest before updating the pin.

The script stages each build separately. The repository’s existing virtual environment, engine dependencies, settings, logs and speech models stay outside the image. The [engine notices](../../engine/NOTICE.md) document its dependencies. The release build uses PortAudio’s ALSA backend and directs the bundled sounddevice package to that library. A copy of the wl-clipboard source and its licence travels with the binaries.

After verifying the packaged CPU decoder against the T3 reference transcripts, the build writes `dist/Svara-Linux-x64.AppImage` and `dist/Svara-Linux-x64.AppImage.sha256`. A first run needs an internet connection to obtain the models. A fresh test account can reuse a copy of the model cache in its XDG data directory.

## Proven on a real run

Both the mounted AppImage and the extracted runtime streamed words before finalization and reproduced all three [reference transcripts](../t3-reference.json) exactly. The native mount ran from a path containing spaces without Python, Node or uv on the system search path. The public download fetched its models in an empty user profile on CachyOS. The same AppImage then matched all three clips with that cache in a network-disabled Ubuntu 24.04 container. The window’s recording loop produced the same three transcripts using the public WAVs as simulated microphone input. These checks target speech recognition and leave system input alone.

## Not proven

The recording loop test does not exercise physical microphone capture, a graphical display, system clipboard ownership or global keystrokes. Only CachyOS and the Ubuntu 24.04 container have been checked. The container test covers offline transcription without a physical sound device. This package does not provide global shortcuts on non-Hyprland desktops.
