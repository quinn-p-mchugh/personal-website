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

test("each blog is described by folder, route, title and label", () => {
  const siteDir = "/site";
  assert.deepEqual(blogList.describeBlog({ id: "blog-music", path: "blog-music", routeBasePath: "/music/", blogTitle: "Quinn McHugh's Music Recs" }, siteDir), {
    id: "blog-music", folder: "blog-music", route: "music", title: "Quinn McHugh's Music Recs", label: "Music Recs",
  });
  assert.equal(blogList.describeBlog({ id: "x", path: "/site/content/x", routeBasePath: "" }, siteDir).folder, "content/x", "absolute paths become relative");
  assert.equal(blogList.describeBlog({ id: "x", path: "x" }, siteDir).label, "x", "no title: the id");
});

test("postBuild writes blogs.json with only the blogs", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "blog-list-"));
  const plugin = blogList({ siteDir: "/site" });
  await plugin.postBuild({
    outDir,
    plugins: [
      { name: "docusaurus-plugin-content-blog", options: { id: "blog", path: "blog", routeBasePath: "blog", blogTitle: "Quinn McHugh's Blog" } },
      { name: "docusaurus-plugin-content-docs", options: { id: "docs", path: "docs" } },
    ],
  });
  const written = JSON.parse(fs.readFileSync(path.join(outDir, "blogs.json"), "utf8"));
  assert.deepEqual(written.blogs.map((blog) => blog.id), ["blog"]);
  fs.rmSync(outDir, { recursive: true, force: true });
});
