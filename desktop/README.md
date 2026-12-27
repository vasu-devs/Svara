# Svara desktop preview

[Downloads](https://github.com/vasu-devs/Svara/releases/tag/v0.9.1-desktop) · [Linux packaging](linux/README.md) · [Engine credits](../engine/NOTICE.md)

Close any older copy before installing. Open the downloaded file and follow your system’s prompts.

| System | Download | Start |
| --- | --- | --- |
| Windows x64 | [Windows Setup](https://github.com/vasu-devs/Svara/releases/download/v0.9.1-desktop/Svara-Windows-x64-Setup.exe) | Choose **Install**. Svara opens automatically and is added to the Start menu. |
| macOS on Apple silicon | [Mac installer](https://github.com/vasu-devs/Svara/releases/download/v0.9.1-desktop/Svara-macOS-arm64.pkg) | Open Svara from Applications. Grant Microphone, Accessibility and Input Monitoring, then reopen Svara. |
| Linux x64 | [Ubuntu / Debian](https://github.com/vasu-devs/Svara/releases/download/v0.9.1-desktop/Svara-Linux-x64.deb) · [Fedora](https://github.com/vasu-devs/Svara/releases/download/v0.9.1-desktop/Svara-Linux-x64.rpm) · [Arch / CachyOS](https://github.com/vasu-devs/Svara/releases/download/v0.9.1-desktop/Svara-Linux-x64.pkg.tar.zst) · [AppImage](https://github.com/vasu-devs/Svara/releases/download/v0.9.1-desktop/Svara-Linux-x64.AppImage) | Open the package with your distribution’s installer and launch Svara from the applications menu. The AppImage can also run directly. |

Your first launch downloads the English speech model, about 730 MB. The app shows setup progress and lets you retry. The model runs on your computer. Each package includes Python, Node and the speech engine.

Hold **Right Alt** on Windows, **Right Option** on Mac or **Copilot** on Hyprland while speaking. Release to insert the text. Double-tap for hands-free typing. On other Linux desktops with X11 or XWayland, press **Record**, **Stop** and **Copy text**. Keep the window open until you paste.

Linux requires glibc 2.34 or newer and ALSA. Typing into another app requires Hyprland, `hyprctl` and write access to `/dev/uinput`. The [Linux guide](https://github.com/vasu-devs/Svara/blob/v0.9.1-desktop/LINUX.md) covers alternate keys, AppImage permissions and systems without FUSE.

The installers are unsigned. The Mac app has an ad-hoc signature and has not been notarized by Apple. System policy may block installation. [SHA-256 checksums](https://github.com/vasu-devs/Svara/releases/download/v0.9.1-desktop/SHA256SUMS.txt) cover all downloads.

## Local data

Global dictation keeps a short microphone buffer while running. The Linux window opens the microphone only while recording. Global history defaults to 24 hours. Crash recovery can temporarily keep audio under `logs`. Windows stores its data under `%LOCALAPPDATA%\Svara Live` and Mac under `~/Library/Application Support/Svara Live`. Linux uses the XDG data and configuration directories.

## Building and testing

The [native workflow](../.github/workflows/desktop.yml) creates a per-user Windows setup executable with Inno Setup and a macOS installation package with pkgbuild. Local packaging only builds the installer. Installation tests run on disposable GitHub-hosted runners. Set `SVARA_VERIFY_SETUP=1` for `desktop/verify.py` to exercise model preparation in the setup window before replaying the WAV files. The test does not open the microphone or register a shortcut.

## Proven on a real run

- [Windows and macOS packaging jobs](https://github.com/vasu-devs/Svara/actions/runs/52104893609) installed both packages on native runners. They loaded the model through the setup window and streamed all three [T3 reference recordings](https://github.com/vasu-devs/Svara/blob/v0.9.1-desktop/desktop/t3-reference.json) with exact final text. The Windows job checked the Start menu shortcut and uninstallation. The Mac job verified the installed application bundle.
- The Linux AppImage, the installed DEB and the extracted RPM and Arch payloads matched the same three recordings. The Ubuntu check ran offline with the cached model and tested Record, Stop and Copy text with a simulated microphone and an isolated clipboard.

## Not proven

Physical microphones, real global shortcuts, input into other apps, end-user security prompts and installation via the RPM or Arch package managers were not tested. Windows and Mac installers were exercised by command line on hosted runners. Intel Macs and global Linux input outside Hyprland are unsupported.
