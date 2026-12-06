/*
 * Post to a Docusaurus blog from an Android phone.
 *
 * This is the script of a "Scripting Shortcut" in the HTTP Shortcuts app
 * (https://http-shortcuts.rmy.ch). It asks which blog, the post's text and
 * (optionally) a title, tags and whether it's a draft, shows the post for a
 * last check, then saves it as a Markdown file in a GitHub repository
 * through GitHub's API. Photos, GIFs and videos shared to it are saved in
 * the blog's assets folder, in the same commit, and shown in the post,
 * with their location and other metadata removed first. Saving it is what publishes it, if the site is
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
 *   GitHub API, commits with several files (used for photos and videos):
 *     https://docs.github.com/en/rest/git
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
   * On sites using Docusaurus's own dated addresses, folders are part of
   * a post's address, so posts go straight into the blog's folder.
   * Docs: https://docusaurus.io/docs/blog#adding-posts
   */
  fileName: "{year}-{month}-{day}-{slug}.md",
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

  // -- Photos, GIFs and videos (shared to the shortcut) --
  /**
   * The folder, inside the blog's folder, where shared photos, GIFs and
   * videos are saved, like blog-micro/assets/2026-12-05-slug-1.jpg.
   * Posts link to them there.
   */
  mediaFolder: "assets",
  /**
   * The largest file allowed, in megabytes. The phone holds a file in
   * memory a few times over while sending it, and every file stays in the
   * repository's history for good, so keep this small.
   */
  maxMediaMB: 25,
  /** The most files one post can have. */
  maxMediaFiles: 20,
  /**
   * Ask for a short description of each photo, GIF and video (alt text),
   * for people who can't see it. It's also sent with photos to Mastodon
   * and Bluesky. Leaving it blank is allowed.
   */
  askDescriptions: true,
  /**
   * Whether photos keep their full size and quality on the site. The
   * site's build shrinks photos wider than 1600 pixels, except files named
   * like name.full.jpg. "ask": ask once for each post with JPEG, PNG or
   * WebP photos; "never": let the site shrink them, without asking;
   * "always": keep them all full size. (GIFs and videos are never shrunk,
   * and location is removed either way.)
   */
  fullSizePhotos: "ask",
  /**
   * Remove each photo's and video's location and other metadata (camera,
   * time taken, XMP) before it leaves the phone, without re-encoding it.
   * Turning this off posts files as they are, location included.
   */
  removeLocation: true,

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
 * templateFile, whenNoTemplate, defaultFrontMatter, fileName,
 * fields, dateFormat, askTitle, askTags, askDraft, mediaFolder,
 * askDescriptions, fullSizePhotos. Example:
 *   "blog-ideas": { templateFile: "idea-template.md", askTags: false },
 */
const BLOG_SETTINGS = {};

/** How many times to try a read that fails for a passing reason. */
const READ_ATTEMPTS = 3;

/** How many names to try (name, name-2, name-3...) when one is taken. */
const MAX_NAME_ATTEMPTS = 5;

/** The longest value the app keeps in a variable (from its docs). */
const MAX_VARIABLE_LENGTH = 30000;

/**
 * Photo, GIF and video types the site can show, by MIME type: the file
 * extension to save them with, and whether it's a video. Docusaurus builds
 * these (other types, like HEIC, would stop the site's build).
 */
const MEDIA_TYPES = {
  "image/jpeg": { extension: "jpg", kind: "photo" },
  "image/png": { extension: "png", kind: "photo" },
  "image/webp": { extension: "webp", kind: "photo" },
  "image/avif": { extension: "avif", kind: "photo" },
  "image/gif": { extension: "gif", kind: "GIF" },
  "video/mp4": { extension: "mp4", kind: "video" },
  "video/webm": { extension: "webm", kind: "video" },
  "video/quicktime": { extension: "mov", kind: "video" },
  "video/x-m4v": { extension: "m4v", kind: "video" },
};

/** MIME types by file extension, for files shared without one. */
const EXTENSION_TYPES = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", avif: "image/avif", gif: "image/gif",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", m4v: "video/x-m4v",
};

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
 * Asks a question; cancelling stops the shortcut without posting. Every
 * answer box takes several lines, so the keyboard's Return key adds a line
 * instead of moving on: only the dialog's button moves on.
 *
 * Args:
 *     question: The question.
 *     prefill: The answer to start from.
 *
 * Returns:
 *     The answer, trimmed ("" when left blank).
 */
function ask(question, prefill) {
  const answer = prompt(question, prefill, { multiline: true });
  if (answer === null || answer === undefined) abort(); // cancelled
  return String(answer).trim();
}

/**
 * Joins the lines of a one-line answer, like a title typed with Return.
 *
 * Args:
 *     text: The answer.
 *
 * Returns:
 *     The text on one line, with single spaces between its lines.
 */
function oneLine(text) {
  return text.split(/\s*\n\s*/).filter(Boolean).join(" ");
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
 * ["Climate", "Food"]. A new line also separates tags.
 *
 * Args:
 *     text: The tags as typed.
 *
 * Returns:
 *     The tags, trimmed, without "#", blanks or repeats (in any letter case).
 */
function tagList(text) {
  const tags = [];
  for (const tag of text.split(/[,\n]/)) {
    const clean = tag.replace(/\s+/g, " ").trim().replace(/^#/, "");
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
 *     post: { title, tags, draft, text, time, media }: media is the
 *         Markdown for each photo, GIF and video, put after the text.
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
  text = [text, ...(post.media || [])].filter(Boolean).join("\n\n");
  const content = body.includes("{content}") ? body.split("{content}").join(text).trim() : text;
  const frontMatter = lines.length ? ["---", ...lines, "---", ""] : [];
  return [...frontMatter, content, ""].join("\n");
}

/**
 * Encodes "binary" text as Base64: text whose every character stands for
 * one byte (codes 0 to 255), as files are read here.
 *
 * Args:
 *     binary: The bytes, one character each.
 *
 * Returns:
 *     The Base64 text.
 */
function base64FromBinary(binary) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const parts = [];
  let part = "";
  for (let index = 0; index < binary.length; index += 3) {
    const hasB = index + 1 < binary.length;
    const hasC = index + 2 < binary.length;
    const chunk = ((binary.charCodeAt(index) & 255) << 16) | ((hasB ? binary.charCodeAt(index + 1) & 255 : 0) << 8) | (hasC ? binary.charCodeAt(index + 2) & 255 : 0);
    part += alphabet[(chunk >> 18) & 63] + alphabet[(chunk >> 12) & 63];
    part += hasB ? alphabet[(chunk >> 6) & 63] : "=";
    part += hasC ? alphabet[chunk & 63] : "=";
    // Many short pieces joined once are quicker than one long text grown
    // bit by bit, for big files.
    if (part.length >= 8192) {
      parts.push(part);
      part = "";
    }
  }
  parts.push(part);
  return parts.join("");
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
  return base64FromBinary(bytes.map((byte) => String.fromCharCode(byte)).join(""));
}

// ---- Photos, GIFs and videos -----------------------------------------------------------

/**
 * Gets the files shared to the shortcut. The app fills selectedFiles when
 * "Allow receiving files from share dialog" is on (README.md, setup).
 * Docs: https://http-shortcuts.rmy.ch/scripting (Selected Files)
 *
 * Returns:
 *     The shared files ({ id, name, size, type }), or [] for none.
 */
function sharedFiles() {
  try {
    // selectedFiles only exists when files were shared.
    const files = typeof selectedFiles === "undefined" ? null : selectedFiles;
    return files && typeof files.length === "number" ? Array.from(files) : [];
  } catch (error) {
    return [];
  }
}

/**
 * Works out what a shared file is, from its MIME type or else its name.
 *
 * Args:
 *     file: A shared file ({ name, type }).
 *
 * Returns:
 *     { mime, extension, kind } (kind: "photo", "GIF" or "video"), or null
 *     for a type the site can't show.
 */
function mediaType(file) {
  const mime = String(file.type || "").split(";")[0].trim().toLowerCase();
  if (MEDIA_TYPES[mime]) return { mime, ...MEDIA_TYPES[mime] };
  const extension = (/\.([a-z0-9]+)$/i.exec(String(file.name || "")) || [])[1];
  const guessed = extension && EXTENSION_TYPES[extension.toLowerCase()];
  return guessed ? { mime: guessed, ...MEDIA_TYPES[guessed] } : null;
}

/**
 * Checks the shared files before anything is asked, so a file that can't
 * be posted is found out first.
 *
 * Args:
 *     files: From sharedFiles.
 *     maxMegabytes: The largest file allowed, in megabytes.
 *
 * Returns:
 *     One entry per file: { id, name, size, mime, extension, kind }.
 *
 * Raises:
 *     Error: Naming each file that can't be posted, and why.
 */
function checkMedia(files, maxMegabytes) {
  if (files.length > SETTINGS.maxMediaFiles) throw new Error(`That's ${files.length} files; a post can have at most ${SETTINGS.maxMediaFiles} (maxMediaFiles).`);
  const problems = [];
  const media = files.map((file, index) => {
    const name = String(file.name || `File ${index + 1}`);
    const type = mediaType(file);
    if (!type || (type.mime === "image/avif" && SETTINGS.removeLocation)) {
      const heic = /hei[cf]/i.test(`${file.type} ${name}`);
      const avif = /avif/i.test(`${file.type} ${name}`);
      problems.push(heic
        ? `${name} is a HEIC photo, which browsers can't show. In the camera's settings, choose JPEG (on some phones "Most compatible"), or share it from an app that converts it.`
        : avif
          ? `${name} is an AVIF photo, which this script can't check for location data. Share it as JPEG, PNG or WebP.`
          : `${name} isn't a photo, GIF or video the site can show (${file.type || "unknown type"}). These work: JPEG, PNG, WebP, GIF, MP4, WebM, MOV.`);
      return null;
    }
    if (typeof file.size === "number" && file.size > maxMegabytes * 1000000) {
      problems.push(`${name} is ${(file.size / 1000000).toFixed(1)} MB, over the ${maxMegabytes} MB limit (maxMediaMB). Shrink it first, for example with the gallery's editor.`);
    }
    return { id: file.id, name, size: file.size, ...type };
  });
  if (problems.length) throw new Error(problems.join("\n\n"));
  return media;
}

// -- Removing location and other metadata --
//
// The code between BEGIN and END is an exact copy of the same part of
// src/utils/removeLocation.js, which the site's build and git hook use too.
// Change it there, then copy it here (a test checks they match).

// BEGIN removeLocation (copied exactly into phone-posting/post-to-blog.js)

/** What each file type is, for files whose type comes from their bytes. */
const FILE_TYPES = {
  jpeg: { mime: "image/jpeg", extension: "jpg", kind: "photo" },
  png: { mime: "image/png", extension: "png", kind: "photo" },
  webp: { mime: "image/webp", extension: "webp", kind: "photo" },
  avif: { mime: "image/avif", extension: "avif", kind: "photo" },
  gif: { mime: "image/gif", extension: "gif", kind: "GIF" },
  mp4: { mime: "video/mp4", extension: "mp4", kind: "video" },
  mov: { mime: "video/quicktime", extension: "mov", kind: "video" },
  webm: { mime: "video/webm", extension: "webm", kind: "video" },
};

/**
 * Reads a whole number from binary text.
 *
 * Args:
 *     data: Binary text.
 *     index: Where the number starts.
 *     bytes: 2 or 4.
 *     little: true for little-endian (least significant byte first).
 *
 * Returns:
 *     The number.
 *
 * Raises:
 *     Error: If the number runs past the end of the data.
 */
function readNumber(data, index, bytes, little) {
  if (index < 0 || index + bytes > data.length) throw new Error("the file ends early");
  let value = 0;
  for (let offset = 0; offset < bytes; offset += 1) {
    value = value * 256 + data.charCodeAt(index + (little ? bytes - 1 - offset : offset));
  }
  return value;
}

/**
 * Writes a whole number as binary text.
 *
 * Args:
 *     value: The number.
 *     bytes: 2 or 4.
 *     little: true for little-endian.
 *
 * Returns:
 *     Binary text.
 */
function writeNumber(value, bytes, little) {
  const characters = [];
  for (let offset = bytes - 1; offset >= 0; offset -= 1) characters.push(String.fromCharCode(Math.floor(value / 256 ** offset) % 256));
  return (little ? characters.reverse() : characters).join("");
}

/**
 * Works out a file's type from its first bytes, whatever it's called.
 *
 * Args:
 *     data: The file, as binary text.
 *
 * Returns:
 *     "jpeg", "png", "webp", "gif", "mp4", "mov", "webm", "heif", "avif",
 *     or "" for anything else.
 */
function sniffType(data) {
  if (data.startsWith("\xff\xd8\xff")) return "jpeg";
  if (data.startsWith("\x89PNG\r\n\x1a\n")) return "png";
  if (data.startsWith("RIFF") && data.slice(8, 12) === "WEBP") return "webp";
  if (/^GIF8[79]a/.test(data.slice(0, 6))) return "gif";
  if (data.startsWith("\x1a\x45\xdf\xa3")) return "webm";
  if (data.slice(4, 8) === "ftyp") {
    const brand = data.slice(8, 12);
    if (/^(heic|heix|hevc|hevx|heim|heis|hevm|hevs|mif1|msf1)$/.test(brand)) return "heif";
    if (/^avi[fs]$/.test(brand)) return "avif";
    return brand === "qt  " ? "mov" : "mp4";
  }
  // Old QuickTime files may start with another box.
  if (/^(moov|mdat|wide|free|skip|pnot)$/.test(data.slice(4, 8))) return "mov";
  return "";
}

/**
 * Finds a JPEG's orientation in its EXIF block: the one detail kept, since
 * without it photos taken with the phone turned can show sideways.
 *
 * Args:
 *     exif: The EXIF block's content, starting "Exif\0\0".
 *
 * Returns:
 *     The orientation (1 to 8), or 1 when it isn't there or can't be read.
 */
function exifOrientation(exif) {
  try {
    const tiff = 6;
    const little = exif.slice(tiff, tiff + 2) === "II";
    const ifd = tiff + readNumber(exif, tiff + 4, 4, little);
    const count = readNumber(exif, ifd, 2, little);
    for (let entry = 0; entry < count; entry += 1) {
      const at = ifd + 2 + entry * 12;
      if (readNumber(exif, at, 2, little) === 0x0112) {
        const value = readNumber(exif, at + 8, 2, little);
        return value >= 1 && value <= 8 ? value : 1;
      }
    }
  } catch (error) {
    // An unreadable block: no orientation.
  }
  return 1;
}

/**
 * Makes a JPEG EXIF block holding only an orientation.
 *
 * Args:
 *     orientation: 2 to 8.
 *
 * Returns:
 *     The whole block (marker included), as binary text.
 */
function orientationBlock(orientation) {
  // Big-endian TIFF header, then one entry: tag 0x0112, SHORT, count 1.
  const tiff = "MM\x00\x2a" + writeNumber(8, 4) + writeNumber(1, 2) + writeNumber(0x0112, 2) + writeNumber(3, 2) + writeNumber(1, 4) + writeNumber(orientation, 2) + "\x00\x00" + writeNumber(0, 4);
  const exif = "Exif\x00\x00" + tiff;
  return "\xff\xe1" + writeNumber(exif.length + 2, 2) + exif;
}

/**
 * Names a JPEG metadata block, for the list of what was removed.
 *
 * Args:
 *     marker: The block's marker (0xe0 to 0xef, or 0xfe).
 *     content: Its content.
 *
 * Returns:
 *     A short name.
 */
function jpegBlockName(marker, content) {
  if (marker === 0xe1 && content.startsWith("Exif\x00")) return "EXIF (location, camera, time)";
  if (marker === 0xe1 && content.startsWith("http://ns.adobe.com/")) return "XMP";
  if (marker === 0xe2 && content.startsWith("MPF\x00")) return "extra pictures (MPF)";
  if (marker === 0xed) return "Photoshop/IPTC";
  if (marker === 0xfe) return "comment";
  return `APP${marker - 0xe0} data`;
}

/**
 * Removes a JPEG's metadata. Kept: the blocks that draw the picture, JFIF,
 * the color profile (ICC), Adobe's color block, and a non-upright
 * orientation. Dropped: every other APPn block (EXIF, XMP, IPTC, MPF,
 * makers' own), comments, and anything after the picture ends, like a
 * motion photo's video or an Ultra HDR photo's second image.
 *
 * Args:
 *     data: The JPEG, as binary text.
 *
 * Returns:
 *     { data, removed }: the cleaned JPEG, and names of what was removed.
 *
 * Raises:
 *     Error: If its layout can't be read.
 */
function cleanJpeg(data) {
  const parts = ["\xff\xd8"];
  const removed = [];
  let orientation = 1;
  let index = 2;
  for (;;) {
    if (index + 1 >= data.length) throw new Error("the file ends early");
    if (data.charCodeAt(index) !== 0xff) throw new Error("a block is out of place");
    const marker = data.charCodeAt(index + 1);
    if (marker === 0xff) {
      index += 1; // fill byte
      continue;
    }
    if (marker === 0xd9) {
      parts.push("\xff\xd9");
      if (index + 2 < data.length) removed.push("data after the picture (like a motion photo's video)");
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(data.slice(index, index + 2));
      index += 2;
      continue;
    }
    const length = readNumber(data, index + 2, 2, false);
    const end = index + 2 + length;
    if (length < 2) throw new Error("a block is out of place");
    if (end > data.length) throw new Error("the file ends early");
    const content = data.slice(index + 4, end);
    const isMetadata = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
    const keep = !isMetadata ||
      (marker === 0xe0 && content.startsWith("JFIF\x00")) ||
      (marker === 0xe2 && content.startsWith("ICC_PROFILE\x00")) ||
      (marker === 0xee && content.startsWith("Adobe"));
    if (keep) {
      parts.push(data.slice(index, end));
    } else {
      const isExif = marker === 0xe1 && content.startsWith("Exif\x00");
      const turn = isExif ? exifOrientation(content) : 1;
      if (orientation === 1) orientation = turn;
      // A block holding only the orientation (as this makes) isn't news.
      if (!isExif || data.slice(index, end) !== orientationBlock(turn)) removed.push(jpegBlockName(marker, content));
    }
    index = end;
    if (marker === 0xda) {
      // The scan's picture data, up to the next marker. Inside it, 0xff is
      // followed by 0x00 (a stuffed byte) or a restart marker (d0 to d7).
      let at = index;
      for (;;) {
        at = data.indexOf("\xff", at);
        if (at === -1 || at + 1 >= data.length) throw new Error("the file ends early");
        const next = data.charCodeAt(at + 1);
        if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) at += 2;
        else if (next === 0xff) at += 1;
        else break;
      }
      parts.push(data.slice(index, at));
      index = at;
    }
  }
  if (orientation !== 1) {
    // After JFIF's block when there is one, which must come first.
    const place = parts.length > 1 && parts[1].startsWith("\xff\xe0") ? 2 : 1;
    parts.splice(place, 0, orientationBlock(orientation));
  }
  return { data: parts.join(""), removed };
}

/** PNG chunks other than the critical ones (IHDR, PLTE, IDAT, IEND) that only describe how to show the picture. */
const PNG_KEEP = new Set(["tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "sBIT", "bKGD", "pHYs", "hIST", "sPLT", "cICP", "mDCV", "mDCv", "cLLI", "cLLi", "acTL", "fcTL", "fdAT"]);

/**
 * Removes a PNG's metadata. Kept: critical chunks and those that describe
 * color, transparency, size and animation. Dropped: EXIF, text (where XMP
 * and camera details go), time, unknown chunks, and anything after IEND.
 *
 * Args:
 *     data: The PNG, as binary text.
 *
 * Returns:
 *     { data, removed }.
 *
 * Raises:
 *     Error: If its layout can't be read.
 */
function cleanPng(data) {
  const parts = [data.slice(0, 8)];
  const removed = [];
  let index = 8;
  for (;;) {
    const length = readNumber(data, index, 4, false);
    const type = data.slice(index + 4, index + 8);
    const end = index + 12 + length;
    if (end > data.length) throw new Error("the file ends early");
    // A capital first letter marks a chunk the picture can't do without.
    const critical = type.charCodeAt(0) >= 0x41 && type.charCodeAt(0) <= 0x5a;
    if (critical || PNG_KEEP.has(type)) parts.push(data.slice(index, end));
    else removed.push(type === "eXIf" ? "EXIF (location, camera, time)" : /^(tEXt|iTXt|zTXt)$/.test(type) ? "text (XMP, camera)" : `${type} chunk`);
    index = end;
    if (type === "IEND") break;
  }
  if (index < data.length) removed.push("data after the picture");
  return { data: parts.join(""), removed };
}

/** WebP chunks that draw the picture or its color. */
const WEBP_KEEP = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF", "ICCP"]);

/**
 * Removes a WebP's metadata: every chunk but the picture, animation and
 * color profile ones, the matching flags, and anything after the file's
 * stated end.
 *
 * Args:
 *     data: The WebP, as binary text.
 *
 * Returns:
 *     { data, removed }.
 *
 * Raises:
 *     Error: If its layout can't be read.
 */
function cleanWebp(data) {
  const end = 8 + readNumber(data, 4, 4, true);
  if (end > data.length) throw new Error("the file ends early");
  const parts = [];
  const removed = [];
  let index = 12;
  while (index + 8 <= end) {
    const type = data.slice(index, index + 4);
    const size = readNumber(data, index + 4, 4, true);
    if (index + 8 + size > end) throw new Error("the file ends early");
    const next = Math.min(end, index + 8 + size + (size % 2));
    let chunk = data.slice(index, next);
    if (WEBP_KEEP.has(type)) {
      // VP8X's flags say which metadata chunks follow: EXIF is 8, XMP 4.
      if (type === "VP8X") chunk = chunk.slice(0, 8) + String.fromCharCode(chunk.charCodeAt(8) & ~0x0c) + chunk.slice(9);
      parts.push(chunk);
    } else {
      removed.push(type === "EXIF" ? "EXIF (location, camera, time)" : type === "XMP " ? "XMP" : `${type.trim()} chunk`);
    }
    index = next;
  }
  if (end < data.length) removed.push("data after the picture");
  const body = "WEBP" + parts.join("");
  return { data: "RIFF" + writeNumber(body.length, 4, true) + body, removed };
}

/**
 * Finds the end of a run of GIF sub-blocks (each a length byte, then that
 * many bytes, ending with a zero length).
 *
 * Args:
 *     data: The GIF, as binary text.
 *     index: Where the first length byte is.
 *
 * Returns:
 *     Where the run ends (after the zero).
 */
function gifBlocksEnd(data, index) {
  let at = index;
  for (;;) {
    if (at >= data.length) throw new Error("the file ends early");
    const size = data.charCodeAt(at);
    at += 1 + size;
    if (size === 0) return at;
  }
}

/**
 * Removes a GIF's metadata: comments, and application blocks other than
 * the one that makes it loop (XMP goes in one). Frames, timing and
 * looping are kept; anything after the end is dropped.
 *
 * Args:
 *     data: The GIF, as binary text.
 *
 * Returns:
 *     { data, removed }.
 *
 * Raises:
 *     Error: If its layout can't be read.
 */
function cleanGif(data) {
  let index = 13;
  const flags = data.charCodeAt(10);
  if (flags & 0x80) index += 3 * 2 ** ((flags & 7) + 1);
  const parts = [data.slice(0, index)];
  const removed = [];
  for (;;) {
    if (index >= data.length) throw new Error("the file ends early");
    const block = data.charCodeAt(index);
    if (block === 0x3b) {
      parts.push(";");
      if (index + 1 < data.length) removed.push("data after the picture");
      break;
    }
    let end;
    if (block === 0x2c) {
      // A frame: its descriptor, its own colors, then its picture data.
      end = index + 10;
      const frameFlags = data.charCodeAt(index + 9);
      if (frameFlags & 0x80) end += 3 * 2 ** ((frameFlags & 7) + 1);
      end = gifBlocksEnd(data, end + 1);
      parts.push(data.slice(index, end));
    } else if (block === 0x21) {
      const label = data.charCodeAt(index + 1);
      end = gifBlocksEnd(data, index + 2);
      const application = label === 0xff ? data.slice(index + 3, index + 14) : "";
      if (label === 0xf9 || label === 0x01 || application === "NETSCAPE2.0" || application === "ANIMEXTS1.0") parts.push(data.slice(index, end));
      else removed.push(label === 0xfe ? "comment" : application.startsWith("XMP") ? "XMP" : "application data");
    } else {
      throw new Error("a block is out of place");
    }
    index = end;
  }
  return { data: parts.join(""), removed };
}

/**
 * Lists the boxes inside part of an MP4 or MOV file.
 *
 * Args:
 *     data: The file, as binary text.
 *     start: Where the first box starts.
 *     end: Where the last box ends.
 *
 * Returns:
 *     [{ type, start, end, header }]: header is the size of the box's own
 *     header (8, or 16 for a 64-bit size).
 *
 * Raises:
 *     Error: If a box runs past the end.
 */
function boxesIn(data, start, end) {
  const boxes = [];
  let index = start;
  while (index + 8 <= end) {
    let size = readNumber(data, index, 4, false);
    let header = 8;
    if (size === 1) {
      size = readNumber(data, index + 8, 4, false) * 4294967296 + readNumber(data, index + 12, 4, false);
      header = 16;
    } else if (size === 0) {
      size = end - index; // to the end
    }
    if (size < header || index + size > end) throw new Error("a box is out of place");
    boxes.push({ type: data.slice(index + 4, index + 8), start: index, end: index + size, header });
    index += size;
  }
  return boxes;
}

/** The UUID of an XMP box in MP4 files. */
const XMP_UUID = "\xbe\x7a\xcf\xcb\x97\xa9\x42\xe8\x9c\x71\x99\x94\x91\xe3\xaf\xac";

/**
 * Removes the metadata from an MP4 or MOV video without changing its size
 * or layout: each metadata box ("udta", "meta", XMP) is renamed "free",
 * which players skip, and filled with zeros. These hold the location
 * (Android's "©xyz" and "loci", Apple's "com.apple.quicktime.location"),
 * camera details and titles; the picture, sound, rotation and recording
 * date are elsewhere and kept.
 *
 * Args:
 *     data: The video, as binary text.
 *
 * Returns:
 *     { data, removed }.
 *
 * Raises:
 *     Error: If its layout can't be read.
 */
function cleanMp4(data) {
  const changes = [];
  const removed = [];
  const containers = new Set(["moov", "trak", "mdia", "minf", "stbl", "edts", "dinf", "mvex"]);
  const walk = (boxes) => {
    for (const box of boxes) {
      const isXmp = box.type === "XMP_" || (box.type === "uuid" && data.slice(box.start + box.header, box.start + box.header + 16) === XMP_UUID);
      if (box.type === "udta" || box.type === "meta" || box.type === "loci" || box.type === "\xa9xyz" || isXmp) {
        const content = data.slice(box.start + box.header, box.end);
        if (/\xa9xyz|loci|location/.test(content) || box.type === "loci" || box.type === "\xa9xyz") removed.push("location");
        removed.push(isXmp ? "XMP" : `video details (${box.type.replace("\xa9", "©")})`);
        changes.push([box.start + 4, "free"], [box.start + box.header, "\x00".repeat(box.end - box.start - box.header)]);
      } else if (containers.has(box.type)) {
        walk(boxesIn(data, box.start + box.header, box.end));
      }
    }
  };
  walk(boxesIn(data, 0, data.length));
  if (!changes.length) return { data, removed };
  const parts = [];
  let index = 0;
  for (const [start, replacement] of changes) {
    parts.push(data.slice(index, start), replacement);
    index = start + replacement.length;
  }
  parts.push(data.slice(index));
  return { data: parts.join(""), removed };
}

/**
 * Removes location and other metadata from a photo, GIF or video, by what
 * its bytes say it is. WebM files are kept as they are: phones don't write
 * a location into them.
 *
 * Args:
 *     data: The file, as binary text.
 *
 * Returns:
 *     { type, data, removed }: the type (see sniffType), the cleaned file,
 *     and names of what was removed, without repeats.
 *
 * Raises:
 *     Error: If it's a type that can't be checked (HEIC, AVIF, unknown) or
 *         its layout can't be read; the message completes "<name> ...".
 */
function removeLocation(data) {
  const type = sniffType(data);
  if (type === "heif") throw new Error("is a HEIC/HEIF photo, which browsers can't show");
  if (type === "avif") throw new Error("is an AVIF image, which can't be checked for location data");
  if (!type) throw new Error("isn't a photo, GIF or video that can be checked for location data");
  const cleaners = { jpeg: cleanJpeg, png: cleanPng, webp: cleanWebp, gif: cleanGif, mp4: cleanMp4, mov: cleanMp4 };
  let result;
  try {
    result = cleaners[type] ? cleaners[type](data) : { data, removed: [] };
  } catch (error) {
    throw new Error(`couldn't be checked for location data (${error.message})`);
  }
  return { type, data: result.data, removed: [...new Set(result.removed)] };
}

// END removeLocation

/**
 * Reads a shared file, removes its location and other metadata (unless
 * removeLocation is off), and gives it as Base64. The app reads files as
 * text, so it's read as ISO-8859-1, where each byte is one character and
 * nothing is changed. The file's type is taken from its bytes, and the
 * item is updated to match, so a photo shared as a GIF is still cleaned
 * and named as a photo.
 * Docs: https://http-shortcuts.rmy.ch/scripting (getDirectory, readFile)
 *
 * Args:
 *     item: From checkMedia (its mime, extension and kind may be changed).
 *     maxMegabytes: The largest file allowed, in megabytes.
 *
 * Returns:
 *     { base64, bytes, removed }: the file's Base64 and size, and names of
 *     what was removed.
 *
 * Raises:
 *     Error: If it can't be read, is too big, doesn't come through as
 *         bytes (which would save a broken file), or can't be checked.
 */
function readMedia(item, maxMegabytes) {
  let binary;
  try {
    binary = String(getDirectory().readFile(item.id, "ISO-8859-1"));
  } catch (error) {
    throw new Error(`${item.name} couldn't be read (${error && error.message ? error.message : error}). Share it again.`);
  }
  if (binary.length > maxMegabytes * 1000000) {
    throw new Error(`${item.name} is ${(binary.length / 1000000).toFixed(1)} MB, over the ${maxMegabytes} MB limit (maxMediaMB).`);
  }
  const intact = (typeof item.size !== "number" || binary.length === item.size) && !/[^\x00-\xff]/.test(binary);
  if (!intact) {
    throw new Error(`${item.name} didn't come through from the app byte for byte, so it would be saved broken. Nothing was saved. Please report this, with the app's version (see README.md).`);
  }
  let result;
  if (SETTINGS.removeLocation) {
    try {
      result = removeLocation(binary);
    } catch (error) {
      throw new Error(`${item.name} ${error.message}, so it wasn't posted. Share it as a JPEG, PNG, WebP, GIF, MP4 or MOV; if it is one, save it again from the gallery and share that copy.`);
    }
  } else {
    result = { type: sniffType(binary), data: binary, removed: [] };
    if (result.type === "heif" || !FILE_TYPES[result.type]) throw new Error(`${item.name} isn't a photo, GIF or video the site can show.`);
  }
  Object.assign(item, FILE_TYPES[result.type]);
  return { base64: base64FromBinary(result.data), bytes: result.data.length, removed: result.removed };
}

/**
 * Makes a relative link from a folder to a file, like "../assets/a.jpg".
 *
 * Args:
 *     fromFolder: The folder the link is in, like "blog-micro/2026".
 *     toPath: The file, like "blog-micro/assets/a.jpg".
 *
 * Returns:
 *     The link, starting with "./" or "../".
 */
function relativeLink(fromFolder, toPath) {
  const from = fromFolder.split("/").filter(Boolean);
  const to = toPath.split("/").filter(Boolean);
  let shared = 0;
  while (shared < from.length && shared < to.length - 1 && from[shared] === to[shared]) shared += 1;
  const ups = from.length - shared;
  return `${ups ? "../".repeat(ups) : "./"}${to.slice(shared).join("/")}`;
}

/**
 * Makes the Markdown that shows a photo, GIF or video in the post. Photos
 * and GIFs are Markdown images, which Docusaurus copies into the site and
 * the cross-posting plugin attaches to Mastodon and Bluesky copies. Videos
 * are a <video> element, with the file brought in by require() the way
 * Docusaurus's docs show for files in JSX.
 * Docs: https://docusaurus.io/docs/markdown-features/assets
 *
 * Args:
 *     item: From checkMedia, with its description ("" for none).
 *     link: The relative link to the file, from relativeLink.
 *
 * Returns:
 *     The Markdown.
 */
function mediaMarkdown(item, link) {
  if (item.kind === "video") {
    // A JavaScript string inside {}, so any quote or bracket is safe.
    const label = item.description ? ` aria-label={${JSON.stringify(item.description)}}` : "";
    return `<video controls playsInline preload="metadata" src={require(${JSON.stringify(link)}).default}${label}></video>`;
  }
  const alt = mdxSafe(item.description.replace(/[\\[\]]/g, (character) => `\\${character}`));
  return `![${alt}](${link})`;
}

/**
 * Names a post's media files after the post, like
 * "blog-micro/assets/2026-12-05-slug-1.jpg", and makes the Markdown for
 * each, linked from the post's file.
 *
 * Args:
 *     media: From checkMedia, with descriptions.
 *     blog: The blog.
 *     settings: The blog's settings.
 *     postPath: The post's path in the repository.
 *     slug: The post's slug.
 *     time: From timeParts.
 *
 * Returns:
 *     { paths, markdown }: each file's path in the repository, and its
 *     Markdown, in the order shared.
 */
function placeMedia(media, blog, settings, postPath, slug, time) {
  const folder = `${blog.folder}/${String(settings.mediaFolder || "assets").replace(/^\/+|\/+$/g, "")}`;
  const postFolder = postPath.split("/").slice(0, -1).join("/");
  // ".full" tells the site's build not to shrink the photo.
  const paths = media.map((item, index) => `${folder}/${time.dayOnly}-${slug}-${index + 1}${item.fullSize ? ".full" : ""}.${item.extension}`);
  const markdown = media.map((item, index) => mediaMarkdown(item, relativeLink(postFolder, paths[index])));
  return { paths, markdown };
}

/**
 * Describes the shared media in a few words, like "2 photos, 1 video".
 *
 * Args:
 *     media: From checkMedia.
 *
 * Returns:
 *     The description, or "" for none.
 */
function mediaSummary(media) {
  const counts = {};
  for (const item of media) counts[item.kind] = (counts[item.kind] || 0) + 1;
  return Object.entries(counts).map(([kind, count]) => `${count} ${kind}${count === 1 ? "" : "s"}`).join(", ");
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
 * Makes the address of GitHub's editor for a file, to change it in the
 * browser (or the GitHub app, if it opens github.com links).
 *
 * Args:
 *     path: The file's path in the repository.
 *     branch: The branch it's on.
 *
 * Returns:
 *     Like https://github.com/owner/repo/edit/main/blog/post.md.
 */
function githubEditUrl(path, branch) {
  const api = SETTINGS.githubApiUrl.replace(/\/+$/, "");
  // github.com's API is api.github.com; GitHub Enterprise Server's is
  // https://host/api/v3.
  const web = api === "https://api.github.com" ? "https://github.com" : api.replace(/\/api\/v3$/, "");
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  return `${web}/${SETTINGS.repository}/edit/${encodeURIComponent(branch)}/${encoded}`;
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

/**
 * Makes the address of a branch's reference, keeping the "/" in names
 * like "phone-post/2026-12-05-slug".
 *
 * Args:
 *     branch: The branch's name.
 *     single: true for "/git/ref/..." (reading), false for "/git/refs/..."
 *         (updating).
 *
 * Returns:
 *     The full address.
 */
function branchRefUrl(branch, single) {
  return githubUrl(`/git/${single ? "ref" : "refs"}/heads/${branch.split("/").map(encodeURIComponent).join("/")}`);
}

/**
 * Sends a file's bytes to GitHub as a "blob", ready to be put in a commit.
 * Safe to repeat: the same bytes always make the same blob.
 * Docs: https://docs.github.com/en/rest/git/blobs#create-a-blob
 *
 * Args:
 *     base64: The file's Base64.
 *     token: The GitHub token.
 *
 * Returns:
 *     The blob's sha.
 *
 * Raises:
 *     Error: With a plain explanation, if GitHub doesn't take it.
 */
function uploadBlob(base64, token) {
  const result = requestWithRetries(githubUrl("/git/blobs"), {
    method: "POST",
    headers: githubHeaders(token, false),
    body: JSON.stringify({ content: base64, encoding: "base64" }),
  });
  const blob = result.status === "success" ? jsonOf(result) : null;
  if (!blob || !blob.sha) throw new Error(githubProblem(result));
  return blob.sha;
}

/**
 * Reads the commit a branch points at.
 *
 * Args:
 *     branch: The branch.
 *     token: The GitHub token.
 *
 * Returns:
 *     { sha } or { problem }.
 */
function branchHead(branch, token) {
  const result = requestWithRetries(branchRefUrl(branch, true), { headers: githubHeaders(token, false) });
  const reference = result.status === "success" ? jsonOf(result) : null;
  if (reference && reference.object && reference.object.sha) return { sha: reference.object.sha };
  return { problem: githubProblem(result) };
}

/**
 * Saves several files in one commit (so the site rebuilds once, and a
 * post is never saved without its photos): a tree with the files on top of
 * the branch's last commit, a commit of it, then the branch moved to it.
 * If someone else saved to the branch meanwhile, it starts again from
 * theirs; if the answer to the move is lost, it checks whether the first
 * file (the post) is there, so nothing is saved twice.
 * Docs: https://docs.github.com/en/rest/git/trees#create-a-tree
 *       https://docs.github.com/en/rest/git/commits#create-a-commit
 *       https://docs.github.com/en/rest/git/refs#update-a-reference
 *
 * Args:
 *     files: [{ path, content }] for text, or [{ path, sha }] for a blob.
 *     message: The commit message.
 *     branch: The branch.
 *     token: The GitHub token.
 *
 * Returns:
 *     "saved", or { problem, unsure } with a plain explanation.
 */
function commitFiles(files, message, branch, token) {
  const headers = githubHeaders(token, false);
  let result;
  for (let attempt = 1; attempt <= READ_ATTEMPTS; attempt += 1) {
    const head = branchHead(branch, token);
    if (head.problem) return { problem: head.problem };
    result = requestWithRetries(githubUrl(`/git/commits/${head.sha}`), { headers });
    const parent = result.status === "success" ? jsonOf(result) : null;
    if (!parent || !parent.tree || !parent.tree.sha) return { problem: githubProblem(result) };
    const entries = files.map((file) => ({ path: file.path, mode: "100644", type: "blob", ...(file.sha ? { sha: file.sha } : { content: file.content }) }));
    result = requestWithRetries(githubUrl("/git/trees"), { method: "POST", headers, body: JSON.stringify({ base_tree: parent.tree.sha, tree: entries }) });
    const tree = result.status === "success" ? jsonOf(result) : null;
    if (!tree || !tree.sha) return { problem: githubProblem(result) };
    result = requestWithRetries(githubUrl("/git/commits"), { method: "POST", headers, body: JSON.stringify({ message, tree: tree.sha, parents: [head.sha] }) });
    const commit = result.status === "success" ? jsonOf(result) : null;
    if (!commit || !commit.sha) return { problem: githubProblem(result) };
    result = sendHttpRequest(branchRefUrl(branch, false), { method: "PATCH", headers, body: JSON.stringify({ sha: commit.sha, force: false }) });
    if (result.status === "success") return "saved";
    if (result.status === "httpError" && result.response.statusCode === 422) {
      // Usually the branch moved on meanwhile: try again on top of it. If it
      // didn't move, GitHub refused for another reason, like a protected
      // branch, and trying again won't help.
      const now = branchHead(branch, token);
      if (now.sha && now.sha !== head.sha) continue;
      return { problem: `GitHub wouldn't add the post to ${branch} (${String(result.response.body || "").slice(0, 200)}). If the branch is protected, set openPullRequest to true.` };
    }
    if (!isPassing(result) && result.response.statusCode !== 409) break;
    pause(1500 * attempt);
    // The answer may have been lost after the post was saved: check before
    // saving again, so nothing is saved twice (or overwritten, if something
    // else, like the cross-posting workflow, changed it since).
    const now = branchHead(branch, token);
    if (now.sha === commit.sha) return "saved";
    const exists = now.problem ? null : fileExists(files[0].path, branch, token);
    if (exists === true) return "saved";
    if (exists === null) return { problem: `${githubProblem(result)} It isn't clear whether the post was saved.`, unsure: true };
  }
  return { problem: githubProblem(result) };
}

/**
 * Saves a post with its photos, GIFs and videos, in one commit, unless a
 * file with one of their names exists already.
 *
 * Args:
 *     postPath: The post's path.
 *     content: The post's text.
 *     media: [{ path, sha }] for each media file, already uploaded.
 *     message: The commit message.
 *     branch: The branch.
 *     token: The GitHub token.
 *
 * Returns:
 *     "saved", "taken", or { problem, unsure }.
 */
function savePostWithMedia(postPath, content, media, message, branch, token) {
  for (const path of [postPath, ...media.map((file) => file.path)]) {
    const exists = fileExists(path, branch, token);
    if (exists === true) return "taken";
    if (exists === null) return { problem: "Couldn't ask GitHub whether the post's name is free. Check the connection and try again." };
  }
  return commitFiles([{ path: postPath, content }, ...media], message, branch, token);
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
  const keys = ["templateFile", "whenNoTemplate", "defaultFrontMatter", "fileName", "fields", "dateFormat", "timestampFields", "askTitle", "askTags", "askDraft", "escapeMdx", "mediaFolder", "askDescriptions", "fullSizePhotos"];
  const merged = {};
  for (const key of keys) {
    const own = blog[key];
    const perBlog = (BLOG_SETTINGS[blog.folder] || {})[key];
    merged[key] = perBlog !== undefined ? perBlog : own !== undefined ? own : SETTINGS[key];
  }
  return merged;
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
 * Works out a post's address on the site, the way the site makes it:
 * "dateless" (the blog's address plus the file name without its date, as
 * the blog list says) or Docusaurus's own dated addresses
 * (/route/YYYY/MM/DD/folders/name).
 * Docs: https://docusaurus.io/docs/blog#blog-post-date
 *
 * Args:
 *     list: The blog list ({ siteUrl, baseUrl }).
 *     blog: The blog ({ route, addresses }).
 *     relativePath: The file's path inside the blog's folder.
 *
 * Returns:
 *     The address; the blog's address when it can't be worked out; "" when
 *     the blog's address isn't known.
 */
function postAddress(list, blog, relativePath) {
  if (typeof blog.route !== "string") return "";
  const site = (list.siteUrl || SETTINGS.siteUrl).replace(/\/+$/, "");
  const base = `/${String(list.baseUrl || "/").replace(/^\/+|\/+$/g, "")}`.replace(/\/$/, "");
  const blogUrl = `${site}${base}${blog.route ? `/${blog.route}` : ""}`;
  const withoutExtension = relativePath.replace(/(?:\/index)?\.mdx?$/i, "");
  if (blog.addresses === "dateless") {
    const name = withoutExtension.split("/").pop().replace(/^\d{4}-\d{1,2}-\d{1,2}[-_ ]?/, "");
    return name ? `${blogUrl}/${name}` : blogUrl;
  }
  const match = /^(.*?)(\d{4})[-/](\d{2})[-/](\d{2})[-/]?(.*)$/.exec(withoutExtension);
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

// Shared photos, GIFs and videos: checked first, so a file that can't be
// posted is found out before anything is typed.
let media = [];
try {
  media = checkMedia(sharedFiles(), SETTINGS.maxMediaMB);
} catch (error) {
  stop(error.message);
}
const mediaWords = mediaSummary(media);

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

// 2. The text: shared text to check or edit, or typed now. With photos or
// videos, it may be left blank.
const text = ask(media.length ? `Post to ${blog.label} (with ${mediaWords}; text optional):` : `Post to ${blog.label}:`, sharedText);
if (!text && !media.length) stop("The post has no text.");

// 3. Optional details. Blank means none; Cancel stops without posting.
const title = settings.askTitle ? oneLine(ask("Title (leave blank for none)", "")) : "";
const tags = settings.askTags ? tagList(ask("Tags, separated by commas (or leave blank)", "")) : [];
let draft = false;
if (settings.askDraft) {
  const how = choose("Publish now, or save as a draft (not shown on the site)?", "Publish?", ["Publish", "Save as draft"]);
  if (how === -1) abort();
  draft = how === 1;
}
media.forEach((item, index) => {
  const which = media.length > 1 ? ` ${index + 1} of ${media.length}` : "";
  item.description = settings.askDescriptions ? oneLine(ask(`Describe the ${item.kind}${which} (${item.name}) for people who can't see it, or leave blank`, "")) : "";
});
const photos = media.filter((item) => item.kind === "photo");
let fullSize = settings.fullSizePhotos === "always";
if (photos.length && settings.fullSizePhotos !== "always" && settings.fullSizePhotos !== "never") {
  const these = photos.length === 1 ? "the photo" : `the ${photos.length} photos`;
  const size = choose(`Let the site shrink ${these} to 1600 pixels wide, or keep full size and quality?`, "Photo size", ["Shrink for the web", "Keep full size"]);
  if (size === -1) abort();
  fullSize = size === 1;
}
photos.forEach((item) => {
  item.fullSize = fullSize;
});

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
const baseSlug = slugFrom(title || text, SETTINGS.slugWords, time);
const relativePathFor = (slug) => fillPlaceholders(settings.fileName, { ...time, slug });
// The file links to its media by name, so it's made for each name tried.
const postFor = (slug) => {
  const path = `${blog.folder}/${relativePathFor(slug)}`;
  const placed = placeMedia(media, blog, settings, path, slug, time);
  return { path, mediaPaths: placed.paths, file: buildFile(template, { title, tags, draft, text, time, media: placed.markdown }, settings) };
};
saveMemory(memory); // remember the list and template for next time

if (SETTINGS.dryRun) {
  // Each file's start, to check on the phone that files come through intact
  // (a JPEG's Base64 starts "/9j/", a PNG's "iVBOR", a GIF's "R0lG", an
  // MP4's usually "AAAA"), and what was removed from it. Files are read
  // first: their real types decide their names.
  const reads = media.map((item) => {
    try {
      return readMedia(item, SETTINGS.maxMediaMB);
    } catch (error) {
      return { problem: error.message };
    }
  });
  const first = postFor(baseSlug);
  const checks = reads.map((read, index) => {
    if (read.problem) return read.problem;
    const removed = read.removed.length ? `removed: ${read.removed.join(", ")}` : SETTINGS.removeLocation ? "no location or other metadata found" : "removeLocation is off: kept as is";
    return `${first.mediaPaths[index]}: ${media[index].mime}, ${read.bytes} bytes, starts ${read.base64.slice(0, 12)}; ${removed}`;
  });
  stop([...checks, checks.length ? "" : null, first.path, "", first.file].filter((line) => line !== null).join("\n"), "Dry run: nothing saved");
}

// 5. Last check: this goes public (and to Mastodon and Bluesky, if set up).
const preview = text.length > 280 ? `${text.slice(0, 280)}…` : text;
if (SETTINGS.confirmBeforePosting) {
  const details = [blog.label, title ? `Title: ${title}` : "No title", tags.length ? `Tags: ${tags.join(", ")}` : "No tags", mediaWords ? `With ${mediaWords}` : "", draft ? "Draft" : "", ...notes];
  const summary = [...details.filter(Boolean), "", preview].join("\n");
  if (choose(summary, "Post this?", ["Post", "Cancel"]) !== 0) abort();
}

/**
 * Stops after a failed save, keeping what can be kept: a post without
 * media is kept for the next run; media can't be kept (an app variable
 * holds 30,000 characters), so only the text is, on the clipboard.
 *
 * Args:
 *     outcome: { problem, unsure }.
 *     path: The post's path.
 *     content: The post's file.
 *     branch: The branch it was saved to.
 */
function stopUnsaved(outcome, path, content, branch) {
  let kept = false;
  if (!media.length) {
    memory.unsent = {
      path,
      content,
      message: fillPlaceholders(SETTINGS.commitMessage, { slug: baseSlug, blog: blog.label }),
      branch,
      blog: blog.label,
      when: `${time.dayOnly} ${time.hour}:${time.minute}`,
      preview: text.length > 200 ? `${text.slice(0, 200)}…` : text,
    };
    // Safe even when it's unclear whether it was saved: sending it again
    // finds it already there and stops, so it's never posted twice.
    kept = saveMemory(memory);
  }
  try {
    copyToClipboard(text);
  } catch (error) {
    // The clipboard is only a second copy.
  }
  const check = outcome.unsure ? " Check GitHub before posting it again, so it isn't posted twice." : "";
  const where = media.length
    ? `Photos and videos can't be kept for later: share them to Post again.${check}`
    : kept
      ? "It's kept: tap the button again later to send it (if it was saved after all, that's noticed and it isn't posted twice)."
      : `It couldn't be kept (too long, or no ${SETTINGS.memoryVariable} variable).${check}`;
  stop(`${outcome.problem}\n\n${where}${text ? " The text is also on your clipboard." : ""}`);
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
// Media goes to GitHub first, one file at a time, so only one is held in
// memory at once. Files not used in a commit are dropped by GitHub.
const blobs = [];
for (const item of media) {
  try {
    blobs.push(uploadBlob(readMedia(item, SETTINGS.maxMediaMB).base64, token));
  } catch (error) {
    stopUnsaved({ problem: `${item.name} couldn't be sent. ${error.message}` }, "", "", saveBranch);
  }
}
let post = postFor(baseSlug);
let outcome;
for (let attempt = 1; attempt <= MAX_NAME_ATTEMPTS; attempt += 1) {
  const slug = attempt === 1 ? baseSlug : `${baseSlug}-${attempt}`;
  post = postFor(slug);
  const message = fillPlaceholders(SETTINGS.commitMessage, { slug, blog: blog.label });
  outcome = media.length
    ? savePostWithMedia(post.path, post.file, post.mediaPaths.map((path, index) => ({ path, sha: blobs[index] })), message, saveBranch, token)
    : saveFile(post.path, post.file, message, saveBranch, token);
  if (outcome !== "taken") break;
  // Often a second tap of the same post; posting it twice would also
  // cross-post it twice.
  if (attempt === 1 && choose(`A ${blog.label} post named "${baseSlug}" already exists today. Is this a different post?`, "Already posted?", ["Post anyway", "Cancel"]) !== 0) abort();
}
if (outcome === "taken") stop(`The names "${baseSlug}" to "${baseSlug}-${MAX_NAME_ATTEMPTS}" are all taken today. Add a title, which names the file.`);
if (outcome !== "saved") stopUnsaved(outcome, post.path, post.file, saveBranch);
const relativePath = post.path.slice(blog.folder.length + 1);

// 7. Done.
let pullRequest = "";
if (SETTINGS.openPullRequest) {
  pullRequest = openPullRequest(saveBranch, branch, `Post to ${blog.label}: ${title || baseSlug}`, token);
  if (!pullRequest) stop(`The post is saved on the branch ${saveBranch}, but the pull request couldn't be opened. Open it on GitHub.`, "Almost posted");
}
// "Edit" opens the file in GitHub's editor, to fix or add to it right away.
const editUrl = githubEditUrl(post.path, saveBranch);
const address = postAddress(list, blog, relativePath);
const message = pullRequest
  ? `Saved, and a pull request is open: ${pullRequest}\nIt's published when the pull request is merged.`
  : draft
    ? `Saved to ${blog.label} as a draft.`
    : `Posted to ${blog.label}. It will be on the site once the site has rebuilt, usually in a few minutes${address ? `, at ${address}` : ""}.`;
if (choose(message, draft ? "Saved" : "Posted", ["Edit on GitHub", "Done"]) === 0) openUrl(editUrl);

})();
