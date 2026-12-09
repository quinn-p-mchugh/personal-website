/**
 * Loads the phone's posting script (phone-posting/post-to-blog.js) and
 * adapts it to run on a computer, without changing the file itself: the
 * same script posts from the phone and from the computer.
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");

/** Where the phone's script is, in this repository. */
const SCRIPT_PATH = path.join(__dirname, "..", "..", "phone-posting", "post-to-blog.js");

/**
 * The line in the script after which settings can be changed: SETTINGS
 * and BLOG_SETTINGS both exist by then, and nothing has read them yet.
 */
const SETTINGS_ANCHOR = "\nconst BLOG_SETTINGS = {};\n";

/** Settings that differ on a computer. The person's own settings win. */
const DESKTOP_DEFAULTS = Object.freeze({
  commitMessage: 'Post "{slug}" to {blog} from my computer',
});

/**
 * Reads the phone's script.
 *
 * Args:
 *     scriptPath: Where it is (by default, phone-posting/post-to-blog.js).
 *
 * Returns:
 *     The script's text.
 */
function readPhoneScript(scriptPath = SCRIPT_PATH) {
  return fs.readFileSync(scriptPath, "utf8");
}

/**
 * Makes the code that changes the script's settings. It refuses names
 * that aren't settings, so a typo in settings.json doesn't pass unnoticed.
 *
 * Args:
 *     settings: Changes to SETTINGS, by name.
 *     blogSettings: Changes to BLOG_SETTINGS, by blog folder.
 *
 * Returns:
 *     JavaScript to run right after BLOG_SETTINGS is made.
 */
function settingsCode(settings, blogSettings) {
  return [
    `const DESKTOP_SETTINGS = ${JSON.stringify(settings)};`,
    "for (const key of Object.keys(DESKTOP_SETTINGS)) {",
    '  if (!(key in SETTINGS)) throw new Error(`settings.json has "${key}", which isn\'t a setting. The settings are listed in phone-posting/README.md, under "Settings".`);',
    "}",
    "Object.assign(SETTINGS, DESKTOP_SETTINGS);",
    `Object.assign(BLOG_SETTINGS, ${JSON.stringify(blogSettings)});`,
  ].join("\n");
}

/**
 * Puts settings into the script, after its own.
 *
 * Args:
 *     code: The script's text.
 *     settings: Changes to SETTINGS, by name (DESKTOP_DEFAULTS are added
 *         first).
 *     blogSettings: Changes to BLOG_SETTINGS, by blog folder.
 *
 * Returns:
 *     The script with the settings put in.
 *
 * Raises:
 *     Error: If the script no longer has exactly one SETTINGS_ANCHOR line,
 *         so there's no safe place to put them.
 */
function applySettings(code, settings = {}, blogSettings = {}) {
  const index = code.indexOf(SETTINGS_ANCHOR);
  if (index === -1 || code.indexOf(SETTINGS_ANCHOR, index + 1) !== -1) {
    throw new Error("phone-posting/post-to-blog.js changed: it needs exactly one line `const BLOG_SETTINGS = {};` for the desktop app to put its settings after.");
  }
  const end = index + SETTINGS_ANCHOR.length;
  const merged = { ...DESKTOP_DEFAULTS, ...settings };
  return `${code.slice(0, end)}${settingsCode(merged, blogSettings)}\n${code.slice(end)}`;
}

module.exports = { SCRIPT_PATH, DESKTOP_DEFAULTS, readPhoneScript, settingsCode, applySettings };
