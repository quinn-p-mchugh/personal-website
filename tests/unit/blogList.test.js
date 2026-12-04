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

/** Makes a site folder with the given files and folders. */
function site(entries) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blog-list-"));
  for (const entry of entries) {
    const full = path.join(dir, entry);
    if (entry.endsWith("/")) fs.mkdirSync(full, { recursive: true });
    else {
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, "");
    }
  }
  return dir;
}

test("the shared start of the titles is left out of labels", () => {
  assert.equal(blogList.sharedStart(["Quinn McHugh's Blog", "Quinn McHugh's Micro Blog"]), "Quinn McHugh's ");
  assert.equal(blogList.sharedStart(["Blog"]), "", "one blog: nothing shared");
  assert.equal(blogList.sharedStart(["Notes", "News"]), "", "only whole words");
});

test("each blog is described, with year folders read from its folder", () => {
  const dir = site(["years/2026/", "flat/2024-03-22-a.md", "empty/_template.md"]);
  const describe = (folder) => blogList.describeBlog({ id: folder, path: folder, routeBasePath: `/${folder}/`, blogTitle: `My ${folder}` }, dir, "My ");
  assert.deepEqual(describe("years"), { id: "years", folder: "years", route: "years", title: "My years", label: "years", yearFolders: true });
  assert.equal(describe("flat").yearFolders, false);
  assert.equal(describe("empty").yearFolders, null, "a new blog: can't tell");
  assert.equal(describe("missing").yearFolders, null);
  assert.equal(blogList.describeBlog({ id: "x", path: "x" }, dir, "", { x: "Custom" }).label, "Custom", "labels option wins");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("postBuild writes the site's address and only the blogs", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "blog-list-out-"));
  const plugin = blogList({ siteDir: "/site", siteConfig: { url: "https://example.org", baseUrl: "/docs/" } }, { fileName: "list.json" });
  await plugin.postBuild({
    outDir,
    plugins: [
      { name: "docusaurus-plugin-content-blog", options: { id: "blog", path: "blog", routeBasePath: "blog", blogTitle: "Blog" } },
      { name: "docusaurus-plugin-content-docs", options: { id: "docs", path: "docs" } },
    ],
  });
  const written = JSON.parse(fs.readFileSync(path.join(outDir, "list.json"), "utf8"));
  assert.equal(written.siteUrl, "https://example.org");
  assert.equal(written.baseUrl, "/docs/");
  assert.deepEqual(written.blogs.map((blog) => blog.id), ["blog"]);
  fs.rmSync(outDir, { recursive: true, force: true });
});
