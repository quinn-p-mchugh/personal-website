#!/usr/bin/env node
/**
 * Removes location and other hidden details (camera, time, comments,
 * editing history) from photos, GIFs and videos with ExifTool
 * (https://exiftool.org), installed through the exiftool-vendored package
 * (no Perl needed on Windows). Keeps each file's orientation and color
 * profile, and doesn't re-save the picture.
 *
 *   node scripts/strip-media.js file1.jpg file2.mp4 ...
 *       Cleans the files in place. Run by the pre-commit hook
 *       (.husky/pre-commit, through lint-staged, which adds the cleaned
 *       files to the commit). Stops with a message for files it can't
 *       clean: HEIC photos (browsers can't show them), damaged files, and
 *       files that aren't what their name says.
 *
 *   node scripts/strip-media.js --check file1.jpg ...
 *       Changes nothing; fails if any file still holds a location, can't
 *       be read, or is a HEIC photo. Run by the "Check media for location"
 *       workflow.
 *
 * Files marked keep-location in .gitattributes (the test files, which need
 * their made-up location) are left alone. WebM files are only checked:
 * ExifTool can't write them.
 */
const { execFileSync, spawnSync } = require("node:child_process");
const { exiftoolPath } = require("exiftool-vendored");

/** Wipe everything, then copy back the color profile and orientation. */
const STRIP_ARGS = ["-q", "-q", "-all=", "-tagsfromfile", "@", "-icc_profile", "-orientation", "-overwrite_original"];

/** Tag names that hold a location, as ExifTool names them. */
const LOCATION_TAG = /GPS|Location|Coordinates|loci|xyz/i;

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
    output = execFileSync("git", ["check-attr", "-z", "keep-location", "--", ...files], { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .split("\0");
  } catch {
    return files;
  }
  const kept = new Set();
  for (let index = 0; index + 2 < output.length; index += 3) if (output[index + 2] === "set") kept.add(output[index]);
  return files.filter((file) => !kept.has(file));
}

/**
 * Runs ExifTool.
 *
 * Args:
 *     exiftool: Its path.
 *     args: Its arguments.
 *
 * Returns:
 *     { status, stdout, stderr }.
 */
function run(exiftool, args) {
  return spawnSync(exiftool, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

/**
 * Cleans files in place.
 *
 * Returns:
 *     The number of files that couldn't be cleaned.
 */
function strip(exiftool, files) {
  let failed = 0;
  for (const file of files) {
    if (/\.webm$/i.test(file)) continue;
    if (/\.(heic|heif)$/i.test(file)) {
      console.error(`${file} is a HEIC photo, which browsers can't show. Convert it to JPEG first.`);
      failed++;
      continue;
    }
    const result = run(exiftool, [...STRIP_ARGS, file]);
    if (result.status !== 0) {
      const reason = (result.stderr || result.stdout).trim().split("\n")[0].replace(/ - .*$/, "").replace(/^Error: /, "");
      console.error(`${file} couldn't be cleaned (${reason}). If it opens fine, save a fresh copy from an image or video editor and add that.`);
      failed++;
    }
  }
  return failed;
}

/**
 * Reports files that still hold a location, or can't be read.
 *
 * Returns:
 *     The number of such files.
 */
function check(exiftool, files) {
  if (!files.length) return 0;
  const result = run(exiftool, ["-j", "-a", "-G1", "-n", ...files]);
  let found;
  try {
    found = JSON.parse(result.stdout);
  } catch {
    console.error(`ExifTool couldn't read the files: ${result.stderr.trim()}`);
    return files.length;
  }
  let failed = 0;
  for (const file of files.filter((name) => /\.(heic|heif)$/i.test(name))) {
    console.error(`::error file=${file}::${file} is a HEIC photo, which browsers can't show. Convert it to JPEG and commit that instead.`);
    failed++;
  }
  for (const tags of found) {
    const file = tags.SourceFile;
    const error = tags["ExifTool:Error"];
    const location = Object.keys(tags).filter((name) => LOCATION_TAG.test(name.split(":").pop()));
    if (error) {
      console.error(`::error file=${file}::${file} couldn't be read (${error}).`);
      failed++;
    } else if (location.length) {
      const quoted = /[^\w./-]/.test(file) ? JSON.stringify(file) : file;
      console.error(
        `::error file=${file}::${file} still holds a location (${location.join(", ")}). ` +
          `Run \`node scripts/strip-media.js ${quoted}\` and commit the result.`,
      );
      failed++;
    }
  }
  return failed;
}

async function main(args) {
  const checkOnly = args[0] === "--check";
  const files = withoutKept(checkOnly ? args.slice(1) : args);
  if (!files.length) return 0;
  const exiftool = await exiftoolPath();
  const failed = checkOnly ? check(exiftool, files) : strip(exiftool, files);
  return failed ? 1 : 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error.message);
      process.exitCode = 1;
    },
  );
}

module.exports = { main, LOCATION_TAG };
