/**
 * Finds a post's videos for its Mastodon and Bluesky copies (the "videos"
 * setting, on by default).
 *
 * Bridgy reads a post's videos from "u-video" properties of the post's
 * h-entry, and hands them to granary, which uploads them to Mastodon with
 * the post (granary/mastodon.py, upload_media). Each video found here is
 * added to the hidden details as <data class="u-video" value="...">, the
 * microformats way to give a property a URL without showing anything or
 * making browsers load the file a second time.
 *
 * Bluesky: from granary's code (granary/bluesky.py), Bridgy doesn't upload
 * videos there; the Bluesky copy gets a "[Video]" note and a link to the
 * post instead. Not confirmed against a live post.
 *
 * Docs: https://microformats.org/wiki/h-entry (u-video)
 *       https://microformats.org/wiki/microformats2-parsing (data[value])
 *       https://github.com/snarfed/granary/blob/main/granary/microformats2.py
 *       https://github.com/snarfed/granary/blob/main/granary/mastodon.py
 * Tests: test/videos.test.js
 */

/** The most attachments Mastodon takes on one post, videos and images together. */
export const MAX_VIDEOS = 4;

/**
 * Gets a <video> element's address: its src, else its first <source>'s.
 *
 * Args:
 *     video: A parsed <video> element (htmlparser2).
 *
 * Returns:
 *     The address as written, or "" when it has none.
 */
export function videoSrc(video) {
  if (video.attribs.src) return video.attribs.src;
  const source = (video.children || []).find((child) => child.name === "source" && child.attribs && child.attribs.src);
  return source ? source.attribs.src : "";
}

/**
 * Lists the full addresses of a post's videos, to cross-post.
 *
 * Videos written into the page ("data:" addresses, which Docusaurus uses
 * for tiny files) can't be fetched by Bridgy, so they're left out, as are
 * addresses that aren't web addresses.
 *
 * Args:
 *     videos: The post's <video> elements, in page order.
 *     pageUrl: The post's full address, for relative addresses.
 *     settings: The "videos" settings ({ enabled }).
 *
 * Returns:
 *     Up to MAX_VIDEOS full addresses, without repeats.
 */
export function socialVideos(videos, pageUrl, settings) {
  if (!settings.enabled) return [];
  const urls = [];
  for (const video of videos) {
    let url;
    try {
      url = new URL(videoSrc(video), pageUrl);
    } catch {
      continue;
    }
    if (!videoSrc(video) || (url.protocol !== "http:" && url.protocol !== "https:")) continue;
    if (!urls.includes(url.href)) urls.push(url.href);
  }
  return urls.slice(0, MAX_VIDEOS);
}
