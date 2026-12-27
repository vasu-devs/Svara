# Svara web

The homepage and `/sand` share the same interactive plate. Ultramarine is the default. The sun switches to a light surface and the browser remembers the choice in `svara-theme` when storage is available. The earlier `?palette=gold` and `?palette=silver` options still support both themes. Fixed alternatives are `cobalt`, `paper`, `ember` and `citron`.

## Try in browser

Open **Try in browser**, choose **Start recording**, speak in English and stop within 20 seconds. The light behind the text responds to microphone levels. A Web Audio worklet collects a bounded mono buffer and the page releases the microphone before transcription, then shows editable text and the original when it differs. Closing the trial, pressing Escape or leaving the tab cancels a recording. **Try example** and typing work without a microphone, speech model or network call.

The first non-silent recording loads about 65 MB. The site serves the Transformers.js runtime and Hugging Face serves the pinned [Whisper Tiny English model](https://huggingface.co/Xenova/whisper-tiny.en/tree/79fb389fc764e7c395bd330e9531d9d32ada7049). The browser can cache model files. A worker transcribes on the device. The page sends no audio or transcript to either host and maintains no recording history. Copying places only the edited text on the clipboard.

`lib/repair.ts` shares the desktop engine’s English spoken repairs and filler handling. This short trial uses a smaller recognizer, processes speech after Stop and writes into the page. The desktop app adds live Parakeet recognition, the optional neural cleanup tagger and system-wide keyboard integration.

## How it works

- Each of the four standing-wave patterns holds for 8.5 seconds, then flows into the next over 24 seconds. Matching grains by angle and radius keeps them together around the title. Click or tap the sand to advance over 3.2 seconds. With the sand focused, use the arrow keys, Enter or Space to step through patterns and P to pause or resume. On touchscreens, drag sideways to move grains and swipe vertically to read.
- `app/sand/simulation.ts` tracks each grain’s velocity and displacement from the moving pattern. A shared height grid models pressure from nearby grains and determines the chrome reflections and shadows. A stroke pushes grains within 23–48 CSS pixels of its path. Lighter grains move in brief gusts and settle under friction.
- One transparent Three.js canvas follows native scroll. The opening moves up with the title. As the upper half leaves the screen, its particle slots form two shallow curves outside the text. Only these grains (at most one eighth of the total) are simulated, uploaded and drawn below the cover. They drift while the reader stops to read and carry each replay pulse from the middle towards the corners. Text, replay and copy controls remain native HTML.
- Each grain keeps its initial pigment, size and reflectivity. A 4×4 Bayer matrix adds ordered dither in both WebGL and Canvas 2D. The renderer caps the WebGL buffer at about 2.8 million pixels and 202,000 grains. Canvas 2D simulates up to 48,000 grains. Idle motion targets 30 frames per second. The sand stops rendering in hidden tabs, under the trial and when paused and settled. With reduced motion, patterns change immediately and replay starts only on request.
- `components/Demo.tsx` uses the text and timing captured from a real Linux dictation. `components/VoiceWave.tsx` sends pulses outwards with the same clock. `components/voice.ts` stores 25 ms loudness measurements starting 700 ms into that clip. The carrier is slowed for legibility. The replay uses no bundled recording or microphone. When replacing the recording, refresh the transcript and loudness together. Check that Replay restarts both and that reduced motion shows a still trace.
- `app/page.tsx` links to the pinned desktop preview. Verify the desktop packages and the release notes together before changing the tag. Windows x64 uses EXE, Apple silicon uses PKG and Linux x64 offers AppImage, DEB, RPM and Arch packages. The button below the headline downloads the matching installer on supported desktops. Other devices open the platform list. **All platforms** remains available alongside a direct download.
- `app/globals.css` sets the page palette, Geist and Geist Mono. The multicolour pigments are in `app/sand/grains.ts`. The other palettes use the same CSS colours on both rendering paths. Keep the initial browser colour in `app/layout.tsx` in sync with the dark background. Changing theme updates the colours in place without restarting the simulation. The download heading and spoken example use a Latin subset of the existing Newsreader font. Its licence is in `public/Newsreader-OFL.txt`. Capture `public/og.png` from the opening at 1200 × 630 without controls.

The site uses Next.js 16, React 19 and Node.js 20.9 or later. The visits API is unused.

## Check before publishing

- Check both routes at phone and desktop widths. Test the theme switch and reload, drag, tap, keyboard navigation, reduced motion, Canvas 2D and a full pattern cycle.
- Check **See it work**, replay, both sand margins during scroll, the six desktop downloads, setup instructions and the Linux copy button.
- Use a secure origin or localhost for recording. Check that opening the dialog requests neither the microphone nor weights. Record a self-correction, edit and copy the result, then start over. Try silence, permission denial, a failed download and cancellation. Check that no track remains live after stopping or closing.
- Type “Meet me on Monday, I mean Tuesday.” and expect “Meet me on Tuesday.” Confirm that a quoted correction stays literal.

## Develop

Run from `web/` inside a full checkout. Both dev and production builds copy the pinned WASM runtime to the ignored `public/speech-runtime/` directory. Its licences and the desktop rules’ licences are in `speech-runtime/licenses.txt`. The web install skips the unused native CUDA download. The Sharp override shares Next’s prebuilt version so a system libvips installation cannot trigger a separate native build for the speech package.

```bash
npm ci
npm run dev       # http://localhost:3000
npm run build     # production build
npm run start     # serve the production build
npm run typecheck
```

## Deploy

A push to `main` publishes the page to two targets.

- **GitHub Pages**, through `.github/workflows/deploy.yml`, which builds with
  `GH_PAGES=1` and publishes `web/out` under `/Svara`.
- **Vercel**, if a project there is connected with its root directory set to
  `web`. Include files outside that directory so the build can read `engine/vendor`. Set `NEXT_PUBLIC_SITE_URL` to that domain so shared links show the
  right preview image.

Google Fonts are downloaded at build time and served from the site afterwards,
so the first build needs network access.
