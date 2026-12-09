/**
 * Reads and writes the app's own files (settings, token, remembered
 * draft), and stands in for the phone app's variables.
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");

/** The phone app's variable names, as the script's SETTINGS name them. */
const VARIABLES = Object.freeze({ token: "githubToken", sharedText: "sharedText", memory: "postingMemory" });

/**
 * Settings that name the phone app's variables. On the computer the
 * variables are fixed, so these can't be changed.
 */
const FIXED_SETTINGS = Object.freeze(["tokenVariable", "sharedTextVariable", "memoryVariable"]);

/** The environment variable that can hold the GitHub token. */
const TOKEN_ENV = "BLOG_POST_TOKEN";

/**
 * Tells whether a value is a plain object, like {} from JSON.
 *
 * Args:
 *     value: Any value.
 *
 * Returns:
 *     true for an object that isn't null or an array.
 */
function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Reads a JSON file.
 *
 * Args:
 *     file: Its path.
 *     fallback: What to return when it doesn't exist.
 *
 * Returns:
 *     The parsed value, or fallback.
 *
 * Raises:
 *     Error: If it exists but isn't valid JSON, naming the file.
 */
function readJsonFile(file, fallback) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${file} isn't valid JSON (${error.message}). Fix or delete it.`);
  }
}

/**
 * Writes a file in one step: a half-written file is never left, even if
 * the computer stops partway. Only the person's account can read it.
 *
 * Args:
 *     file: Its path (its folder is made if needed).
 *     text: What to write.
 */
function writeFileAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, text, { mode: 0o600 });
  fs.renameSync(temporary, file);
}

/**
 * Reads settings.json: { "settings": {...}, "blogSettings": {...} }, both
 * optional, with the same names as SETTINGS and BLOG_SETTINGS in the
 * phone's script.
 *
 * Args:
 *     file: settings.json's path.
 *
 * Returns:
 *     { settings, blogSettings }, empty when the file doesn't exist.
 *
 * Raises:
 *     Error: If the file isn't laid out like that, or changes a fixed
 *         setting.
 */
function loadSettings(file) {
  const data = readJsonFile(file, {});
  const settings = data.settings === undefined ? {} : data.settings;
  const blogSettings = data.blogSettings === undefined ? {} : data.blogSettings;
  if (!isPlainObject(data) || !isPlainObject(settings) || !isPlainObject(blogSettings)) {
    throw new Error(`${file} should look like { "settings": { ... }, "blogSettings": { ... } }.`);
  }
  const fixed = FIXED_SETTINGS.filter((name) => name in settings);
  if (fixed.length) throw new Error(`${file} sets ${fixed.join(", ")}, which the desktop app doesn't use. Remove it.`);
  return { settings, blogSettings };
}

/**
 * Tells whether a file can be read by other accounts on this computer.
 * Windows keeps each account's app settings folder private, so it's only
 * checked elsewhere.
 *
 * Args:
 *     mode: The file's mode, from fs.statSync.
 *     platform: Like process.platform.
 *
 * Returns:
 *     true when others could read it.
 */
function isReadableByOthers(mode, platform = process.platform) {
  return platform !== "win32" && (mode & 0o077) !== 0;
}

/**
 * Finds the GitHub token: the BLOG_POST_TOKEN environment variable, or
 * else the token file.
 *
 * Args:
 *     tokenFile: The token file's path.
 *     env: The environment variables.
 *     platform: Like process.platform.
 *
 * Returns:
 *     The token, or "" when there's none.
 *
 * Raises:
 *     Error: If the token file can be read by other accounts.
 */
function readToken(tokenFile, env = process.env, platform = process.platform) {
  if (env[TOKEN_ENV] && env[TOKEN_ENV].trim()) return env[TOKEN_ENV].trim();
  let stat;
  try {
    stat = fs.statSync(tokenFile);
  } catch (error) {
    if (error.code === "ENOENT") return "";
    throw error;
  }
  if (isReadableByOthers(stat.mode, platform)) {
    throw new Error(`Other accounts on this computer can read ${tokenFile}. Make it yours only with: chmod 600 "${tokenFile}"`);
  }
  return fs.readFileSync(tokenFile, "utf8").trim();
}

/**
 * Stands in for the phone app's variables: the token, the text shared
 * to the button, and the remembered draft (kept in memory.json).
 *
 * Args:
 *     options: { token, sharedText, memoryFile }.
 *
 * Returns:
 *     { get(name), set(name, value) }, which throw "no such variable"
 *     for other names, as the phone app does.
 */
function createVariableStore({ token, sharedText = "", memoryFile }) {
  let shared = sharedText;
  const unknown = (name) => new Error(`no such variable: ${name}`);
  return {
    get(name) {
      if (name === VARIABLES.token) return token;
      if (name === VARIABLES.sharedText) return shared;
      if (name === VARIABLES.memory) return fs.existsSync(memoryFile) ? fs.readFileSync(memoryFile, "utf8") : "";
      throw unknown(name);
    },
    set(name, value) {
      const text = String(value === undefined || value === null ? "" : value);
      if (name === VARIABLES.sharedText) shared = text;
      else if (name === VARIABLES.memory) writeFileAtomic(memoryFile, text);
      else throw unknown(name);
    },
  };
}

module.exports = {
  VARIABLES,
  FIXED_SETTINGS,
  TOKEN_ENV,
  readJsonFile,
  writeFileAtomic,
  loadSettings,
  isReadableByOthers,
  readToken,
  createVariableStore,
};
