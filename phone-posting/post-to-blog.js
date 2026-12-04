/*
 * Post to my blogs from my Android phone.
 *
 * This is the script of a "Scripting Shortcut" in the HTTP Shortcuts app
 * (https://http-shortcuts.rmy.ch). It asks which blog (from the list the
 * site publishes at /blogs.json, so new blogs appear by themselves), the
 * post's text, an optional title and optional tags, then saves the post
 * as a Markdown file in this GitHub repository through GitHub's API. The front matter comes
 * from the blog's own _template.md in the repository, read each time, so
 * changing a template there changes posts made from the phone too.
 * Saving to the main branch starts everything else: Vercel builds the
 * site, and the cross-posting workflow sends the post to Mastodon and
 * Bluesky. Nothing is saved until you tap "Post" on the last question.
 *
 * Setup: see README.md in this folder.
 * HTTP Shortcuts scripting docs: https://http-shortcuts.rmy.ch/scripting
 * GitHub API docs (create a file):
 *   https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents
 *
 * Variables this script reads (set them in HTTP Shortcuts > Variables):
 *   githubToken  Your fine-grained GitHub token (see README.md). Required.
 *   sharedText   Text shared to this shortcut from another app. Optional:
 *                when it has text, the script starts from it. The script
 *                empties it after reading, so old shared text is never
 *                posted by mistake.
 *
 * Written for the app's JavaScript engine: plain modern JavaScript, no
 * browser or Node.js features.
 */

// Everything is inside this function so its names can't clash with the
// app's own (it already has functions like confirm() and prompt()).
(function postToBlog() {

// ---- Settings -------------------------------------------------------------

/**
 * The blog this shortcut always posts to, or "" to ask each time. Use the
 * blog's name as the menu shows it (like "Micro Blog") or its folder (like
 * "blog-micro"). For one home screen button per blog, make a copy of the
 * shortcut for each and set this in each copy.
 */
const PRESET_BLOG = "";

/**
 * true to try it out: the script shows the file it would save, and saves
 * nothing. Set it back to false to post for real.
 */
const DRY_RUN = false;

/** The GitHub repository the site is built from. */
const REPOSITORY = "quinn-p-mchugh/personal-website";

/** The branch the site is published from. */
const BRANCH = "main";

/** The site's address, for the link shown after posting. */
const SITE_URL = "https://quinnmchugh.net";

/**
 * The list of blogs the site publishes (see src/plugins/blogList.js), so a
 * blog added to the site shows up here by itself after the next deploy.
 * Each blog's folder needs a _template.md.
 */
const BLOG_LIST_URL = `${SITE_URL}/blogs.json`;

/** The template file in each blog's folder. */
const TEMPLATE_FILE = "_template.md";

/** How many words of the title (or text) make the file name. */
const SLUG_WORDS = 6;

/** How many names to try (name, name-2, name-3...) when one is taken. */
const MAX_NAME_ATTEMPTS = 5;

// ---- Small helpers ----------------------------------------------------------

/**
 * Reads a variable, or "" when it doesn't exist.
 *
 * Args:
 *     name: The variable's name in HTTP Shortcuts.
 *
 * Returns:
 *     Its value, trimmed.
 */
function variableOrEmpty(name) {
  try {
    return String(getVariable(name) || "").trim();
  } catch (error) {
    return "";
  }
}

/**
 * Stops the shortcut after showing a message.
 *
 * Args:
 *     message: What went wrong, in plain words.
 */
function stop(message) {
  showDialog(message, "Not posted");
  abort();
}

/**
 * Pads a number to two digits, like 3 to "03".
 *
 * Args:
 *     number: A whole number.
 *
 * Returns:
 *     The number as at least two digits.
 */
function twoDigits(number) {
  return String(number).padStart(2, "0");
}

/**
 * Gives the date parts of a time, in the phone's time zone.
 *
 * Args:
 *     now: A Date.
 *
 * Returns:
 *     { year, month, day, stamp, stampWithOffset }: stamp is the local
 *     time with no offset, like "2026-12-03T19:33:00", which is how this
 *     site stores post dates (Docusaurus shows them as written);
 *     stampWithOffset adds the offset, like "-05:00", for the "created"
 *     and "modified" fields some templates have.
 */
function localDate(now) {
  const year = String(now.getFullYear());
  const month = twoDigits(now.getMonth() + 1);
  const day = twoDigits(now.getDate());
  const time = `${twoDigits(now.getHours())}:${twoDigits(now.getMinutes())}:${twoDigits(now.getSeconds())}`;
  const stamp = `${year}-${month}-${day}T${time}`;
  const minutes = -now.getTimezoneOffset();
  const offset = `${minutes < 0 ? "-" : "+"}${twoDigits(Math.floor(Math.abs(minutes) / 60))}:${twoDigits(Math.abs(minutes) % 60)}`;
  return { year, month, day, stamp, stampWithOffset: stamp + offset };
}

/**
 * Makes a file name from the first words of a text, like
 * "building-a-data-biography".
 *
 * Args:
 *     text: The title, or the post's text.
 *
 * Returns:
 *     Lowercase letters and numbers joined by hyphens, or "post" when the
 *     text has none (only emoji, say).
 */
function slugFrom(text) {
  const plain = typeof text.normalize === "function" ? text.normalize("NFKD") : text;
  const words = plain
    .replace(/[̀-ͯ]/g, "") // accents: "é" becomes "e"
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ") // web addresses make poor names
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .slice(0, SLUG_WORDS);
  return words.length ? words.join("-") : "post";
}

/**
 * Turns comma-separated tags into a list, like "Climate, Food" to
 * ["Climate", "Food"].
 *
 * Args:
 *     text: The tags as typed.
 *
 * Returns:
 *     The tags, trimmed, without blanks or repeats (in any letter case).
 */
function tagList(text) {
  const tags = [];
  for (const tag of text.split(",")) {
    const clean = tag.trim().replace(/^#/, "");
    const repeat = tags.some((kept) => kept.toLowerCase() === clean.toLowerCase());
    if (clean && !repeat) tags.push(clean);
  }
  return tags;
}

/**
 * Writes a value as a YAML string, quoted so any character is safe.
 *
 * Args:
 *     value: Any text.
 *
 * Returns:
 *     The text in double quotes, with quotes and backslashes escaped.
 */
function yamlString(value) {
  return JSON.stringify(value);
}

/**
 * Makes a post's text safe for MDX, which Docusaurus uses to read posts:
 * there, "{", "}" and "<" start code, and a line starting with "import" or
 * "export" is code too, so a stray one would break the whole site's build.
 * They are escaped so they show as typed.
 * Docs: https://docusaurus.io/docs/markdown-features/react#markdown-and-jsx-interoperability
 *
 * Args:
 *     text: The post's text.
 *
 * Returns:
 *     The text, with those characters escaped.
 */
function mdxSafe(text) {
  return text
    .replace(/[{}<]/g, (character) => `\\${character}`)
    .replace(/^(\s*)(import|export)\b/gm, (whole, space, word) => `${space}&#${word.charCodeAt(0)};${word.slice(1)}`);
}

/**
 * Splits a template into its front matter lines and the rest.
 *
 * Args:
 *     template: The template file's text.
 *
 * Returns:
 *     The front matter's lines (without the "---" lines).
 *
 * Raises:
 *     Error: If the template doesn't start with front matter.
 */
function frontMatterLines(template) {
  const clean = template.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const match = /^---[ \t]*\n([\s\S]*?)\n?---[ \t]*(?:\n|$)/.exec(clean);
  if (!match) throw new Error("it doesn't start with front matter (a block between --- lines)");
  return match[1] === "" ? [] : match[1].split("\n");
}

/**
 * Sets one field in front matter lines: replaces its line (and any list
 * items under it, like "  - a"), or adds it at the end when it isn't there.
 * Commented-out lines, like "#slug:", are left alone.
 *
 * Args:
 *     lines: The front matter's lines (changed in place).
 *     key: The field's name, like "title".
 *     value: Its value, already written as YAML.
 *     onlyIfPresent: When true, a missing field isn't added.
 */
function setField(lines, key, value, onlyIfPresent) {
  const index = lines.findIndex((line) => line.startsWith(`${key}:`));
  if (index === -1) {
    if (!onlyIfPresent) lines.push(`${key}: ${value}`);
    return;
  }
  let end = index + 1;
  // Lines under it: indented ones, or list items ("- a") at the start.
  while (end < lines.length && /^(\s+\S|-\s)/.test(lines[end])) end += 1;
  lines.splice(index, end - index, `${key}: ${value}`);
}

/**
 * Makes the post's file from its blog's template: the template's front
 * matter with this post's fields filled in, then the post's text. Fields
 * the template has but this script doesn't fill (like authors) are kept
 * as they are, and the template's own body, if any, is replaced. The text
 * is made safe for MDX (see mdxSafe).
 *
 * Args:
 *     template: The blog's _template.md.
 *     post: { title, tags, text, stamp, stampWithOffset }.
 *
 * Returns:
 *     The file's text.
 *
 * Raises:
 *     Error: If the template doesn't start with front matter.
 */
function postFile(template, post) {
  const lines = frontMatterLines(template);
  setField(lines, "title", yamlString(post.title));
  setField(lines, "tags", JSON.stringify(post.tags));
  setField(lines, "draft", "false");
  setField(lines, "date", post.stamp);
  setField(lines, "created", post.stampWithOffset, true);
  setField(lines, "modified", post.stampWithOffset, true);
  const body = mdxSafe(post.text.replace(/\r\n?/g, "\n").trim());
  return ["---", ...lines, "---", "", body, ""].join("\n");
}

/**
 * Encodes text as Base64, from its UTF-8 bytes, as GitHub's API needs.
 * Done here rather than with base64encode(), whose docs don't say how it
 * handles letters outside English, like emoji.
 *
 * Args:
 *     text: Any text.
 *
 * Returns:
 *     The Base64 text.
 */
function base64FromText(text) {
  const bytes = [];
  for (const character of text) {
    let code = character.codePointAt(0);
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    else if (code < 0x10000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
  }
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let result = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const [a, b, c] = [bytes[index], bytes[index + 1], bytes[index + 2]];
    const chunk = (a << 16) | ((b || 0) << 8) | (c || 0);
    result += alphabet[(chunk >> 18) & 63] + alphabet[(chunk >> 12) & 63];
    result += b === undefined ? "=" : alphabet[(chunk >> 6) & 63];
    result += c === undefined ? "=" : alphabet[chunk & 63];
  }
  return result;
}

/**
 * Asks GitHub to create a file.
 *
 * Args:
 *     path: The file's path in the repository.
 *     content: The file's text.
 *     message: The commit message.
 *     token: The GitHub token.
 *
 * Returns:
 *     sendHttpRequest's result: status is "success", "httpError" or
 *     "networkError". GitHub answers 422 when the file already exists.
 */
function createFile(path, content, message, token) {
  return sendHttpRequest(`https://api.github.com/repos/${REPOSITORY}/contents/${encodeURI(path)}`, {
    method: "PUT",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ message, content: base64FromText(content), branch: BRANCH }),
  });
}

/**
 * Reads the site's list of blogs.
 *
 * Returns:
 *     The blogs: [{ id, folder, route, title, label }], in the site's
 *     order.
 *
 * Raises:
 *     Error: If the list can't be read, with a plain explanation.
 */
function loadBlogs() {
  const result = sendHttpRequest(BLOG_LIST_URL, { charset: "UTF-8" });
  if (result.status === "networkError") throw new Error(`Couldn't reach ${BLOG_LIST_URL}. Check your connection and try again.`);
  if (result.status !== "success") throw new Error(`${BLOG_LIST_URL} answered ${result.response.statusCode}. Is the site deployed?`);
  let blogs;
  try {
    blogs = JSON.parse(String(result.response.body)).blogs;
  } catch (error) {
    throw new Error(`${BLOG_LIST_URL} isn't a list of blogs.`);
  }
  const valid = Array.isArray(blogs) ? blogs.filter((blog) => blog && blog.folder && blog.label) : [];
  if (!valid.length) throw new Error(`${BLOG_LIST_URL} lists no blogs.`);
  return valid;
}

/**
 * Finds a blog by its menu name, id or folder, in any letter case.
 *
 * Args:
 *     blogs: From loadBlogs.
 *     name: The name to look for.
 *
 * Returns:
 *     The blog, or undefined.
 */
function findBlog(blogs, name) {
  const wanted = name.trim().toLowerCase();
  return blogs.find((blog) => [blog.label, blog.id, blog.folder].some((value) => String(value || "").toLowerCase() === wanted));
}

/**
 * Tells whether a blog keeps its posts in a folder per year (like
 * blog-micro/2026/), by looking at what's in its folder: year folders mean
 * yes, dated posts at the top mean no, and an empty new blog gets year
 * folders, like most of the blogs.
 *
 * Args:
 *     folder: The blog's folder.
 *     token: The GitHub token.
 *
 * Returns:
 *     true for year folders.
 */
function usesYearFolders(folder, token) {
  const result = sendHttpRequest(`https://api.github.com/repos/${REPOSITORY}/contents/${encodeURI(folder)}?ref=${BRANCH}`, {
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": "2022-11-28" },
  });
  if (result.status !== "success") return true;
  let entries;
  try {
    entries = JSON.parse(String(result.response.body));
  } catch (error) {
    return true;
  }
  if (!Array.isArray(entries)) return true;
  if (entries.some((entry) => entry.type === "dir" && /^\d{4}$/.test(entry.name))) return true;
  if (entries.some((entry) => entry.type === "file" && /^\d{4}-\d{2}-\d{2}-.+\.mdx?$/.test(entry.name))) return false;
  return true;
}

/**
 * Tells whether GitHub refused a new file because one with that name
 * exists. GitHub answers 422 and asks for the existing file's "sha" then;
 * a 422 for any other reason isn't a taken name.
 *
 * Args:
 *     result: sendHttpRequest's result from createFile.
 *
 * Returns:
 *     true when the name is taken.
 */
function isNameTaken(result) {
  return result.status === "httpError" && result.response.statusCode === 422 && String(result.response.body).includes("sha");
}

/**
 * Reads a blog's template from the repository.
 *
 * Args:
 *     folder: The blog's folder.
 *     token: The GitHub token.
 *
 * Returns:
 *     sendHttpRequest's result; on success, response.body is the file.
 */
function readTemplate(folder, token) {
  return sendHttpRequest(`https://api.github.com/repos/${REPOSITORY}/contents/${encodeURI(`${folder}/${TEMPLATE_FILE}`)}?ref=${BRANCH}`, {
    headers: {
      Accept: "application/vnd.github.raw+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    charset: "UTF-8",
  });
}

/**
 * Explains a failed request in plain words.
 *
 * Args:
 *     result: sendHttpRequest's result.
 *     whileSaving: true when the request was saving the post.
 *
 * Returns:
 *     The explanation.
 */
function failureMessage(result, whileSaving) {
  if (result.status === "networkError") {
    // The file may have been saved even though the answer was lost, and
    // trying again would then post it twice.
    const check = whileSaving ? ` Before trying again, check GitHub (github.com/${REPOSITORY}/commits/${BRANCH}) in case it was saved.` : " Check your connection and try again.";
    return `Couldn't reach GitHub.${check}\n\n${result.networkError || ""}`;
  }
  const code = result.response.statusCode;
  if (code === 401) return "GitHub didn't accept the token. It may have expired: make a new one (see README.md) and paste it into the githubToken variable.";
  if (code === 403) return `The token can't write to ${REPOSITORY}. Check it has "Contents: Read and write" for that repository.`;
  if (code === 404) return `GitHub couldn't find the file or repository. Check the token covers ${REPOSITORY}, and that the blog's folder has a ${TEMPLATE_FILE}.`;
  if (code === 409) return "GitHub was busy with another change to the site. Wait a moment and try again.";
  return `GitHub answered ${code}:\n\n${String(result.response.body).slice(0, 500)}`;
}

// ---- The steps ----------------------------------------------------------------

/**
 * Asks a question; cancelling stops the shortcut without posting.
 *
 * Args:
 *     question: The question.
 *     prefill: The answer to start from.
 *     multiline: Whether the answer can have several lines.
 *
 * Returns:
 *     The answer, trimmed ("" when left blank).
 */
function ask(question, prefill, multiline) {
  const answer = prompt(question, prefill, multiline ? { multiline: true } : undefined);
  if (answer === null || answer === undefined) abort(); // cancelled
  return String(answer).trim();
}

/**
 * Escapes text for a dialog, which shows basic HTML.
 *
 * Args:
 *     text: Any text.
 *
 * Returns:
 *     The text with &, < and > escaped, and line breaks as <br>.
 */
function dialogText(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
}

/**
 * Shortens text for a preview.
 *
 * Args:
 *     text: Any text.
 *     length: The most characters to show.
 *
 * Returns:
 *     The text, cut with "…" when longer.
 */
function preview(text, length) {
  return text.length > length ? `${text.slice(0, length)}…` : text;
}

const token = variableOrEmpty("githubToken");
if (!token) stop("Set the githubToken variable first (see README.md).");

// Read shared text, then empty the variable, so it can't be posted again
// by a later tap of the button.
const sharedText = variableOrEmpty("sharedText");
if (sharedText) setVariable("sharedText", "");

// 1. Which blog, from the site's list.
let blogs;
try {
  blogs = loadBlogs();
} catch (error) {
  stop(error.message);
}
let blog;
if (PRESET_BLOG) {
  blog = findBlog(blogs, PRESET_BLOG);
  if (!blog) stop(`PRESET_BLOG is "${PRESET_BLOG}", which isn't one of: ${blogs.map((item) => item.label).join(", ")}.`);
} else {
  const chosen = showSelection(blogs.map((item) => item.label), "Post to which blog?");
  if (!chosen) abort(); // dismissed
  blog = findBlog(blogs, chosen);
  if (!blog) abort();
}
const blogName = blog.label;

// 2. The text: shared text to check or edit, or typed now.
const text = ask("What's the post?", sharedText, true);
if (!text) stop("The post has no text.");

// 3. Title and tags: blank for none. Cancel stops without posting.
const title = ask("Title (leave blank for none)", "", false);
const tags = tagList(ask("Tags, separated by commas (or leave blank)", "", false));

// 4. Fill in the blog's template from the repository.
const templateResult = readTemplate(blog.folder, token);
if (templateResult.status !== "success") stop(failureMessage(templateResult, false));
const { year, month, day, stamp, stampWithOffset } = localDate(new Date());
let file;
try {
  file = postFile(String(templateResult.response.body), { title, tags, text, stamp, stampWithOffset });
} catch (error) {
  stop(`${blog.folder}/${TEMPLATE_FILE} can't be used: ${error.message}.`);
}
const yearFolders = usesYearFolders(blog.folder, token);
const folder = yearFolders ? `${blog.folder}/${year}` : blog.folder;
const baseSlug = slugFrom(title || text);
const pathFor = (slug) => `${folder}/${year}-${month}-${day}-${slug}.md`;

if (DRY_RUN) {
  showDialog(`<b>${dialogText(pathFor(baseSlug))}</b><br><br>${dialogText(file)}`, "Dry run: nothing saved");
  abort();
}

// 5. Last check: this goes public and to Mastodon and Bluesky.
const summary = [
  `<b>${dialogText(blogName)}</b>`,
  title ? `Title: ${dialogText(title)}` : "No title",
  tags.length ? `Tags: ${dialogText(tags.join(", "))}` : "No tags",
  "",
  dialogText(preview(text, 280)),
].join("<br>");
const postThis = showDialog(summary, "Post this?", { buttons: ["Post", "Cancel"] });
if (postThis.result !== "button1") abort();

// 6. Save it. If that name is taken today, ask, then use name-2, name-3...
let slug = baseSlug;
let result;
for (let attempt = 1; attempt <= MAX_NAME_ATTEMPTS; attempt += 1) {
  slug = attempt === 1 ? baseSlug : `${baseSlug}-${attempt}`;
  result = createFile(pathFor(slug), file, `Post "${slug}" to ${blogName} from my phone`, token);
  if (!isNameTaken(result)) break;
  if (attempt === 1) {
    // Often a second tap of the same post; posting it twice would also
    // send it to Mastodon and Bluesky twice.
    const again = showDialog(`A ${blogName} post named "${baseSlug}" was already saved today. Is this a different post?`, "Already posted?", {
      buttons: ["Post anyway", "Cancel"],
    });
    if (again.result !== "button1") abort();
  }
}
if (isNameTaken(result)) stop(`The names "${baseSlug}" to "${slug}" are all taken today. Add a title to name it differently.`);
if (result.status !== "success") stop(failureMessage(result, true));

// 7. Done. The page appears once the site has rebuilt, in a few minutes.
const yearPart = yearFolders ? `/${year}` : "";
const routePart = blog.route ? `/${blog.route}` : "";
const postUrl = `${SITE_URL}${routePart}/${year}/${month}/${day}${yearPart}/${slug}`;
const done = showDialog(`Posted to ${blogName}. It will be on the site in a few minutes, and on Mastodon and Bluesky after that.`, "Posted", {
  buttons: ["Open post", "Done"],
});
if (done.result === "button1") openUrl(postUrl);

})();
