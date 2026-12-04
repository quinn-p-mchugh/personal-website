import React from "react";
import { useLocation } from "@docusaurus/router";

// Link to the current blog's feed on the subscribe page, shown in the blog's sidebar (see
// src/theme/BlogSidebar/Content) and, on phones, beside the blog's title (see
// src/theme/BlogPostItems/index.js). A plain link styled as a button (not a
// <button> inside a link, which screen readers and keyboards handle badly).
// The standard web feed icon (an orange square with a dot and two arcs),
// which many readers recognise. Decorative, since the text says the same.
// https://en.wikipedia.org/wiki/Web_feed#Feed_icon
function FeedIcon() {
  return (
    <svg className="rss-button__icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
      <rect width="16" height="16" rx="3" fill="#f78422" />
      <circle cx="4.5" cy="11.5" r="1.5" fill="#fff" />
      <path d="M3 7.5a5.5 5.5 0 0 1 5.5 5.5" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      <path d="M3 3.5a9.5 9.5 0 0 1 9.5 9.5" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export default function RSSButton() {
  const location = useLocation();
  const blogSlug = location.pathname.split("/")[1];
  // The blog's section of the subscribe page (src/pages/subscribe.js), not
  // the feed file itself: Chrome no longer styles feed files for people.
  const subscribeUrl = `/subscribe#${blogSlug}`;

  return (
    <a href={subscribeUrl} className="rss-button">
      <FeedIcon />
      Subscribe (RSS)
    </a>
  );
}
