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
  writing, cross-posting code).
