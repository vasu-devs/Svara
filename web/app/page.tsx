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
          <a href="#download">
            All platforms <span aria-hidden="true">↓</span>
          </a>
        </nav>
        <div className={styles.title}>
          <h1>Svara</h1>
          <p>Voice typing that fixes itself.</p>
          <Download base={DOWNLOAD} />
        </div>
        <Plate />
      </header>

      <div className="story">
        <section id="example" aria-label="Example dictation">
          <Demo />
        </section>

        <section id="download">
          <h2>Get Svara</h2>
          <p>Free. Works offline after a 730&nbsp;MB English model download.</p>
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
            Windows and Mac installers are unsigned.{" "}
            <a href={`${GITHUB}/releases/tag/${RELEASE}`}>Notes &amp; checksums ↗</a>
          </p>
          <details id="desktop" className="guide">
            <summary>Setup &amp; shortcuts</summary>
            <p>
              Hold <strong>Right Alt</strong> on Windows or <strong>Right Option</strong> on Mac to speak.
              Release to type. Double-tap for hands-free dictation.
            </p>
            <p>
              On Mac, allow Microphone, Accessibility and Input Monitoring, then reopen Svara.{" "}
              <a href={`${GITHUB}/blob/main/desktop/README.md`}>Desktop guide ↗</a>
            </p>
            <p id="linux">
              <strong>Linux</strong> needs glibc 2.34+ and ALSA. Use <strong>Record</strong>, <strong>Stop</strong> and{" "}
              <strong>Copy text</strong> on X11 or XWayland. On Hyprland with access to <code>/dev/uinput</code>,
              hold <strong>Copilot</strong>. <a href={`${GITHUB}/blob/main/LINUX.md`}>Linux guide ↗</a>
            </p>
            <p>Run the AppImage from your download folder.</p>
            <div className="code">
              <pre>
                <code>{linuxCommand}</code>
              </pre>
              <CopyButton text={linuxCommand} />
            </div>
          </details>
        </section>

        <footer>
          <p>
            Built on <a href="https://github.com/pingdotgg/t3code">T3 Code</a> and{" "}
            <a href="https://github.com/anomalyco/hex">Hex</a>
          </p>
          <a href="#top">Back to top ↑</a>
        </footer>
      </div>
    </main>
  );
}
