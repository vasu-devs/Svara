import { CopyButton } from "@/components/CopyButton";
import { Download } from "@/components/Download";
import { Demo } from "@/components/Demo";
import { Plate } from "./sand/Plate";
import styles from "./sand/sand.module.css";

const GITHUB = "https://github.com/vasu-devs/Svara";
const RELEASE = "v0.9.1-desktop";
const DOWNLOAD = `${GITHUB}/releases/download/${RELEASE}/Svara-`;
const linuxCommand = "chmod +x Svara-Linux-x64.AppImage\n./Svara-Linux-x64.AppImage";
const PLATFORMS = [
  ["Windows", "x64", "Windows-x64-Setup.exe", "EXE"],
  ["macOS", "Apple silicon", "macOS-arm64.pkg", "PKG"],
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
          <Download base={DOWNLOAD} />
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
          <p>Choose your installer. The first launch downloads the English speech model, about 730&nbsp;MB.</p>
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
          <div className="linux-installers">
            <span>Linux installers</span>
            <a href={`${DOWNLOAD}Linux-x64.deb`}>Ubuntu / Debian</a>
            <a href={`${DOWNLOAD}Linux-x64.rpm`}>Fedora</a>
            <a href={`${DOWNLOAD}Linux-x64.pkg.tar.zst`}>Arch / CachyOS</a>
          </div>
          <p className="note">
            Windows and Mac installers are unsigned. The Mac app isn’t notarized.{" "}
            <a href={`${GITHUB}/releases/tag/${RELEASE}`}>Preview notes and checksums</a>
          </p>
        </section>

        <section id="desktop" className="guide">
          <h2>Windows and Mac</h2>
          <p>
            On Windows, open the EXE and choose <strong>Install</strong>. Svara starts automatically.
            You can open it again from the Start menu.
          </p>
          <p>
            On an Apple silicon Mac, open the PKG, follow the installer and open Svara from Applications.
            Allow Microphone, Accessibility and Input Monitoring when prompted, then reopen Svara.
          </p>
          <p>
            Hold <strong>Right Alt</strong> on Windows or <strong>Right Option</strong> on Mac and speak. Release
            to insert the sentence. Double-tap for hands-free typing and tap again to finish.
          </p>
        </section>

        <section id="linux" className="guide">
          <h2>Linux</h2>
          <p>
            Open the package for your distribution, choose <strong>Install</strong> and launch Svara from
            your applications menu. The x64 builds need glibc 2.34 or newer and ALSA.
          </p>
          <details>
            <summary>Using the portable AppImage</summary>
            <p>Open it with your AppImage manager, or allow it to run as a program in file properties.
              You can also run these commands in your download folder.</p>
            <div className="code">
              <pre>
                <code>{linuxCommand}</code>
              </pre>
              <CopyButton text={linuxCommand} />
            </div>
          </details>
          <p>
            On Hyprland with access to <code>/dev/uinput</code>, hold the <strong>Copilot</strong> key or
            double-tap for hands-free typing. On other desktops with X11 or XWayland, press
            <strong> Record</strong>, then <strong>Stop</strong> and <strong>Copy text</strong>.
          </p>
          <p className="note">
            For systems without FUSE or keyboards without a Copilot key, see the{" "}
            <a href={`${GITHUB}/blob/main/LINUX.md`}>Linux guide</a>.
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
