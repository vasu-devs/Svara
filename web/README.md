# Svara web

The [Svara homepage](https://svara.siddhvasudev.com/) opens on a field of warm sand. The original [/sand link](https://svara.siddhvasudev.com/sand) renders the same page. Both lead to the dictation replay, six downloads across three platforms and a collapsed **Setup & shortcuts** guide.

## How it works

- Hover or drag to push the grains. Click or tap the opening to change patterns. Focus **Change pattern** to use the left and right arrow keys. On touchscreens, drag sideways to move grains and swipe vertically to read.
- The single Three.js canvas moves the pattern to the margins as the reader scrolls. The margins respond to each transcript update. The page keeps links, replay and copy controls in native HTML.
- A 4×4 Bayer matrix dithers coverage and colour on each grain in WebGL and Canvas 2D. It leaves the type and controls untouched and needs no additional render pass.
- The renderer caps the drawing buffer at about 2.8 million pixels and the field at 202,000 grains. It draws on input, then stops when motion settles. With reduced motion, patterns change immediately and replay starts only on request. Browsers without WebGL 2 get a lighter Canvas 2D field.
- `components/Demo.tsx` uses the text and timing captured from a real Linux dictation. The replay contains no audio. Refresh those events from a recording when the engine changes.
- `app/page.tsx` links to the pinned desktop preview. Verify the desktop packages and the release notes together before changing the tag. Windows x64 uses EXE, Apple silicon uses PKG and Linux x64 offers AppImage, DEB, RPM and Arch packages. The header uses the same URL prefix. It offers a direct download on supported desktop browsers and keeps the platform list available for manual selection.
- `app/globals.css` sets the page palette, Geist and Geist Mono. Keep the blue in sync with the renderer in `app/sand/grains.ts` and the theme in `app/layout.tsx`. The headings and spoken example use a Latin subset of the existing Newsreader font. Its licence is in `public/Newsreader-OFL.txt`. Capture `public/og.png` from the opening at 1200 × 630 without controls.

The site uses Next.js 16, React 19 and Node.js 20.9 or later. The visits API is unused.

## Check before publishing

Open both routes at desktop and phone widths. Drag quickly across the grains and try all four patterns. Scroll slowly through the opening. Hover and drag halfway down each margin at the download section and verify that the grains move and settle again. Check that the text stays clear and a swipe never changes the pattern. Use **See it work** to watch Alice change to Bob, then use Replay. Test the desktop shortcut, **All platforms**, all six files, the **Setup & shortcuts** disclosure, the portable Linux instructions and copy button and **Back to top**. Check reduced motion, a browser without WebGL and an idle page with frame recording enabled.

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
