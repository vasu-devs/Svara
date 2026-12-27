import { CopyButton } from "@/components/CopyButton";
import { Demo } from "@/components/Demo";
import { Plate } from "./sand/Plate";
import styles from "./sand/sand.module.css";

const GITHUB = "https://github.com/vasu-devs/Svara";
const RELEASE = "v0.9.0-desktop";
const DOWNLOAD = `${GITHUB}/releases/download/${RELEASE}/Svara-`;
const linuxCommand = "chmod +x Svara-Linux-x64.AppImage\n./Svara-Linux-x64.AppImage";
const PLATFORMS = [
  ["Windows", "x64", "Windows-x64.zip", "ZIP"],
  ["macOS", "Apple silicon", "macOS-arm64.zip", "ZIP"],
  ["Linux", "x64", "Linux-x64.AppImage", "AppImage"],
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
            The AppImage requires glibc 2.38 or newer and ALSA. Allow the file to run as a program and open it,
            or run these commands in your download folder.
          </p>
          <div className="code">
            <pre>
              <code>{linuxCommand}</code>
            </pre>
            <CopyButton text={linuxCommand} />
          </div>
          <p>
            On Hyprland with access to <code>/dev/uinput</code>, hold the <strong>Copilot</strong> key or
            double-tap for hands-free typing. On other desktops with X11 or XWayland, press
            <strong> Record</strong>, then <strong>Stop</strong> and <strong>Copy text</strong>.
          </p>
          <p className="note">
            For systems without FUSE or keyboards without a Copilot key, see the{" "}
            <a href={`${GITHUB}/blob/main/LINUX.md`}>Linux guide</a>. The{" "}
            <a href={`${DOWNLOAD}Linux-x64.tar.gz`}>source archive</a> is also available.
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
