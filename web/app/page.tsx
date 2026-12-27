import { CopyButton } from "@/components/CopyButton";
import { Demo } from "@/components/Demo";
import { Plate } from "./sand/Plate";
import styles from "./sand/sand.module.css";

const GITHUB = "https://github.com/vasu-devs/Svara";
const RELEASE = "v0.9.0-desktop";
const DOWNLOAD = `${GITHUB}/releases/download/${RELEASE}/Svara-`;
const PLATFORMS = [
  ["Windows", "x64", "Windows-x64.zip", "ZIP"],
  ["macOS", "Apple silicon", "macOS-arm64.zip", "ZIP"],
  ["Linux", "Hyprland · x64", "Linux-x64.tar.gz", "TAR.GZ"],
];

export default function Page() {
  return (
    <main id="top">
      <header id="intro" className={styles.cover}>
        <nav aria-label="Svara">
          <a href={GITHUB}>
            GitHub <span aria-hidden="true">↗</span>
          </a>
          <a href="#download">
            Download <span aria-hidden="true">↓</span>
          </a>
        </nav>
        <div className={styles.title}>
          <h1>Svara</h1>
          <p>Voice typing that fixes itself.</p>
        </div>
        <Plate />
      </header>

      <div className="story">
        <section id="example" aria-label="Example dictation">
          <Demo />
          <dl>
            <div>
              <dt>Live corrections</dt>
              <dd>Speak naturally. Svara revises the words at your cursor as you change your mind.</dd>
            </div>
            <div>
              <dt>On your device</dt>
              <dd>Your voice stays on your computer. After the first download, you can dictate offline.</dd>
            </div>
            <div>
              <dt>Free and open source</dt>
              <dd>
                No account or subscription. <a href={GITHUB}>Read the code ↗</a>
              </dd>
            </div>
          </dl>
        </section>

        <section id="download">
          <h2>Get Svara</h2>
          <p>Choose your platform. The first launch downloads the English speech model, about 730&nbsp;MB.</p>
          <div className="downloads">
            {PLATFORMS.map(([os, arch, file, format]) => (
              <a key={os} href={DOWNLOAD + file} aria-label={`Download Svara for ${os}, ${arch} (${format})`}>
                <strong>{os}</strong>
                <span>{arch}</span>
                <small>{format}</small>
                <svg
                  aria-hidden="true"
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.65"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 3v13m-5-5 5 5 5-5M4 20h16" />
                </svg>
              </a>
            ))}
          </div>
          <p className="note">
            Windows is unsigned. Apple hasn’t notarized the Mac build.{" "}
            <a href={`${GITHUB}/releases/tag/${RELEASE}`}>Preview notes and checksums</a>
          </p>
        </section>

        <section id="desktop" className="guide">
          <h2>Windows and Mac</h2>
          <p>
            Extract the entire ZIP. On Windows, open <code>Svara.exe</code>. On Mac, move Svara to Applications,
            allow Microphone, Accessibility and Input Monitoring, then reopen the app.
          </p>
          <p>
            Hold <strong>Right Alt</strong> on Windows or <strong>Right Option</strong> on Mac and speak. Release
            to insert the sentence. Double-tap for hands-free typing and tap again to finish.
          </p>
        </section>

        <section id="linux" className="guide">
          <h2>Linux</h2>
          <p>
            You need Hyprland, wl-clipboard, PortAudio, write access to <code>/dev/uinput</code>, uv, Python 3.13,
            npm and Node.js 22.15 or newer. Allow about 1.5&nbsp;GB for the full setup.
          </p>
          <p>
            Extract the <a href={`${DOWNLOAD}Linux-x64.tar.gz`}>Linux archive</a> and run this command in the
            extracted folder.
          </p>
          <div className="code">
            <pre>
              <code>./run.sh</code>
            </pre>
            <CopyButton text="./run.sh" />
          </div>
          <p>
            Hold the <strong>Copilot</strong> key while you talk, or double-tap it to go hands-free. The{" "}
            <a href={`${GITHUB}/blob/main/LINUX.md`}>Linux guide</a> shows how to pick another key.
          </p>
        </section>

        <footer>
          <p>
            Svara builds on the open-source speech code of{" "}
            <a href="https://github.com/pingdotgg/t3code">T3 Code</a> and{" "}
            <a href="https://github.com/anomalyco/hex">Hex</a>. Svara isn’t affiliated with either.
          </p>
          <a href="#top">Back to top ↑</a>
        </footer>
      </div>
    </main>
  );
}
