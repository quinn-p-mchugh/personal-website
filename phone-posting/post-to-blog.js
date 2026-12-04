/*
 * Post to a Docusaurus blog from an Android phone.
 *
 * This is the script of a "Scripting Shortcut" in the HTTP Shortcuts app
 * (https://http-shortcuts.rmy.ch). It asks which blog, the post's text and
 * (optionally) a title, tags and whether it's a draft, shows the post for a
 * last check, then saves it as a Markdown file in a GitHub repository
 * through GitHub's API. Saving it is what publishes it, if the site is
 * built from that repository (by Vercel, Netlify, GitHub Pages...).
 *
 * Everything you might want to change is in SETTINGS below. Setup and
 * troubleshooting: README.md in this folder.
 *
 * Built to cope with a bad connection or a service being down:
 * - the blog list and each blog's template are remembered after each
 *   successful read, and used when they can't be read;
 * - reads are retried; a save that may or may not have worked is checked
 *   on GitHub instead of guessed;
 * - a post that can't be saved is kept (and copied to the clipboard), and
 *   the next run offers to send it, so nothing you wrote is lost.
 *
 * Docs:
 *   HTTP Shortcuts scripting: https://http-shortcuts.rmy.ch/scripting
 *   GitHub API, files: https://docs.github.com/en/rest/repos/contents
 *   Docusaurus blog posts: https://docusaurus.io/docs/blog
 */

// Everything is inside this function so its names can't clash with the
// app's own (it already has functions like confirm() and prompt()).
(function postToBlog() {

// ---- Settings -----------------------------------------------------------------

const SETTINGS = {
  // -- Where posts are saved --
  /** The repository, as "owner/name". */
  repository: "quinn-p-mchugh/personal-website",
  /** The branch to save to, or "" for the repository's default branch. */
  branch: "main",
  /**
   * false: save straight to the branch (publishes right away).
   * true: save on a new branch and open a pull request to review and merge
   * (for repositories that don't allow saving to the branch directly).
   * The token then also needs "Pull requests: Read and write".
   */
  openPullRequest: false,
  /** GitHub's API address; change only for GitHub Enterprise Server. */
  githubApiUrl: "https://api.github.com",

  // -- Which blogs --
  /** The site's address, for links to posts. */
  siteUrl: "https://quinnmchugh.net",
  /**
   * Where the site lists its blogs (see src/plugins/blogList.js), or "" to
   * use only the "blogs" list below.
   */
  blogListUrl: "https://quinnmchugh.net/blogs.json",
  /**
   * Blogs to offer when blogListUrl is "" or can't be read (and nothing is
   * remembered). Each: { label: "Blog", folder: "blog", route: "blog" },
   * plus any per-blog settings (see blogSettings). Example for a site with
   * one blog: [{ label: "Blog", folder: "blog", route: "blog" }].
   */
  blogs: [],
  /**
   * The blog to always post to (its label, id or folder, any letter case),
   * or "" to ask. With only one blog, it's never asked.
   */
  presetBlog: "",

  // -- Files --
  /**
   * The new file's name inside the blog's folder. Placeholders: {year},
   * {month}, {day}, {hour}, {minute}, {slug}. May include folders, like
   * "{year}-{month}-{day}-{slug}/index.md". Use .mdx for MDX files.
   * Docs: https://docusaurus.io/docs/blog#adding-posts
   */
  fileName: "{year}-{month}-{day}-{slug}.md",
  /**
   * Put the file in a folder named for the year (like 2026/):
   * true, false, or "auto" (as the blog list says, else as the blog's
   * folder already does on GitHub).
   */
  yearFolders: "auto",
  /** How many words of the title (or text) make {slug}. */
  slugWords: 6,

  // -- Templates --
  /**
   * The template file, in the blog's folder (or from the repository's top
   * if it starts with "/"), or "" for no template. Its front matter is
   * kept, with the fields below filled in. If its body has {content}, the
   * post's text goes there; otherwise the text replaces the body.
   */
  templateFile: "_template.md",
  /**
   * When the blog has no template file: "default" uses defaultFrontMatter;
   * "stop" stops without posting.
   */
  whenNoTemplate: "default",
  /**
   * Front matter for blogs without a template, before the fields below are
   * filled in, like { authors: "qmchugh", hide_table_of_contents: true }.
   * Docs: https://docusaurus.io/docs/api/plugins/@docusaurus/plugin-content-blog#markdown-front-matter
   */
  defaultFrontMatter: {},

  // -- Front matter fields filled in --
  /** Field names to fill in, or "" to leave that field alone. */
  fields: { title: "title", tags: "tags", date: "date", draft: "draft" },
  /**
   * How to write the date:
   * "local": the phone's time with no offset, like 2026-12-03T19:33:00
   *   (Docusaurus shows blog dates in UTC, so this shows the day you posted);
   * "offset": with the offset, like 2026-12-03T19:33:00-05:00 (the exact
   *   moment; evening posts may show the next day);
   * "day": the day only, like 2026-12-03.
   */
  dateFormat: "local",
  /** Fields set to the time with its offset, only if the template has them. */
  timestampFields: ["created", "modified"],

  // -- Questions --
  askTitle: true,
  askTags: true,
  /** Ask whether to publish or save as a draft (draft: true). */
  askDraft: false,
  /** Show the post and ask "Post this?" before saving. */
  confirmBeforePosting: true,

  // -- Text --
  /**
   * Escape {, }, < and lines starting with import/export, which MDX
   * (Docusaurus's default for .md and .mdx) would read as code and fail
   * on, breaking the site's build. Turn off only if you type MDX on the
   * phone on purpose.
   * Docs: https://docusaurus.io/docs/markdown-features/react
   */
  escapeMdx: true,
  /** The commit message. Placeholders: {slug}, {blog}. */
  commitMessage: 'Post "{slug}" to {blog} from my phone',

  // -- App variables (HTTP Shortcuts > Variables) --
  tokenVariable: "githubToken",
  sharedTextVariable: "sharedText",
  /**
   * Where the script remembers the blog list, templates and an unsent post,
   * for when the connection or a service is down. Optional: without it,
   * nothing is remembered.
   */
  memoryVariable: "postingMemory",

  // -- Trying it out --
  /** true: show the file it would save, and save nothing. */
  dryRun: false,
};

/**
 * Settings for single blogs, by folder, overriding SETTINGS for that blog:
 * templateFile, whenNoTemplate, defaultFrontMatter, fileName, yearFolders,
 * fields, dateFormat, askTitle, askTags, askDraft. Example:
 *   "blog-ideas": { templateFile: "idea-template.md", askTags: false },
 */
const BLOG_SETTINGS = {};

/** How many times to try a read that fails for a passing reason. */
const READ_ATTEMPTS = 3;

/** How many names to try (name, name-2, name-3...) when one is taken. */
const MAX_NAME_ATTEMPTS = 5;

/** The longest value the app keeps in a variable (from its docs). */
const MAX_VARIABLE_LENGTH = 30000;

// ---- App helpers -----------------------------------------------------------------

/**
 * Reads an app variable.
 *
 * Args:
 *     name: The variable's name.
 *
 * Returns:
 *     Its value, trimmed, or "" when it doesn't exist.
 */
function readVariable(name) {
  if (!name) return "";
  try {
    return String(getVariable(name) || "").trim();
  } catch (error) {
    return "";
  }
}

/**
 * Stores a value in an app variable, if the variable exists.
 *
 * Args:
 *     name: The variable's name.
 *     value: The text to store.
 *
 * Returns:
 *     true when stored; false when the variable doesn't exist or the value
 *     is too long to keep.
 */
function writeVariable(name, value) {
  if (!name || value.length > MAX_VARIABLE_LENGTH) return false;
  try {
    setVariable(name, value, true);
    return true;
  } catch (error) {
    return false;
  }
}

/**
 * Stops the shortcut after showing a message.
 *
 * Args:
 *     message: What happened, in plain words.
 *     title: The message's title.
 */
function stop(message, title = "Not posted") {
  showDialog(dialogText(message), title);
  abort();
}

/**
 * Waits a moment, where the app allows it.
 *
 * Args:
 *     milliseconds: How long.
 */
function pause(milliseconds) {
  if (typeof wait === "function") wait(milliseconds);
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
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
}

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
 * Shows a message with buttons.
 *
 * Args:
 *     message: The message (plain text).
 *     title: The title.
 *     buttons: One or two button names.
 *
 * Returns:
 *     The chosen button's index (0 or 1), or -1 when dismissed.
 */
function choose(message, title, buttons) {
  const answer = showDialog(dialogText(message), title, { buttons });
  if (answer.result === "button1") return 0;
  if (answer.result === "button2") return 1;
  return -1;
}

// ---- Memory (for a bad connection) -------------------------------------------------

/**
 * Reads what the script remembers.
 *
 * Returns:
 *     { blogList, templates, unsent }: the last blog list, templates by
 *     path, and a post that couldn't be saved; each may be missing.
 */
function loadMemory() {
  try {
    const memory = JSON.parse(readVariable(SETTINGS.memoryVariable) || "{}");
    return memory && typeof memory === "object" ? memory : {};
  } catch (error) {
    return {};
  }
}

/**
 * Stores what the script remembers. When it's too long to keep, the
 * remembered templates are dropped first, then the blog list, so an
 * unsent post is kept as long as possible.
 *
 * Args:
 *     memory: { blogList, templates, unsent }.
 *
 * Returns:
 *     true when the unsent post (if any) was kept.
 */
function saveMemory(memory) {
  const tries = [memory, { ...memory, templates: {} }, { unsent: memory.unsent }];
  for (const attempt of tries) {
    if (writeVariable(SETTINGS.memoryVariable, JSON.stringify(attempt))) return true;
  }
  return !memory.unsent;
}

// ---- Text helpers --------------------------------------------------------------------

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
 * Gives the parts of a time, in the phone's time zone.
 *
 * Args:
 *     now: A Date.
 *
 * Returns:
 *     { year, month, day, hour, minute, local, offset, dayOnly }: local is
 *     like "2026-12-03T19:33:00", offset like "2026-12-03T19:33:00-05:00",
 *     dayOnly like "2026-12-03".
 */
function timeParts(now) {
  const year = String(now.getFullYear());
  const month = twoDigits(now.getMonth() + 1);
  const day = twoDigits(now.getDate());
  const hour = twoDigits(now.getHours());
  const minute = twoDigits(now.getMinutes());
  const local = `${year}-${month}-${day}T${hour}:${minute}:${twoDigits(now.getSeconds())}`;
  const minutes = -now.getTimezoneOffset();
  const zone = `${minutes < 0 ? "-" : "+"}${twoDigits(Math.floor(Math.abs(minutes) / 60))}:${twoDigits(Math.abs(minutes) % 60)}`;
  return { year, month, day, hour, minute, local, offset: local + zone, dayOnly: `${year}-${month}-${day}` };
}

/**
 * Makes a file name from the first words of a text, like
 * "building-a-data-biography".
 *
 * Args:
 *     text: The title, or the post's text.
 *     words: How many words to use.
 *     time: From timeParts, for texts with no usable words.
 *
 * Returns:
 *     Lowercase letters and numbers joined by hyphens, or "post-1933" (the
 *     time) when the text has none (only emoji or another alphabet, say).
 */
function slugFrom(text, words, time) {
  const plain = typeof text.normalize === "function" ? text.normalize("NFKD") : text;
  const kept = plain
    .replace(/[̀-ͯ]/g, "") // accents: "é" becomes "e"
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ") // web addresses make poor names
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .slice(0, words);
  return kept.length ? kept.join("-") : `post-${time.hour}${time.minute}`;
}

/**
 * Turns comma-separated tags into a list, like "Climate, Food" to
 * ["Climate", "Food"].
 *
 * Args:
 *     text: The tags as typed.
 *
 * Returns:
 *     The tags, trimmed, without "#", blanks or repeats (in any letter case).
 */
function tagList(text) {
  const tags = [];
  for (const tag of text.split(",")) {
    const clean = tag.trim().replace(/^#/, "");
    if (clean && !tags.some((kept) => kept.toLowerCase() === clean.toLowerCase())) tags.push(clean);
  }
  return tags;
}

/**
 * Writes a value as YAML. JSON is valid YAML, so strings, lists, numbers
 * and true/false are written as JSON, which quotes anything risky.
 *
 * Args:
 *     value: A string, number, boolean or list.
 *
 * Returns:
 *     The YAML text.
 */
function yamlValue(value) {
  return JSON.stringify(value);
}

/**
 * Makes a post's text safe for MDX, which Docusaurus uses to read posts:
 * there, "{", "}" and "<" start code, and a line starting with "import" or
 * "export" is code too, so a stray one would break the site's build.
 * Escaped, they show as typed (in plain Markdown too).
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
 * Fills placeholders like {slug} in a text.
 *
 * Args:
 *     text: Text with placeholders.
 *     values: Values by placeholder name.
 *
 * Returns:
 *     The text; unknown placeholders stay as written.
 */
function fillPlaceholders(text, values) {
  return text.replace(/\{(\w+)\}/g, (whole, name) => (name in values ? String(values[name]) : whole));
}

// ---- Building the file ------------------------------------------------------------------

/**
 * Splits a template into its front matter lines and body.
 *
 * Args:
 *     template: The template's text.
 *
 * Returns:
 *     { lines, body }: the front matter's lines (without the "---" lines;
 *     [] when there's no front matter) and the rest.
 */
function splitTemplate(template) {
  const clean = template.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const match = /^---[ \t]*\n([\s\S]*?)\n?---[ \t]*(?:\n|$)/.exec(clean);
  if (!match) return { lines: [], body: clean };
  return { lines: match[1] === "" ? [] : match[1].split("\n"), body: clean.slice(match[0].length) };
}

/**
 * Sets one field in front matter lines: replaces its line (and any lines
 * under it, like list items), or adds it at the end when it isn't there.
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
 * Makes the post's file: the template's front matter (or the default) with
 * the post's fields filled in, then the text.
 *
 * Args:
 *     template: The template's text, or null for none.
 *     post: { title, tags, draft, text, time }.
 *     settings: The blog's settings (see settingsFor).
 *
 * Returns:
 *     The file's text.
 */
function buildFile(template, post, settings) {
  const { lines, body } = template === null ? { lines: [], body: "" } : splitTemplate(template);
  if (template === null) {
    for (const [key, value] of Object.entries(settings.defaultFrontMatter || {})) lines.push(`${key}: ${yamlValue(value)}`);
  }
  const fields = settings.fields || {};
  const dates = { local: post.time.local, offset: post.time.offset, day: post.time.dayOnly };
  if (fields.title) setField(lines, fields.title, yamlValue(post.title));
  if (fields.tags) setField(lines, fields.tags, yamlValue(post.tags));
  if (fields.draft) setField(lines, fields.draft, String(post.draft));
  if (fields.date) setField(lines, fields.date, dates[settings.dateFormat] || dates.local);
  for (const field of settings.timestampFields || []) {
    if (field !== fields.date) setField(lines, field, post.time.offset, true); // the date field wins
  }

  let text = post.text.replace(/\r\n?/g, "\n").trim();
  if (settings.escapeMdx) text = mdxSafe(text);
  const content = body.includes("{content}") ? body.split("{content}").join(text).trim() : text;
  const frontMatter = lines.length ? ["---", ...lines, "---", ""] : [];
  return [...frontMatter, content, ""].join("\n");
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
    const code = character.codePointAt(0);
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

// ---- GitHub ---------------------------------------------------------------------------------

/**
 * Tells whether a failed request is worth trying again: no connection, a
 * timeout, GitHub being down (5xx) or asking to slow down (429).
 *
 * Args:
 *     result: sendHttpRequest's result.
 *
 * Returns:
 *     true for passing problems.
 */
function isPassing(result) {
  if (result.status === "networkError") return true;
  const code = result.response && result.response.statusCode;
  return code === 429 || code >= 500;
}

/**
 * Sends a request, trying again (after a short wait) when it fails for a
 * passing reason. Only for requests that are safe to repeat.
 *
 * Args:
 *     url: The address.
 *     options: sendHttpRequest's options.
 *
 * Returns:
 *     The last sendHttpRequest result.
 */
function requestWithRetries(url, options) {
  let result;
  for (let attempt = 1; attempt <= READ_ATTEMPTS; attempt += 1) {
    result = sendHttpRequest(url, options);
    if (result.status === "success" || !isPassing(result)) return result;
    if (attempt < READ_ATTEMPTS) pause(1000 * attempt);
  }
  return result;
}

/**
 * Makes the headers for GitHub's API.
 *
 * Args:
 *     token: The GitHub token.
 *     raw: true to get a file's text as is.
 *
 * Returns:
 *     The headers.
 */
function githubHeaders(token, raw) {
  return {
    Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "Content-Type": "application/json",
  };
}

/**
 * Makes a GitHub API address for a path in the repository.
 *
 * Args:
 *     path: Like "/contents/blog/a.md".
 *
 * Returns:
 *     The full address.
 */
function githubUrl(path) {
  return `${SETTINGS.githubApiUrl.replace(/\/+$/, "")}/repos/${SETTINGS.repository}${path}`;
}

/**
 * Makes the contents API address of a file or folder.
 *
 * Args:
 *     path: The path in the repository.
 *     branch: The branch to read from, or "" for none.
 *
 * Returns:
 *     The address, with each part of the path encoded.
 */
function contentsUrl(path, branch) {
  const encoded = path.split("/").filter(Boolean).map(encodeURIComponent).join("/");
  return githubUrl(`/contents/${encoded}${branch ? `?ref=${encodeURIComponent(branch)}` : ""}`);
}

/**
 * Reads JSON from a response.
 *
 * Args:
 *     result: sendHttpRequest's result.
 *
 * Returns:
 *     The parsed value, or null when it isn't JSON.
 */
function jsonOf(result) {
  try {
    return JSON.parse(String(result.response.body));
  } catch (error) {
    return null;
  }
}

/**
 * Explains a failed GitHub request in plain words.
 *
 * Args:
 *     result: sendHttpRequest's result.
 *
 * Returns:
 *     The explanation.
 */
function githubProblem(result) {
  if (result.status === "networkError") return `Couldn't reach GitHub (${result.networkError || "no connection"}).`;
  const code = result.response.statusCode;
  const body = String(result.response.body || "");
  if (code === 401) return "GitHub didn't accept the token. It may have expired or been mistyped: make a new one (see README.md) and paste it into the token variable.";
  if ((code === 403 || code === 429) && /rate limit/i.test(body)) return "GitHub says too many requests were made. Wait a few minutes and try again.";
  if (code === 403) return `The token isn't allowed to do this in ${SETTINGS.repository}. Check its permissions (see README.md).`;
  if (code === 404) return `GitHub couldn't find it in ${SETTINGS.repository}. Check the repository's name and that the token covers it.`;
  if (code === 409) return "GitHub was busy with another change to the repository. Try again in a moment.";
  if (code >= 500) return `GitHub seems to be having trouble (${code}). Try again later; githubstatus.com shows what's going on.`;
  return `GitHub answered ${code}: ${body.slice(0, 300)}`;
}

/**
 * Finds the branch to save to: the setting, or the repository's default.
 *
 * Args:
 *     token: The GitHub token.
 *
 * Returns:
 *     The branch's name.
 *
 * Raises:
 *     Error: If the setting is blank and the repository can't be read.
 */
function targetBranch(token) {
  if (SETTINGS.branch) return SETTINGS.branch;
  const result = requestWithRetries(githubUrl(""), { headers: githubHeaders(token, false) });
  const repository = result.status === "success" ? jsonOf(result) : null;
  if (!repository || !repository.default_branch) throw new Error(githubProblem(result));
  return repository.default_branch;
}

/**
 * Reads a text file from the repository.
 *
 * Args:
 *     path: The file's path.
 *     branch: The branch.
 *     token: The GitHub token.
 *
 * Returns:
 *     { text } when read, { missing: true } when it doesn't exist, or
 *     { problem } with a plain explanation.
 */
function readRepositoryFile(path, branch, token) {
  const result = requestWithRetries(contentsUrl(path, branch), { headers: githubHeaders(token, true), charset: "UTF-8" });
  if (result.status === "success") return { text: String(result.response.body) };
  if (result.status === "httpError" && result.response.statusCode === 404) return { missing: true };
  return { problem: githubProblem(result) };
}

/**
 * Tells whether a file exists in the repository.
 *
 * Args:
 *     path: The file's path.
 *     branch: The branch.
 *     token: The GitHub token.
 *
 * Returns:
 *     true or false, or null when GitHub couldn't be asked.
 */
function fileExists(path, branch, token) {
  const result = requestWithRetries(contentsUrl(path, branch), { headers: githubHeaders(token, false) });
  if (result.status === "success") return true;
  if (result.status === "httpError" && result.response.statusCode === 404) return false;
  return null;
}

/**
 * Lists a folder in the repository.
 *
 * Args:
 *     path: The folder's path.
 *     branch: The branch.
 *     token: The GitHub token.
 *
 * Returns:
 *     Its entries ([{ name, type }]), or null when it can't be read.
 */
function listFolder(path, branch, token) {
  const result = requestWithRetries(contentsUrl(path, branch), { headers: githubHeaders(token, false) });
  const entries = result.status === "success" ? jsonOf(result) : null;
  return Array.isArray(entries) ? entries : null;
}

/**
 * Asks GitHub to create a file. Not retried by itself: see saveFile.
 *
 * Args:
 *     path: The file's path.
 *     content: The file's text.
 *     message: The commit message.
 *     branch: The branch.
 *     token: The GitHub token.
 *
 * Returns:
 *     sendHttpRequest's result.
 */
function createFile(path, content, message, branch, token) {
  return sendHttpRequest(contentsUrl(path, ""), {
    method: "PUT",
    headers: githubHeaders(token, false),
    body: JSON.stringify({ message, content: base64FromText(content), branch }),
  });
}

/**
 * Tells whether GitHub refused a new file because one with that name
 * exists: it answers 422 and asks for the existing file's "sha".
 *
 * Args:
 *     result: createFile's result.
 *
 * Returns:
 *     true when the name is taken.
 */
function isNameTaken(result) {
  return result.status === "httpError" && result.response.statusCode === 422 && /sha/.test(String(result.response.body));
}

/**
 * Saves a new file, coping with a bad connection: when the answer is lost
 * or GitHub fails, it checks whether the file was saved before trying
 * again, so a post is never saved twice.
 *
 * Args:
 *     path: The file's path.
 *     content: The file's text.
 *     message: The commit message.
 *     branch: The branch.
 *     token: The GitHub token.
 *
 * Returns:
 *     "saved", "taken" (a file with that name already exists), or
 *     { problem } with a plain explanation.
 */
function saveFile(path, content, message, branch, token) {
  let result;
  for (let attempt = 1; attempt <= READ_ATTEMPTS; attempt += 1) {
    result = createFile(path, content, message, branch, token);
    if (result.status === "success") return "saved";
    if (isNameTaken(result)) return attempt === 1 ? "taken" : "saved"; // on a retry, it's ours
    if (!isPassing(result) && result.response.statusCode !== 409) break;
    pause(1500 * attempt);
    const exists = fileExists(path, branch, token);
    if (exists === true) return "saved";
    if (exists === null) return { problem: `${githubProblem(result)} It isn't clear whether the post was saved.`, unsure: true };
  }
  return { problem: githubProblem(result) };
}

/**
 * Makes a new branch from another, for a pull request.
 *
 * Args:
 *     name: The new branch's name.
 *     from: The branch to start from.
 *     token: The GitHub token.
 *
 * Raises:
 *     Error: With a plain explanation, if it can't be made.
 */
function createBranch(name, from, token) {
  const reference = requestWithRetries(githubUrl(`/git/ref/heads/${encodeURIComponent(from)}`), { headers: githubHeaders(token, false) });
  const sha = reference.status === "success" && jsonOf(reference) && jsonOf(reference).object && jsonOf(reference).object.sha;
  if (!sha) throw new Error(githubProblem(reference));
  const made = sendHttpRequest(githubUrl("/git/refs"), {
    method: "POST",
    headers: githubHeaders(token, false),
    body: JSON.stringify({ ref: `refs/heads/${name}`, sha }),
  });
  if (made.status !== "success") throw new Error(githubProblem(made));
}

/**
 * Opens a pull request.
 *
 * Args:
 *     head: The branch with the post.
 *     base: The branch to merge into.
 *     title: The pull request's title.
 *     token: The GitHub token.
 *
 * Returns:
 *     The pull request's address, or "" when it couldn't be opened.
 */
function openPullRequest(head, base, title, token) {
  const result = sendHttpRequest(githubUrl("/pulls"), {
    method: "POST",
    headers: githubHeaders(token, false),
    body: JSON.stringify({ title, head, base, body: "Posted from my phone." }),
  });
  const pull = result.status === "success" ? jsonOf(result) : null;
  return (pull && pull.html_url) || "";
}

// ---- Blogs --------------------------------------------------------------------------------------

/**
 * Checks a blog list and keeps only usable blogs.
 *
 * Args:
 *     list: { siteUrl?, baseUrl?, blogs: [...] }, or a bare array.
 *
 * Returns:
 *     { siteUrl, baseUrl, blogs } with each blog's label set, or null when
 *     no blog is usable.
 */
function cleanBlogList(list) {
  const blogs = (Array.isArray(list) ? list : list && list.blogs) || [];
  const usable = blogs
    .filter((blog) => blog && typeof blog.folder === "string" && blog.folder.trim())
    .map((blog) => ({ ...blog, folder: blog.folder.replace(/^\/+|\/+$/g, ""), label: String(blog.label || blog.title || blog.id || blog.folder) }));
  if (!usable.length) return null;
  return { siteUrl: (!Array.isArray(list) && list.siteUrl) || "", baseUrl: (!Array.isArray(list) && list.baseUrl) || "/", blogs: usable };
}

/**
 * Gets the blog list: from the site when it can be reached (and then
 * remembered), else the remembered one, else SETTINGS.blogs.
 *
 * Args:
 *     memory: From loadMemory (its blogList may be updated).
 *
 * Returns:
 *     { list, note }: the list (from cleanBlogList), and a note to show
 *     when it isn't fresh ("" otherwise).
 *
 * Raises:
 *     Error: If there's no list at all, with what to do.
 */
function getBlogList(memory) {
  let problem = "";
  if (SETTINGS.blogListUrl) {
    const result = requestWithRetries(SETTINGS.blogListUrl, { charset: "UTF-8" });
    const list = result.status === "success" ? cleanBlogList(jsonOf(result)) : null;
    if (list) {
      memory.blogList = list;
      return { list, note: "" };
    }
    problem = result.status === "networkError" ? "the site couldn't be reached" : `the site's blog list couldn't be read (${result.status === "success" ? "not a list of blogs" : result.response.statusCode})`;
  }
  const remembered = cleanBlogList(memory.blogList);
  if (remembered) return { list: remembered, note: problem ? `Using the blog list from your last post, because ${problem}.` : "" };
  const configured = cleanBlogList(SETTINGS.blogs);
  if (configured) return { list: configured, note: "" };
  throw new Error(problem ? `No blogs to post to: ${problem}, and no list is remembered or set in SETTINGS.blogs.` : "No blogs to post to: set blogListUrl or blogs in SETTINGS.");
}

/**
 * Finds a blog by its label, id or folder, in any letter case.
 *
 * Args:
 *     blogs: The usable blogs.
 *     name: The name to look for.
 *
 * Returns:
 *     The blog, or undefined.
 */
function findBlog(blogs, name) {
  const wanted = String(name).trim().toLowerCase();
  return blogs.find((blog) => [blog.label, blog.id, blog.folder].some((value) => String(value || "").toLowerCase() === wanted));
}

/**
 * Gives a blog's settings: SETTINGS, then BLOG_SETTINGS for its folder,
 * then settings in the blog list's entry.
 *
 * Args:
 *     blog: The blog.
 *
 * Returns:
 *     The merged settings.
 */
function settingsFor(blog) {
  const keys = ["templateFile", "whenNoTemplate", "defaultFrontMatter", "fileName", "yearFolders", "fields", "dateFormat", "timestampFields", "askTitle", "askTags", "askDraft", "escapeMdx"];
  const merged = {};
  for (const key of keys) {
    const own = blog[key] !== undefined && key !== "yearFolders" ? blog[key] : undefined;
    const perBlog = (BLOG_SETTINGS[blog.folder] || {})[key];
    merged[key] = perBlog !== undefined ? perBlog : own !== undefined ? own : SETTINGS[key];
  }
  return merged;
}

/**
 * Decides whether a post goes in a folder named for the year.
 *
 * Args:
 *     blog: The blog (its yearFolders, if the list says).
 *     settings: The blog's settings.
 *     branch: The branch.
 *     token: The GitHub token.
 *
 * Returns:
 *     true or false. With "auto": as the blog list says; else whether the
 *     blog's folder has a year folder (or no dated posts at its top); and
 *     true when it can't be checked, like most blogs.
 */
function decideYearFolders(blog, settings, branch, token) {
  if (settings.yearFolders === true || settings.yearFolders === false) return settings.yearFolders;
  if (typeof blog.yearFolders === "boolean") return blog.yearFolders;
  const entries = listFolder(blog.folder, branch, token);
  if (!entries) return true;
  if (entries.some((entry) => entry.type === "dir" && /^\d{4}$/.test(entry.name))) return true;
  return !entries.some((entry) => entry.type === "file" && /^\d{4}-\d{2}-\d{2}-.+\.mdx?$/.test(entry.name));
}

/**
 * Gets a blog's template: from the repository when it can be read (and
 * then remembered), else the remembered one.
 *
 * Args:
 *     blog: The blog.
 *     settings: The blog's settings.
 *     branch: The branch.
 *     token: The GitHub token.
 *     memory: From loadMemory (its templates may be updated).
 *
 * Returns:
 *     { template, note }: the template's text, or null for none; and a
 *     note to show when it isn't fresh.
 *
 * Raises:
 *     Error: When there's no template and whenNoTemplate is "stop", or it
 *         can't be read and none is remembered.
 */
function getTemplate(blog, settings, branch, token, memory) {
  if (!settings.templateFile) return { template: null, note: "" };
  const path = settings.templateFile.startsWith("/") ? settings.templateFile.slice(1) : `${blog.folder}/${settings.templateFile}`;
  const read = readRepositoryFile(path, branch, token);
  memory.templates = memory.templates || {};
  if (read.text !== undefined) {
    memory.templates[path] = read.text;
    return { template: read.text, note: "" };
  }
  if (read.missing) {
    delete memory.templates[path];
    if (settings.whenNoTemplate === "stop") throw new Error(`${path} doesn't exist, and whenNoTemplate is "stop".`);
    return { template: null, note: "" };
  }
  if (typeof memory.templates[path] === "string") return { template: memory.templates[path], note: `Using the remembered ${path}, because it couldn't be read: ${read.problem}` };
  throw new Error(`${path} couldn't be read, and no copy is remembered. ${read.problem}`);
}

/**
 * Works out a post's address on the site, the way Docusaurus does for
 * dated file names: /route/YYYY/MM/DD/folders/name.
 * Docs: https://docusaurus.io/docs/blog#blog-post-date
 *
 * Args:
 *     list: The blog list ({ siteUrl, baseUrl }).
 *     blog: The blog ({ route }).
 *     relativePath: The file's path inside the blog's folder.
 *
 * Returns:
 *     The address, or the blog's address when the file name has no date or
 *     the blog's address isn't known.
 */
function postAddress(list, blog, relativePath) {
  const site = (list.siteUrl || SETTINGS.siteUrl).replace(/\/+$/, "");
  const base = `/${String(list.baseUrl || "/").replace(/^\/+|\/+$/g, "")}`.replace(/\/$/, "");
  if (typeof blog.route !== "string") return "";
  const blogUrl = `${site}${base}${blog.route ? `/${blog.route}` : ""}`;
  const match = /^(.*?)(\d{4})[-/](\d{2})[-/](\d{2})[-/]?(.*?)(?:\/index)?\.mdx?$/.exec(relativePath);
  if (!match) return blogUrl;
  const [, folders, year, month, day, name] = match;
  return `${blogUrl}/${year}/${month}/${day}/${folders}${name}`.replace(/\/+$/, "");
}

// ---- The steps ----------------------------------------------------------------------------

const token = readVariable(SETTINGS.tokenVariable);
if (!token) stop(`Set the ${SETTINGS.tokenVariable} variable first (see README.md).`);
const memory = loadMemory();
const notes = [];

// 0. A post that couldn't be saved last time: send it first, or let it go.
if (memory.unsent && memory.unsent.path && memory.unsent.content) {
  const unsent = memory.unsent;
  const choice = choose(`A post to ${unsent.blog} from ${unsent.when} wasn't saved:\n\n${unsent.preview}`, "Unsent post", ["Send it now", "Discard it"]);
  if (choice === 0) {
    const outcome = saveFile(unsent.path, unsent.content, unsent.message, unsent.branch, token);
    if (outcome !== "saved" && outcome !== "taken") stop(`${outcome.problem}\n\nIt's still kept; try again later.`, "Still not sent");
    delete memory.unsent;
    saveMemory(memory);
    if (choose("The unsent post is saved. Write another?", "Sent", ["Write another", "Done"]) !== 0) abort();
  } else if (choice === 1) {
    delete memory.unsent;
    saveMemory(memory);
  } else {
    abort();
  }
}

// Shared text: read it, then empty the variable, so it can't be posted
// again by a later tap of the button.
const sharedText = readVariable(SETTINGS.sharedTextVariable);
if (sharedText) writeVariable(SETTINGS.sharedTextVariable, "");

// 1. Which blog.
let list;
try {
  const found = getBlogList(memory);
  list = found.list;
  if (found.note) notes.push(found.note);
} catch (error) {
  stop(error.message);
}
let blog;
if (SETTINGS.presetBlog) {
  blog = findBlog(list.blogs, SETTINGS.presetBlog);
  if (!blog) stop(`presetBlog is "${SETTINGS.presetBlog}", which isn't one of: ${list.blogs.map((item) => item.label).join(", ")}.`);
} else if (list.blogs.length === 1) {
  blog = list.blogs[0];
} else {
  const chosen = showSelection(list.blogs.map((item) => item.label), "Post to which blog?");
  if (!chosen) abort(); // dismissed
  blog = findBlog(list.blogs, chosen) || list.blogs.find((item) => item.label === chosen);
  if (!blog) abort();
}
const settings = settingsFor(blog);

// 2. The text: shared text to check or edit, or typed now.
const text = ask(`Post to ${blog.label}:`, sharedText, true);
if (!text) stop("The post has no text.");

// 3. Optional details. Blank means none; Cancel stops without posting.
const title = settings.askTitle ? ask("Title (leave blank for none)", "", false) : "";
const tags = settings.askTags ? tagList(ask("Tags, separated by commas (or leave blank)", "", false)) : [];
let draft = false;
if (settings.askDraft) {
  const how = choose("Publish now, or save as a draft (not shown on the site)?", "Publish?", ["Publish", "Save as draft"]);
  if (how === -1) abort();
  draft = how === 1;
}

// 4. Build the file from the blog's template.
let branch;
try {
  branch = targetBranch(token);
} catch (error) {
  stop(error.message);
}
let template;
try {
  const found = getTemplate(blog, settings, branch, token, memory);
  template = found.template;
  if (found.note) notes.push(found.note);
} catch (error) {
  stop(error.message);
}
const time = timeParts(new Date());
const file = buildFile(template, { title, tags, draft, text, time }, settings);
const yearFolders = decideYearFolders(blog, settings, branch, token);
const baseSlug = slugFrom(title || text, SETTINGS.slugWords, time);
const relativePathFor = (slug) => {
  const name = fillPlaceholders(settings.fileName, { ...time, slug });
  return yearFolders ? `${time.year}/${name}` : name;
};
saveMemory(memory); // remember the list and template for next time

if (SETTINGS.dryRun) {
  stop(`${blog.folder}/${relativePathFor(baseSlug)}\n\n${file}`, "Dry run: nothing saved");
}

// 5. Last check: this goes public (and to Mastodon and Bluesky, if set up).
if (SETTINGS.confirmBeforePosting) {
  const preview = text.length > 280 ? `${text.slice(0, 280)}…` : text;
  const details = [blog.label, title ? `Title: ${title}` : "No title", tags.length ? `Tags: ${tags.join(", ")}` : "No tags", draft ? "Draft" : "", ...notes];
  const summary = [...details.filter(Boolean), "", preview].join("\n");
  if (choose(summary, "Post this?", ["Post", "Cancel"]) !== 0) abort();
}

// 6. Save it (on a new branch, for a pull request, if set).
let saveBranch = branch;
if (SETTINGS.openPullRequest) {
  saveBranch = `phone-post/${time.dayOnly}-${baseSlug}-${time.hour}${time.minute}`;
  try {
    createBranch(saveBranch, branch, token);
  } catch (error) {
    stop(error.message);
  }
}
let relativePath = relativePathFor(baseSlug);
let outcome;
for (let attempt = 1; attempt <= MAX_NAME_ATTEMPTS; attempt += 1) {
  const slug = attempt === 1 ? baseSlug : `${baseSlug}-${attempt}`;
  relativePath = relativePathFor(slug);
  const message = fillPlaceholders(SETTINGS.commitMessage, { slug, blog: blog.label });
  outcome = saveFile(`${blog.folder}/${relativePath}`, file, message, saveBranch, token);
  if (outcome !== "taken") break;
  // Often a second tap of the same post; posting it twice would also
  // cross-post it twice.
  if (attempt === 1 && choose(`A ${blog.label} post named "${baseSlug}" already exists today. Is this a different post?`, "Already posted?", ["Post anyway", "Cancel"]) !== 0) abort();
}
if (outcome === "taken") stop(`The names "${baseSlug}" to "${baseSlug}-${MAX_NAME_ATTEMPTS}" are all taken today. Add a title, which names the file.`);
if (outcome !== "saved") {
  // Keep the post, so it isn't lost: the next run offers to send it.
  memory.unsent = {
    path: `${blog.folder}/${relativePath}`,
    content: file,
    message: fillPlaceholders(SETTINGS.commitMessage, { slug: baseSlug, blog: blog.label }),
    branch: saveBranch,
    blog: blog.label,
    when: `${time.dayOnly} ${time.hour}:${time.minute}`,
    preview: text.length > 200 ? `${text.slice(0, 200)}…` : text,
  };
  // Safe even when it's unclear whether it was saved: sending it again
  // finds it already there and stops, so it's never posted twice.
  const kept = saveMemory(memory);
  try {
    copyToClipboard(text);
  } catch (error) {
    // The clipboard is only a second copy.
  }
  const where = kept
    ? "It's kept: tap the button again later to send it (if it was saved after all, that's noticed and it isn't posted twice)."
    : `It couldn't be kept (too long, or no ${SETTINGS.memoryVariable} variable).${outcome.unsure ? " Check GitHub before posting it again, so it isn't posted twice." : ""}`;
  stop(`${outcome.problem}\n\n${where} The text is also on your clipboard.`);
}

// 7. Done.
let pullRequest = "";
if (SETTINGS.openPullRequest) {
  pullRequest = openPullRequest(saveBranch, branch, `Post to ${blog.label}: ${title || baseSlug}`, token);
  if (!pullRequest) stop(`The post is saved on the branch ${saveBranch}, but the pull request couldn't be opened. Open it on GitHub.`, "Almost posted");
}
const address = pullRequest || postAddress(list, blog, relativePath);
const message = pullRequest
  ? "Saved, and a pull request is open. It's published when the pull request is merged."
  : draft
    ? `Saved to ${blog.label} as a draft.`
    : `Posted to ${blog.label}. It will be on the site once the site has rebuilt, usually in a few minutes.`;
if (choose(message, draft ? "Saved" : "Posted", address ? ["Open", "Done"] : ["Done"]) === 0 && address) openUrl(address);

})();
