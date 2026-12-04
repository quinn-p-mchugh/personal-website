/*
 * Post to my blogs from my Android phone.
 *
 * This is the script of a "Scripting Shortcut" in the HTTP Shortcuts app
 * (https://http-shortcuts.rmy.ch). It asks which blog, the post's text, an
 * optional title and optional tags, then saves the post as a Markdown file
 * in this GitHub repository through GitHub's API. The front matter comes
 * from the blog's own _template.md in the repository, read each time, so
 * changing a template there changes posts made from the phone too. Saving it to the main
 * branch starts everything else: Vercel builds the site, and the
 * cross-posting workflow sends the post to Mastodon and Bluesky.
 *
 * Setup: see README.md in this folder.
 * HTTP Shortcuts scripting docs: https://http-shortcuts.rmy.ch/scripting
 * GitHub API docs (create a file):
 *   https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents
 *
 * Variables this script reads (set them in HTTP Shortcuts > Variables):
 *   githubToken  Your fine-grained GitHub token (see README.md). Required.
 *   sharedText   Text shared to this shortcut from another app. Optional:
 *                when it has text, the script uses it instead of asking.
 */

// ---- Settings -------------------------------------------------------------

/**
 * The blog this shortcut always posts to, like "Microblog", or "" to ask
 * each time. For one home screen button per blog, make a copy of the
 * shortcut for each and set this in each copy.
 */
const PRESET_BLOG = "";

/** The GitHub repository the site is built from. */
const REPOSITORY = "quinn-p-mchugh/personal-website";

/** The branch the site is published from. */
const BRANCH = "main";

/** The site's address, for the link shown after posting. */
const SITE_URL = "https://quinnmchugh.net";

/** The author, as named in content-authors.yml. */
const AUTHOR = "qmchugh";

/**
 * The blogs, by the name shown when choosing one:
 *   folder: the blog's folder in the repository;
 *   route: the blog's address on the site (routeBasePath in
 *     docusaurus.config.js);
 *   yearFolders: whether posts go in a folder per year (like 2026/).
 * Each blog's folder must have a _template.md.
 */
const BLOGS = {
  Microblog: { folder: "blog-micro", route: "blog-micro", yearFolders: true },
  Resources: { folder: "blog-resources", route: "resources", yearFolders: true },
  Highlights: { folder: "blog-highlights", route: "highlights", yearFolders: true },
  Ideas: { folder: "blog-ideas", route: "ideas", yearFolders: false },
  Blog: { folder: "blog", route: "blog", yearFolders: true },
};

/** The template file in each blog's folder. */
const TEMPLATE_FILE = "_template.md";

/** How many words of the title (or text) make the file name. */
const SLUG_WORDS = 6;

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
  const words = text
    .normalize("NFKD")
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
  const match = /^---[ \t]*\n([\s\S]*?)\n?---[ \t]*(?:\n|$)/.exec(template.replace(/\r\n?/g, "\n"));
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
 * as they are, and the template's own body, if any, is replaced.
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
  const body = post.text.replace(/\r\n?/g, "\n").trim();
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
 *
 * Returns:
 *     The explanation.
 */
function failureMessage(result) {
  if (result.status === "networkError") return `Couldn't reach GitHub. Check your connection and try again.\n\n${result.networkError || ""}`;
  const code = result.response.statusCode;
  if (code === 401) return "GitHub didn't accept the token. It may have expired: make a new one (see README.md) and paste it into the githubToken variable.";
  if (code === 403) return `The token can't write to ${REPOSITORY}. Check it has "Contents: Read and write" for that repository.`;
  if (code === 404) return `GitHub couldn't find the file or repository. Check the token covers ${REPOSITORY}, and that the blog's folder has a ${TEMPLATE_FILE}.`;
  return `GitHub answered ${code}:\n\n${String(result.response.body).slice(0, 500)}`;
}

// ---- The steps ----------------------------------------------------------------

const token = variableOrEmpty("githubToken");
if (!token) stop("Set the githubToken variable first (see README.md).");

// 1. Which blog.
let blogName = PRESET_BLOG;
if (blogName && !BLOGS[blogName]) stop(`PRESET_BLOG is "${blogName}", which isn't one of: ${Object.keys(BLOGS).join(", ")}.`);
if (!blogName) blogName = showSelection(Object.keys(BLOGS), "Post to which blog?");
if (!blogName) abort(); // dismissed
const blog = BLOGS[blogName];

// 2. The text: shared from another app, or typed now.
let text = variableOrEmpty("sharedText");
if (!text) text = (prompt("What's the post?", "", { multiline: true }) || "").trim();
if (!text) abort();

// 3. Title and tags, both optional. Cancelling posts without them.
const title = (prompt("Title (leave blank for none)", "") || "").trim();
const tags = tagList(prompt("Tags, separated by commas (or leave blank)", "") || "");

// 4. Fill in the blog's template from the repository.
const templateResult = readTemplate(blog.folder, token);
if (templateResult.status !== "success") stop(failureMessage(templateResult));
const { year, month, day, stamp, stampWithOffset } = localDate(new Date());
let file;
try {
  file = postFile(String(templateResult.response.body), { title, tags, text, stamp, stampWithOffset });
} catch (error) {
  stop(`${blog.folder}/${TEMPLATE_FILE} can't be used: ${error.message}.`);
}

// 5. Save it. If a post with the same name exists that day, add -2, -3...
const folder = blog.yearFolders ? `${blog.folder}/${year}` : blog.folder;
const baseSlug = slugFrom(title || text);
let slug = baseSlug;
let result;
for (let attempt = 1; attempt <= 5; attempt += 1) {
  slug = attempt === 1 ? baseSlug : `${baseSlug}-${attempt}`;
  const path = `${folder}/${year}-${month}-${day}-${slug}.md`;
  result = createFile(path, file, `Post "${slug}" to ${blogName} from my phone`, token);
  if (!(result.status === "httpError" && result.response.statusCode === 422)) break;
}
if (result.status !== "success") stop(failureMessage(result));

// 6. Done. The page appears once the site has rebuilt, in a few minutes.
const yearPart = blog.yearFolders ? `/${year}` : "";
const postUrl = `${SITE_URL}/${blog.route}/${year}/${month}/${day}${yearPart}/${slug}`;
const choice = showDialog(`Posted to ${blogName}. It will be on the site in a few minutes, and on Mastodon and Bluesky after that.`, "Posted", {
  buttons: ["Open post", "Done"],
});
if (choice.result === "button1") openUrl(postUrl);
