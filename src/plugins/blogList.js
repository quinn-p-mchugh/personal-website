/**
 * Publishes the list of this site's blogs as /blogs.json, so tools outside
 * the site (like the phone posting button in phone-posting/) know every
 * blog without keeping their own list. A blog added in docusaurus.config.js
 * shows up there after the next deploy.
 *
 * The file looks like:
 *   { "blogs": [ { "id": "blog-music", "folder": "blog-music",
 *       "route": "music", "title": "Quinn McHugh's Music Recs",
 *       "label": "Music Recs" }, ... ] }
 *   - folder: the blog's folder in the repository;
 *   - route: its address on the site, after the site's address;
 *   - title: its title (blogTitle);
 *   - label: the title without "Quinn McHugh's ", for short menus.
 *
 * Docs: https://docusaurus.io/docs/api/plugin-methods/lifecycle-apis#postBuild
 */
const fs = require("fs");
const path = require("path");

/** The name Docusaurus gives each blog plugin. */
const BLOG_PLUGIN = "docusaurus-plugin-content-blog";

/** The start of each blog's title, left out of its label. */
const TITLE_PREFIX = /^Quinn McHugh['’]s\s+/i;

/**
 * Describes one blog for blogs.json.
 *
 * Args:
 *     options: The blog plugin's options, as Docusaurus resolved them.
 *     siteDir: The site's folder.
 *
 * Returns:
 *     { id, folder, route, title, label }.
 */
function describeBlog(options, siteDir) {
  const folder = path.relative(siteDir, path.resolve(siteDir, options.path)).split(path.sep).join("/");
  const title = options.blogTitle || options.id;
  return {
    id: options.id,
    folder,
    route: String(options.routeBasePath || "").replace(/^\/+|\/+$/g, ""),
    title,
    label: title.replace(TITLE_PREFIX, "") || title,
  };
}

/**
 * The plugin.
 *
 * Args:
 *     context: Docusaurus's context ({ siteDir, ... }).
 *
 * Returns:
 *     The plugin, which writes blogs.json after each build.
 */
module.exports = function blogListPlugin(context) {
  return {
    name: "blog-list",
    async postBuild({ plugins, outDir }) {
      const blogs = plugins
        .filter((plugin) => plugin.name === BLOG_PLUGIN && plugin.options)
        .map((plugin) => describeBlog(plugin.options, context.siteDir));
      fs.writeFileSync(path.join(outDir, "blogs.json"), `${JSON.stringify({ blogs }, null, 2)}\n`);
    },
  };
};

module.exports.describeBlog = describeBlog;
