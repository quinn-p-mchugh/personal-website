/**
 * Tests for src/utils/postAddresses.js.
 * Run with: npm run test:unit   (Node's built-in test runner)
 */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const addresses = require("../../src/utils/postAddresses.js");

/** A post's metadata, as Docusaurus gives it to processBlogPosts. */
function post(source, permalink, frontMatter = {}) {
  return { metadata: { source, permalink, frontMatter } };
}

test("names come from file names, without dates or extensions", () => {
  assert.equal(addresses.nameFromSource("@site/blog/2025/2025-11-05-hello.md"), "hello");
  assert.equal(addresses.nameFromSource("@site/blog/2025-11-05-hello/index.mdx"), "hello");
  assert.equal(addresses.nameFromSource("@site/blog/2022-11-20 Old draft.md"), "Old draft");
  assert.equal(addresses.nameFromSource("@site/blog/no-date.md"), "no-date");
});

test("the blog's address is found from a post's", () => {
  assert.equal(addresses.blogAddress({ source: "@site/blog-micro/2025/2025-11-05-hello.md", permalink: "/blog-micro/2025/11/05/2025/hello" }), "/blog-micro");
  assert.equal(addresses.blogAddress({ source: "@site/b/2026-1-2-x.md", permalink: "/base/b/2026/01/02/x/" }), "/base/b", "unpadded dates, a base URL and a trailing slash");
  assert.equal(addresses.blogAddress({ source: "@site/b/undated.md", permalink: "/b/undated" }), "/b");
});

test("posts get addresses without dates or folders, and own slugs win", async () => {
  const posts = [
    post("@site/blog-micro/2025/2025-11-05-hello.md", "/blog-micro/2025/11/05/2025/hello"),
    post("@site/blog-micro/2023-06-01-x.md", "/blog-micro/custom", { slug: "custom" }),
    post("@site/blog-micro/2026-12-03-slash.md", "/blog-micro/2026/12/03/slash/"),
  ];
  await addresses.removeDatesFromAddresses({ blogPosts: posts });
  assert.deepEqual(posts.map((item) => item.metadata.permalink), ["/blog-micro/hello", "/blog-micro/custom", "/blog-micro/slash/"]);
  assert.deepEqual(addresses.createRedirects("/blog-micro/hello"), ["/blog-micro/2025/11/05/2025/hello"]);
  assert.deepEqual(addresses.createRedirects("/blog-micro/slash"), ["/blog-micro/2026/12/03/slash/"]);
  assert.equal(addresses.createRedirects("/blog-micro/custom"), undefined, "unchanged: no redirect");
});

test("two posts with the same address stop the build, naming both", async () => {
  const posts = [post("@site/b/2025/2025-01-01-same.md", "/b/2025/01/01/2025/same"), post("@site/b/2026-02-02-same.md", "/b/2026/02/02/same")];
  await assert.rejects(addresses.removeDatesFromAddresses({ blogPosts: posts }), /\/b\/same: @site\/b\/2025\/2025-01-01-same\.md and @site\/b\/2026-02-02-same\.md/);
});
