/**
 * What the app's window shows, one screen at a time, and the answers it
 * sends back. The window asks for the current screen (waiting for a new
 * one, see waitForChange) and answers it by number, so an old or repeated
 * answer can't land on the wrong question.
 */
"use strict";

/** The screen shown while the script works between questions. */
const WORKING = Object.freeze({ kind: "working" });

/**
 * Makes a session.
 *
 * Returns:
 *     { ask(view) -> promise of the answer, answer(seq, value) -> true
 *     when it was the current question's answer, current() -> the screen
 *     with its seq, waitForChange(seq, ms) -> promise of the screen once
 *     it differs from seq (or after ms), close(): ends every wait }.
 */
function createSession() {
  let seq = 0;
  let view = { ...WORKING, seq };
  let pending = null;
  let watchers = [];

  const show = (next) => {
    seq += 1;
    view = { ...next, seq };
    const waiting = watchers;
    watchers = [];
    for (const watcher of waiting) watcher(view);
  };

  return {
    ask(next) {
      if (pending) pending.resolve({ back: true });
      return new Promise((resolve) => {
        pending = { resolve };
        show(next);
      });
    },
    answer(answerSeq, value) {
      if (!pending || answerSeq !== seq) return false;
      const { resolve } = pending;
      pending = null;
      show(WORKING);
      resolve(value);
      return true;
    },
    current() {
      return view;
    },
    waitForChange(knownSeq, milliseconds) {
      if (knownSeq !== seq) return Promise.resolve(view);
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          watchers = watchers.filter((watcher) => watcher !== done);
          resolve(view);
        }, milliseconds);
        const done = (latest) => {
          clearTimeout(timer);
          resolve(latest);
        };
        watchers.push(done);
      });
    },
    close() {
      if (pending) pending.resolve({ back: true });
      pending = null;
      show({ kind: "closed" });
    },
  };
}

module.exports = { WORKING, createSession };
