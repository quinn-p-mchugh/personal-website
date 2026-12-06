/**
 * Tests for scripts/clean-media.js and the pre-commit hook that runs it,
 * in a throwaway git repository holding copies of the script.
 */
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { clean } = require("../../scripts/clean-media");

const ROOT = path.join(__dirname, "../..");
const FIXTURES = path.join(__dirname, "fixtures/phone-media");
const LOCATION = /12[.,]3456|12,20\.7|65[.,]4321|\+12\.3456\+065\.4321|Testville|TestPhone/;
const NAMES = ["photo.jpg", "photo.png", "photo.webp", "animated.gif", "android.mp4", "apple.mov"];

/** Makes a git repository with the hook set up the way `npm install` does. */
function repository() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "clean-media-"));
  const run = (command, args, options = {}) => spawnSync(command, args, { cwd: folder, encoding: "latin1", ...options });
  run("git", ["init", "-q"]);
  run("git", ["config", "user.email", "test@example.com"]);
  run("git", ["config", "user.name", "Test"]);
  for (const file of ["scripts/clean-media.js", "scripts/install-git-hooks.js", "src/utils/removeLocation.js", ".githooks/pre-commit"]) {
    fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, file), path.join(folder, file));
  }
  fs.chmodSync(path.join(folder, ".githooks/pre-commit"), 0o755);
  run("node", ["scripts/install-git-hooks.js"]);
  return { folder, run };
}

test("a cleaned file has nothing left to remove", () => {
  for (const name of NAMES) {
    const once = clean(fs.readFileSync(path.join(FIXTURES, name)));
    assert.ok(once.bytes, name);
    const twice = clean(once.bytes);
    assert.deepEqual(twice.removed, [], name);
    assert.equal(twice.bytes, once.bytes);
  }
});

test("the hook cleans what's committed and the file on disk", () => {
  const { folder, run } = repository();
  for (const name of NAMES) fs.copyFileSync(path.join(FIXTURES, name), path.join(folder, name));
  run("git", ["add", "-A"]);
  const commit = run("git", ["commit", "-qm", "Add media"]);
  assert.equal(commit.status, 0, commit.stderr);
  assert.match(commit.stderr, /Removed from photo\.jpg: EXIF/, "git shows hook output on stderr");
  for (const name of NAMES) {
    const committed = execFileSync("git", ["show", `HEAD:${name}`], { cwd: folder }).toString("latin1");
    assert.doesNotMatch(committed, LOCATION, name);
    assert.equal(fs.readFileSync(path.join(folder, name)).toString("latin1"), committed, `${name} on disk matches`);
  }
  assert.equal(run("git", ["status", "--porcelain"]).stdout, "");
});

test("the hook also works for `git commit -a`", () => {
  const { folder, run } = repository();
  fs.writeFileSync(path.join(folder, "a.png"), fs.readFileSync(path.join(FIXTURES, "animated.gif")));
  run("git", ["add", "-A"]);
  run("git", ["commit", "-qm", "First"]);
  fs.copyFileSync(path.join(FIXTURES, "photo.png"), path.join(folder, "a.png"));
  assert.equal(run("git", ["commit", "-qam", "Second"]).status, 0);
  assert.doesNotMatch(execFileSync("git", ["show", "HEAD:a.png"], { cwd: folder }).toString("latin1"), LOCATION);
});

test("the hook stops HEIC and damaged files, and can be turned off", () => {
  const { folder, run } = repository();
  const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic"), Buffer.alloc(12)]);
  fs.writeFileSync(path.join(folder, "p.jpg"), heic);
  fs.writeFileSync(path.join(folder, "cut.png"), fs.readFileSync(path.join(FIXTURES, "photo.png")).subarray(0, 60));
  run("git", ["add", "-A"]);
  const stopped = run("git", ["commit", "-qm", "Add"]);
  assert.equal(stopped.status, 1);
  assert.match(stopped.stderr, /p\.jpg is a HEIC\/HEIF photo, which browsers can't show\. Convert it to JPEG first/);
  assert.match(stopped.stderr, /cut\.png couldn't be checked for location data \(the file ends early\)/);
  assert.match(stopped.stderr, /The commit was stopped/);
  run("git", ["config", "hooks.removeLocation", "false"]);
  assert.equal(run("git", ["commit", "-qm", "Add"]).status, 0);
});

test("files marked keep-location are left alone", () => {
  const { folder, run } = repository();
  fs.writeFileSync(path.join(folder, ".gitattributes"), "fixtures/** keep-location\n");
  fs.mkdirSync(path.join(folder, "fixtures"));
  fs.copyFileSync(path.join(FIXTURES, "photo.jpg"), path.join(folder, "fixtures/photo.jpg"));
  run("git", ["add", "-A"]);
  assert.equal(run("git", ["commit", "-qm", "Add"]).status, 0);
  assert.match(execFileSync("git", ["show", "HEAD:fixtures/photo.jpg"], { cwd: folder }).toString("latin1"), LOCATION);
  assert.equal(run("node", ["scripts/clean-media.js", "--check", "fixtures/photo.jpg"]).status, 0);
});

test("--check reports without changing; a plain run cleans in place", () => {
  const { folder, run } = repository();
  fs.copyFileSync(path.join(FIXTURES, "photo.webp"), path.join(folder, "a.webp"));
  const before = fs.readFileSync(path.join(folder, "a.webp"));
  const check = run("node", ["scripts/clean-media.js", "--check", "a.webp"]);
  assert.equal(check.status, 1);
  assert.match(check.stderr, /::error file=a\.webp::a\.webp still has hidden details: EXIF \(location, camera, time\), XMP\. Run `node scripts\/clean-media\.js a\.webp`/);
  assert.ok(fs.readFileSync(path.join(folder, "a.webp")).equals(before));
  assert.equal(run("node", ["scripts/clean-media.js", "."]).status, 0);
  assert.doesNotMatch(fs.readFileSync(path.join(folder, "a.webp")).toString("latin1"), LOCATION);
  assert.equal(run("node", ["scripts/clean-media.js", "--check", "a.webp"]).status, 0);
});

test("the hook setup leaves someone else's hooks folder alone", () => {
  const { folder, run } = repository();
  assert.equal(run("git", ["config", "core.hooksPath"]).stdout.trim(), ".githooks");
  run("git", ["config", "core.hooksPath", "my-hooks"]);
  const again = run("node", ["scripts/install-git-hooks.js"]);
  assert.match(again.stdout, /already "my-hooks"; left as it is/);
  assert.equal(run("git", ["config", "core.hooksPath"]).stdout.trim(), "my-hooks");
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "no-git-"));
  assert.equal(spawnSync("node", [path.join(folder, "scripts/install-git-hooks.js")], { cwd: outside }).status, 0);
});
