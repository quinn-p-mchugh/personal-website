/**
 * The worker thread that runs the phone's script (see bridge.js). It
 * gives the script the phone app's functions, each one waiting for the
 * main thread's answer before returning it.
 */
"use strict";

const { workerData, parentPort, receiveMessageOnPort } = require("node:worker_threads");

const { code, signal, replyPort, hostFunctions, selectedFiles } = workerData;

/** Used only to sleep: nothing ever wakes it. */
const sleeper = new Int32Array(new SharedArrayBuffer(4));

/** How long to wait for an answer that was announced but hasn't arrived, in ms. */
const REPLY_GRACE_MS = 5000;

/**
 * Waits, blocking this thread.
 *
 * Args:
 *     milliseconds: How long (Infinity for ever).
 */
function sleep(milliseconds) {
  Atomics.wait(sleeper, 0, 0, milliseconds);
}

/**
 * Takes the main thread's answer off the reply port. The answer is sent
 * before the worker is woken, but may take a moment to arrive.
 *
 * Returns:
 *     { value } or { error }.
 *
 * Raises:
 *     Error: If no answer arrives.
 */
function receiveReply() {
  for (let waited = 0; waited <= REPLY_GRACE_MS; waited += 5) {
    const received = receiveMessageOnPort(replyPort);
    if (received) return received.message;
    sleep(5);
  }
  throw new Error("the desktop app didn't answer");
}

/**
 * Calls one of the app's functions on the main thread and waits for its
 * answer.
 *
 * Args:
 *     method: The function's name.
 *     args: Its arguments.
 *
 * Returns:
 *     What it returned.
 *
 * Raises:
 *     Error: With the message of what it threw.
 */
function callHost(method, args) {
  Atomics.store(signal, 0, 0);
  parentPort.postMessage({ type: "call", method, args });
  Atomics.wait(signal, 0, 0);
  const reply = receiveReply();
  if ("error" in reply) throw new Error(reply.error);
  return reply.value;
}

/**
 * Ends the script, as the phone app's abort() does: the main thread is
 * told, then this thread waits until it's stopped.
 */
function abort() {
  parentPort.postMessage({ type: "end", outcome: "stopped" });
  sleep(Infinity);
}

/**
 * Makes the functions the script finds, as in the phone app.
 *
 * Returns:
 *     The functions (and selectedFiles), by name.
 */
function appGlobals() {
  const globals = {};
  for (const name of hostFunctions) globals[name] = (...args) => callHost(name, args);
  globals.wait = sleep;
  globals.abort = abort;
  globals.getDirectory = () => ({ readFile: (id, encoding) => callHost("readFile", [id, encoding]) });
  // The phone app only defines selectedFiles when files were shared.
  if (selectedFiles) globals.selectedFiles = selectedFiles;
  return globals;
}

const globals = appGlobals();
try {
  new Function(...Object.keys(globals), code)(...Object.values(globals));
  parentPort.postMessage({ type: "end", outcome: "finished" });
} catch (error) {
  parentPort.postMessage({ type: "end", outcome: "failed", message: error && error.message ? error.message : String(error) });
}
