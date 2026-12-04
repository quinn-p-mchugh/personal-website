// Which pages the accessibility check opens.
//
// CHECK_PAGES=all (the weekly run, or the "Run workflow" button): every page
// in build/sitemap.xml.
// Otherwise (pull requests, pushes, and locally by default): one page of
// each kind (the homepage, each section's first page, one post per blog,
// one tag page...), since pages of one kind share a layout, plus up to
// MAX_CHANGED_PAGES pages built from the files in CHANGED_FILES (one path
// per line, as git lists them). That's a few dozen pages instead of
// hundreds, even when a change touches many posts at once.
//
// Run every page locally with: CHECK_PAGES=all npm run test:site

const fs = require("node:fs");
const path = require("node:path");

const SITE = path.join(__dirname, "..", "..");

/**
 * The most changed pages to check, besides one page of each kind. A change
 * to many posts at once (a move or rename) mostly repeats the same layout;
 * the weekly check covers every page.
 */
const MAX_CHANGED_PAGES = 10;

/** Path parts that mark list pages rather than posts or documents. */
const LIST_PARTS = new Set(["tags", "page", "archive", "authors"]);

// Every page of the built site, read from its sitemap, as paths like "/now".
function pagesFromSitemap() {
  const sitemapPath = path.join(SITE, "build", "sitemap.xml");
  if (!fs.existsSync(sitemapPath)) {
    throw new Error("build/sitemap.xml not found. Build the site first with: npm run build");
  }
  const xml = fs.readFileSync(sitemapPath, "utf8");
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => new URL(match[1]).pathname);
}

// The kind of a page, from its path: pages of one kind share a layout. For
// example "/resources/hello" is a "resources post", "/resources/tags/x" a
// "resources tags 3" page.
function kindOf(pagePath) {
  const parts = pagePath.split("/").filter(Boolean);
  if (parts.length <= 1) return pagePath; // the homepage and top-level pages: each its own
  const list = parts.findIndex((part) => LIST_PARTS.has(part));
  if (list !== -1) return `${parts[0]} ${parts[list]} ${parts.length}`;
  return `${parts[0]} page`;
}

// One page of each kind, the first in the sitemap.
function onePagePerKind(pages) {
  const seen = new Map();
  for (const page of pages) if (!seen.has(kindOf(page))) seen.set(kindOf(page), page);
  return [...seen.values()];
}

// The pages built from each source file, from the metadata Docusaurus
// writes in .docusaurus/ (each post's, document's and Markdown page's
// "source" and "permalink"), as { "blog/x.md": "/blog/x" }.
function pagesBySource() {
  const bySource = {};
  const walk = (folder) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".json")) {
        try {
          const data = JSON.parse(fs.readFileSync(full, "utf8"));
          if (data && typeof data.source === "string" && typeof data.permalink === "string") {
            bySource[data.source.replace(/^@site\//, "")] = data.permalink;
          }
        } catch {
          // Not page metadata.
        }
      }
    }
  };
  const folder = path.join(SITE, ".docusaurus");
  if (fs.existsSync(folder)) walk(folder);
  return bySource;
}

// The pages to check, as paths.
function pagesToCheck() {
  const all = pagesFromSitemap();
  if (process.env.CHECK_PAGES === "all") return all;
  const changedFiles = (process.env.CHANGED_FILES || "").split("\n").map((line) => line.trim()).filter(Boolean);
  const bySource = pagesBySource();
  const sample = onePagePerKind(all);
  const changed = changedFiles
    .map((file) => bySource[file])
    .filter((page) => page && all.includes(page) && !sample.includes(page));
  return [...sample, ...new Set(changed)].slice(0, sample.length + MAX_CHANGED_PAGES);
}

module.exports = { MAX_CHANGED_PAGES, kindOf, onePagePerKind, pagesBySource, pagesFromSitemap, pagesToCheck };
