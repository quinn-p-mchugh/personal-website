import React, { useState } from "react";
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
 * Nothing to update here when a blog is added: the list comes from
 * customFields.blogIntros in docusaurus.config.js, and only blogs with posts
 * show (a blog without posts has no feed yet). See src/plugins/blogList.js.
 */

/** One blog's feed address, with a button that copies it. */
function FeedAddress({ address, title }) {
  const [status, setStatus] = useState("");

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
      <main className="container margin-vert--xl markdown">
        <h1>Subscribe</h1>
        <p>
          Get my new posts in a feed reader, with no email or social media
          needed. Copy a blog's feed address below and add it to your reader.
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
