/**
 * Points git at this repository's hooks in .githooks/ (which removes
 * location from photos and videos before each commit). Run by
 * `npm install` through the "prepare" script.
 *
 * Does nothing outside a git checkout (like a host building the site from
 * a download), and leaves alone a hooks folder you've set yourself.
 */
const { execFileSync } = require("node:child_process");

function git(args) {
  return execFileSync("git", args, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
}

try {
  git(["rev-parse", "--git-dir"]);
  let current = "";
  try {
    current = git(["config", "--local", "core.hooksPath"]);
  } catch {
    // Not set yet.
  }
  if (current && current !== ".githooks") {
    console.log(`Git hooks: core.hooksPath is already "${current}"; left as it is. See .githooks/pre-commit.`);
  } else if (!current) {
    git(["config", "--local", "core.hooksPath", ".githooks"]);
    console.log("Git hooks: photos and videos will have their location removed before each commit.");
  }
} catch {
  // No git, or not a git checkout: nothing to set up.
}
