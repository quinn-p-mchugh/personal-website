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
 *         "addresses": "dateless" }, ...
 *     ]
 *   }
 *   - folder: the blog's folder in the repository, from the site's folder;
 *   - route: its address on the site, after siteUrl and baseUrl;
 *   - title: its title (blogTitle);
 *   - label: a short name for menus: the title without the words every
 *     blog's title starts with (like "Quinn McHugh's "), unless set in
 *     this plugin's "labels" option;
 *   - addresses: "dateless" when its posts are at the blog's address plus
 *     the file name without its date (see src/utils/postAddresses.js),
 *     else "dated" (Docusaurus's own /YYYY/MM/DD/ addresses). A blog
 *     without posts yet counts as "dateless" when the others are.
 *
 * Options (all optional), in docusaurus.config.js:
 *   ["./src/plugins/blogList", { fileName: "blogs.json",
 *     labels: { "blog-micro": "Microblog" } }]
 *   - fileName: the file's name in the built site;
 *   - labels: menu names by blog id, for blogs whose label should differ.
 *
 * It also tells the site's own pages which blogs have posts, and so a feed
 * (a blog without posts has none). The subscribe page (src/pages/subscribe.js)
 * reads this with usePluginData("blog-list"), which gives:
 *   { blogsWithPosts: ["/blog", "/ideas", ...],
 *     labels: { "/blog": "Blog", "/ideas": "Idea Feed", ... } }
 *   - blogsWithPosts: the addresses in customFields.blogIntros
 *     (docusaurus.config.js) that have at least one post;
 *   - labels: each blog's short name, made the same way as in blogs.json
 *     (the title without the words every title starts with).
 *
 * Docs: https://docusaurus.io/docs/api/plugin-methods/lifecycle-apis#postBuild
 *       https://docusaurus.io/docs/api/plugin-methods/lifecycle-apis#allContentLoaded
 * Tests: tests/unit/blogList.test.js
 */
const fs = require("fs");
const path = require("path");

/** The name Docusaurus gives each blog plugin. */
const BLOG_PLUGIN = "docusaurus-plugin-content-blog";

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
 * Tells how a blog's posts are addressed, from the posts Docusaurus loaded.
 *
 * Args:
 *     content: The blog plugin's loaded content ({ blogPosts }).
 *     route: The blog's address, without slashes at either end.
 *
 * Returns:
 *     "dateless", "dated", or null when the blog has no posts.
 */
function addressStyle(content, route) {
  const posts = (content && content.blogPosts) || [];
  if (!posts.length) return null;
  const dated = posts.some(({ metadata }) => /\/\d{4}\/\d{2}\/\d{2}\//.test(metadata.permalink.slice(route.length)) && !metadata.frontMatter.slug);
  return dated ? "dated" : "dateless";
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
 *     { id, folder, route, title, label }.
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
  };
}

/**
 * Finds which blogs have posts.
 *
 * Args:
 *     blogAddresses: Each blog's address, like "/ideas" (the keys of
 *         customFields.blogIntros).
 *     blogContents: Each blog plugin's loaded content ({ blogPosts }).
 *
 * Returns:
 *     The addresses that at least one post's address starts with, in the
 *     order given. "/blog" doesn't match "/blog-micro/..." posts.
 */
function blogsWithPosts(blogAddresses, blogContents) {
  const permalinks = blogContents.flatMap((content) => ((content && content.blogPosts) || []).map((post) => post.metadata.permalink));
  return blogAddresses.filter((address) => permalinks.some((permalink) => permalink.startsWith(`${address}/`)));
}

/**
 * Gives each blog a short name for headings and menus.
 *
 * Args:
 *     blogIntros: Each blog's { title } by address (customFields.blogIntros).
 *
 * Returns:
 *     Each blog's title without the words every title starts with (like
 *     "Quinn McHugh's "), by address.
 */
function shortLabels(blogIntros) {
  const prefix = sharedStart(Object.values(blogIntros).map((blog) => blog.title || ""));
  return Object.fromEntries(
    Object.entries(blogIntros).map(([address, blog]) => {
      const title = blog.title || address;
      return [address, prefix && title.startsWith(prefix) ? title.slice(prefix.length) : title];
    }),
  );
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
    async allContentLoaded({ allContent, actions }) {
      const addresses = Object.keys(context.siteConfig?.customFields?.blogIntros || {});
      const contents = Object.values(allContent[BLOG_PLUGIN] || {});
      const intros = context.siteConfig?.customFields?.blogIntros || {};
      actions.setGlobalData({ blogsWithPosts: blogsWithPosts(addresses, contents), labels: shortLabels(intros) });
    },
    async postBuild({ plugins, outDir }) {
      const blogPlugins = plugins.filter((plugin) => plugin.name === BLOG_PLUGIN && plugin.options);
      const prefix = sharedStart(blogPlugins.map((plugin) => plugin.options.blogTitle || plugin.options.id));
      const blogs = blogPlugins.map((plugin) => {
        const blog = describeBlog(plugin.options, context.siteDir, prefix, options.labels);
        const base = `${(context.siteConfig?.baseUrl || "/").replace(/\/+$/, "")}/${blog.route}`.replace(/\/+$/, "");
        return { ...blog, addresses: addressStyle(plugin.content, base) };
      });
      // A blog without posts yet: like the others, when they all agree.
      const styles = new Set(blogs.map((blog) => blog.addresses).filter(Boolean));
      for (const blog of blogs) if (!blog.addresses) blog.addresses = styles.size === 1 ? [...styles][0] : "dated";
      const list = { siteUrl: context.siteConfig?.url || "", baseUrl: context.siteConfig?.baseUrl || "/", blogs };
      fs.writeFileSync(path.join(outDir, fileName), `${JSON.stringify(list, null, 2)}\n`);
    },
  };
};

module.exports.describeBlog = describeBlog;
module.exports.sharedStart = sharedStart;
module.exports.addressStyle = addressStyle;
module.exports.blogsWithPosts = blogsWithPosts;
module.exports.shortLabels = shortLabels;
