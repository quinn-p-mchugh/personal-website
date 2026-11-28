/**
 * The header of a blog post, in lists and on the post's own page.
 *
 * Posts with a title keep Docusaurus's header. A post without a title (a
 * microblog post, say) gets no empty heading: on list pages its date is
 * the link to the post, as on Micro.blog. Its heading, the label from
 * src/utils/untitledPosts.js, is kept for screen readers only, so the
 * post can still be found by heading.
 * Docs: https://docusaurus.io/docs/swizzling#wrapping
 */
import React from "react";
import Link from "@docusaurus/Link";
import { useBlogPost } from "@docusaurus/plugin-content-blog/client";
import BlogPostItemHeader from "@theme-original/BlogPostItem/Header";
import BlogPostItemHeaderInfo from "@theme/BlogPostItem/Header/Info";
import BlogPostItemHeaderAuthors from "@theme/BlogPostItem/Header/Authors";
import { isUntitled, labelOf } from "@site/src/utils/untitledPosts";
import styles from "./styles.module.css";

/**
 * Renders the post's header.
 *
 * Args:
 *     props: Passed on to Docusaurus's header for titled posts.
 *
 * Returns:
 *     The header element.
 */
export default function BlogPostItemHeaderWrapper(props) {
  const { metadata, isBlogPostPage } = useBlogPost();
  if (!isUntitled(metadata)) return <BlogPostItemHeader {...props} />;

  const Heading = isBlogPostPage ? "h1" : "h2";
  return (
    <header>
      <Heading className={styles.visuallyHidden}>{labelOf(metadata)}</Heading>
      {isBlogPostPage ? (
        <BlogPostItemHeaderInfo />
      ) : (
        <Link to={metadata.permalink} className={styles.dateLink}>
          <BlogPostItemHeaderInfo />
        </Link>
      )}
      <BlogPostItemHeaderAuthors />
    </header>
  );
}
