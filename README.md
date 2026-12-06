# quinnmchugh.net

My personal website, built with [Docusaurus 3](https://docusaurus.io/) and
published by [Vercel](https://vercel.com/) whenever `main` changes.

## Working on it

Needs [Node.js](https://nodejs.org/) 20 or newer.

| Command | What it does |
|---|---|
| `npm ci` | Installs the packages, as listed in `package-lock.json`. |
| `npm start` | Runs the site at http://localhost:3000, updating as you edit. |
| `npm run build` | Builds the site into `build/`. |
| `npm run serve` | Serves the built site, to check it before publishing. |
| `npm test` | Runs the cross-posting plugin's tests and the unit tests (`tests/unit/`). |
| `npm run test:site` | Checks the built site in a browser: accessibility and the "Book a call" button (`tests/browser/`; first run `npx playwright install chromium`). |

## Where things are

- **Blogs:** `blog/`, `blog-micro/`, `blog-ideas/`, `blog-resources/`,
  `blog-highlights/` and `blog-music/`. Posts are named
  `YYYY-MM-DD-slug.md` (each blog's `_template.md` is the starting point),
  and their address is the blog's address plus the slug, with no date
  (`src/utils/postAddresses.js`). Old addresses redirect
  (`src/utils/redirects.js`).
- **Docs and projects:** `docs/` and `docs-projects/`.
- **Cross-posting** to Mastodon and Bluesky:
  `plugins/docusaurus-plugin-crosspost/` (see its README) and the
  "Cross-post to Mastodon and Bluesky" workflow.
- **Posting from an Android phone:** `phone-posting/` (see its README).
- **Checks on every pull request:** `.github/workflows/` (site, links,
  writing, cross-posting code, location in photos and videos).

## Photos and location

This repository is public, so a photo's location would be public too. Four
things keep it out, all using
[`src/utils/removeLocation.js`](src/utils/removeLocation.js), which removes
metadata without re-saving the picture:

1. **The phone posting button** cleans files before sending them
   (`phone-posting/`, setting `removeLocation`).
2. **A pre-commit hook** cleans photos, GIFs and videos as you commit them
   ([`.githooks/pre-commit`](.githooks/pre-commit), running
   [`scripts/clean-media.js`](scripts/clean-media.js)). `npm ci` or
   `npm install` turns it on. It stops a commit with a HEIC, AVIF or damaged
   file, saying what to do.
   - Clean files by hand: `npm run clean-media -- path/to/photo.jpg folder/`
   - Turn the hook off here: `git config hooks.removeLocation false`; skip it
     once: `git commit --no-verify`.
   - Leave some files alone: mark them `keep-location` in
     [`.gitattributes`](.gitattributes), like the test files.
3. **The "Check media for location" workflow** flags changed media that
   still has metadata, such as files uploaded on GitHub's website or app,
   which the hook can't reach. By then the file is already public, so remove
   the location from the history too if it matters. To make it block merges,
   add it as a required check in the branch rules.
4. **The build** ([`src/plugins/optimizeImages.js`](src/plugins/optimizeImages.js))
   cleans every image in the built site again, wherever it came from, and
   shrinks images wider than 1,600 pixels (JPEG and WebP at quality 80; PNG
   stays lossless; GIFs and animations aren't resized). Both are options:
   location removal is on by default, resizing is off by default and turned
   on in `docusaurus.config.js`. Results are cached in
   `node_modules/.cache/optimize-images`. Small images that Docusaurus
   writes into the page itself are cleaned while the site is bundled
   ([`src/plugins/removeLocationLoader.js`](src/plugins/removeLocationLoader.js)).
