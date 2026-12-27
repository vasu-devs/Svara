# Svara web (Next.js)

The download page shows one spoken correction and how to install Svara. The separate [sand experiment](https://svara.siddhvasudev.com/sand) renders on demand. Next.js 16 (App Router) + React 19. Requires Node.js 20.9+.

- `app/page.tsx` links to the pinned desktop preview. Change the download and guide URLs together after verifying the public assets.
- `app/sand/` loads Three.js only on the artwork route. Drag to displace grains. Tap, click, or focus **Change pattern** and use the arrow keys to change modes. The renderer sleeps at rest, honors reduced motion and uses static Canvas 2D arrangements when WebGL 2 is unavailable.
- `components/Demo.tsx` replays what the Linux engine really wrote for one
  recorded sentence, with its real timings. Re-record it if the engine changes;
  don't invent the steps.
- `app/globals.css` has the colours, light and dark, at the top. Geist for the
  text, Geist Mono for the commands.
- `public/og.png` is the preview shown when the link is shared.

The page shows no counters. `lib/stats.ts` and `app/api/visits` still exist
(see `ANALYTICS.md`), but nothing calls them.

## Develop

```bash
npm ci
npm run dev       # http://localhost:3000
npm run build     # production build
npm run start     # serve the production build
npm run typecheck
```

## Deploy

A push to `main` that reaches GitHub publishes the page twice:

- **GitHub Pages**, through `.github/workflows/deploy.yml`, which builds with
  `GH_PAGES=1` and publishes `web/out` under `/Svara`.
- **Vercel**, if a project there is connected with its root directory set to
  `web`. Set `NEXT_PUBLIC_SITE_URL` to that domain so shared links show the
  right preview image.

Google Fonts are downloaded at build time and served from the site afterwards,
so the first build needs network access.
