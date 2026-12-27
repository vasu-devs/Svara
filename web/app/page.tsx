import { CopyButton } from "@/components/CopyButton";
import { Demo } from "@/components/Demo";

const GITHUB = "https://github.com/vasu-devs/Svara";
// Pinned preview. The stable release still serves the legacy Windows updater.
const DOWNLOAD = `${GITHUB}/releases/download/v0.9.0-desktop/Svara-`;
const GUIDE = `${GITHUB}/releases/tag/v0.9.0-desktop`;

const FACTS = [
  ["Cleans up as you go", "Svara can drop filler words, correct false starts and add punctuation."],
  ["Stays on your computer", "Your voice is never uploaded. Once the speech model is downloaded, it works offline."],
  ["Free and open source", "No account and no subscription. Read the code, change it, share it."],
];

export default function Page() {
  return (
    <>
      <nav>
        <a href="#top">Svara</a>
        <a href={GITHUB}>GitHub</a>
      </nav>

      <main id="top">
        <h1>Voice typing that fixes itself.</h1>
        <p className="lede">
          Talk, and the words appear where your cursor is. Change your mind halfway through and the sentence changes
          with you.
        </p>
        <div className="get" id="download">
          <a href="#linux">Get it for Linux</a>
          <a href={`${DOWNLOAD}Windows-x64.zip`}>Windows</a>
          <a href={`${DOWNLOAD}macOS-arm64.zip`}>macOS</a>
        </div>
        <p className="note">
          Preview for Hyprland, Windows x64 and Apple silicon. <a href={GUIDE}>Setup and permissions</a>
        </p>

        <Demo />

        <dl>
          {FACTS.map(([name, text]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>

        <section id="desktop">
          <h2>Start on Windows or Mac</h2>
          <p>
            Extract the whole ZIP. On Windows, open Svara.exe. On Mac, move Svara to Applications and allow
            Microphone, Accessibility and Input Monitoring. Windows may warn you about the unsigned app. The Mac
            build hasn’t been notarized by Apple.
          </p>
          <p>
            The first launch downloads the speech model, about 730&nbsp;MB. Once it’s loaded, hold Right Alt on
            Windows or Right Option on Mac. Double-tap to dictate hands-free and tap again to finish.
          </p>
        </section>
        <section id="linux">
          <h2>Install on Linux</h2>
          <p>
            You need Hyprland, wl-clipboard, PortAudio, write access to <code>/dev/uinput</code>, uv, Python 3.13, npm and Node.js 22.15 or newer. The first run
            downloads the speech model. It all takes about 1.5&nbsp;GB.
          </p>
          <p>
            <a href={`${DOWNLOAD}Linux-x64.tar.gz`}>Download Svara for Linux</a>, extract the archive and open a terminal in the extracted
            folder. Then run
          </p>
          <div className="code">
            <pre><code>./run.sh</code></pre>
            <CopyButton text="./run.sh" />
          </div>
          <p>
            Hold the Copilot key while you talk, or double-tap it to go hands-free. The{" "}
            <a href={`${GITHUB}/blob/main/LINUX.md`}>Linux guide</a> shows how to pick another key and start Svara when
            you log in.
          </p>
        </section>
      </main>

      <footer>
        The speech engine builds on the open-source speech code of{" "}
        <a href="https://github.com/pingdotgg/t3code">T3 Code</a> and{" "}
        <a href="https://github.com/anomalyco/hex">Hex</a>. Svara isn’t affiliated with either.
      </footer>
    </>
  );
}
