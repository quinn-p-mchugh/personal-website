/**
 * Runs the phone's script on a computer.
 *
 * The phone app's functions (prompt, sendHttpRequest...) hand back their
 * answer directly, so the script never waits for a promise. On a computer,
 * asking a question or sending a request takes a promise. So the script
 * runs in a worker thread: each app function there sends a message to
 * this (main) thread and waits with Atomics.wait until the answer is
 * ready, while this thread does the work with promises.
 * Docs: https://nodejs.org/api/worker_threads.html
 */
"use strict";

const path = require("node:path");
const { Worker, MessageChannel } = require("node:worker_threads");

const WORKER_PATH = path.join(__dirname, "worker.js");

/**
 * Runs one call from the script.
 *
 * Args:
 *     handlers: The app's functions, by name; each may return a promise.
 *     call: { method, args } from the worker.
 *
 * Returns:
 *     A promise of { value } or { error: message }. It never rejects.
 */
async function handleCall(handlers, { method, args }) {
  if (typeof handlers[method] !== "function") return { error: `the desktop app has no ${method}()` };
  try {
    return { value: await handlers[method](...args) };
  } catch (error) {
    return { error: error && error.message ? error.message : String(error) };
  }
}

/**
 * Wakes the worker after its answer has been sent.
 *
 * Args:
 *     signal: The Int32Array shared with the worker.
 */
function wake(signal) {
  Atomics.store(signal, 0, 1);
  Atomics.notify(signal, 0);
}

/**
 * Runs a script with the app's functions.
 *
 * Args:
 *     options: { code: the script; handlers: the app's functions that
 *         need the main thread, by name (each may return a promise);
 *         selectedFiles: the shared files' list, or undefined for none }.
 *
 * Returns:
 *     { done: a promise of { outcome, message } (outcome: "finished" when
 *     the script ran to its end, "stopped" when it called abort(),
 *     "failed" when it threw, with message saying why, or "ended" when
 *     stopped from outside), stop(): ends the script now }.
 */
function runScript({ code, handlers, selectedFiles }) {
  const signal = new Int32Array(new SharedArrayBuffer(4));
  const { port1: replies, port2: workerReplies } = new MessageChannel();
  const worker = new Worker(WORKER_PATH, {
    workerData: { code, signal, replyPort: workerReplies, hostFunctions: Object.keys(handlers), selectedFiles },
    transferList: [workerReplies],
  });
  let settle;
  let finished = false;
  const done = new Promise((resolve) => {
    settle = resolve;
  });
  // The first ending counts: stopping the worker also fires "exit".
  const finish = (result) => {
    if (finished) return;
    finished = true;
    settle(result);
    replies.close();
    worker.terminate();
  };
  worker.on("message", async (message) => {
    if (message.type === "end") {
      finish({ outcome: message.outcome, message: message.message || "" });
      return;
    }
    const reply = await handleCall(handlers, message);
    replies.postMessage(reply);
    wake(signal);
  });
  worker.on("error", (error) => finish({ outcome: "failed", message: error.message }));
  worker.on("exit", () => finish({ outcome: "ended", message: "" }));
  return { done, stop: () => finish({ outcome: "ended", message: "" }) };
}

module.exports = { handleCall, runScript };
