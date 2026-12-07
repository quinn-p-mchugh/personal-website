/**
 * Tests for src/plugins/optimizeImages.js, the build step that removes
 * location from every image in the built site and, if asked, resizes wide
 * ones. Runs on a throwaway build folder made from the phone posting test
 * files, which carry made-up location data.
 */
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const sharp = require("sharp");
const { optimizeFolder, DEFAULT_OPTIONS } = require("../../src/plugins/optimizeImages");

const FIXTURES = path.join(__dirname, "fixtures/phone-media");
const LOCATION = /12[.,]3456|12,20\.7|65[.,]4321|Testville|TestPhone/;
const RESIZE_ON = { removeLocation: true, resizeImages: { ...DEFAULT_OPTIONS.resizeImages, enabled: true } };
const quiet = { warn: () => {} };

/** Makes a build folder holding the given files ({ name: Buffer }). */
function buildFolder(files) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "optimize-images-"));
  for (const [name, bytes] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), bytes);
  }
  return folder;
}

/** A plain photo of the given size, with an EXIF block holding location. */
async function widePhoto(width, height, orientation = 1) {
  const plain = await sharp({ create: { width, height, channels: 3, background: "#486" } }).jpeg().toBuffer();
  // Builds the EXIF block by hand: sharp writes orientation separately.
  const fixture = fs.readFileSync(path.join(FIXTURES, "photo.jpg"));
  const app1 = fixture.indexOf(Buffer.from([0xff, 0xe1]));
  const length = fixture.readUInt16BE(app1 + 2);
  const exif = Buffer.from(fixture.subarray(app1, app1 + 2 + length));
  // The fixture's orientation tag holds 6; set the one asked for.
  const tag = exif.indexOf(Buffer.from([0x01, 0x12, 0x00, 0x03]));
  if (tag !== -1) exif.writeUInt16BE(orientation, tag + 8);
  return Buffer.concat([plain.subarray(0, 2), exif, plain.subarray(2)]);
}

test("defaults: location removal on, resizing off", () => {
  assert.equal(DEFAULT_OPTIONS.removeLocation, true);
  assert.equal(DEFAULT_OPTIONS.resizeImages.enabled, false);
});

test("removes location from every kind of image, without re-saving, and leaves the cross-post copies alone", async () => {
  const names = ["photo.jpg", "photo.png", "photo.webp", "animated.gif"];
  const originals = Object.fromEntries(names.map((name) => [`assets/images/${name}`, fs.readFileSync(path.join(FIXTURES, name))]));
  const folder = buildFolder({ ...originals, "crosspost-images/copy.jpg": originals["assets/images/photo.jpg"] });
  const counts = await optimizeFolder(folder, DEFAULT_OPTIONS, null, quiet);
  assert.equal(counts.images, 4);
  assert.equal(counts.resized, 0);
  for (const name of Object.keys(originals)) {
    const after = fs.readFileSync(path.join(folder, name));
    assert.doesNotMatch(after.toString("latin1"), LOCATION, name);
    const raw = async (bytes) => sharp(bytes).raw().toBuffer();
    assert.ok((await raw(after)).equals(await raw(originals[name])), `${name}: the picture is unchanged`);
  }
  assert.ok(fs.readFileSync(path.join(folder, "crosspost-images/copy.jpg")).equals(originals["assets/images/photo.jpg"]));
  assert.ok(fs.readFileSync(path.join(folder, "assets/images/animated.gif")).equals(originals["assets/images/animated.gif"]), "nothing to remove from the GIF");
});

test("resizing on: wide photos become maxWidthPixels wide, turned the right way, without location", async () => {
  const folder = buildFolder({ "a.jpg": await widePhoto(3000, 2000, 6), "small.jpg": fs.readFileSync(path.join(FIXTURES, "photo.jpg")) });
  const counts = await optimizeFolder(folder, RESIZE_ON, null, quiet);
  assert.equal(counts.resized, 1);
  const info = await sharp(fs.readFileSync(path.join(folder, "a.jpg"))).metadata();
  assert.deepEqual([info.width, info.height], [1600, 2400], "turned upright, then 1600 wide");
  assert.equal(info.orientation, undefined);
  for (const name of ["a.jpg", "small.jpg"]) assert.doesNotMatch(fs.readFileSync(path.join(folder, name)).toString("latin1"), LOCATION, name);
});

test("resizing on, location removal off: details are kept", async () => {
  const folder = buildFolder({ "a.jpg": await widePhoto(3000, 2000) });
  await optimizeFolder(folder, { removeLocation: false, resizeImages: RESIZE_ON.resizeImages }, null, quiet);
  const after = fs.readFileSync(path.join(folder, "a.jpg"));
  assert.equal((await sharp(after).metadata()).width, 1600);
  assert.match(after.toString("latin1"), /GPS|Exif/);
});

test("animated and unreadable images are left as they are", async () => {
  const gif = fs.readFileSync(path.join(FIXTURES, "animated.gif"));
  const animated = await sharp(gif, { animated: true }).resize({ width: 2000 }).webp().toBuffer();
  assert.ok((await sharp(animated).metadata()).pages > 1);
  const broken = fs.readFileSync(path.join(FIXTURES, "photo.png")).subarray(0, 100);
  const folder = buildFolder({ "anim.webp": animated, "broken.png": broken });
  const warnings = [];
  const counts = await optimizeFolder(folder, RESIZE_ON, null, { warn: (message) => warnings.push(message) });
  assert.equal(counts.failed, 1);
  assert.match(warnings[0], /broken\.png couldn't be checked for location data \(the file ends early\); left as it is/);
  assert.ok(fs.readFileSync(path.join(folder, "anim.webp")).equals(animated));
  assert.ok(fs.readFileSync(path.join(folder, "broken.png")).equals(broken));
});

test("later builds reuse earlier results", async () => {
  const photo = await widePhoto(3000, 2000);
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), "optimize-images-cache-"));
  const first = buildFolder({ "a.jpg": photo });
  await optimizeFolder(first, RESIZE_ON, cache, quiet);
  assert.ok(fs.readdirSync(cache).length >= 2);
  const second = buildFolder({ "a.jpg": photo });
  await optimizeFolder(second, RESIZE_ON, cache, quiet);
  assert.ok(fs.readFileSync(path.join(first, "a.jpg")).equals(fs.readFileSync(path.join(second, "a.jpg"))));
});

test("exiftool agrees: no location left (skipped without exiftool)", async (t) => {
  try {
    execFileSync("exiftool", ["-ver"]);
  } catch {
    t.skip("exiftool isn't installed");
    return;
  }
  const folder = buildFolder({ "a.jpg": await widePhoto(3000, 2000, 6), "b.png": fs.readFileSync(path.join(FIXTURES, "photo.png")) });
  await optimizeFolder(folder, RESIZE_ON, null, quiet);
  const output = execFileSync("exiftool", ["-q", "-gps:all", "-xmp:all", "-iptc:all", folder]).toString();
  assert.equal(output.trim(), "");
});

/** Runs the bundling loader on an image, as the bundler would. */
function runLoader(bytes, resourcePath, loaderOptions) {
  const loader = require("../../src/plugins/removeLocationLoader");
  return new Promise((resolve, reject) => {
    loader.call(
      {
        resourcePath,
        getOptions: () => loaderOptions,
        async: () => (error, result) => (error ? reject(error) : resolve(result)),
      },
      bytes,
    );
  });
}

test("while bundling, images are cleaned (and resized when building) before Docusaurus writes small ones into pages", async () => {
  const plugin = require("../../src/plugins/optimizeImages");
  const site = fs.mkdtempSync(path.join(os.tmpdir(), "optimize-images-site-"));
  const config = (mode) => ({ mode, experiments: { cache: { buildDependencies: [] } } });
  const built = config("production");
  const on = plugin({ siteDir: site, siteConfig: {} }, RESIZE_ON).configureWebpack(built);
  const rule = on.module.rules[0];
  assert.equal(rule.enforce, "pre", "runs even for Docusaurus's own image loading");
  assert.ok(rule.test.test("a.JPG"));
  assert.ok(built.experiments.cache.buildDependencies.some((file) => file.endsWith("removeLocationLoader.js")), "changing the plugin clears the bundler's cache");
  assert.equal(rule.use[0].options.options.resizeImages.enabled, true);
  const dev = plugin({ siteDir: site, siteConfig: {} }, RESIZE_ON).configureWebpack(config("development"));
  assert.equal(dev.module.rules[0].use[0].options.options.resizeImages.enabled, false, "npm start doesn't resize");
  assert.deepEqual(plugin({ siteDir: site, siteConfig: {} }, { removeLocation: false, resizeImages: DEFAULT_OPTIONS.resizeImages }).configureWebpack(config("production")), {});

  const loaderOptions = rule.use[0].options;
  const photo = fs.readFileSync(path.join(FIXTURES, "photo.jpg"));
  assert.doesNotMatch((await runLoader(photo, path.join(site, "docs/a.jpg"), loaderOptions)).toString("latin1"), LOCATION);
  const gif = fs.readFileSync(path.join(FIXTURES, "animated.gif"));
  assert.equal(await runLoader(gif, path.join(site, "a.gif"), loaderOptions), gif, "nothing to remove: passed on as it is");
  const broken = photo.subarray(0, 50);
  assert.equal(await runLoader(broken, path.join(site, "a.jpg"), loaderOptions), broken, "unreadable: passed on for the build step to report");
  const wide = await widePhoto(3000, 2000);
  assert.equal((await sharp(await runLoader(wide, path.join(site, "blog/assets/a.jpg"), loaderOptions)).metadata()).width, 1600);
});

test("resizeImages.folders: only images kept in the chosen folders are resized", async () => {
  const plugin = require("../../src/plugins/optimizeImages");
  const { shouldResize } = plugin;
  const blogsOnly = { removeLocation: true, resizeImages: { ...RESIZE_ON.resizeImages, folders: ["blog*/**"] } };
  assert.equal(shouldResize("blog/assets/a.jpg", blogsOnly), true);
  assert.equal(shouldResize("blog-micro/2026/a.png", blogsOnly), true);
  assert.equal(shouldResize("docs/assets/a.jpg", blogsOnly), false);
  assert.equal(shouldResize("static/img/a.jpg", blogsOnly), false);
  assert.equal(shouldResize("blog/assets/a.full.jpg", blogsOnly), false, ".full still wins");
  assert.equal(shouldResize("docs/a.jpg", RESIZE_ON), true, "the default includes everything");
  assert.equal(shouldResize("blog/a.jpg", { ...blogsOnly, resizeImages: { ...blogsOnly.resizeImages, enabled: false } }), false);

  // In the build: bundled images were done while bundling; static files
  // are matched by their place in the static folder.
  const site = fs.mkdtempSync(path.join(os.tmpdir(), "optimize-images-site-"));
  const photo = await widePhoto(3000, 2000);
  fs.mkdirSync(path.join(site, "static/img"), { recursive: true });
  fs.writeFileSync(path.join(site, "static/img/header.jpg"), photo);
  const staticBlogs = { ...blogsOnly, resizeImages: { ...blogsOnly.resizeImages, folders: ["blog*/**", "static/blog/**"] } };
  const folder = buildFolder({ "img/header.jpg": photo, "blog/photo.jpg": photo, "assets/images/a-1a2b3c4d.jpg": photo });
  fs.mkdirSync(path.join(site, "static/blog"), { recursive: true });
  fs.writeFileSync(path.join(site, "static/blog/photo.jpg"), photo);
  const sources = { siteDir: site, staticDirectories: ["static"], bundled: true };
  await optimizeFolder(folder, staticBlogs, null, quiet, sources);
  const width = async (name) => (await sharp(fs.readFileSync(path.join(folder, name))).metadata()).width;
  assert.equal(await width("img/header.jpg"), 3000, "static/img isn't included");
  assert.equal(await width("blog/photo.jpg"), 1600, "static/blog is");
  assert.equal(await width("assets/images/a-1a2b3c4d.jpg"), 3000, "bundled: already decided while bundling");
  assert.doesNotMatch(fs.readFileSync(path.join(folder, "img/header.jpg")).toString("latin1"), LOCATION, "still cleaned");
});

test("images named .full keep their full size, and still lose their location", async () => {
  const { FULL_SIZE_NAME } = require("../../src/plugins/optimizeImages");
  for (const name of ["sunset.full.jpg", "sunset.full-1a2b3c4d.jpg", "a.FULL.PNG"]) assert.match(name, FULL_SIZE_NAME);
  for (const name of ["full.jpg", "sunset-full.jpg", "sunset.fuller.jpg"]) assert.doesNotMatch(name, FULL_SIZE_NAME);
  const photo = await widePhoto(3000, 2000);
  const folder = buildFolder({ "assets/images/big.full-1a2b3c4d.jpg": photo, "assets/images/big-1a2b3c4d.jpg": photo });
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), "optimize-images-cache-"));
  const counts = await optimizeFolder(folder, RESIZE_ON, cache, quiet);
  assert.equal(counts.resized, 1, "the same picture is cached apart under each name");
  const full = fs.readFileSync(path.join(folder, "assets/images/big.full-1a2b3c4d.jpg"));
  assert.equal((await sharp(full).metadata()).width, 3000);
  assert.doesNotMatch(full.toString("latin1"), LOCATION);
  assert.ok((await sharp(full).raw().toBuffer()).equals(await sharp(photo).raw().toBuffer()), "not re-saved");
  assert.equal((await sharp(fs.readFileSync(path.join(folder, "assets/images/big-1a2b3c4d.jpg"))).metadata()).width, 1600);
});

test("resizing on: an image that isn't too wide is cleaned without being re-saved", async () => {
  const photo = await widePhoto(1200, 800);
  const folder = buildFolder({ "blog/a.jpg": photo });
  const counts = await optimizeFolder(folder, RESIZE_ON, null, quiet);
  assert.equal(counts.resized, 0);
  const after = fs.readFileSync(path.join(folder, "blog/a.jpg"));
  assert.doesNotMatch(after.toString("latin1"), LOCATION);
  assert.ok((await sharp(after).raw().toBuffer()).equals(await sharp(photo).raw().toBuffer()), "same pixels: not re-saved");
});
