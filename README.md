[![Svara — Voice typing that fixes itself.](web/public/og.png)](https://svara.siddhvasudev.com/)

<div align="center">

**[Try in browser](https://svara.siddhvasudev.com/)**　·　**[Download for desktop](#desktop)**　·　[Watch a correction](https://svara.siddhvasudev.com/#example)　·　[Privacy](PRIVACY.md)

</div>

**Svara turns speech into text on your own device.** Change your mind mid-sentence and keep talking. Here’s what the [desktop app typed](web/components/example.ts) during a real dictation.

> **You say**　Send the report to ~~Alice, sorry, to~~ **Bob** before lunch.<br>
> **Svara types**　Send the report to Bob before lunch.

## Try it in your browser

1. Open [Svara](https://svara.siddhvasudev.com/) and choose **Try in browser**. **Load model** downloads the English model while your microphone is off. It’s about **405 MB** or **441 MB**, depending on your GPU. Your browser can reuse it while it stays cached.
2. Choose **Start dictating** and allow microphone access. Dim words can still change. They brighten as successive predictions agree.
3. Choose **Stop** to release the microphone. Edit the result and **Copy text**.

Your browser runs recognition locally using WebGPU. Audio and transcripts stay on your device. If WebGPU is unavailable, [watch the example](https://svara.siddhvasudev.com/#example) or use the desktop app.

## Desktop

[**Live preview**](https://github.com/vasu-devs/Svara/releases/tag/v0.9.1-desktop) · [Checksums](https://github.com/vasu-devs/Svara/releases/download/v0.9.1-desktop/SHA256SUMS.txt) · [Setup and permissions](desktop/README.md)

| Platform | Installer | How to speak |
| --- | --- | --- |
| Windows x64 | [Windows Setup](https://github.com/vasu-devs/Svara/releases/download/v0.9.1-desktop/Svara-Windows-x64-Setup.exe) | Hold <kbd>Right Alt</kbd> |
| macOS · Apple silicon | [Mac package](https://github.com/vasu-devs/Svara/releases/download/v0.9.1-desktop/Svara-macOS-arm64.pkg) | Hold <kbd>Right Option</kbd> |
| Linux x64 | [AppImage](https://github.com/vasu-devs/Svara/releases/download/v0.9.1-desktop/Svara-Linux-x64.AppImage) · [Debian / Ubuntu](https://github.com/vasu-devs/Svara/releases/download/v0.9.1-desktop/Svara-Linux-x64.deb) · [Fedora](https://github.com/vasu-devs/Svara/releases/download/v0.9.1-desktop/Svara-Linux-x64.rpm) · [Arch / CachyOS](https://github.com/vasu-devs/Svara/releases/download/v0.9.1-desktop/Svara-Linux-x64.pkg.tar.zst) | Hold <kbd>Copilot</kbd> on [Hyprland](LINUX.md) or use the recording window |

Open Svara once online to download the English model, about **730 MB**. After setup you can dictate offline. Release the key to type at your cursor, or double-tap for hands-free dictation. On other Linux desktops with X11 or XWayland, use **Record**, **Stop** and **Copy text**.

Windows and Mac installers are unsigned. The Mac app hasn’t been notarized. See the [desktop guide](desktop/README.md) for permissions and the [Linux guide](LINUX.md) for AppImage and keyboard setup.

Already use the **stable Windows edition**? Its [faster-whisper guide](WINDOWS.md) covers [settings](WINDOWS.md#configuration), [benchmarks](BENCH.md) and [troubleshooting](WINDOWS.md#troubleshooting). It has a [separate release](https://github.com/vasu-devs/Svara/releases/tag/v0.7.0).

## How Svara works

**Do I need T3 Code?** No. Svara [started as a standalone Windows app](https://github.com/vasu-devs/Svara/commit/a0a6b81caf6039a660c177a07a627a93acbc18f8). Its author later developed live previews and spoken corrections in a personal fork of [T3 Code](https://github.com/pingdotgg/t3code). The [desktop preview brought that speech code into Svara](https://github.com/vasu-devs/Svara/commit/f81118cd874675317e814c8f5f09e954b6d64517).

- **Desktop preview** · Svara handles the microphone, shortcuts and typing. Its [local speech engine](engine/src/main.ts) uses NVIDIA Parakeet Unified English, the fork’s speech pipeline and [Hex](https://github.com/anomalyco/hex) cleanup. The engine runs alongside Svara on your computer.
- **Browser trial** · A [WebGPU worker](web/lib/speech.ts) runs NVIDIA Parakeet TDT 0.6B v2 with [parakeet.wgsl](https://github.com/narcotic-sh/parakeet.wgsl). The browser has its own correction rules, so the wording can differ from desktop.

## Contribute

Start with the [web guide](web/README.md), [desktop builds](desktop/README.md#building-and-testing) or [speech engine credits](engine/NOTICE.md). To [report a bug](https://github.com/vasu-devs/Svara/issues), include your platform, browser or app version and a short example you’re comfortable sharing. Leave private recordings and transcripts out of public issues.

Svara is independent and released under the [GNU AGPL-3.0](LICENSE). Third-party code and models retain their [own licenses](engine/NOTICE.md).
