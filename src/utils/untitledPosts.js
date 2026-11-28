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

/** How many words a label shows when untitledLabelWords isn't set. */
const DEFAULT_LABEL_WORDS = 4;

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
 *     (after any trailing punctuation is dropped) when the text has more.
 */
function excerpt(text, words) {
  const all = text.replace(EDGE_QUOTES, "").split(/\s+/).filter(Boolean);
  const kept = all.slice(0, words).join(" ");
  // "data biography,…" reads badly; drop punctuation before "…".
  return all.length > words ? `${kept.replace(/[.,;:!?—–-]+$/, "")}…` : kept;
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
 * Checks the untitledLabelWords setting.
 *
 * Args:
 *     words: The setting's value, or undefined when it isn't set.
 *
 * Returns:
 *     The value, or DEFAULT_LABEL_WORDS (4) when it isn't set.
 *
 * Raises:
 *     Error: For a value that isn't a whole number of 1 or more, naming
 *         the setting.
 */
function checkedWordCount(words) {
  if (words === undefined || words === null) return DEFAULT_LABEL_WORDS;
  if (Number.isInteger(words) && words >= 1) return words;
  throw new Error(`untitledLabelWords in docusaurus.config.js must be a whole number of 1 or more, not ${JSON.stringify(words)}.`);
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
 *         shows (untitledLabelWords in docusaurus.config.js; 4 when not
 *         set). Optional.
 *
 * Returns:
 *     The function, which takes { blogPosts } from Docusaurus and returns
 *     a promise of the posts (changed in place).
 *
 * Raises:
 *     Error: If words is set but isn't a whole number of 1 or more.
 */
function labelUntitledPosts({ words } = {}) {
  const count = checkedWordCount(words);
  return async ({ blogPosts }) => {
    for (const { metadata } of blogPosts) {
      if (!isUntitled(metadata)) continue;
      const label = untitledLabel(metadata.date, metadata.description, count);
      metadata.frontMatter.sidebar_label ??= label;
      metadata.frontMatter.title_meta ??= label;
    }
    return blogPosts;
  };
}

/**
 * Gives the label to show for an untitled post, for the theme.
 *
 * Args:
 *     metadata: The post's metadata, from useBlogPost().
 *
 * Returns:
 *     Its browser tab title (set by labelUntitledPosts, or by the post),
 *     else its sidebar label, else its date, so it is never empty.
 */
function labelOf(metadata) {
  return metadata.frontMatter.title_meta || metadata.frontMatter.sidebar_label || shortDate(metadata.date);
}

/**
 * Finds the path of a feed item's link, like "/resources/2026/a".
 *
 * Args:
 *     link: The item's address, or undefined.
 *
 * Returns:
 *     The path without a trailing slash, or "" when there is no address.
 */
function linkPath(link) {
  if (!link) return "";
  try {
    return new URL(link, "https://example.invalid").pathname.replace(/\/$/, "");
  } catch {
    return "";
  }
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
    options.blogPosts
      .filter(({ metadata }) => isUntitled(metadata))
      .map(({ metadata }) => [linkPath(metadata.permalink), labelOf(metadata)])
  );
  for (const item of items) {
    if (item.title && item.title.trim() !== "") continue;
    const label = labels.get(linkPath(item.link));
    if (label) item.title = label;
  }
  return items;
}

module.exports = { DEFAULT_LABEL_WORDS, checkedWordCount, createFeedItems, excerpt, isUntitled, labelOf, labelUntitledPosts, linkPath, shortDate, untitledLabel };
