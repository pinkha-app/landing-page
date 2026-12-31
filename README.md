<div align="center">
  <img src="public/icons/bowl.png" width="120" alt="The Pinkha bowl, the app's logo" />

  # pinkha.app

  The website of [Pinkha](https://github.com/pinkha-app/pinkha): native notes
  for iPhone and iPad, in public beta on
  [TestFlight](https://testflight.apple.com/join/hGhCJJBM).

  **Live →** [pinkha.app](https://pinkha.app)
</div>

---

## What it is

A static site in English and French, built with Astro and served by Vercel.
One piece of code runs at request time: the middleware that picks the
language.

| | |
|---|---|
| framework | [Astro 7](https://astro.build), static output, TypeScript strict |
| styling | [Tailwind CSS 4](https://tailwindcss.com); the palette lives in `src/styles/global.css` |
| fonts | Fraunces and Inter, self-hosted through [@fontsource](https://fontsource.org) |
| languages | English at `/`, French at `/fr/` |
| SEO | `@astrojs/sitemap`, with `hreflang` pairs for both languages |
| measurement | Vercel Web Analytics and Speed Insights, disclosed in `/privacy` |
| hosting | Vercel; the domain's DNS is at Cloudflare |

---

## Which language a visitor gets

`middleware.ts` runs on Vercel's edge before any English page is served.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="diagrams/language-dark.svg">
  <img src="diagrams/language-light.svg" alt="A visit to any English page, such as /, /privacy or /terms, goes through three questions. First, the pinkha_lang cookie, set by the language switcher: if it says en, the English page is served as is; if it says fr, the visitor is redirected to the French page with a 307 to /fr/. With no cookie, second question: is it a search engine crawler? If yes, the English page is served. If not, third question: is the IP in France, or is French the browser's first language? If yes, a 307 to the French page; if not, the English page.">
</picture>

- **A manual choice always wins.** The switcher in the navigation bar writes
  `pinkha_lang` for a year.
- **Crawlers are never redirected**, so search engines index `/` and `/fr/`
  separately.
- **French pages are never touched.** The middleware's matcher skips `/fr`,
  Vercel's own paths and every file with an extension.

All interface text lives in `src/i18n/ui.ts`, one entry per locale; the two
locales keep the same structure.

---

## Develop

```sh
pnpm install
pnpm dev          # http://localhost:4321
pnpm build        # → ./dist
pnpm preview      # serves the built output
```

Node 22.12 or later.

## Structure

```
middleware.ts       language redirect, at the edge
src/
├── components/     NavBar, Hero, Features, Manifesto, Screenshots, OpenSource,
│                   Footer, Decor, Particles, Reveal
├── i18n/           ui.ts (every string, en and fr), utils.ts (locale helpers)
├── layouts/        Base (head, Open Graph, JSON-LD, analytics), Legal
├── pages/          index, privacy, terms, 404; fr/ index, privacy, terms
└── styles/         global.css: Tailwind theme and the brand palette
public/
├── icons/bowl.png  the app's logo
├── og.png          the social preview image
├── favicon.{png,ico}
└── robots.txt
diagrams/           the diagram above, in D2
```

## Deploy

**A push to `master` is a production deploy:** Vercel builds and publishes it
on its own. Every pull request gets a preview address first. By hand:

```sh
vercel --prod
```

## Diagrams

`diagrams/*.d2`, rendered in dark and light by `diagrams/render.py`, a copy of
[pinkha-app/.github](https://github.com/pinkha-app/.github/tree/main/diagrams)'s:

```sh
diagrams/render.py diagrams/language.d2 diagrams
```

## License

Dual MIT / Apache 2.0: see [LICENSE-MIT](LICENSE-MIT) and
[LICENSE-APACHE](LICENSE-APACHE).

---

Made by **Gloire Bikouta**.
