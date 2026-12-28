# Svara web

The homepage and `/sand` share the same interactive plate. Ultramarine is the default. The sun switches to a light surface and the browser remembers the choice in `svara-theme` when storage is available. The earlier `?palette=gold` and `?palette=silver` options still support both themes. Fixed alternatives are `cobalt`, `paper`, `ember` and `citron`.

## Try in browser

Choose **Try in browser** on a secure origin with a WebGPU adapter. The first time, choose **Load model** to fetch the English weights before microphone access. The page shows the selected size, roughly 405 MB with shader-f16 or 441 MB with FP32. Browser storage may cache the files. If evicted or unavailable, the page asks before downloading again.

**Start dictating** requests microphone access. **Stop** releases the microphone and leaves the transcript editable. **Copy text** copies the edited result. Cancel, close or leave the tab to discard a recording. There’s no one-minute limit. A dim word is provisional until consecutive predictions agree. Drag the dot or use Home and End to navigate long text.

The installed app uses Parakeet Unified English with desktop cleanup. The site runs NVIDIA Parakeet TDT 0.6B v2 with [parakeet.wgsl](https://github.com/narcotic-sh/parakeet.wgsl) and local spelling and restart rules. Results can differ. The site has no speech endpoint, remote fallback or browser speech service. **See example** runs a short sample through the browser’s own text cleanup, including on devices without WebGPU.

A spoken restart can replace a recipient while you’re talking. For example, “Can I write this message to Maya? Um, no, let’s write it to Sam” becomes “Can I write this message to Sam?” Svara waits for the new name and checks that you repeated the action and referred to the same message. “No problem” leaves the first sentence alone. The rule runs in the tab on each prediction and on Stop, including across pauses.

### Data flow

- `scripts/speech-assets.mjs` stages the pinned worker, Wasm and notices under `public/parakeet/` on development and production builds. Weights come from `parakeet-wgsl-models.narcotic.sh` only when requested. No model weights are bundled in the site. During setup, the local worker uses Web Crypto SHA-256 for bounded model shards. It retains each length and digest check at the cache, download and GPU upload boundaries. The build checks the pinned upstream worker before applying the adapter. Review that integration when updating the runtime. Run `node scripts/model-integrity.test.mjs` to check chunking, changed data and length errors.
- `lib/record.ts` reads mono microphone samples through an AudioWorklet. The page registers the processor before requesting microphone access. Every 100 ms it passes a frame to the page. `lib/speech.ts` constructs a 16 kHz PCM WAV in memory for the local inference worker. The worker uses bounded in-memory reads from `public/mic-input.js` to avoid opening a streaming reader for every preview. Recheck this adapter when upgrading the pinned runtime. Only one prediction runs at a time. New frames accumulate for the next prediction.
- The recognizer keeps a bounded audio window and commits earlier text at word boundaries. Silence pauses decoding. The transcript stays in the page. A model or microphone failure stops the trial. No audio or text is sent to a server.
- `trial/release.json` pins the desktop downloads independently. The browser trial needs neither the installer nor a Python service.

## How it works

[How the sand works](sand/README.md) covers the Blood source, rebuilding the browser module and checking both rendering paths.

- A lightweight first frame appears with the title. The interactive sand starts blending immediately. Each transition takes 32 seconds, then the new shape rests for 12 seconds. During a hold, brushing the sand moves only the grains near the pointer. The trial and the sand beside the downloads keep moving. Matching grains by angle and radius keeps them together around the title. Click or tap the opening sand to skip the hold and advance over 3.2 seconds. With the sand focused, use the arrow keys, Enter or Space to step through patterns and P to pause or resume. On touchscreens, drag sideways to move grains and swipe vertically to read.
- `sand/physics.blood` tracks each grain’s velocity and displacement from the moving pattern. A shared height grid models pressure from nearby grains and determines the chrome reflections and shadows. A stroke pushes grains within 23–48 CSS pixels of its path. Lighter grains move in brief gusts and settle under friction.
- One fixed canvas carries the sand from the opening into the [microphone](app/sand/microphone.ts), the margins beside the downloads and the footer lettering. Brush any of the grains with a pointer or a horizontal swipe. Vertical scrolling, zoom, text selection and links stay native. Reduced motion disables ambient movement and brushing.
- Each grain keeps its initial pigment, size and reflectivity. The plate equation shapes the inner rim as well as the ridges. A 4×4 Bayer matrix adds ordered dither in both WebGL and Canvas 2D, with lit facets exposing more dots. The footer uses the same screen to thin the lettering towards its baseline. A lost WebGL context switches the plate to Canvas 2D. The renderer caps the WebGL buffer at about 2.8 million pixels. Up to 24,000 physics samples drive up to 185,000 visible grains through GPU instancing. Canvas 2D uses up to 24,000 samples and a 960,000-pixel buffer. A dedicated worker owns the canvas where supported. It accepts one frame at a time, so slow draws cannot queue stale scroll positions. The idle opening targets 20 fps, the banks about 15 fps, and direct input up to 60 fps. Opening the trial caps idle motion near 20 fps. A late frame lowers the target to about 12 fps for 1.5 seconds, then the plate retries at normal speed. Hidden tabs and paused, settled plates stop rendering. With reduced motion, patterns change immediately and replay starts only on request.
- Click the microphone or either trial button to open the same on-device trial. Dragging the microphone turns it and scatters grains without opening the trial. The dialog temporarily restores the opening pattern. Closing it returns to the same scroll position.
- `app/page.tsx` links to the pinned desktop preview. Verify the desktop packages and the release notes together before changing the tag. Windows x64 uses EXE, Apple silicon uses PKG and Linux x64 offers AppImage, DEB, RPM and Arch packages. The button below the headline downloads the matching installer on supported desktops. Other devices open the platform list. **All platforms** remains available alongside a direct download.
- `app/globals.css` sets the page palette, Geist and Geist Mono. The multicolour pigments are in `sand/lib.blood`. The other palettes use the same CSS colours on both rendering paths. Keep the initial browser colour in `app/layout.tsx` in sync with the dark background. Changing theme updates the colours in place without restarting the simulation. The Svara wordmark, tagline, download heading and spoken example use a Newsreader subset for English headings (printable ASCII, common punctuation, weights 400–550 and optical sizing). Controls and editable text use Geist. Its licence is in `public/Newsreader-OFL.txt`. Capture `public/og.png` from the opening at 1200 × 630 without controls.

The site uses Next.js 16, React 19 and Node.js 20.9 or later. The visits API is unused.

## Check before publishing

Run `node --experimental-strip-types scripts/speech.test.mjs` with Node 22.6+ for the local cleanup and streaming tests. Run `node --experimental-strip-types scripts/patterns.test.mjs` to check the sand timing and manual controls.

From `web/`, use Playwright for Python with real WebGPU hardware. The test creates a fresh browser context, so allow for the model download. Use `--chromium` to select a compatible executable. You can pass browser-specific test flags with repeated `--browser-arg=...` arguments.

```bash
GH_PAGES=1 npm run build
python3 trial/check_sand.py --static out
python3 trial/check_site.py --static out --sustained
python3 trial/check_site.py --site https://svara.siddhvasudev.com/
```

To test a spoken correction, use a non-private test recording of the example above with a second of silence at the end. Save the exact expected question in `restart.txt` beside `restart.wav`. Run `python3 trial/check_site.py --static out --correction /path/to/restart.wav`. This checks the live text before Stop, the editor and the clipboard. Keep both files outside the public site.

The sand check needs a browser with OffscreenCanvas. It scrolls the page, checks the one-frame limit and terminates only the test page’s renderer to verify automatic recovery. It does not open the speech trial.

By default the dictation check uses public benchmark audio as a simulated microphone. It loads the model, takes the browser offline before microphone access and fails on network attempts or WebSockets. It forces two slow frames before microphone access and checks for actual Blood-driven sand paints while speaking. It also checks live and final text, editing, scrolling, copying and microphone release. The sustained variant uses about 24 seconds of speech and checks that at least 80% of the words appear before Stop.

- Test with and without WebGPU, on a fresh visit and with a warm cache. Verify permission denial, delayed permission, cancel, silence, leaving the tab and speech past one minute.
- Check the homepage and `/sand` at desktop and phone widths, with reduced motion and both themes. Check drag, pattern change, replay, downloads, footer links, privacy and WebGL loss.
- On a deployment, confirm the old speech route is absent and the WebGPU notice appears before dictating. Avoid private speech on any older deployment that still mentions streaming to a server.

## Develop

Run from `web/`.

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
