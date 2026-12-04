/**
 * Publishes the list of this site's blogs as /blogs.json, so tools outside
 * the site (like the phone posting button in phone-posting/) know every
 * blog without keeping their own list. A blog added in docusaurus.config.js
 * shows up there after the next deploy.
 *
 * The file looks like:
 *   {
 *     "siteUrl": "https://quinnmchugh.net",
 *     "baseUrl": "/",
 *     "blogs": [
 *       { "id": "blog-music", "folder": "blog-music", "route": "music",
 *         "title": "Quinn McHugh's Music Recs", "label": "Music Recs",
 *         "yearFolders": true }, ...
 *     ]
 *   }
 *   - folder: the blog's folder in the repository, from the site's folder;
 *   - route: its address on the site, after siteUrl and baseUrl;
 *   - title: its title (blogTitle);
 *   - label: a short name for menus: the title without the words every
 *     blog's title starts with (like "Quinn McHugh's "), unless set in
 *     this plugin's "labels" option;
 *   - yearFolders: whether its posts are in folders named for the year
 *     (like 2026/), from the folder's contents at build time: true when it
 *     has such a folder, false when it keeps dated posts directly in it,
 *     null when it can't tell (a new, empty blog).
 *
 * Options (all optional), in docusaurus.config.js:
 *   ["./src/plugins/blogList", { fileName: "blogs.json",
 *     labels: { "blog-micro": "Microblog" } }]
 *   - fileName: the file's name in the built site;
 *   - labels: menu names by blog id, for blogs whose label should differ.
 *
 * Docs: https://docusaurus.io/docs/api/plugin-methods/lifecycle-apis#postBuild
 * Tests: tests/unit/blogList.test.js
 */
const fs = require("fs");
const path = require("path");

/** The name Docusaurus gives each blog plugin. */
const BLOG_PLUGIN = "docusaurus-plugin-content-blog";

/** A folder named for a year, like 2026. */
const YEAR_FOLDER = /^\d{4}$/;

/** A dated post file or folder, like 2026-12-03-title.md. */
const DATED_POST = /^\d{4}-\d{2}-\d{2}-/;

/**
 * Finds the words every title starts with, like "Quinn McHugh's ".
 *
 * Args:
 *     titles: The blogs' titles.
 *
 * Returns:
 *     The shared start, ending at a space, or "" when there is none or
 *     there's only one title.
 */
function sharedStart(titles) {
  if (titles.length < 2) return "";
  let start = titles[0];
  for (const title of titles.slice(1)) {
    while (start && !title.startsWith(start)) start = start.slice(0, -1);
  }
  const lastSpace = start.lastIndexOf(" ");
  return lastSpace === -1 ? "" : start.slice(0, lastSpace + 1);
}

/**
 * Tells whether a blog's posts are in folders named for the year.
 *
 * Args:
 *     folder: The blog's folder, as a full path.
 *
 * Returns:
 *     true when it has a folder named for a year; false when it has dated
 *     posts directly in it; null when neither (or it can't be read).
 */
function hasYearFolders(folder) {
  let entries;
  try {
    entries = fs.readdirSync(folder, { withFileTypes: true });
  } catch {
    return null;
  }
  if (entries.some((entry) => entry.isDirectory() && YEAR_FOLDER.test(entry.name))) return true;
  if (entries.some((entry) => DATED_POST.test(entry.name))) return false;
  return null;
}

/**
 * Describes one blog for blogs.json.
 *
 * Args:
 *     options: The blog plugin's options, as Docusaurus resolved them.
 *     siteDir: The site's folder.
 *     prefix: Words to leave out of the label (from sharedStart).
 *     labels: Labels by blog id, from this plugin's options.
 *
 * Returns:
 *     { id, folder, route, title, label, yearFolders }.
 */
function describeBlog(options, siteDir, prefix = "", labels = {}) {
  const fullFolder = path.resolve(siteDir, options.path);
  const title = options.blogTitle || options.id;
  const shortTitle = prefix && title.startsWith(prefix) ? title.slice(prefix.length) : title;
  return {
    id: options.id,
    folder: path.relative(siteDir, fullFolder).split(path.sep).join("/"),
    route: String(options.routeBasePath || "").replace(/^\/+|\/+$/g, ""),
    title,
    label: labels[options.id] || shortTitle || title,
    yearFolders: hasYearFolders(fullFolder),
  };
}

/**
 * The plugin.
 *
 * Args:
 *     context: Docusaurus's context ({ siteDir, siteConfig, ... }).
 *     options: { fileName, labels }, both optional.
 *
 * Returns:
 *     The plugin, which writes the list after each build.
 */
module.exports = function blogListPlugin(context, options = {}) {
  const fileName = options.fileName || "blogs.json";
  return {
    name: "blog-list",
    async postBuild({ plugins, outDir }) {
      const blogOptions = plugins.filter((plugin) => plugin.name === BLOG_PLUGIN && plugin.options).map((plugin) => plugin.options);
      const prefix = sharedStart(blogOptions.map((blog) => blog.blogTitle || blog.id));
      const list = {
        siteUrl: context.siteConfig?.url || "",
        baseUrl: context.siteConfig?.baseUrl || "/",
        blogs: blogOptions.map((blog) => describeBlog(blog, context.siteDir, prefix, options.labels)),
      };
      fs.writeFileSync(path.join(outDir, fileName), `${JSON.stringify(list, null, 2)}\n`);
    },
  };
};

module.exports.describeBlog = describeBlog;
module.exports.sharedStart = sharedStart;
