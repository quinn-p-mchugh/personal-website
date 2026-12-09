/**
 * The app's flow: a start screen (drop photos, then Write a post), then
 * the phone's script, asking its questions in the window, then the start
 * screen again for the next post.
 */
"use strict";

const { runScript } = require("./bridge");
const { createHost } = require("./host");
const { readPhoneScript, applySettings } = require("./script");
const { loadSettings, readToken, createVariableStore, TOKEN_ENV } = require("./store");

/**
 * Says how to give the app a GitHub token.
 *
 * Args:
 *     tokenFile: Where the token file goes.
 *
 * Returns:
 *     The message.
 */
function noTokenMessage(tokenFile) {
  return [
    "The app needs a GitHub token to save posts.",
    "",
    "Make one as in phone-posting/README.md, setup step 2 (a separate token for this computer is best). Then either:",
    `- save it, alone, in this file: ${tokenFile}`,
    `- or set the ${TOKEN_ENV} environment variable to it.`,
    "",
    "Then write the post again.",
  ].join("\n");
}

/**
 * Gets what one post needs, reading settings and the token afresh, so
 * changes apply without restarting the app.
 *
 * Args:
 *     configFiles: From configFiles.
 *     scriptCode: The phone's script (read from its file by default).
 *
 * Returns:
 *     { code: the script with its settings, token }.
 *
 * Raises:
 *     Error: If settings.json or the token can't be used, saying why.
 */
function preparePost(configFiles, scriptCode = readPhoneScript()) {
  const { settings, blogSettings } = loadSettings(configFiles.settings);
  const token = readToken(configFiles.token);
  if (!token) throw new Error(noTokenMessage(configFiles.token));
  return { code: applySettings(scriptCode, settings, blogSettings), token };
}

/**
 * Makes a message screen with one OK button.
 *
 * Args:
 *     title: Its title.
 *     message: Its text.
 *
 * Returns:
 *     The screen.
 */
function notice(title, message) {
  return { kind: "dialog", title, message, buttons: ["OK"] };
}

/**
 * Makes the app.
 *
 * Args:
 *     options: { session: from createSession; inbox: { files, texts };
 *         configFiles: from configFiles; http(url, options); system:
 *         { openUrl, copyText }; scriptCode: the phone's script, for
 *         tests (read from its file by default) }.
 *
 * Returns:
 *     { run({ startNow, startupError }): a promise, settled once stopped;
 *     postOnce(): a promise of the script's result; stop() }.
 */
function createApp({ session, inbox, configFiles, http, system, scriptCode }) {
  let stopped = false;
  let current = null;

  const clearInbox = () => {
    inbox.files.clear();
    inbox.texts.length = 0;
  };

  const postOnce = async () => {
    let prepared;
    try {
      prepared = preparePost(configFiles, scriptCode);
    } catch (error) {
      await session.ask(notice("Not ready to post", error.message));
      return { outcome: "not-ready", message: error.message };
    }
    const variables = createVariableStore({ token: prepared.token, sharedText: inbox.texts.join("\n\n"), memoryFile: configFiles.memory });
    const handlers = createHost({ ask: (view) => session.ask(view), variables, files: inbox.files, http, system });
    const selected = inbox.files.list();
    current = runScript({ code: prepared.code, handlers, selectedFiles: selected.length ? selected : undefined });
    const result = await current.done;
    current = null;
    if (result.outcome === "failed" && !stopped) {
      await session.ask(notice("Something went wrong", `${result.message}\n\nYour draft, if any, is kept.`));
    }
    return result;
  };

  const run = async ({ startNow = false, startupError = "" } = {}) => {
    if (startupError) await session.ask(notice("Couldn't open a file", startupError));
    let skipStart = startNow && !startupError;
    while (!stopped) {
      if (!skipStart) await session.ask({ kind: "start" });
      skipStart = false;
      if (stopped) break;
      await postOnce();
      clearInbox();
    }
  };

  const stop = () => {
    stopped = true;
    if (current) current.stop();
    session.close();
  };

  return { run, postOnce, stop };
}

module.exports = { noTokenMessage, preparePost, notice, createApp };
