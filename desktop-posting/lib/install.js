/**
 * Adds (and removes) ways to start the app without a terminal:
 *
 * - Windows: a Start menu shortcut, with the key Ctrl+Alt+P, and a "Send
 *   to" shortcut for photos, videos and text files. Made with PowerShell
 *   and the WScript.Shell object, which come with Windows.
 *   Docs: https://learn.microsoft.com/troubleshoot/windows-client/admin-development/create-desktop-shortcut-with-windows-script-host
 * - macOS: "Blog Post" in ~/Applications.
 * - Linux: "Blog Post" in the apps menu, also offered under "Open with"
 *   for photos, videos and text files.
 *   Docs: https://specifications.freedesktop.org/desktop-entry-spec/latest/
 */
"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { runCommand } = require("./system");

/** The name people see. */
const APP_NAME = "Blog Post";

/** The Windows shortcut key (Start menu shortcuts only). */
const WINDOWS_HOTKEY = "CTRL+ALT+P";

/** What the Linux launcher offers to open. */
const LINUX_MIME_TYPES = Object.freeze([
  "image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4", "video/webm", "video/quicktime", "text/markdown", "text/plain",
]);

/**
 * Names where each launcher goes.
 *
 * Args:
 *     platform: Like process.platform.
 *     env: The environment variables.
 *     home: The home folder.
 *
 * Returns:
 *     Windows: { startMenu, sendTo }; macOS: { app }; Linux: { desktopEntry }.
 */
function launcherPaths(platform = process.platform, env = process.env, home = os.homedir()) {
  if (platform === "win32") {
    const windows = path.win32.join(env.APPDATA || path.win32.join(home, "AppData", "Roaming"), "Microsoft", "Windows");
    return {
      startMenu: path.win32.join(windows, "Start Menu", "Programs", `${APP_NAME}.lnk`),
      sendTo: path.win32.join(windows, "SendTo", `${APP_NAME}.lnk`),
    };
  }
  if (platform === "darwin") return { app: path.posix.join(home, "Applications", `${APP_NAME}.app`) };
  const data = env.XDG_DATA_HOME || path.posix.join(home, ".local", "share");
  return { desktopEntry: path.posix.join(data, "applications", "blog-post.desktop") };
}

/**
 * The PowerShell that makes one Windows shortcut. Its details come from
 * environment variables, so no path is ever read as PowerShell code.
 * WindowStyle 7 starts it minimized: post.js then hides its own console.
 */
const WINDOWS_SHORTCUT_SCRIPT = [
  "$shell = New-Object -ComObject WScript.Shell",
  "$link = $shell.CreateShortcut($env:BLOG_POST_LINK)",
  "$link.TargetPath = $env:BLOG_POST_TARGET",
  "$link.Arguments = $env:BLOG_POST_ARGS",
  "$link.WorkingDirectory = $env:BLOG_POST_DIR",
  "$link.Description = 'Write a blog post'",
  "$link.WindowStyle = 7",
  "if ($env:BLOG_POST_HOTKEY) { $link.Hotkey = $env:BLOG_POST_HOTKEY }",
  "$link.Save()",
].join("; ");

/**
 * Makes the environment variables for WINDOWS_SHORTCUT_SCRIPT.
 *
 * Args:
 *     options: { link: the shortcut's path; nodePath; scriptPath;
 *         hotkey: "" for none }.
 *
 * Returns:
 *     The variables, by name.
 */
function windowsShortcutEnv({ link, nodePath, scriptPath, hotkey }) {
  return {
    BLOG_POST_LINK: link,
    BLOG_POST_TARGET: nodePath,
    BLOG_POST_ARGS: `"${scriptPath}"`,
    BLOG_POST_DIR: path.win32.dirname(scriptPath),
    BLOG_POST_HOTKEY: hotkey,
  };
}

/**
 * Quotes one argument for a Linux launcher's Exec line: in double quotes,
 * with ", `, $ and \ escaped, then \ escaped again (the file's own rule),
 * and % doubled.
 *
 * Args:
 *     arg: The argument.
 *
 * Returns:
 *     The quoted argument.
 */
function desktopExecArg(arg) {
  const quoted = `"${String(arg).replace(/(["`$\\])/g, "\\$1")}"`;
  return quoted.replace(/\\/g, "\\\\").replace(/%/g, "%%");
}

/**
 * Makes the Linux launcher file.
 *
 * Args:
 *     nodePath: Node's path.
 *     scriptPath: post.js's path.
 *
 * Returns:
 *     The file's text.
 */
function desktopEntry(nodePath, scriptPath) {
  return [
    "[Desktop Entry]",
    "Type=Application",
    `Name=${APP_NAME}`,
    "Comment=Write a blog post",
    `Exec=${desktopExecArg(nodePath)} ${desktopExecArg(scriptPath)} %F`,
    "Terminal=false",
    "Categories=Network;",
    `MimeType=${LINUX_MIME_TYPES.join(";")};`,
    "",
  ].join("\n");
}

/**
 * Quotes text for a POSIX shell, in single quotes.
 *
 * Args:
 *     text: The text.
 *
 * Returns:
 *     The quoted text.
 */
function shellQuote(text) {
  return `'${String(text).replace(/'/g, "'\\''")}'`;
}

/**
 * Makes the program inside the macOS app: it starts post.js with Node.
 *
 * Args:
 *     nodePath: Node's path.
 *     scriptPath: post.js's path.
 *
 * Returns:
 *     The script's text.
 */
function macLauncherScript(nodePath, scriptPath) {
  return `#!/bin/sh\nexec ${shellQuote(nodePath)} ${shellQuote(scriptPath)} "$@"\n`;
}

/**
 * Makes the macOS app's Info.plist. LSUIElement keeps it out of the Dock:
 * the window is the browser's.
 * Docs: https://developer.apple.com/documentation/bundleresources/information-property-list
 *
 * Returns:
 *     The file's text.
 */
function macInfoPlist() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>${APP_NAME}</string>
  <key>CFBundleIdentifier</key><string>local.blog-post</string>
  <key>CFBundleExecutable</key><string>blog-post</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSUIElement</key><true/>
</dict>
</plist>
`;
}

/**
 * Makes one Windows shortcut.
 *
 * Args:
 *     options: As windowsShortcutEnv takes them.
 *
 * Returns:
 *     A promise, resolved once it's made.
 */
async function makeWindowsShortcut(options) {
  fs.mkdirSync(path.dirname(options.link), { recursive: true });
  const env = { ...process.env, ...windowsShortcutEnv(options) };
  await new Promise((resolve, reject) => {
    const child = spawn("powershell", ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_SHORTCUT_SCRIPT], { env, stdio: "inherit", windowsHide: true });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`PowerShell couldn't make ${options.link} (it ended with ${code}).`))));
  });
}

/**
 * Makes the macOS app.
 *
 * Args:
 *     app: The app's path.
 *     nodePath: Node's path.
 *     scriptPath: post.js's path.
 */
function makeMacApp(app, nodePath, scriptPath) {
  const contents = path.join(app, "Contents");
  fs.mkdirSync(path.join(contents, "MacOS"), { recursive: true });
  fs.writeFileSync(path.join(contents, "Info.plist"), macInfoPlist());
  fs.writeFileSync(path.join(contents, "MacOS", "blog-post"), macLauncherScript(nodePath, scriptPath), { mode: 0o755 });
}

/**
 * Adds the launchers for this system.
 *
 * Args:
 *     options: { nodePath: Node's path; scriptPath: post.js's path;
 *         platform }.
 *
 * Returns:
 *     A promise of the paths made.
 */
async function install({ nodePath, scriptPath, platform = process.platform }) {
  const paths = launcherPaths(platform);
  if (platform === "win32") {
    await makeWindowsShortcut({ link: paths.startMenu, nodePath, scriptPath, hotkey: WINDOWS_HOTKEY });
    await makeWindowsShortcut({ link: paths.sendTo, nodePath, scriptPath, hotkey: "" });
    return [paths.startMenu, paths.sendTo];
  }
  if (platform === "darwin") {
    makeMacApp(paths.app, nodePath, scriptPath);
    return [paths.app];
  }
  fs.mkdirSync(path.dirname(paths.desktopEntry), { recursive: true });
  fs.writeFileSync(paths.desktopEntry, desktopEntry(nodePath, scriptPath));
  // Lets the menu see it now; fine if the tool isn't there.
  await runCommand("update-desktop-database", [path.dirname(paths.desktopEntry)]).catch(() => {});
  return [paths.desktopEntry];
}

/**
 * Removes the launchers for this system.
 *
 * Args:
 *     platform: Like process.platform.
 *
 * Returns:
 *     The paths removed.
 */
function uninstall(platform = process.platform) {
  const removed = [];
  for (const target of Object.values(launcherPaths(platform))) {
    if (!fs.existsSync(target)) continue;
    fs.rmSync(target, { recursive: true, force: true });
    removed.push(target);
  }
  return removed;
}

module.exports = {
  APP_NAME,
  WINDOWS_HOTKEY,
  WINDOWS_SHORTCUT_SCRIPT,
  launcherPaths,
  windowsShortcutEnv,
  desktopExecArg,
  desktopEntry,
  shellQuote,
  macLauncherScript,
  macInfoPlist,
  install,
  uninstall,
};
