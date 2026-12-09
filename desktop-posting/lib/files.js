/**
 * Holds the photos, GIFs and videos given to the app (on the command
 * line, through "Send to", or dropped on its window), the way the phone
 * app holds files shared to the button.
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");

/**
 * The largest file the app takes in, in bytes. The script has its own,
 * smaller limit (maxMediaMB); this one only keeps a huge file from filling
 * the computer's memory before the script can refuse it.
 */
const MAX_INPUT_BYTES = 200 * 1000 * 1000;

/** File types by extension. HEIC and AVIF are named so the script can refuse them by name. */
const TYPES_BY_EXTENSION = Object.freeze({
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  heic: "image/heic",
  heif: "image/heif",
  mp4: "video/mp4",
  m4v: "video/x-m4v",
  mov: "video/quicktime",
  webm: "video/webm",
});

/** Extensions of text files, whose text becomes the post's text. */
const TEXT_EXTENSIONS = Object.freeze(["md", "markdown", "txt"]);

/**
 * Gets a file name's extension.
 *
 * Args:
 *     name: A file name or path.
 *
 * Returns:
 *     The extension, in lowercase and without the dot ("" for none).
 */
function extensionOf(name) {
  return path.extname(String(name)).slice(1).toLowerCase();
}

/**
 * Guesses a file's type from its name.
 *
 * Args:
 *     name: A file name.
 *
 * Returns:
 *     Its MIME type, or "" when unknown (the script then judges it).
 */
function mediaTypeFromName(name) {
  return TYPES_BY_EXTENSION[extensionOf(name)] || "";
}

/**
 * Tells whether a file holds a post's text rather than media.
 *
 * Args:
 *     name: A file name.
 *
 * Returns:
 *     true for .md, .markdown and .txt files.
 */
function isTextFile(name) {
  return TEXT_EXTENSIONS.includes(extensionOf(name));
}

/**
 * Checks a file isn't too big to take in.
 *
 * Args:
 *     name: Its name, for the message.
 *     size: Its size in bytes.
 *
 * Raises:
 *     Error: If it's over MAX_INPUT_BYTES.
 */
function checkInputSize(name, size) {
  if (size > MAX_INPUT_BYTES) {
    throw new Error(`${name} is ${(size / 1e6).toFixed(0)} MB, too big to post (the most is ${MAX_INPUT_BYTES / 1e6} MB, and the script's own limit, maxMediaMB, is lower).`);
  }
}

/**
 * Reads the files named on the command line.
 *
 * Args:
 *     paths: File paths.
 *
 * Returns:
 *     { media: [{ name, type, bytes }], texts: [string] }, in the order
 *     given.
 *
 * Raises:
 *     Error: If a file can't be read or is too big.
 */
function readInputFiles(paths) {
  const media = [];
  const texts = [];
  for (const filePath of paths) {
    const name = path.basename(filePath);
    checkInputSize(name, fs.statSync(filePath).size);
    if (isTextFile(name)) texts.push(fs.readFileSync(filePath, "utf8"));
    else media.push({ name, type: mediaTypeFromName(name), bytes: fs.readFileSync(filePath) });
  }
  return { media, texts };
}

/**
 * Makes a holder for the files of one post.
 *
 * Returns:
 *     { add({ name, type, bytes }) -> id, list() -> the script's
 *     selectedFiles ({ id, name, type, size }), get(id) -> the file or
 *     undefined, read(id, encoding) -> its bytes as text, clear() }.
 */
function createFileStore() {
  const files = new Map();
  let count = 0;
  return {
    add({ name, type, bytes }) {
      checkInputSize(name, bytes.length);
      count += 1;
      const id = `file-${count}`;
      files.set(id, { id, name, type: type || mediaTypeFromName(name), bytes });
      return id;
    },
    list() {
      return [...files.values()].map(({ id, name, type, bytes }) => ({ id, name, type, size: bytes.length }));
    },
    get(id) {
      return files.get(id);
    },
    read(id, encoding) {
      const file = files.get(id);
      if (!file) throw new Error(`no such file: ${id}`);
      // ISO-8859-1 keeps one character per byte, as the script expects.
      return file.bytes.toString(encoding === "ISO-8859-1" ? "latin1" : "utf8");
    },
    clear() {
      files.clear();
    },
  };
}

module.exports = { MAX_INPUT_BYTES, extensionOf, mediaTypeFromName, isTextFile, checkInputSize, readInputFiles, createFileStore };
