import React from "react";
import { useLocation } from "@docusaurus/router";

// Link to the current blog's feed on the subscribe page, shown in the blog's sidebar (see
// src/theme/BlogSidebar/Content) and, on phones, beside the blog's title (see
// src/theme/BlogPostItems/index.js). A plain link styled as a button (not a
// <button> inside a link, which screen readers and keyboards handle badly).
export default function RSSButton() {
  const location = useLocation();
  const blogSlug = location.pathname.split("/")[1];
  // The blog's section of the subscribe page (src/pages/subscribe.js), not
  // the feed file itself: Chrome no longer styles feed files for people.
  const subscribeUrl = `/subscribe#${blogSlug}`;

  return (
    <a href={subscribeUrl} className="rss-button">
      Subscribe (RSS)
    </a>
  );
}
