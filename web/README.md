# Svara web

The [Svara homepage](https://svara.siddhvasudev.com/) opens with fine gold sand. The page follows the system theme until the reader chooses a light or dark background in the top right. The choice is saved in `svara-theme` when local storage is available. **Star on GitHub** opens the Svara repository. The original [/sand link](https://svara.siddhvasudev.com/sand) renders the same page. Both lead to the dictation replay, six downloads across three platforms and a collapsed **Setup & shortcuts** guide.

Append [`?palette=silver`](https://svara.siddhvasudev.com/?palette=silver) to either route for silver sand. [`?palette=gold`](https://svara.siddhvasudev.com/?palette=gold) matches the default. The gold and silver palettes both support the theme switch. Compare the fixed colours [cobalt](https://svara.siddhvasudev.com/?palette=cobalt), [paper](https://svara.siddhvasudev.com/?palette=paper), [ember](https://svara.siddhvasudev.com/?palette=ember) and [citron](https://svara.siddhvasudev.com/?palette=citron) on the same moving artwork. The palette applies only to the current URL.

## How it works

- Each of the four patterns flows into the next over 24 seconds. Matching grains by angle and radius keeps them together around the title. Click or tap the sand to advance over 3.2 seconds. With the sand focused, use the arrow keys, Enter or Space to step through patterns and P to pause or resume. On touchscreens, drag sideways to move grains and swipe vertically to read.
- `app/sand/simulation.ts` tracks each grain’s velocity and displacement from the moving pattern. A shared height grid models pressure from nearby grains and determines the chrome reflections and shadows. A stroke pushes grains within 23–48 CSS pixels of its path. Lighter grains move in brief gusts and settle under friction.
- One transparent Three.js canvas follows native scroll. The opening moves up with the title. As the upper half leaves the screen, its particle slots form two shallow curves outside the text. Only these grains (at most one eighth of the total) are simulated, uploaded and drawn below the cover. They drift while the reader stops to read and carry each replay pulse from the middle towards the corners. Text, replay and copy controls remain native HTML.
- Each grain has a fixed size and reflectivity. A 4×4 Bayer matrix adds a light dither in both WebGL and Canvas 2D. The renderer caps the WebGL buffer at about 2.8 million pixels and 202,000 grains. Canvas 2D simulates up to 48,000 grains. Idle motion targets 30 frames per second. Hidden tabs and paused, settled scenes stop rendering. With reduced motion, patterns change immediately and replay starts only on request.
- `components/Demo.tsx` uses the text and timing captured from a real Linux dictation. `components/VoiceWave.tsx` sends pulses outwards with the same clock. `components/voice.ts` stores 25 ms loudness measurements starting 700 ms into that clip. The carrier is slowed for legibility. There is no bundled recording or microphone access. When replacing the recording, refresh the transcript and loudness together. Check that Replay restarts both and that reduced motion shows a still trace.
- `app/page.tsx` links to the pinned desktop preview. Verify the desktop packages and the release notes together before changing the tag. Windows x64 uses EXE, Apple silicon uses PKG and Linux x64 offers AppImage, DEB, RPM and Arch packages. The button below the headline downloads the matching installer on supported desktops. Other devices open the platform list. **All platforms** remains available alongside a direct download.
- `app/globals.css` sets the page palette, Geist and Geist Mono. Both renderers read the same CSS colours. Keep the initial browser colour in `app/layout.tsx` in sync with the dark background. Changing theme updates the colours in place without restarting the simulation. The headings and spoken example use a Latin subset of the existing Newsreader font. Its licence is in `public/Newsreader-OFL.txt`. Capture `public/og.png` from the opening at 1200 × 630 without controls.

The site uses Next.js 16, React 19 and Node.js 20.9 or later. The visits API is unused.

## Check before publishing

Open both routes at desktop and phone widths. Try **Star on GitHub** and confirm it links to this repository. Try each system theme, switch manually and reload. Watch a complete cycle including the return from four to one. Interrupt a transition twice, focus the sand, press P, drag across the grains and press P again. Check that the default matches `?palette=gold` and that `?palette=silver` keeps the same layout and motion. Check Silver and Paper for colour tints. Scroll slowly through the opening. Let both margins drift at the download section. Pause from the opening and repeat the scroll. Drag halfway down each margin and verify that only the grains near the pointer move and settle again. Check that the text stays clear and a swipe never changes the pattern. Use **See it work** to watch Alice change to Bob, then use Replay. Test the hero button, **All platforms**, all six files, the **Setup & shortcuts** disclosure, the portable Linux instructions and copy button and **Back to top**. Check reduced motion, a browser without WebGL and an idle page with frame recording enabled.

## Develop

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
