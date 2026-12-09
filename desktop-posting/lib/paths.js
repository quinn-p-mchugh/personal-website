/**
 * Where the desktop app keeps its files: settings, the remembered draft,
 * the GitHub token and the app window's browser profile.
 */
"use strict";

const os = require("node:os");
const path = require("node:path");

/** The folder's name, inside the system's usual place for app settings. */
const APP_FOLDER = "blog-post";

/**
 * Finds the folder for the app's files: %APPDATA%\blog-post on Windows,
 * ~/Library/Application Support/blog-post on macOS, and
 * $XDG_CONFIG_HOME/blog-post (usually ~/.config/blog-post) on Linux.
 * BLOG_POST_CONFIG_DIR, when set, is used instead.
 *
 * Args:
 *     platform: Like process.platform.
 *     env: The environment variables.
 *     home: The home folder.
 *
 * Returns:
 *     The folder's path (it may not exist yet).
 */
function configDirectory(platform = process.platform, env = process.env, home = os.homedir()) {
  if (env.BLOG_POST_CONFIG_DIR) return env.BLOG_POST_CONFIG_DIR;
  if (platform === "win32") {
    return path.win32.join(env.APPDATA || path.win32.join(home, "AppData", "Roaming"), APP_FOLDER);
  }
  if (platform === "darwin") return path.posix.join(home, "Library", "Application Support", APP_FOLDER);
  return path.posix.join(env.XDG_CONFIG_HOME || path.posix.join(home, ".config"), APP_FOLDER);
}

/**
 * Names the app's files inside its folder.
 *
 * Args:
 *     directory: From configDirectory.
 *
 * Returns:
 *     { directory, settings, memory, token, errorLog, browserProfile }.
 */
function configFiles(directory) {
  return {
    directory,
    settings: path.join(directory, "settings.json"),
    memory: path.join(directory, "memory.json"),
    token: path.join(directory, "token"),
    errorLog: path.join(directory, "error.log"),
    browserProfile: path.join(directory, "browser-profile"),
  };
}

module.exports = { APP_FOLDER, configDirectory, configFiles };
