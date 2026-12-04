import React from "react";
import BlogSidebarContent from "@theme-original/BlogSidebar/Content";

import RSSButton from "@site/src/components/RSSButton";

/**
 * The list of recent posts in a blog's sidebar, with the blog's RSS link
 * above it. Docusaurus renders this inside the sidebar's sticky <nav>, so
 * the link stays in view while the reader scrolls a post. On phones the
 * same list shows in the navbar menu, so the link shows there too.
 *
 * Docusaurus doesn't list BlogSidebar/Content as safe to swizzle, so check
 * this still renders after a Docusaurus upgrade. It only passes props
 * through. Swizzling (wrapping) docs:
 * https://docusaurus.io/docs/swizzling#wrapping
 */
export default function BlogSidebarContentWrapper(props) {
  // A blog with no posts has no feed, so its RSS link would lead nowhere.
  const hasPosts = props.items?.length > 0;
  return (
    <>
      {hasPosts && (
        <div className="margin-bottom--md">
          <RSSButton />
        </div>
      )}
      <BlogSidebarContent {...props} />
    </>
  );
}
