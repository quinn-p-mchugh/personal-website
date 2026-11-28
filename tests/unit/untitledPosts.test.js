/**
 * Tests for src/utils/untitledPosts.js.
 * Run with: npm run test:unit   (Node's built-in test runner)
 */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const u = require("../../src/utils/untitledPosts.js");

/** A blog post as Docusaurus gives it to processBlogPosts. */
function post(metadata) {
  return { metadata: { title: "", description: "", date: "2026-11-01T21:00:00.000Z", permalink: "/resources/2026/11/01/a", frontMatter: {}, ...metadata } };
}

test("dates are short, in UTC, with a two-digit day", () => {
  assert.equal(u.shortDate("2026-11-01T23:59:00Z"), "Nov 01, 2026");
  assert.equal(u.shortDate(new Date("2026-11-13T00:00:00Z")), "Nov 13, 2026");
});

test("excerpts keep a number of words", () => {
  assert.equal(u.excerpt("Building a data biography, a comprehensive background", 4), "Building a data biography…");
  assert.equal(u.excerpt("Hello world. Next", 2), "Hello world…");
  assert.equal(u.excerpt("“Short quote”", 4), "Short quote", "no … when nothing is cut; quote marks go");
  assert.equal(u.excerpt("  many\n spaces\there ", 4), "many spaces here");
  assert.equal(u.excerpt("", 4), "");
});

test("labels are the date and first words, or only the date", () => {
  assert.equal(u.untitledLabel("2026-11-13T10:00:00Z", "Building a data biography, a comprehensive", 4), "Nov 13, 2026: Building a data biography…");
  assert.equal(u.untitledLabel("2026-11-13T10:00:00Z", undefined, 4), "Nov 13, 2026");
});

test("the word count setting is 4 when not set, else a whole number of 1 or more", async () => {
  for (const bad of [0, -1, 2.5, "4"]) assert.throws(() => u.labelUntitledPosts({ words: bad }), /untitledLabelWords/);
  assert.equal(u.checkedWordCount(1), 1);
  assert.equal(u.checkedWordCount(undefined), 4);
  assert.equal(u.checkedWordCount(null), 4);
  const posts = [post({ description: "One two three four five" })];
  await u.labelUntitledPosts()({ blogPosts: posts });
  assert.equal(posts[0].metadata.frontMatter.sidebar_label, "Nov 01, 2026: One two three four…");
});

test("only untitled posts get labels, and a post's own labels are kept", async () => {
  const posts = [
    post({ description: "One two three four five" }),
    post({ title: "Titled" }),
    post({ title: "   ", frontMatter: { sidebar_label: "Mine" } }),
  ];
  await u.labelUntitledPosts({ words: 3 })({ blogPosts: posts });
  assert.deepEqual(posts[0].metadata.frontMatter, { sidebar_label: "Nov 01, 2026: One two three…", title_meta: "Nov 01, 2026: One two three…" });
  assert.deepEqual(posts[1].metadata.frontMatter, {});
  assert.equal(posts[2].metadata.frontMatter.sidebar_label, "Mine");
});

test("the theme's label is never empty", () => {
  assert.equal(u.labelOf(post({}).metadata), "Nov 01, 2026");
  assert.equal(u.labelOf(post({ frontMatter: { sidebar_label: "S" } }).metadata), "S");
});

test("feed items of untitled posts get their label, matched by exact path", async () => {
  const posts = [post({ frontMatter: { title_meta: "Label A" } }), post({ permalink: "/x/resources/2026/11/01/a", frontMatter: { title_meta: "Label B" } }), post({ title: "T", permalink: "/t" })];
  const items = await u.createFeedItems({
    blogPosts: posts,
    defaultCreateFeedItems: async () => [
      { title: "", link: "https://site.org/resources/2026/11/01/a/" },
      { title: "", link: "https://site.org/x/resources/2026/11/01/a" },
      { title: "T", link: "https://site.org/t" },
      { title: "", link: undefined },
    ],
  });
  assert.deepEqual(items.map((item) => item.title), ["Label A", "Label B", "T", ""]);
});
