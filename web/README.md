# Svara web

The [Svara homepage](https://svara.siddhvasudev.com/) opens with silver sand against charcoal. The original [/sand link](https://svara.siddhvasudev.com/sand) renders the same page. Both lead to the dictation replay, six downloads across three platforms and a collapsed **Setup & shortcuts** guide.

Compare [cobalt](https://svara.siddhvasudev.com/?palette=cobalt), [paper](https://svara.siddhvasudev.com/?palette=paper), [ember](https://svara.siddhvasudev.com/?palette=ember) and [citron](https://svara.siddhvasudev.com/?palette=citron) on the same moving artwork. The palette applies only to the current URL. The original [Silver link](https://svara.siddhvasudev.com/?palette=silver) still shows the default palette.

## How it works

- Each of the four patterns flows into the next over 6.8 seconds. Matching grains by angle and radius keeps them together around the title. Use **Pause** to freeze the current mix. Hover or drag to push the grains. Click or tap the opening to advance, or use the arrow keys on **Pattern**. On touchscreens, drag sideways to move grains and swipe vertically to read.
- The single Three.js canvas moves the pattern to the margins as the reader scrolls. The margins respond to each transcript update. The page keeps links, replay and copy controls in native HTML.
- A 4×4 Bayer matrix controls how much colour overlapping grains deposit in WebGL and Canvas 2D. It leaves the type and controls untouched and needs no additional render pass.
- The renderer caps the drawing buffer at about 2.8 million pixels and the field at 202,000 grains. Automatic motion stops below the opening, in a hidden tab or when paused. The margins still respond to input and stop drawing once settled. With reduced motion, patterns change immediately and replay starts only on request. Browsers without WebGL 2 get a lighter Canvas 2D field.
- `components/Demo.tsx` uses the text and timing captured from a real Linux dictation. The replay contains no audio. Refresh those events from a recording when the engine changes.
- `app/page.tsx` links to the pinned desktop preview. Verify the desktop packages and the release notes together before changing the tag. Windows x64 uses EXE, Apple silicon uses PKG and Linux x64 offers AppImage, DEB, RPM and Arch packages. The button below the headline downloads the matching installer on supported desktops. Other devices open the platform list. **All platforms** remains available alongside a direct download.
- `app/globals.css` sets the page palette, Geist and Geist Mono. Both renderers read the same CSS colours. Keep the default theme in `app/layout.tsx` in sync with the background. The headings and spoken example use a Latin subset of the existing Newsreader font. Its licence is in `public/Newsreader-OFL.txt`. Capture `public/og.png` from the opening at 1200 × 630 without controls.

The site uses Next.js 16, React 19 and Node.js 20.9 or later. The visits API is unused.

## Check before publishing

Open both routes at desktop and phone widths. Watch a complete cycle including the return from four to one. Interrupt a transition twice, pause it, drag across the grains and resume. Check both monochrome previews for colour tints. Scroll slowly through the opening. Hover and drag halfway down each margin at the download section and verify that the grains move and settle again. Check that the text stays clear and a swipe never changes the pattern. Use **See it work** to watch Alice change to Bob, then use Replay. Test the hero button, **All platforms**, all six files, the **Setup & shortcuts** disclosure, the portable Linux instructions and copy button and **Back to top**. Check reduced motion, a browser without WebGL and an idle page with frame recording enabled.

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
