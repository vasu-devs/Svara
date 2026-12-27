# Svara web

The homepage and `/sand` share the same interactive plate. Ultramarine is the default. The sun switches to a light surface and the browser remembers the choice in `svara-theme` when storage is available. The earlier `?palette=gold` and `?palette=silver` options still support both themes. Fixed alternatives are `cobalt`, `paper`, `ember` and `citron`.

## Try in browser

Open the [Svara website](https://svara.siddhvasudev.com/), choose **Try in browser → Start dictating**, allow microphone access and start speaking when **Listening** appears. The service runs the desktop recognizer and cleanup models on Vercel. Visitors need no installer, model download, account or local server. The web trial accepts up to one minute of English speech per recording. The installed app handles dictation on the user's machine.

The live trial runs the Linux package named in `trial/release.json`. All download buttons use that release tag. Setup verifies the package against the release asset’s SHA-256 before extracting it. The page checks the same digest before requesting a microphone. When changing the tag, update the asset and digest together, run the comparison below and rebuild the site.

**Start dictating** streams mono 16 kHz Float32 in 100 ms blocks. The bundled `LiveBackend` handles PCM conversion, live Parakeet recognition, silence filtering, the cleanup model, spoken repairs and punctuation. The trial shows both provisional and final text from that backend. The hosted trial caps the package limit at the number of seconds in `trial/release.json`. **Stop** releases the microphone, finishes the current session and leaves the result editable. **Copy text** copies the edited result. Closing the trial, cancelling or hiding the tab ends the capture.

**Try in browser** warms the same-origin service with an empty HTTP request. It does not reserve a session or access the microphone. During capture the meter reads the local input level. The original sand remains visible. When repeated slow frames would delay transcript updates, the plate holds its position until the trial closes. The site renders the engine’s tentative suffix at 50% opacity. For CPU updates with no tentative suffix, words remain dim until repeated in the next update, ignoring case and punctuation. This indicates agreement between updates, not a numerical probability. Recording stops immediately on **Stop**. Further updates can arrive until the engine returns its final editable text. CPU updates arrive in phrases and can trail a desktop GPU.

**Listening** shows elapsed time alongside the limit from the speech service. The one-minute cap bounds how long a single visitor can hold a hosted decoder. The desktop app has its own limit. The transcript follows new words until you scroll up. Drag the dot or use the wheel to scroll back to the end and resume following. The same dot works in the editor. When focused, it supports arrow keys, Home and End.

The browser controls the microphone and shows the result in the page. Desktop shortcuts, output to other apps and personal dictionary changes remain on the desktop. Different capture devices, input timing and acceleration can affect recognition. The website runs the released CPU path. The local trial keeps the desktop’s automatic acceleration setting.

### Local development

On Linux x64 use Python 3.11+, bsdtar and uv. From `web/` run

```bash
npm ci
GH_PAGES=1 npm run build
python3 trial/prepare.py
python3 trial/verify.py
python3 trial/server.py --open
```

Pass an existing Linux Arch package as the argument to `prepare.py` to skip downloading it. The service uses the package's Python, NumPy, Node, engine and defaults. It stages aiohttp separately. Runtime files live under `trial/.runtime` unless `SVARA_TRIAL_HOME` is set. The desktop engine prepares its model cache on first use. Set `SVARA_ENGINE_DIR` to a dedicated prepared cache to work offline.

Open [the trial](http://127.0.0.1:8716/Svara/) and choose **Try in browser**, then **Start dictating**. The loopback service accepts one active recording and keeps no recording or transcript history. Ctrl+C stops the service. The verifier first runs the release’s CPU recording function with the repository’s three WAVs or explicit WAV paths. It then starts the hosted worker separately, requires an exact transcript match and reports the time to first text and the wait after Stop. It runs headlessly without a physical microphone or shortcuts.

### Hosted trial

The browser sends speech in 100 ms frames. On the server, Parakeet Unified English (0.6B, Q8_0) decodes overlapping windows. Its [default stream](https://github.com/handy-computer/transcribe.cpp/blob/main/docs/models/parakeet-unified-en-0.6b.md#streaming) can process 7.68 seconds for each 1.04 seconds of new speech. When a pass takes longer than that step, the queued work grows until Stop.

`trial/profile.cjs` sets the CPU window on the packaged worker’s `begin` message. Each pass takes up to 1.52 seconds of preceding audio, 1.12 seconds of new speech and 0.48 seconds of lookahead. The first pass needs 1.60 seconds of audio, plus processing and network time. The recognizer keeps its decoder state across windows. This is a custom configuration in 80 ms increments. The release binaries, weights, silence filtering, text cleanup and offline passes remain unchanged. Window boundaries can change recognition, so check accuracy on representative speech as well as timing after upgrades.

[Vercel Services](https://vercel.com/docs/services) routes `/dictate/*` to the container and the remaining paths to Next.js. Both ship together. The container verifies the official Linux archive, stages the desktop runtime and downloads the pinned Parakeet, Silero and cleanup files at build time. The files stay on the service. Update the model pins in `trial/models.py` when changing the engine. Enable [large functions](https://vercel.com/docs/functions/limitations#large-functions) with `VERCEL_SUPPORT_LARGE_FUNCTIONS=1` for the build on older projects.

A [WebSocket](https://vercel.com/docs/functions/websockets) connects a recording to one service instance. A cold start can take several seconds. Once the engine is ready, the browser has 30 seconds to grant permission. The service validates website origins and audio frame size, duration and pace. Each instance handles one recording at a time. When busy, an instance waits up to 15 seconds with the microphone closed before asking the visitor to retry. The service does not store recordings or text, and access logging is off in the handler. Keep payloads out of any logging you add. Usage draws on the project’s compute allowances.

The live site uses its own secure origin. The GitHub Pages mirror at `vasu-devs.github.io` uses the canonical Svara domain. A custom HTTPS speech origin can be set at build time with `NEXT_PUBLIC_TRIAL_ORIGIN` and the exact frontend origin on the server via `--origin`. Browsers without secure microphone support can still use the clearly labeled replay.

## How it works

- Each of the four standing-wave patterns holds for 8.5 seconds, then flows into the next over 24 seconds. Matching grains by angle and radius keeps them together around the title. Click or tap the sand to advance over 3.2 seconds. With the sand focused, use the arrow keys, Enter or Space to step through patterns and P to pause or resume. On touchscreens, drag sideways to move grains and swipe vertically to read.
- `app/sand/simulation.ts` tracks each grain’s velocity and displacement from the moving pattern. A shared height grid models pressure from nearby grains and determines the chrome reflections and shadows. A stroke pushes grains within 23–48 CSS pixels of its path. Lighter grains move in brief gusts and settle under friction.
- One transparent Three.js canvas follows native scroll. The opening moves up with the title. As the upper half leaves the screen, its particle slots form two shallow curves outside the text. Only these grains (at most one eighth of the total) are simulated, uploaded and drawn below the cover. They drift while the reader stops to read and carry each replay pulse from the middle towards the corners. Text, replay and copy controls remain native HTML.
- Each grain keeps its initial pigment, size and reflectivity. The plate equation shapes the inner rim as well as the ridges. A 4×4 Bayer matrix adds ordered dither in both WebGL and Canvas 2D, with lit facets showing through the pattern. The renderer caps the WebGL buffer at about 2.8 million pixels and 202,000 grains. Canvas 2D simulates up to 48,000 grains. Idle motion targets 30 frames per second. The sand stops rendering in hidden tabs, under the trial and when paused and settled. With reduced motion, patterns change immediately and replay starts only on request.
- `components/Demo.tsx` uses the text and timing captured from a real Linux dictation. `components/VoiceWave.tsx` sends pulses outwards with the same clock. `components/voice.ts` stores 25 ms loudness measurements starting 700 ms into that clip. The carrier is slowed for legibility. The replay uses no bundled recording or microphone. When replacing the recording, refresh the transcript and loudness together. Check that Replay restarts both and that reduced motion shows a still trace.
- `app/page.tsx` links to the pinned desktop preview. Verify the desktop packages and the release notes together before changing the tag. Windows x64 uses EXE, Apple silicon uses PKG and Linux x64 offers AppImage, DEB, RPM and Arch packages. The button below the headline downloads the matching installer on supported desktops. Other devices open the platform list. **All platforms** remains available alongside a direct download.
- `app/globals.css` sets the page palette, Geist and Geist Mono. The multicolour pigments are in `app/sand/grains.ts`. The other palettes use the same CSS colours on both rendering paths. Keep the initial browser colour in `app/layout.tsx` in sync with the dark background. Changing theme updates the colours in place without restarting the simulation. The download heading and spoken example use a Latin subset of the existing Newsreader font. Its licence is in `public/Newsreader-OFL.txt`. Capture `public/og.png` from the opening at 1200 × 630 without controls.

The site uses Next.js 16, React 19 and Node.js 20.9 or later. The visits API is unused.

## Check before publishing

With Playwright for Python and Chromium installed, run `python3 trial/check_site.py` from `web/` to check the published site. The test uses a clean profile and the repository’s public short benchmark as a simulated microphone. It exercises the hosted engine, the microphone indicator, live text, final text and the clipboard. It fails on an installer or model request and on calls to a local speech service. Use `--site https://...` to check a different public Svara deployment.

For sustained speech, run `python3 trial/check_site.py --sustained`. It combines public fixtures in a temporary WAV, feeds about 24 seconds at speaking pace and checks text against the corpus. The regression test requires at least 80% of the words on screen before Stop and the editable result within four seconds of Stop. These are test thresholds. Timing varies with server load and distance.

- Check both routes at phone and desktop widths. Test the theme switch and reload, drag, tap, keyboard navigation, reduced motion, Canvas 2D and a full pattern cycle.
- Check **See it work**, replay, both sand margins during scroll, the six desktop downloads, setup instructions and the Linux copy button.
- Check that opening the dialog requests no microphone. Record a self-correction, edit and copy the result, then start over. Test silence, permission denial, a busy trial, mismatched release, cancellation and rapid restart. Check microphone release on every exit path.
- In a fresh profile on the hosted deployment, verify the mic stays closed until the service is ready. Confirm there is no request to localhost, a desktop download, or a speech model. Test delayed permission and a refused connection. Verify the replay makes no speech connection.

## Develop

Run from `web/`. Use the local commands above for a microphone trial.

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
  `web`. Set `NEXT_PUBLIC_SITE_URL` to that domain so shared links show the
  right preview image.

Google Fonts are downloaded at build time and served from the site afterwards,
so the first build needs network access.
