import React, { useEffect, useRef, useState } from "react";
import Layout from "@theme/Layout";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import { usePluginData } from "@docusaurus/useGlobalData";

/**
 * The subscribe page (/subscribe): a card for each blog with ways to follow
 * it in a feed reader. Each blog's "Subscribe (RSS)" link
 * (src/components/RSSButton.js) leads to its card here, like
 * /subscribe#ideas.
 *
 * Why a page and not a link to the feed itself: Chrome stopped styling feed
 * files (XSLT) in Chrome 158, so a reader clicking a feed link there saw raw
 * code. https://developer.chrome.com/docs/web-platform/deprecating-xslt
 *
 * Each card offers, most useful first:
 *   - on phones (and browsers that can share): "Share to an app", which
 *     hands the feed address to any feed reader app, like Feeder on Android;
 *   - "Add to Feedly" and "Add to NewsBlur", one-click links. Only readers
 *     that document their add-a-feed link are listed, so the links are
 *     unlikely to break:
 *       - Feedly: the link its own button maker builds,
 *         https://feedly.com/factory.html
 *       - NewsBlur: "?url=" in its API docs, https://www.newsblur.com/api
 *     Inoreader has no documented link, so it's left out;
 *   - "Copy feed address", for any other reader, with the address shown
 *     underneath.
 * Where Share shows, it's the one filled button; otherwise the reader links
 * are. One main action per card makes it clear where to start.
 *
 * Nothing to update here when a blog is added: the list comes from
 * customFields.blogIntros in docusaurus.config.js (title and description),
 * and only blogs with posts show (a blog without posts has no feed yet).
 * The short names ("Blog", "Idea Feed") come from src/plugins/blogList.js.
 */

/** Readers with a documented add-a-feed link (see the notes at the top). */
const READERS = [
  {
    name: "Feedly",
    link: (address) => `https://feedly.com/i/subscription/${encodeURIComponent(`feed/${address}`)}`,
  },
  {
    name: "NewsBlur",
    link: (address) => `https://www.newsblur.com/?url=${encodeURIComponent(address)}`,
  },
];

/** How long the Copy button says "Copied" before going back, in ms. */
const COPIED_FOR = 2000;

/** Whether this browser can share (most phones). Checked after the page
 * loads, since the page is built ahead of time without a browser.
 * Docs: https://developer.mozilla.org/docs/Web/API/Navigator/share */
function useCanShare() {
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    setCanShare(typeof navigator.share === "function");
  }, []);
  return canShare;
}

/** A button that copies the address and says "Copied" for a moment. */
function CopyButton({ address, label }) {
  const [state, setState] = useState("idle");
  const timer = useRef();
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      setState("copied");
    } catch {
      // Clipboard blocked (old browser, or not on https): the address is
      // shown under the buttons to select and copy by hand.
      setState("failed");
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), COPIED_FOR);
  }

  return (
    <>
      <button type="button" className="subscribe-card__copy" onClick={copy}>
        {state === "copied" ? "Copied" : "Copy feed address"}
        <span className="sr-only"> for {label}</span>
      </button>
      {/* Screen readers announce changes here; it's empty otherwise. */}
      <span className="sr-only" role="status">
        {state === "copied" && "Feed address copied"}
        {state === "failed" && "Couldn't copy. Select the address below and copy it instead."}
      </span>
    </>
  );
}

/** One blog's card: its name, description and ways to follow it. */
function BlogCard({ id, label, description, url, address, canShare }) {
  async function share() {
    try {
      await navigator.share({ title: label, url: address });
    } catch {
      // The reader closed the share menu: nothing to do.
    }
  }

  // The one filled button: Share where it's offered, else the reader links.
  const readerClass = canShare ? "button button--outline button--primary" : "button button--primary";

  return (
    <section id={id} className="subscribe-card" aria-labelledby={`${id}-name`}>
      <h2 id={`${id}-name`} className="subscribe-card__name">
        <a href={url}>{label}</a>
      </h2>
      {description && <p className="subscribe-card__description">{description}</p>}
      <div className="subscribe-card__actions">
        {canShare && (
          <button type="button" className="button button--primary" onClick={share}>
            Share to an app<span className="sr-only"> ({label})</span>
          </button>
        )}
        {READERS.map((reader) => (
          <a key={reader.name} className={readerClass} href={reader.link(address)}>
            Add to {reader.name}
            <span className="sr-only"> ({label})</span>
          </a>
        ))}
        <CopyButton address={address} label={label} />
      </div>
      <p className="subscribe-card__address">
        Feed address: <code>{address}</code>
      </p>
    </section>
  );
}

export default function Subscribe() {
  const { siteConfig } = useDocusaurusContext();
  const { blogsWithPosts = [], labels = {} } = usePluginData("blog-list") || {};
  const blogIntros = siteConfig.customFields?.blogIntros || {};
  const siteUrl = `${siteConfig.url}${siteConfig.baseUrl}`.replace(/\/$/, "");
  const canShare = useCanShare();

  return (
    <Layout
      title="Subscribe"
      description="Follow my blogs in a feed reader, with no email or social media needed."
    >
      <main className="container margin-vert--xl subscribe-page">
        <h1>Subscribe</h1>
        <p className="subscribe-intro">
          Get my new posts in a feed reader, with no email or social media
          needed. New to feeds? <a href="https://aboutfeeds.com">About Feeds</a>{" "}
          explains how they work.
        </p>
        {blogsWithPosts.map((path) => {
          const blog = blogIntros[path];
          if (!blog) return null;
          return (
            <BlogCard
              key={path}
              id={path.slice(1)}
              label={labels[path] || blog.title}
              description={blog.description}
              url={path}
              address={`${siteUrl}${path}/atom.xml`}
              canShare={canShare}
            />
          );
        })}
      </main>
    </Layout>
  );
}
