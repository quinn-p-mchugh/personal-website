/**
 * Tests for src/plugins/blogList.js.
 * Run with: npm run test:unit   (Node's built-in test runner)
 */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const blogList = require("../../src/plugins/blogList.js");

test("the shared start of the titles is left out of labels", () => {
  assert.equal(blogList.sharedStart(["Quinn McHugh's Blog", "Quinn McHugh's Micro Blog"]), "Quinn McHugh's ");
  assert.equal(blogList.sharedStart(["Blog"]), "", "one blog: nothing shared");
  assert.equal(blogList.sharedStart(["Notes", "News"]), "", "only whole words");
});

test("each blog is described", () => {
  const describe = (folder) => blogList.describeBlog({ id: folder, path: folder, routeBasePath: `/${folder}/`, blogTitle: `My ${folder}` }, "/site", "My ");
  assert.deepEqual(describe("music"), { id: "music", folder: "music", route: "music", title: "My music", label: "music" });
  assert.equal(blogList.describeBlog({ id: "x", path: "/site/content/x" }, "/site").folder, "content/x", "absolute paths become relative");
  assert.equal(blogList.describeBlog({ id: "x", path: "x" }, "/site", "", { x: "Custom" }).label, "Custom", "labels option wins");
});

test("a blog's address style comes from its posts", () => {
  const posts = (...permalinks) => ({ blogPosts: permalinks.map((permalink) => ({ metadata: { permalink, frontMatter: {} } })) });
  assert.equal(blogList.addressStyle(posts("/b/hello", "/b/x"), "/b"), "dateless");
  assert.equal(blogList.addressStyle(posts("/b/hello", "/b/2025/01/02/x"), "/b"), "dated");
  assert.equal(blogList.addressStyle({ blogPosts: [] }, "/b"), null);
});

test("only blogs with posts are listed as having a feed", () => {
  const content = (...permalinks) => ({ blogPosts: permalinks.map((permalink) => ({ metadata: { permalink } })) });
  const contents = [content("/blog/hello"), content("/blog-micro/hi"), content()];
  assert.deepEqual(blogList.blogsWithPosts(["/blog", "/blog-micro", "/music"], contents), ["/blog", "/blog-micro"]);
  assert.deepEqual(blogList.blogsWithPosts(["/blog"], [content("/blog-micro/hi")]), [], "/blog doesn't match /blog-micro posts");
});

test("each blog gets a short label for the subscribe page", () => {
  const intros = { "/blog": { title: "Quinn McHugh's Blog" }, "/ideas": { title: "Quinn McHugh's Idea Feed" } };
  assert.deepEqual(blogList.shortLabels(intros), { "/blog": "Blog", "/ideas": "Idea Feed" });
  assert.deepEqual(blogList.shortLabels({ "/blog": { title: "My Blog" } }), { "/blog": "My Blog" }, "one blog: nothing left out");
});

test("postBuild writes the site's address and only the blogs", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "blog-list-out-"));
  const plugin = blogList({ siteDir: "/site", siteConfig: { url: "https://example.org", baseUrl: "/docs/" } }, { fileName: "list.json" });
  await plugin.postBuild({
    outDir,
    plugins: [
      { name: "docusaurus-plugin-content-blog", options: { id: "blog", path: "blog", routeBasePath: "blog", blogTitle: "Blog" }, content: { blogPosts: [{ metadata: { permalink: "/docs/blog/hi", frontMatter: {} } }] } },
      { name: "docusaurus-plugin-content-blog", options: { id: "new", path: "new", routeBasePath: "new", blogTitle: "New" }, content: { blogPosts: [] } },
      { name: "docusaurus-plugin-content-docs", options: { id: "docs", path: "docs" } },
    ],
  });
  const written = JSON.parse(fs.readFileSync(path.join(outDir, "list.json"), "utf8"));
  assert.equal(written.siteUrl, "https://example.org");
  assert.equal(written.baseUrl, "/docs/");
  assert.deepEqual(written.blogs.map((blog) => [blog.id, blog.addresses]), [["blog", "dateless"], ["new", "dateless"]], "a blog without posts follows the others");
  fs.rmSync(outDir, { recursive: true, force: true });
});
