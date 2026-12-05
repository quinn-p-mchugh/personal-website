/**
 * Tests for src/videos.js: which videos go to Mastodon and Bluesky.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDocument, DomUtils } from "htmlparser2";
import { MAX_VIDEOS, socialVideos, videoSrc } from "../src/videos.js";

const pageUrl = "https://example.com/blog/note";
const videos = (html) => DomUtils.findAll((el) => el.name === "video", parseDocument(html).children);

test("a video's address comes from its src, else its first <source>", () => {
  const [plain, withSource, empty] = videos('<video src="/a.mp4"></video><video><source src="/b.webm"><source src="/c.mp4"></video><video></video>');
  assert.equal(videoSrc(plain), "/a.mp4");
  assert.equal(videoSrc(withSource), "/b.webm");
  assert.equal(videoSrc(empty), "");
});

test("videos become full addresses, without repeats, data: or empty ones", () => {
  const found = socialVideos(
    videos('<video src="/assets/medias/a.mp4"></video><video src="https://cdn.example.org/b.mp4"></video><video src="/assets/medias/a.mp4"></video><video src="data:video/mp4;base64,AAAA"></video><video></video>'),
    pageUrl,
    { enabled: true },
  );
  assert.deepEqual(found, ["https://example.com/assets/medias/a.mp4", "https://cdn.example.org/b.mp4"]);
});

test("at most four videos, and none when turned off", () => {
  const many = videos(Array.from({ length: 6 }, (unused, index) => `<video src="/${index}.mp4"></video>`).join(""));
  assert.equal(socialVideos(many, pageUrl, { enabled: true }).length, MAX_VIDEOS);
  assert.deepEqual(socialVideos(many, pageUrl, { enabled: false }), []);
});
