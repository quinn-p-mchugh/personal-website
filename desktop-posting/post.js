#!/usr/bin/env node
/**
 * Post to the blog from a computer, with the phone's script
 * (phone-posting/post-to-blog.js) in a small window.
 *
 * Usage:
 *     node desktop-posting/post.js [files...] [--text "..."]
 *     node desktop-posting/post.js --install     (adds launchers)
 *     node desktop-posting/post.js --uninstall   (removes them)
 *
 * Setup and use: README.md in this folder.
 */
"use strict";

const fs = require("node:fs");
const { spawn } = require("node:child_process");
const { parseArgs } = require("node:util");

const { createApp } = require("./lib/app");
const { readInputFiles, createFileStore } = require("./lib/files");
const { sendHttpRequest } = require("./lib/http");
const { install, uninstall } = require("./lib/install");
const { configDirectory, configFiles } = require("./lib/paths");
const { createKey, createServer, listen, windowUrl } = require("./lib/server");
const { createSession } = require("./lib/session");
const system = require("./lib/system");

const USAGE = `Post to the blog from this computer.

Usage:
  node desktop-posting/post.js [files...] [--text "..."]
  node desktop-posting/post.js --install | --uninstall

Files: photos, GIFs and videos go in the post; .md and .txt files are its text.

Options:
  --text <text>   The post's text, to check or edit.
  --install       Add launchers (Windows: Start menu with Ctrl+Alt+P, and Send to).
  --uninstall     Remove them.
  --no-window     Don't open a window; print its address instead.
  --foreground    Windows: keep this console open (for seeing errors).
  -h, --help      Show this.`;

/** With no request from the window for this long, it was closed: stop. */
const IDLE_LIMIT_MS = 60000;

/** A browser that ends sooner than this handed the window to one already running. */
const HANDOFF_MS = 5000;

/**
 * Reads the command line.
 *
 * Args:
 *     argv: The arguments, without node and the script.
 *
 * Returns:
 *     { files, text, install, uninstall, noWindow, foreground, help }.
 *
 * Raises:
 *     TypeError: For an unknown option.
 */
function parseArguments(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      text: { type: "string", default: "" },
      install: { type: "boolean", default: false },
      uninstall: { type: "boolean", default: false },
      "no-window": { type: "boolean", default: false },
      foreground: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  return {
    files: positionals,
    text: values.text,
    install: values.install,
    uninstall: values.uninstall,
    noWindow: values["no-window"],
    foreground: values.foreground,
    help: values.help,
  };
}

/**
 * Tells whether to restart without a console window. On Windows, a
 * shortcut to Node opens a console, which would stay open behind the
 * app's window; the restarted copy has none.
 *
 * Args:
 *     options: From parseArguments.
 *     platform: Like process.platform.
 *
 * Returns:
 *     true to restart hidden.
 */
function shouldDetach(options, platform = process.platform) {
  return platform === "win32" && !options.foreground && !options.noWindow;
}

/**
 * Restarts this script without a console window, and lets this copy end.
 *
 * Args:
 *     argv: The arguments, without node and the script.
 */
function detach(argv) {
  const child = spawn(process.execPath, [__filename, ...argv, "--foreground"], { detached: true, stdio: "ignore", windowsHide: true });
  child.unref();
}

/**
 * Notes an error in error.log, since a hidden app has nowhere to show it.
 *
 * Args:
 *     files: From configFiles.
 *     error: The error.
 */
function logError(files, error) {
  try {
    fs.mkdirSync(files.directory, { recursive: true });
    fs.appendFileSync(files.errorLog, `${new Date().toISOString()} ${error && error.stack ? error.stack : error}\n`);
  } catch (logFailure) {
    // Nowhere else to put it.
  }
}

/**
 * Takes in the files and text given on the command line.
 *
 * Args:
 *     options: From parseArguments.
 *     inbox: { files, texts }.
 *
 * Returns:
 *     "" when all went in, or a message saying what couldn't.
 */
function fillInbox(options, inbox) {
  if (options.text) inbox.texts.push(options.text);
  try {
    const { media, texts } = readInputFiles(options.files);
    for (const file of media) inbox.files.add(file);
    inbox.texts.push(...texts);
    return "";
  } catch (error) {
    inbox.files.clear();
    return `${error.message}\n\nNo files were added. Drop them on the window instead.`;
  }
}

/**
 * Stops the app once its window is gone: when the browser it opened ends
 * (unless it only handed the window to a browser already running), or
 * when the window stops asking for screens.
 *
 * Args:
 *     options: { browser: the browser's process, or null; lastActivity():
 *         when the window last asked, in ms; shutdown() }.
 */
function watchWindow({ browser, lastActivity, shutdown }) {
  const started = Date.now();
  if (browser) {
    browser.on("exit", () => {
      if (Date.now() - started > HANDOFF_MS) shutdown();
    });
  }
  const timer = setInterval(() => {
    if (Date.now() - lastActivity() > IDLE_LIMIT_MS) shutdown();
  }, 5000);
  timer.unref();
}

/**
 * Runs the app: the server, its window and the posting flow.
 *
 * Args:
 *     options: From parseArguments.
 *
 * Returns:
 *     A promise, settled when the app stops.
 */
async function startApp(options) {
  const files = configFiles(configDirectory());
  const inbox = { files: createFileStore(), texts: [] };
  const startupError = fillInbox(options, inbox);
  const session = createSession();
  const key = createKey();
  let lastActivity = Date.now();
  const server = createServer({ key, session, inbox, onActivity: () => (lastActivity = Date.now()) });
  const url = windowUrl(await listen(server), key);
  const app = createApp({ session, inbox, configFiles: files, http: sendHttpRequest, system });

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.stop();
    server.close();
    server.closeAllConnections();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  if (options.noWindow) console.log(`Open this address in a browser: ${url}`);
  const browser = options.noWindow ? null : system.openWindow(url, files.browserProfile);
  watchWindow({ browser, lastActivity: () => lastActivity, shutdown });

  const startNow = inbox.files.list().length > 0 || inbox.texts.length > 0;
  await app.run({ startNow, startupError });
}

/**
 * Runs the command.
 *
 * Args:
 *     argv: The arguments, without node and the script.
 *
 * Returns:
 *     A promise of the exit code.
 */
async function main(argv) {
  const options = parseArguments(argv);
  if (options.help) {
    console.log(USAGE);
    return 0;
  }
  if (options.install) {
    const made = await install({ nodePath: process.execPath, scriptPath: __filename });
    console.log(`Added:\n${made.join("\n")}`);
    return 0;
  }
  if (options.uninstall) {
    const removed = uninstall();
    console.log(removed.length ? `Removed:\n${removed.join("\n")}` : "Nothing to remove.");
    return 0;
  }
  if (shouldDetach(options)) {
    detach(argv);
    return 0;
  }
  await startApp(options);
  return 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      logError(configFiles(configDirectory()), error);
      console.error(error.message);
      process.exit(1);
    },
  );
}

module.exports = { USAGE, parseArguments, shouldDetach, fillInbox, watchWindow, main };
