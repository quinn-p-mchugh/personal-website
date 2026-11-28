/**
 * Labels for blog posts without a title, like microblog posts.
 *
 * Docusaurus shows a post's title in the sidebar, the browser tab and the
 * RSS feeds, so an untitled post (title: "") shows nothing there. This
 * gives each untitled post a label made of its date and first words, like
 * "Nov 13, 2026: Building a data biography…", without giving it a title:
 * an untitled post still cross-posts in full, and still has no heading.
 *
 * Used by every blog in docusaurus.config.js:
 * - processBlogPosts sets the sidebar label (front matter sidebar_label)
 *   and the browser tab title (title_meta);
 *   Docs: https://docusaurus.io/docs/api/plugins/@docusaurus/plugin-content-blog#processBlogPosts
 *         https://docusaurus.io/docs/api/plugins/@docusaurus/plugin-content-blog#markdown-front-matter
 * - feedOptions.createFeedItems gives feed items the same label.
 *   Docs: https://docusaurus.io/docs/api/plugins/@docusaurus/plugin-content-blog#feed
 * The list pages and post pages are handled by src/theme/BlogPostItem/Header.
 */

/** Quote marks and spaces a post's text may start or end with. */
const EDGE_QUOTES = /^["'“”‘’\s]+|["'“”‘’\s]+$/g;

/**
 * Formats a post's date like Docusaurus's own blog dates (in UTC), but
 * short and with a two-digit day: "Nov 13, 2026", "Nov 01, 2026".
 *
 * Args:
 *     date: The post's date (a Date or an ISO 8601 string).
 *
 * Returns:
 *     The date as text.
 */
function shortDate(date) {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "2-digit", year: "numeric", timeZone: "UTC" }).format(new Date(date));
}

/**
 * Takes the first words of a text.
 *
 * Args:
 *     text: Any text.
 *     words: How many words to keep.
 *
 * Returns:
 *     The first words, without surrounding quote marks, ending with "…"
 *     (after any trailing comma or colon is dropped) when the text has
 *     more.
 */
function excerpt(text, words) {
  const all = text.replace(EDGE_QUOTES, "").split(/\s+/).filter(Boolean);
  const kept = all.slice(0, words).join(" ");
  // "data biography,…" reads badly; drop the comma or colon before "…".
  return all.length > words ? `${kept.replace(/[,;:—–-]+$/, "")}…` : kept;
}

/**
 * Makes the label for an untitled post.
 *
 * Args:
 *     date: The post's date.
 *     description: The post's description; Docusaurus uses the start of
 *         the post when the front matter has none.
 *     words: How many of its words to show.
 *
 * Returns:
 *     "Nov 13, 2026: Building a data biography…", or only the date when
 *     there is no description.
 */
function untitledLabel(date, description, words) {
  const start = excerpt(description || "", words);
  return start ? `${shortDate(date)}: ${start}` : shortDate(date);
}

/**
 * Tells whether a blog post has no title.
 *
 * Args:
 *     metadata: The post's metadata, from Docusaurus.
 *
 * Returns:
 *     true when the title is empty or only spaces.
 */
function isUntitled(metadata) {
  return !metadata.title || metadata.title.trim() === "";
}

/**
 * Makes the processBlogPosts function that gives each untitled post a
 * sidebar label and a browser tab title. Labels set in a post's own front
 * matter are kept.
 *
 * Args:
 *     options: { words }: how many of the post's first words the label
 *         shows (untitledLabelWords in docusaurus.config.js).
 *
 * Returns:
 *     The function, which takes { blogPosts } from Docusaurus and returns
 *     a promise of the posts (changed in place).
 */
function labelUntitledPosts({ words }) {
  return async ({ blogPosts }) => {
    for (const { metadata } of blogPosts) {
      if (!isUntitled(metadata)) continue;
      const label = untitledLabel(metadata.date, metadata.description, words);
      metadata.frontMatter.sidebar_label ??= label;
      metadata.frontMatter.title_meta ??= label;
    }
    return blogPosts;
  };
}

/**
 * Makes feed items, giving untitled posts their label as the item's title.
 *
 * Args:
 *     options: { blogPosts, defaultCreateFeedItems, ... } from Docusaurus.
 *
 * Returns:
 *     A promise of the feed items.
 */
async function createFeedItems(options) {
  const items = await options.defaultCreateFeedItems(options);
  const labels = new Map(
    options.blogPosts.filter(({ metadata }) => isUntitled(metadata)).map(({ metadata }) => [metadata.permalink, metadata.frontMatter.title_meta])
  );
  for (const item of items) {
    if (item.title) continue;
    const link = item.link.replace(/\/$/, "");
    const permalink = [...labels.keys()].find((candidate) => link.endsWith(candidate.replace(/\/$/, "")));
    if (permalink) item.title = labels.get(permalink);
  }
  return items;
}

module.exports = { createFeedItems, excerpt, labelUntitledPosts, shortDate, untitledLabel };
