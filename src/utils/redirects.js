/**
 * Old addresses of pages that moved, so links to them keep working.
 * Used by @docusaurus/plugin-client-redirects in docusaurus.config.js, and
 * by scripts/check-moved-posts.js, which accepts a moved post when its old
 * address is listed here.
 *
 * Each entry: { from: the old address, to: the new one }, both after the
 * site's address, starting with "/".
 * Docs: https://docusaurus.io/docs/api/plugins/@docusaurus/plugin-client-redirects#redirects
 */
module.exports = [
  { from: "/welcome", to: "/about" },
  // Posts imported from Micro.blog, moved out of 2026/ folders (December 2026).
  { from: "/resources/2026/01/02/2026/mysociety-is-a-uk", to: "/resources/2026/01/02/mysociety-is-a-uk" },
  { from: "/resources/2026/01/02/2026/three-data-related-subreddits", to: "/resources/2026/01/02/three-data-related-subreddits" },
  { from: "/resources/2026/01/05/2026/aplmd-is-a-digitized", to: "/resources/2026/01/05/aplmd-is-a-digitized" },
  { from: "/resources/2026/01/05/2026/bryant-research-is-a", to: "/resources/2026/01/05/bryant-research-is-a" },
  { from: "/resources/2026/01/05/2026/frameworks-institute-is-a", to: "/resources/2026/01/05/frameworks-institute-is-a" },
  { from: "/resources/2026/02/01/2026/beyond-carnism-is-a", to: "/resources/2026/02/01/beyond-carnism-is-a" },
  { from: "/resources/2026/02/01/2026/devtoys-is-an-opensource", to: "/resources/2026/02/01/devtoys-is-an-opensource" },
  { from: "/resources/2026/02/01/2026/dxos-is-an-opensource", to: "/resources/2026/02/01/dxos-is-an-opensource" },
  { from: "/resources/2026/02/01/2026/food-system-innovations-is", to: "/resources/2026/02/01/food-system-innovations-is" },
  { from: "/resources/2026/02/01/2026/gratefulorg-is-a-nonprofit", to: "/resources/2026/02/01/gratefulorg-is-a-nonprofit" },
  { from: "/resources/2026/02/01/2026/have-you-heard-of", to: "/resources/2026/02/01/have-you-heard-of" },
  { from: "/resources/2026/02/01/2026/tactical-urbanism-is-a", to: "/resources/2026/02/01/tactical-urbanism-is-a" },
  { from: "/resources/2026/02/01/2026/the-prosocial-design-network", to: "/resources/2026/02/01/the-prosocial-design-network" },
  { from: "/resources/2026/02/01/2026/the-psychology-of-technology", to: "/resources/2026/02/01/the-psychology-of-technology" },
  { from: "/resources/2026/11/03/2026/democracy-technologies-getting-started", to: "/resources/2026/11/03/democracy-technologies-getting-started" },
  { from: "/resources/2026/11/12/2026/farmkind-fundraiser", to: "/resources/2026/11/12/farmkind-fundraiser" },
  { from: "/resources/2026/11/13/2026/building-a-data-biography", to: "/resources/2026/11/13/building-a-data-biography" },
  { from: "/highlights/2026/11/12/2026/google-the-term-dating-a", to: "/highlights/2026/11/12/google-the-term-dating-a" },
  { from: "/highlights/2026/11/12/2026/when-i-was-younger-having", to: "/highlights/2026/11/12/when-i-was-younger-having" },
  { from: "/highlights/2026/11/13/2026/paul-goodman-famously-wrote-suppose", to: "/highlights/2026/11/13/paul-goodman-famously-wrote-suppose" },
  { from: "/highlights/2026/11/14/2026/we-have-a-crisis-of", to: "/highlights/2026/11/14/we-have-a-crisis-of" },
];
