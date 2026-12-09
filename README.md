# quinnmchugh.net

My personal website, built with [Docusaurus 3](https://docusaurus.io/) and
published by [Vercel](https://vercel.com/) whenever `main` changes.

## Working on it

Needs [Node.js](https://nodejs.org/) 22 or newer (the site itself builds on
20, but the commit hook's tools need 22).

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
- **Posting from a computer** (Windows, macOS, Linux), with the phone's
  script in a small window: `desktop-posting/` (see its README).
- **Checks on every pull request:** `.github/workflows/` (site, links,
  writing, cross-posting code, the site's own code, location in photos and
  videos).

## Photos and location

This repository is public, so a photo's location would be public too. Four
things keep it out. None of them re-saves the picture: they only remove
metadata (location, camera, time, comments), keeping orientation and color.

1. **The phone posting button** cleans files before sending them
   (`phone-posting/`, setting `removeLocation`), with its own code
   ([`src/utils/removeLocation.js`](src/utils/removeLocation.js)), since the
   phone app can't load libraries.
2. **A pre-commit hook** cleans photos, GIFs and videos as you commit them,
   with [ExifTool](https://exiftool.org) (from the
   [exiftool-vendored](https://github.com/photostructure/exiftool-vendored.js)
   package, which includes a Windows version, so nothing else to install).
   [husky](https://typicode.github.io/husky/) runs
   [`.husky/pre-commit`](.husky/pre-commit), which runs
   [lint-staged](https://github.com/lint-staged/lint-staged), which runs
   [`scripts/strip-media.js`](scripts/strip-media.js) on the staged media
   and adds the cleaned files to the commit. `npm ci` or `npm install` turns
   it on. It stops a commit with a HEIC or damaged file, or one that isn't
   what its name says, saying what to do. WebM videos are skipped (ExifTool
   can't write them).
   - Clean files by hand: `npm run strip-media -- path/to/photo.jpg`
   - Skip the hook once: `git commit --no-verify`.
   - Leave some files alone: mark them `keep-location` in
     [`.gitattributes`](.gitattributes), like the test files.
3. **The "Check media for location" workflow** flags changed media that
   still holds a location (read by ExifTool), such as files uploaded on
   GitHub's website or app, which the hook can't reach. By then the file is
   already public, so remove the location from the history too if it
   matters. To make it block merges,
   add it as a required check in the branch rules.
4. **The build** ([`src/plugins/optimizeImages.js`](src/plugins/optimizeImages.js))
   cleans every image in the built site again with
   [`src/utils/removeLocation.js`](src/utils/removeLocation.js), wherever
   it came from, and can shrink wide images with
   [sharp](https://sharp.pixelplumbing.com/). Its options, in
   `docusaurus.config.js`:

   ```js
   removeLocation: true, // on by default
   resizeImages: {
     enabled: true, // off by default
     folders: ["blog*/**"], // default ["**"]: every folder
     maxWidthPixels: 1600,
     quality: 80, // JPEG and WebP; PNG stays lossless
   },
   ```

   - `folders` are patterns for where the image files are kept, relative
     to the site's folder. This site resizes only images in the blogs'
     folders (`blog/`, `blog-micro/`...), not in `docs/`, `docs-projects/`
     or `static/`. An image kept in `static/` but shown in a blog post isn't
     resized.
   - To keep one image at full size and quality, put `.full` before its
     ending (`sunset.full.jpg`). It's still cleaned, just not resized. The
     phone posting button asks about this for each post with photos.
   - GIFs and animations are never resized, and a resized copy is only
     used when it's smaller than the original.
   - Cross-posted copies are still shrunk to fit Bluesky's 2 MB limit; the
     image on your site isn't.
   - Images that are part of pages are handled while the site is bundled
     ([`src/plugins/removeLocationLoader.js`](src/plugins/removeLocationLoader.js)),
     including small ones Docusaurus writes into the page itself. Results
     are cached in `node_modules/.cache/optimize-images`.
