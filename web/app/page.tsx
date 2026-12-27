import { CopyButton } from "@/components/CopyButton";
import { Demo } from "@/components/Demo";

const GITHUB = "https://github.com/vasu-devs/Svara";
const RELEASES = `${GITHUB}/releases/download`;
// Pinned on purpose: the Linux and Windows builds are released separately, so
// GitHub's "latest" cannot serve both buttons.
const LINUX = "0.9.0";
const WINDOWS = "0.7.0";

const ARCHIVE = `${RELEASES}/v${LINUX}-linux/Svara-${LINUX}-linux.tar.gz`;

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
        <div className="get">
          <a href="#linux">Get it for Linux</a>
          <a href={`${RELEASES}/v${WINDOWS}/Svara-${WINDOWS}.exe`}>Windows</a>
        </div>
        <p className="note">The Linux preview needs Hyprland. Windows uses the older engine, without live corrections.</p>

        <Demo />

        <dl>
          {FACTS.map(([name, text]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>

        <section id="linux">
          <h2>Install on Linux</h2>
          <p>
            You need Hyprland, wl-clipboard, PortAudio, uv, Python 3.13 and Node.js 22.15 or newer. The first run
            downloads the speech model. It all takes about 1.5&nbsp;GB.
          </p>
          <p>
            <a href={ARCHIVE}>Download Svara for Linux</a>, extract the archive and open a terminal in the extracted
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
        The Linux engine builds on the open-source speech code of{" "}
        <a href="https://github.com/pingdotgg/t3code">T3 Code</a> and{" "}
        <a href="https://github.com/anomalyco/hex">Hex</a>. Svara isn’t affiliated with either.
      </footer>
    </>
  );
}
