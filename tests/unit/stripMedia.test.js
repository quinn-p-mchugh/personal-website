/**
 * Tests for scripts/strip-media.js and the pre-commit hook that runs it
 * (husky, then lint-staged), using the test files with a made-up location.
 */
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const sharp = require("sharp");

const ROOT = path.join(__dirname, "../..");
const SCRIPT = path.join(ROOT, "scripts/strip-media.js");
const FIXTURES = path.join(__dirname, "fixtures/phone-media");
const LOCATION = /12[.,]3456|12,20\.7|65[.,]4321|\+12\.3456\+065\.4321|Testville|TestPhone/;
const NAMES = ["photo.jpg", "photo.png", "photo.webp", "animated.gif", "android.mp4", "apple.mov"];

/** Copies test files into a new folder. */
function copies(names = NAMES) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "strip-media-"));
  for (const name of names) fs.copyFileSync(path.join(FIXTURES, name), path.join(folder, name));
  return folder;
}

/** Runs the script in a folder. */
function strip(folder, args) {
  return spawnSync("node", [SCRIPT, ...args], { cwd: folder, encoding: "utf8" });
}

test("removes the location from every kind of file, keeping the picture and its orientation", async () => {
  const folder = copies();
  const result = strip(folder, NAMES);
  assert.equal(result.status, 0, result.stderr);
  for (const name of NAMES) {
    const after = fs.readFileSync(path.join(folder, name));
    assert.doesNotMatch(after.toString("latin1"), LOCATION, name);
  }
  for (const name of ["photo.jpg", "photo.png", "photo.webp", "animated.gif"]) {
    const raw = (file) => sharp(file).raw().toBuffer();
    assert.ok((await raw(path.join(folder, name))).equals(await raw(path.join(FIXTURES, name))), `${name}: same picture`);
  }
  assert.equal((await sharp(path.join(folder, "photo.jpg")).metadata()).orientation, 6);
  assert.equal(strip(folder, ["--check", ...NAMES]).status, 0, "nothing left to report");
});

test("drops the video hidden after a motion photo", () => {
  const folder = copies([]);
  const photo = fs.readFileSync(path.join(FIXTURES, "photo.jpg"));
  fs.writeFileSync(path.join(folder, "PXL_MP.jpg"), Buffer.concat([photo, photo]));
  assert.equal(strip(folder, ["PXL_MP.jpg"]).status, 0);
  assert.ok(fs.statSync(path.join(folder, "PXL_MP.jpg")).size < photo.length);
});

test("stops on HEIC, damaged files and files that aren't what their name says", () => {
  const folder = copies([]);
  fs.writeFileSync(path.join(folder, "a.heic"), "not checked");
  fs.copyFileSync(path.join(FIXTURES, "photo.jpg"), path.join(folder, "fake.gif"));
  fs.writeFileSync(path.join(folder, "cut.png"), fs.readFileSync(path.join(FIXTURES, "photo.png")).subarray(0, 40));
  const result = strip(folder, ["a.heic", "fake.gif", "cut.png"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /a\.heic is a HEIC photo, which browsers can't show/);
  assert.match(result.stderr, /fake\.gif couldn't be cleaned \(Not a valid GIF \(looks more like a JPEG\)\)/);
  assert.match(result.stderr, /cut\.png couldn't be cleaned/);
});

test("--check reports a location without changing anything", () => {
  const folder = copies(["photo.webp"]);
  const before = fs.readFileSync(path.join(folder, "photo.webp"));
  const result = strip(folder, ["--check", "photo.webp"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /::error file=photo\.webp::photo\.webp still holds a location \(GPS:GPSVersionID.*\)\. Run `node scripts\/strip-media\.js photo\.webp`/);
  assert.ok(fs.readFileSync(path.join(folder, "photo.webp")).equals(before));
  fs.copyFileSync(path.join(FIXTURES, "photo.jpg"), path.join(folder, "IMG_1.HEIC"));
  const heic = strip(folder, ["--check", "IMG_1.HEIC"]);
  assert.equal(heic.status, 1);
  assert.match(heic.stderr, /::error file=IMG_1\.HEIC::IMG_1\.HEIC is a HEIC photo, which browsers can't show/);
});

test("the hook cleans what's committed, skips keep-location files, and stops bad files", () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "strip-media-repo-"));
  const run = (command, args) => spawnSync(command, args, { cwd: folder, encoding: "utf8", shell: process.platform === "win32" });
  run("git", ["init", "-q"]);
  run("git", ["config", "user.email", "test@example.com"]);
  run("git", ["config", "user.name", "Test"]);
  const packageJson = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  fs.writeFileSync(path.join(folder, "package.json"), JSON.stringify({ name: "t", private: true, "lint-staged": packageJson["lint-staged"] }));
  fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(folder, "node_modules"), "junction");
  fs.mkdirSync(path.join(folder, "scripts"));
  fs.copyFileSync(SCRIPT, path.join(folder, "scripts/strip-media.js"));
  fs.mkdirSync(path.join(folder, ".husky"));
  fs.copyFileSync(path.join(ROOT, ".husky/pre-commit"), path.join(folder, ".husky/pre-commit"));
  fs.writeFileSync(path.join(folder, ".gitignore"), "node_modules\n");
  fs.writeFileSync(path.join(folder, ".gitattributes"), "fixtures/** keep-location\n");
  assert.equal(run("node", [path.join(ROOT, "node_modules/husky/bin.js")]).status, 0);

  fs.copyFileSync(path.join(FIXTURES, "photo.jpg"), path.join(folder, "Photo.JPG"));
  fs.copyFileSync(path.join(FIXTURES, "android.mp4"), path.join(folder, "clip.mp4"));
  fs.mkdirSync(path.join(folder, "fixtures"));
  fs.copyFileSync(path.join(FIXTURES, "photo.png"), path.join(folder, "fixtures/photo.png"));
  run("git", ["add", "-A"]);
  const commit = run("git", ["commit", "-qm", "Add media"]);
  assert.equal(commit.status, 0, commit.stderr);
  const show = (name) => execFileSync("git", ["show", `HEAD:${name}`], { cwd: folder }).toString("latin1");
  assert.doesNotMatch(show("Photo.JPG"), LOCATION, "upper-case names too");
  assert.doesNotMatch(show("clip.mp4"), LOCATION);
  assert.match(show("fixtures/photo.png"), LOCATION, "keep-location files are left alone");
  assert.equal(run("git", ["status", "--porcelain"]).stdout, "");

  fs.writeFileSync(path.join(folder, "p.heic"), "x");
  run("git", ["add", "p.heic"]);
  const stopped = run("git", ["commit", "-qm", "Add HEIC"]);
  assert.notEqual(stopped.status, 0);
  assert.match(stopped.stdout + stopped.stderr, /p\.heic is a HEIC photo/);
});
