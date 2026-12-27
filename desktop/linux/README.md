# Building Svara for Linux

See [Linux installation](../../LINUX.md) to use the packaged app. The released x86-64 build requires glibc 2.34 or newer. The minimum can change with the toolchain used to compile PortAudio and wl-clipboard. It targets Hyprland for global dictation and X11 or XWayland for windowed recording. It uses the host’s ALSA libraries, display server and graphics drivers.

From the repository root, run

```sh
bash desktop/linux/build.sh
```

Use the official Node.js 22 distribution (22.15 or later, with npm and its LICENSE), uv, a C toolchain, ALSA and Wayland development headers, wayland-protocols, wayland-scanner, pkg-config, Ninja, Git, rsync, tar, curl, Python 3 and desktop-file-utils. Set `SVARA_BUILD_DIR` to choose a staging directory. The build uses the clean Python distribution managed by uv, the pinned Linux Python dependencies and the engine lockfile. It verifies the hashes of the downloaded audio and clipboard sources, [nFPM](https://github.com/goreleaser/nfpm), [AppImage tool](https://github.com/AppImage/appimagetool) and [runtime](https://github.com/AppImage/type2-runtime) before use. If either upstream continuous release changes, verify the new upstream asset and digest before updating the pin.

The script stages each build separately. The repository’s existing virtual environment, engine dependencies, settings, logs and speech models stay outside the image. The [engine notices](../../engine/NOTICE.md) document its dependencies. The release build uses PortAudio’s ALSA backend and directs the bundled sounddevice package to that library. A copy of the wl-clipboard source and its licence travels with the binaries.

After verifying the packaged CPU decoder against the T3 reference transcripts, the build writes `dist/Svara-Linux-x64.AppImage` and its SHA-256 digest. It also builds DEB, RPM and Arch packages from the same payload with nFPM. Those packages install an unpacked copy in `/opt/svara` and launch without FUSE. A first run needs an internet connection to obtain the models. A fresh test account can reuse a copy of the model cache in its XDG data directory.

## Proven on a real run

The mounted AppImage, its extraction fallback, the installed DEB and the extracted RPM and Arch payloads each reproduced all three [reference transcripts](../t3-reference.json) exactly and delivered live updates. The AppImage also corrected the spoken recipient from Alice to Bob. The Ubuntu 24.04 check installed and removed the DEB and exercised model setup, Record, Stop and Copy text as an unprivileged user with a private virtual display, a WAV in place of a microphone, a cached model and no network access.

## Not proven

RPM and Arch package manager installation, physical microphone capture, global shortcuts and text entry into other desktop apps were not exercised. The tested environments were CachyOS and an Ubuntu 24.04 container. Global input requires Hyprland.
