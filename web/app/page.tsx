import release from "@/trial/release.json";
import { CopyButton } from "@/components/CopyButton";
import { Download } from "@/components/Download";
import { StudioMic } from "@/components/StudioMic";
import { Trial } from "@/components/Trial";
import { Imprint } from "./sand/Imprint";
import { Opening } from "./sand/Opening";
import { Plate, ThemeToggle } from "./sand/Plate";
import styles from "./sand/sand.module.css";

const GITHUB = "https://github.com/vasu-devs/Svara";
const RELEASE = release.tag;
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
          <a href="#top">Svara</a>
          <a href={GITHUB}>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/>
            </svg>
            Star on GitHub
          </a>
          <a href="#download">
            All platforms <span aria-hidden="true">↓</span>
          </a>
          <ThemeToggle />
        </nav>
        <div className={styles.title}>
          <h1>Svara</h1>
          <p>Voice typing that fixes itself.</p>
          <div className={styles.actions}>
            <Trial />
            <Download base={DOWNLOAD} />
          </div>
        </div>
        <Plate><Opening /></Plate>
      </header>

      <div className="story">
        <section id="example" aria-label="Try voice typing">
          <Trial>
            <StudioMic />
            <span className="start">
              Try it yourself
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <path d="M5 12h14m-6-6 6 6-6 6" />
              </svg>
            </span>
          </Trial>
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
            <a href={`${GITHUB}/releases/download/${RELEASE}/${release.asset}`}>Arch / CachyOS</a>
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

        <footer aria-label="Svara">
          <nav aria-label="Footer">
            <a href="#download">Download</a>
            <a href={GITHUB}>GitHub ↗</a>
            <a href={`${GITHUB}/releases`}>Releases ↗</a>
            <a href="#top">Top ↑</a>
          </nav>
          <Imprint />
          <p>
            <a href={`${GITHUB}/blob/main/engine/NOTICE.md`}>Desktop speech credits ↗</a>
          </p>
          <details>
            <summary>Privacy</summary>
            <p>
              Your browser uses WebGPU to turn speech into text on this device.
              Audio and transcripts stay here. Loading the English model contacts
              parakeet-wgsl-models.narcotic.sh before the microphone opens.
            </p>
            <p>
              The browser uses NVIDIA Parakeet TDT 0.6B v2 via{" "}
              <a href="https://github.com/narcotic-sh/parakeet.wgsl">parakeet.wgsl</a>.
              The desktop app uses a different local model.{" "}
              <a href={(process.env.NEXT_PUBLIC_BASE_PATH || "") + "/parakeet/THIRD_PARTY_LICENSES.txt"}>Model credits ↗</a>
            </p>
          </details>
        </footer>
      </div>
    </main>
  );
}
