/**
 * The system's part: opening the app's window in a Chromium-based
 * browser, opening links, and the clipboard, on Windows, macOS and Linux.
 * Commands are run without a shell, so no text is read as a command.
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

/** An environment variable that names the browser to use instead. */
const BROWSER_ENV = "BLOG_POST_BROWSER";

/** The window's size, in pixels. */
const WINDOW_SIZE = "560,760";

/**
 * Lists where Chromium-based browsers are usually installed. Edge comes
 * with Windows, so it's first there.
 *
 * Args:
 *     platform: Like process.platform.
 *     env: The environment variables.
 *
 * Returns:
 *     Full paths (Windows, macOS) or command names (Linux), best first.
 */
function browserCandidates(platform, env) {
  if (platform === "win32") {
    const roots = [env["ProgramFiles(x86)"], env.ProgramFiles, env.LOCALAPPDATA].filter(Boolean);
    const apps = [
      ["Microsoft", "Edge", "Application", "msedge.exe"],
      ["Google", "Chrome", "Application", "chrome.exe"],
      ["BraveSoftware", "Brave-Browser", "Application", "brave.exe"],
      ["Chromium", "Application", "chrome.exe"],
    ];
    return apps.flatMap((parts) => roots.map((root) => path.win32.join(root, ...parts)));
  }
  if (platform === "darwin") {
    return ["Google Chrome", "Microsoft Edge", "Brave Browser", "Chromium"].map((name) => `/Applications/${name}.app/Contents/MacOS/${name}`);
  }
  return ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "microsoft-edge", "microsoft-edge-stable", "brave-browser"];
}

/**
 * Finds a command on the PATH.
 *
 * Args:
 *     command: Its name.
 *     env: The environment variables.
 *     exists: Tells whether a file exists (a stand-in, in tests).
 *
 * Returns:
 *     Its full path, or "" when not found.
 */
function findOnPath(command, env, exists = fs.existsSync) {
  const folders = String(env.PATH || "").split(path.delimiter).filter(Boolean);
  const found = folders.map((folder) => path.join(folder, command)).find((candidate) => exists(candidate));
  return found || "";
}

/**
 * Finds a Chromium-based browser for the app's window.
 *
 * Args:
 *     platform: Like process.platform.
 *     env: The environment variables (BLOG_POST_BROWSER wins).
 *     exists: Tells whether a file exists (a stand-in, in tests).
 *
 * Returns:
 *     The browser's path, or "" when none is found.
 */
function findBrowser(platform = process.platform, env = process.env, exists = fs.existsSync) {
  if (env[BROWSER_ENV]) return env[BROWSER_ENV];
  for (const candidate of browserCandidates(platform, env)) {
    const hasFullPath = platform === "win32" || platform === "darwin";
    const found = hasFullPath ? (exists(candidate) ? candidate : "") : findOnPath(candidate, env, exists);
    if (found) return found;
  }
  return "";
}

/**
 * Makes the browser's arguments for an app window: no tabs or address
 * bar, and its own profile, so it runs as its own process (the app
 * stops when it's closed) and the browser's extensions can't see it.
 * Docs: https://peter.sh/experiments/chromium-command-line-switches/
 *
 * Args:
 *     url: The window's address.
 *     profile: The profile folder.
 *
 * Returns:
 *     The arguments.
 */
function browserArgs(url, profile) {
  return [`--app=${url}`, `--user-data-dir=${profile}`, `--window-size=${WINDOW_SIZE}`, "--no-first-run", "--no-default-browser-check"];
}

/**
 * Makes the command that opens a link in the default browser.
 *
 * Args:
 *     url: The link (http or https only).
 *     platform: Like process.platform.
 *
 * Returns:
 *     { command, args }.
 *
 * Raises:
 *     Error: If it isn't an http or https link.
 */
function openUrlCommand(url, platform = process.platform) {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error(`not a web link: ${url}`);
  const link = parsed.href;
  // rundll32 opens the link without cmd.exe, which would read & and ^ in it.
  if (platform === "win32") return { command: "rundll32", args: ["url.dll,FileProtocolHandler", link] };
  if (platform === "darwin") return { command: "open", args: [link] };
  return { command: "xdg-open", args: [link] };
}

/**
 * Lists commands that put text on the clipboard, best first.
 *
 * Args:
 *     platform: Like process.platform.
 *     env: The environment variables.
 *
 * Returns:
 *     [{ command, args, encoding }] (encoding: how to send the text).
 */
function clipboardCommands(platform = process.platform, env = process.env) {
  // clip.exe reads UTF-16 with a byte order mark as Unicode.
  if (platform === "win32") return [{ command: "clip", args: [], encoding: "utf16le-bom" }];
  if (platform === "darwin") return [{ command: "pbcopy", args: [], encoding: "utf8" }];
  const x11 = [
    { command: "xclip", args: ["-selection", "clipboard"], encoding: "utf8" },
    { command: "xsel", args: ["--clipboard", "--input"], encoding: "utf8" },
  ];
  return env.WAYLAND_DISPLAY ? [{ command: "wl-copy", args: [], encoding: "utf8" }, ...x11] : x11;
}

/**
 * Encodes text for a clipboard command.
 *
 * Args:
 *     text: The text.
 *     encoding: "utf8" or "utf16le-bom".
 *
 * Returns:
 *     The bytes.
 */
function encodeForClipboard(text, encoding) {
  if (encoding === "utf16le-bom") return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]);
  return Buffer.from(text, "utf8");
}

/**
 * Runs a command and waits for it.
 *
 * Args:
 *     command: The command.
 *     args: Its arguments.
 *     input: Bytes to send it, or undefined.
 *
 * Returns:
 *     A promise, resolved when it ends well.
 *
 * Raises:
 *     Error: (the promise rejects) if it can't start or ends badly.
 */
function runCommand(command, args, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: [input ? "pipe" : "ignore", "ignore", "ignore"], windowsHide: true });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${command} ended with ${code}`))));
    if (input) child.stdin.end(input);
  });
}

/**
 * Opens a link in the default browser.
 *
 * Args:
 *     url: The link.
 *
 * Returns:
 *     A promise, resolved once the browser was asked to open it.
 */
async function openUrl(url) {
  const { command, args } = openUrlCommand(url);
  await runCommand(command, args);
}

/**
 * Puts text on the clipboard, trying each command until one works.
 *
 * Args:
 *     text: The text.
 *
 * Returns:
 *     A promise, resolved either way: the clipboard is only a spare copy.
 */
async function copyText(text) {
  for (const { command, args, encoding } of clipboardCommands()) {
    try {
      await runCommand(command, args, encodeForClipboard(text, encoding));
      return;
    } catch (error) {
      // Try the next one.
    }
  }
}

/**
 * Opens the app's window.
 *
 * Args:
 *     url: The window's address.
 *     profile: The browser profile folder.
 *
 * Returns:
 *     The browser's process (it ends when the window closes), or null
 *     when no Chromium-based browser was found and the default browser
 *     was asked to open a tab instead.
 */
function openWindow(url, profile) {
  const browser = findBrowser();
  if (!browser) {
    openUrl(url).catch(() => {});
    return null;
  }
  fs.mkdirSync(profile, { recursive: true });
  return spawn(browser, browserArgs(url, profile), { stdio: "ignore", windowsHide: false });
}

module.exports = {
  BROWSER_ENV,
  browserCandidates,
  findOnPath,
  findBrowser,
  browserArgs,
  openUrlCommand,
  clipboardCommands,
  encodeForClipboard,
  runCommand,
  openUrl,
  copyText,
  openWindow,
};
