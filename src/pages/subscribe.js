import React, { useEffect, useState } from "react";
import Layout from "@theme/Layout";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import { usePluginData } from "@docusaurus/useGlobalData";

/**
 * The subscribe page (/subscribe): each blog's feed address, ready to copy
 * into a feed reader. Each blog's "Subscribe (RSS)" link
 * (src/components/RSSButton.js) leads to its section here, like
 * /subscribe#ideas.
 *
 * Why a page and not a link to the feed itself: Chrome stopped styling feed
 * files (XSLT) in Chrome 158, so a reader clicking a feed link there saw raw
 * code. https://developer.chrome.com/docs/web-platform/deprecating-xslt
 *
 * Each feed also gets one-click links for Feedly and NewsBlur, and on phones
 * a Share button that hands the address to any feed reader app (like Feeder
 * on Android). Only readers that document their add-a-feed link are listed,
 * so the links are unlikely to break:
 *   - Feedly: the link its own button maker builds,
 *     https://feedly.com/factory.html
 *   - NewsBlur: "?url=" in its API docs, https://www.newsblur.com/api
 * Inoreader has no documented link, so it's left out; its users can copy the
 * address.
 *
 * Nothing to update here when a blog is added: the list comes from
 * customFields.blogIntros in docusaurus.config.js, and only blogs with posts
 * show (a blog without posts has no feed yet). See src/plugins/blogList.js.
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

/**
 * One blog's feed address, with buttons to copy it, add it to a reader, or
 * share it to a reader app.
 */
function FeedAddress({ address, title }) {
  const [status, setStatus] = useState("");
  // The Share button only shows where the browser can share (most phones and some desktop browsers).
  // Checked after the page loads, since the page is built ahead of time
  // without a browser. Docs: https://developer.mozilla.org/docs/Web/API/Navigator/share
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    setCanShare(typeof navigator.share === "function");
  }, []);

  async function share() {
    try {
      await navigator.share({ title, url: address });
    } catch {
      // The reader closed the share menu, or sharing failed: nothing to do,
      // the other buttons are still there.
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      setStatus("Copied");
    } catch {
      // Clipboard blocked (old browser, or not on https): the address is
      // still in the box to select and copy by hand.
      setStatus("Couldn't copy. Select the address and copy it instead.");
    }
  }

  return (
    <div className="subscribe-feed">
      <input
        className="subscribe-feed__address"
        type="text"
        readOnly
        value={address}
        aria-label={`Feed address for ${title}`}
        onFocus={(event) => event.target.select()}
      />
      <button type="button" onClick={copy}>
        Copy<span className="sr-only"> feed address for {title}</span>
      </button>
      <div className="subscribe-feed__readers">
        {READERS.map((reader) => (
          <a key={reader.name} className="button button--outline button--primary" href={reader.link(address)}>
            Add to {reader.name}
            <span className="sr-only"> ({title})</span>
          </a>
        ))}
        {canShare && (
          <button type="button" className="button button--outline button--primary" onClick={share}>
            Share to an app<span className="sr-only"> ({title})</span>
          </button>
        )}
      </div>
      <span className="subscribe-feed__status" role="status">
        {status}
      </span>
    </div>
  );
}

export default function Subscribe() {
  const { siteConfig } = useDocusaurusContext();
  const { blogsWithPosts = [] } = usePluginData("blog-list") || {};
  const blogIntros = siteConfig.customFields?.blogIntros || {};
  const siteUrl = `${siteConfig.url}${siteConfig.baseUrl}`.replace(/\/$/, "");

  return (
    <Layout
      title="Subscribe"
      description="Follow my blogs in a feed reader, with no email or social media needed."
    >
      <main className="container margin-vert--xl">
        <h1>Subscribe</h1>
        <p className="subscribe-intro">
          Get my new posts in a feed reader, with no email or social media
          needed. Add a blog below with one click, or copy its feed address
          into any reader.
          New to feeds? <a href="https://aboutfeeds.com">About Feeds</a>{" "}
          explains what they are and how to start.
        </p>
        {blogsWithPosts.map((path) => {
          const blog = blogIntros[path];
          if (!blog) return null;
          return (
            <section key={path} id={path.slice(1)} className="subscribe-blog">
              <h2>
                <a href={path}>{blog.title}</a>
              </h2>
              <FeedAddress address={`${siteUrl}${path}/atom.xml`} title={blog.title} />
            </section>
          );
        })}
      </main>
    </Layout>
  );
}
