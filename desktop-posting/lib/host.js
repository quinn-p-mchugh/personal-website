/**
 * The phone app's functions, made for a computer: questions and messages
 * go to the app's window, requests to the web, the clipboard and links to
 * the system. bridge.js calls these for the script.
 * Docs: https://http-shortcuts.rmy.ch/scripting
 */
"use strict";

/** The phone app's names for the buttons of showDialog(), in order. */
const DIALOG_RESULTS = Object.freeze(["button1", "button2"]);

/** What showDialog() returns when the dialog is dismissed (the phone's Back). */
const DIALOG_CANCELED = "canceled";

/**
 * Turns a dialog's message back into plain text. The script writes
 * messages as basic HTML (dialogText(): &, < and > escaped, line breaks
 * as <br>), which the window shows as text instead, so nothing in a
 * message can run as HTML.
 *
 * Args:
 *     html: The message, as the script gives it.
 *
 * Returns:
 *     Plain text with line breaks.
 */
function dialogHtmlToText(html) {
  return String(html)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

/**
 * Finds the shared file a question is about. The script names it in
 * brackets, like "Describe the photo (IMG_1.jpg) for people who can't
 * see it", so the window can show it.
 *
 * Args:
 *     question: The question.
 *     files: The shared files ({ id, name }).
 *
 * Returns:
 *     The file's id, or "" when the question names none.
 */
function mediaForQuestion(question, files) {
  const text = String(question);
  const match = files.find((file) => text.includes(`(${file.name})`));
  return match ? match.id : "";
}

/**
 * Turns the window's answer to a question into what prompt() returns.
 *
 * Args:
 *     answer: { text } for OK, or { back: true } for Cancel.
 *
 * Returns:
 *     The text, or null for Cancel (as in the phone app).
 */
function toPromptAnswer(answer) {
  if (!answer || answer.back) return null;
  return String(answer.text === undefined ? "" : answer.text);
}

/**
 * Turns the window's answer to a message into what showDialog() returns.
 *
 * Args:
 *     answer: { button: index } or { back: true }.
 *     buttonCount: How many buttons the message had.
 *
 * Returns:
 *     { result: "button1", "button2" or "canceled" }.
 */
function toDialogResult(answer, buttonCount) {
  const index = answer && Number.isInteger(answer.button) ? answer.button : -1;
  if (index < 0 || index >= buttonCount) return { result: DIALOG_CANCELED };
  return { result: DIALOG_RESULTS[index] };
}

/**
 * Turns the window's answer to a menu into what showSelection() returns.
 *
 * Args:
 *     answer: { button: index } or { back: true }.
 *     items: The menu's items.
 *
 * Returns:
 *     The chosen item, or null for Back.
 */
function toSelection(answer, items) {
  const index = answer && Number.isInteger(answer.button) ? answer.button : -1;
  return index >= 0 && index < items.length ? items[index] : null;
}

/**
 * Lists a menu's items as text. showSelection() takes a list, or an
 * object whose values are shown and whose keys are returned.
 *
 * Args:
 *     items: The list or object.
 *
 * Returns:
 *     { labels: what's shown, values: what's returned }.
 */
function menuItems(items) {
  if (Array.isArray(items)) return { labels: items.map(String), values: items };
  return { labels: Object.values(items).map(String), values: Object.keys(items) };
}

/**
 * Makes the phone app's functions for the script.
 *
 * Args:
 *     options: { ask(view): shows a screen in the window and returns a
 *         promise of the answer; variables: from createVariableStore;
 *         files: from createFileStore; http(url, options): sends a
 *         request; system: { openUrl(url), copyText(text) } }.
 *
 * Returns:
 *     The functions, by the phone app's names (readFile is
 *     getDirectory().readFile).
 */
function createHost({ ask, variables, files, http, system }) {
  return {
    getVariable: (name) => variables.get(name),
    setVariable: (name, value) => variables.set(name, value),
    prompt: async (question, prefill) => {
      const media = mediaForQuestion(question, files.list());
      return toPromptAnswer(await ask({ kind: "prompt", question: String(question), prefill: String(prefill || ""), media }));
    },
    showDialog: async (message, title, options) => {
      const buttons = options && Array.isArray(options.buttons) && options.buttons.length ? options.buttons.map(String) : ["OK"];
      const answer = await ask({ kind: "dialog", title: String(title || ""), message: dialogHtmlToText(message), buttons });
      return toDialogResult(answer, buttons.length);
    },
    showSelection: async (items, title) => {
      const { labels, values } = menuItems(items);
      return toSelection(await ask({ kind: "menu", title: String(title || ""), items: labels }), values);
    },
    sendHttpRequest: (url, options) => http(url, options),
    readFile: (id, encoding) => files.read(id, encoding),
    openUrl: (url) => system.openUrl(url),
    copyToClipboard: (text) => system.copyText(String(text)),
  };
}

module.exports = { dialogHtmlToText, mediaForQuestion, toPromptAnswer, toDialogResult, toSelection, menuItems, createHost };
