#!/usr/bin/env node
/**
 * Removes location and other hidden details (camera, time, comments,
 * editing history) from photos, GIFs and videos before they reach the
 * public repository. Uses the same code as the phone posting button,
 * src/utils/removeLocation.js, so the picture itself is never re-saved.
 *
 * Three ways to run it:
 *
 *   node scripts/clean-media.js --staged
 *       What the pre-commit hook (.githooks/pre-commit) runs. Cleans the
 *       media files about to be committed, in the commit and, when it's the
 *       same file, on disk too. Stops the commit for files it can't check
 *       (HEIC, AVIF, damaged files) with a message saying what to do.
 *
 *   node scripts/clean-media.js --check file1.jpg file2.mp4 ...
 *       What the "Check media for location" workflow runs. Changes nothing;
 *       fails if any file still has details to remove or can't be checked.
 *
 *   node scripts/clean-media.js file1.jpg folder ...
 *       Cleans files (and media in folders) in place.
 *
 * Files marked keep-location in .gitattributes (like the test files, which
 * need their made-up location) are left alone.
 *
 * Turn the hook off for one repository with
 *   git config hooks.removeLocation false
 * or skip it for one commit with `git commit --no-verify`.
 */
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { removeLocation } = require("../src/utils/removeLocation");

/** File endings checked: every kind the site might show, and HEIC to refuse it. */
const MEDIA = /\.(jpe?g|png|webp|gif|avif|heic|heif|mp4|m4v|mov|webm)$/i;

const HOW_TO_FIX = {
  heif: "Convert it to JPEG first (on Android, share it from Google Photos, which sends a JPEG).",
  avif: "Convert it to JPEG, PNG or WebP first.",
  other: "If it opens fine, save a fresh copy from an image or video editor and add that.",
};

/**
 * Cleans one file's contents.
 *
 * Args:
 *     bytes: The file's contents.
 *
 * Returns:
 *     { bytes, removed } with the cleaned contents (the same Buffer when
 *     nothing was found) and what was removed, or { problem } when the
 *     file can't be checked.
 */
function clean(bytes) {
  let result;
  try {
    result = removeLocation(bytes.toString("latin1"));
  } catch (error) {
    const fix = /HEIC/.test(error.message) ? HOW_TO_FIX.heif : /AVIF/.test(error.message) ? HOW_TO_FIX.avif : HOW_TO_FIX.other;
    return { problem: `${error.message}. ${fix}` };
  }
  if (!result.removed.length) return { bytes, removed: [] };
  return { bytes: Buffer.from(result.data, "latin1"), removed: result.removed };
}

/** Runs git and gives back what it printed, as a Buffer. */
function git(args, input) {
  return execFileSync("git", args, { input, maxBuffer: 1024 * 1024 * 1024, stdio: ["pipe", "pipe", "ignore"] });
}

/**
 * Leaves out files marked keep-location in .gitattributes.
 *
 * Args:
 *     files: File paths.
 *
 * Returns:
 *     The files not marked (all of them outside a git checkout).
 */
function withoutKept(files) {
  if (!files.length) return files;
  let output;
  try {
    output = git(["check-attr", "-z", "keep-location", "--", ...files]).toString().split("\0");
  } catch {
    return files;
  }
  const kept = new Set();
  for (let index = 0; index + 2 < output.length; index += 3) if (output[index + 2] === "set") kept.add(output[index]);
  return files.filter((file) => !kept.has(file));
}

/**
 * Cleans the media files about to be committed.
 *
 * Returns:
 *     The exit code: 0 to go on with the commit, 1 to stop it.
 */
function cleanStaged() {
  const listed = git(["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"]).toString();
  const files = withoutKept(listed.split("\0").filter((file) => MEDIA.test(file)));
  let problems = 0;
  for (const file of files) {
    const [mode] = git(["ls-files", "-s", "--", file]).toString().split(" ");
    const staged = git(["cat-file", "blob", `:${file}`]);
    const result = clean(staged);
    if (result.problem) {
      console.error(`  ${file} ${result.problem}`);
      problems++;
      continue;
    }
    if (!result.removed.length) continue;
    const sha = git(["hash-object", "-w", "--stdin"], result.bytes).toString().trim();
    git(["update-index", "--cacheinfo", `${mode},${sha},${file}`]);
    // The file on disk gets the same treatment, unless it has changed since
    // it was added (then only the committed copy is cleaned).
    try {
      if (fs.readFileSync(file).equals(staged)) fs.writeFileSync(file, result.bytes);
    } catch {
      // Not on disk (for example deleted after adding): nothing to update.
    }
    console.log(`Removed from ${file}: ${result.removed.join(", ")}.`);
  }
  if (problems) {
    console.error(
      `\nThe commit was stopped: ${problems === 1 ? "this file" : "these files"} couldn't be checked for location.\n` +
        "Fix or remove them, or commit anyway with `git commit --no-verify`.",
    );
    return 1;
  }
  return 0;
}

/**
 * Lists the media files in the given files and folders.
 *
 * Args:
 *     targets: File and folder paths.
 *
 * Returns:
 *     File paths.
 */
function mediaFiles(targets) {
  const found = [];
  for (const target of targets) {
    if (fs.statSync(target).isDirectory()) {
      for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
        if (entry.name === "node_modules" || entry.name === ".git") continue;
        found.push(...mediaFiles([path.join(target, entry.name)]).filter((file) => entry.isDirectory() || MEDIA.test(file)));
      }
    } else {
      found.push(target);
    }
  }
  return found;
}

/**
 * Checks or cleans files on disk.
 *
 * Args:
 *     targets: File and folder paths.
 *     checkOnly: true to change nothing and report.
 *
 * Returns:
 *     The exit code: 1 if a file can't be checked, or (checkOnly) still has
 *     details to remove; else 0.
 */
function cleanFiles(targets, checkOnly) {
  let failed = 0;
  for (const file of withoutKept(mediaFiles(targets).filter((file) => MEDIA.test(file)))) {
    const result = clean(fs.readFileSync(file));
    if (result.problem) {
      console.error(`${checkOnly ? "::error file=" + file + "::" : ""}${file} ${result.problem}`);
      failed++;
    } else if (result.removed.length && checkOnly) {
      console.error(
        `::error file=${file}::${file} still has hidden details: ${result.removed.join(", ")}. ` +
          `Run \`node scripts/clean-media.js ${/[^\w./-]/.test(file) ? JSON.stringify(file) : file}\` and commit the result.`,
      );
      failed++;
    } else if (result.removed.length) {
      fs.writeFileSync(file, result.bytes);
      console.log(`Removed from ${file}: ${result.removed.join(", ")}.`);
    }
  }
  return failed ? 1 : 0;
}

function main(args) {
  if (args[0] === "--staged") return cleanStaged();
  if (args[0] === "--check") return cleanFiles(args.slice(1), true);
  if (!args.length || args[0].startsWith("-")) {
    console.error("Usage: node scripts/clean-media.js [--staged | --check files... | files...]");
    return 2;
  }
  return cleanFiles(args, false);
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { clean, main };
