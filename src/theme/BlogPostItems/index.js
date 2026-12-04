import React from "react";
import BlogPostItems from "@theme-original/BlogPostItems";
import { useLocation } from "@docusaurus/router";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";

import RSSButton from "@site/src/components/RSSButton";

/**
 * The list of posts on a blog's pages. On a blog's first page (for example
 * /ideas), this adds the blog's title and intro above the posts. Both come
 * from contentConfig.blogConfig in docusaurus.config.js, through
 * customFields.blogIntros.
 *
 * On phones, the blog's RSS link also sits beside the title, since
 * Docusaurus hides the sidebar there (its link is in BlogSidebar/Content).
 * On wider screens CSS hides this copy, so the sidebar's link is the only
 * one (see .blog-intro__rss in src/css/button.css).
 *
 * Later pages, tag pages and author pages also list posts; they don't get
 * the intro. Feed readers still find every blog's feed from any of its pages
 * through the <link rel="alternate"> tags Docusaurus adds to the page head.
 *
 * Swizzling (wrapping a Docusaurus component) docs:
 * https://docusaurus.io/docs/swizzling#wrapping
 */
function BlogIntro() {
  const { pathname } = useLocation();
  const { siteConfig } = useDocusaurusContext();
  const blog = siteConfig.customFields?.blogIntros?.[pathname.replace(/\/$/, "")];

  if (!blog) return null;
  return (
    <header className="margin-bottom--xl">
      <div className="blog-intro__title-row">
        <h1>{blog.title}</h1>
        <span className="blog-intro__rss">
          <RSSButton />
        </span>
      </div>
      {blog.description && <p>{blog.description}</p>}
    </header>
  );
}

export default function BlogPostItemsWrapper(props) {
  return (
    <>
      <BlogIntro />
      <BlogPostItems {...props} />
    </>
  );
}
