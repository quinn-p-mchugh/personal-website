/**
 * Blog post addresses without dates or folders.
 *
 * Docusaurus builds a post's address from its file's path, date included:
 * blog-micro/2025/2025-11-05-hello.md is /blog-micro/2025/11/05/2025/hello.
 * Here every post's address is its blog's address plus the file's name
 * without the date: /blog-micro/hello. So posts look timeless, and moving a
 * post into another folder (like a year folder) doesn't change its address.
 * A post's own "slug" front matter still wins.
 *
 * Renaming a post's file, or moving it to another blog, does change its
 * address: keep the old one with "slug:" in its front matter, or add the
 * old address to src/utils/redirects.js.
 *
 * Used in docusaurus.config.js:
 * - processBlogPosts (each blog) sets the addresses, and stops the build
 *   when two posts in one blog would get the same address;
 * - createRedirects (@docusaurus/plugin-client-redirects) sends each post's
 *   dated address to its new one, so old links keep working.
 * Docs: https://docusaurus.io/docs/api/plugins/@docusaurus/plugin-content-blog#processBlogPosts
 *       https://docusaurus.io/docs/api/plugins/@docusaurus/plugin-client-redirects#createRedirects
 * Tests: tests/unit/postAddresses.test.js
 */
const path = require("path");

/** A date at the start of a file name, like "2026-12-03-" or "2026-12-03 ". */
const LEADING_DATE = /^\d{4}-\d{1,2}-\d{1,2}[-_ ]?/;

/** Dated addresses that now redirect, by new address. Filled during the build. */
const oldAddresses = new Map();

/**
 * Gives the name part of a post's address from its file's path: the file
 * name without its date and extension ("2026-12-03-hello.md" is "hello"),
 * or the folder's name for an index file ("2026-12-03-hello/index.md").
 *
 * Args:
 *     source: The post's file path, like "@site/blog-micro/2025/x.md".
 *
 * Returns:
 *     The name, or "" when nothing is left.
 */
function nameFromSource(source) {
  const file = path.posix.basename(source).replace(/\.mdx?$/i, "");
  const name = file.toLowerCase() === "index" ? path.posix.basename(path.posix.dirname(source)) : file;
  return name.replace(LEADING_DATE, "");
}

/**
 * Finds a blog's address from one of its posts. Docusaurus doesn't pass it
 * to processBlogPosts, but a dated post's address is the blog's address,
 * then the file name's date as /YYYY/MM/DD, then the rest; an undated
 * post's is the blog's address, then its folders and name.
 *
 * Args:
 *     metadata: The post's metadata ({ permalink, source }).
 *
 * Returns:
 *     The blog's address, like "/blog-micro", with no slash at the end. For
 *     an undated post in a folder, the folder stays in it.
 */
function blogAddress(metadata) {
  const permalink = metadata.permalink.replace(/\/+$/, "");
  const file = path.posix.basename(metadata.source).replace(/\.mdx?$/i, "");
  const named = file.toLowerCase() === "index" ? path.posix.basename(path.posix.dirname(metadata.source)) : file;
  const date = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(named);
  if (date) {
    const datePath = `/${date[1]}/${date[2].padStart(2, "0")}/${date[3].padStart(2, "0")}/`;
    const at = permalink.lastIndexOf(datePath);
    if (at !== -1) return permalink.slice(0, at);
  }
  return path.posix.dirname(permalink).replace(/\/+$/, "");
}

/**
 * Makes a post's address without its date.
 *
 * Args:
 *     metadata: The post's metadata ({ permalink, slug, source,
 *         frontMatter }).
 *
 * Returns:
 *     The new address, or the current one when the post sets its own slug
 *     or its file name leaves nothing to use.
 */
function datelessAddress(metadata) {
  if (metadata.frontMatter && metadata.frontMatter.slug) return metadata.permalink;
  const name = nameFromSource(metadata.source);
  if (!name) return metadata.permalink;
  const trailingSlash = metadata.permalink.endsWith("/") ? "/" : "";
  return `${blogAddress(metadata)}/${name}${trailingSlash}`;
}

/**
 * Gives every post in a blog an address without its date, and remembers
 * the old address for redirects. For processBlogPosts.
 *
 * Args:
 *     options: { blogPosts } from Docusaurus.
 *
 * Returns:
 *     A promise of the posts (changed in place).
 *
 * Raises:
 *     Error: If two posts would get the same address, naming both files.
 */
async function removeDatesFromAddresses({ blogPosts }) {
  const taken = new Map();
  for (const { metadata } of blogPosts) {
    const address = datelessAddress(metadata);
    const other = taken.get(address);
    if (other) {
      throw new Error(
        `Two blog posts would have the address ${address}: ${other} and ${metadata.source}. ` +
          "Rename one of the files, or give one a slug in its front matter."
      );
    }
    taken.set(address, metadata.source);
    if (address !== metadata.permalink) {
      const list = oldAddresses.get(address) || [];
      list.push(metadata.permalink);
      oldAddresses.set(address, list);
      metadata.permalink = address;
    }
  }
  return blogPosts;
}

/**
 * Lists the old addresses that should redirect to a page. For the client
 * redirects plugin's createRedirects.
 *
 * Args:
 *     existingPath: A page's address on the built site.
 *
 * Returns:
 *     Its posts' old dated addresses, or undefined when there are none.
 */
function createRedirects(existingPath) {
  const withoutSlash = existingPath.replace(/\/+$/, "");
  const found = oldAddresses.get(existingPath) || oldAddresses.get(withoutSlash) || oldAddresses.get(`${withoutSlash}/`);
  return found && found.length ? found.filter((old) => old.replace(/\/+$/, "") !== withoutSlash) : undefined;
}

module.exports = { blogAddress, createRedirects, datelessAddress, nameFromSource, oldAddresses, removeDatesFromAddresses };
