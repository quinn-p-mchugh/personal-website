/**
 * Cleans, and optionally shrinks, every image in the built site, wherever it
 * came from: a blog post, a doc, the static folder, the phone posting button.
 *
 * After the build, for each .jpg, .jpeg, .png, .webp and .gif file in the
 * build folder:
 * - removeLocation (on by default): removes location and other hidden
 *   details (camera, time, comments, editing history) without touching the
 *   picture itself, using src/utils/removeLocation.js. Orientation and
 *   color profiles are kept, so photos look the same.
 * - resizeImages (off by default): makes JPEG, PNG and WebP images wider
 *   than maxWidthPixels that wide, in the same format and at the same address. JPEG
 *   and WebP are saved at the given quality; PNG stays lossless. A resized
 *   copy is only used when it is smaller than the original. GIFs and
 *   animated images are never resized (that would freeze or break them).
 *   Nor are images named with ".full" before the ending (sunset.full.jpg;
 *   Docusaurus keeps it in the built name, sunset.full-1a2b3c4d.jpg), for
 *   pictures that should keep their full size and quality.
 *   resizeImages.folders limits resizing to images whose files are in
 *   certain folders, as glob patterns relative to the site's folder. For example,
 *   "blog*" then "/**" (written together; see docusaurus.config.js)
 *   resizes images kept in the blogs' folders, and leaves docs and the
 *   static folder alone. The default, ["**"], resizes every image.
 *   With removeLocation on, resized images keep only their color profile.
 *
 * Images that are part of pages (posts, docs, components) are handled while
 * the site is bundled (src/plugins/removeLocationLoader.js), where each
 * image's own file and folder are still known; this also reaches the small
 * images Docusaurus writes straight into pages. The step after the build
 * handles the rest (the static folder, files other plugins make), and
 * cleans everything once more.
 *
 * This is a safety net and a size saver, not the main privacy guard: the
 * repository is public, so location has to be gone before a file is
 * committed (see scripts/strip-media.js and phone-posting/).
 *
 * Files that can't be read (for example a cut-off PNG) are left as they are,
 * with a warning in the build log. Results are kept in
 * node_modules/.cache/optimize-images, so later builds only work on new or
 * changed images.
 *
 * Options (all optional), in docusaurus.config.js:
 *   ["./src/plugins/optimizeImages", {
 *     removeLocation: true,
 *     resizeImages: {
 *       enabled: false,
 *       folders: ["**"],
 *       maxWidthPixels: 1600,
 *       quality: 80, // JPEG and WebP only; PNG stays lossless
 *     },
 *   }]
 *
 * Docs: https://docusaurus.io/docs/api/plugin-methods/lifecycle-apis#postBuild
 *       https://sharp.pixelplumbing.com/api-output (the image library)
 * Tests: tests/unit/optimizeImages.test.js
 */
const { createHash } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const { createMatcher } = require("@docusaurus/utils");
const { Joi } = require("@docusaurus/utils-validation");
const { removeLocation, sniffType } = require("../utils/removeLocation");

const PLUGIN_NAME = "optimize-images";

/** Change this when the plugin's output changes, so old cached results go. */
const CACHE_VERSION = "2";

/** File endings looked at. */
const EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);

/** Folders in the build folder left alone: the cross-post plugin's copies. */
const SKIPPED_FOLDERS = new Set(["crosspost-images"]);

/**
 * Names of images kept full size: ".full" before the ending, maybe followed
 * by the hash Docusaurus adds (sunset.full.jpg, sunset.full-1a2b3c4d.jpg).
 */
const FULL_SIZE_NAME = /\.full(-[0-9a-f]+)?\.[a-z0-9]+$/i;

/**
 * What the bundling loader did in this process, for the build's summary.
 * Each image is counted once, though the bundler loads it twice (for the
 * browser and the server).
 */
const bundled = { seen: new Set(), resized: 0, cleaned: 0, savedBytes: 0 };

/**
 * Notes what the bundling loader did with an image.
 *
 * Args:
 *     file: The image's own file.
 *     before: Its size before.
 *     result: From processImage.
 */
function countBundled(file, before, result) {
  if (bundled.seen.has(file)) return;
  bundled.seen.add(file);
  if (result.resized) bundled.resized++;
  if (result.removed.length) bundled.cleaned++;
  bundled.savedBytes += before - result.bytes.length;
}

/** How many images are worked on at once. */
const CONCURRENCY = 4;

const DEFAULT_OPTIONS = {
  removeLocation: true,
  resizeImages: { enabled: false, folders: ["**"], maxWidthPixels: 1600, quality: 80 },
};

/** Where Docusaurus puts the images and files it bundles, in the build folder. */
const BUNDLED_FOLDERS = ["assets/images/", "assets/files/"];

const OPTIONS_SCHEMA = Joi.object({
  removeLocation: Joi.boolean().default(DEFAULT_OPTIONS.removeLocation),
  resizeImages: Joi.object({
    enabled: Joi.boolean().default(DEFAULT_OPTIONS.resizeImages.enabled),
    folders: Joi.array().items(Joi.string()).default(DEFAULT_OPTIONS.resizeImages.folders),
    maxWidthPixels: Joi.number().integer().min(16).default(DEFAULT_OPTIONS.resizeImages.maxWidthPixels),
    quality: Joi.number().integer().min(1).max(100).default(DEFAULT_OPTIONS.resizeImages.quality),
  }).default(DEFAULT_OPTIONS.resizeImages),
  id: Joi.any(),
});

/**
 * Lists the images in a folder and the folders inside it.
 *
 * Args:
 *     folder: Where to look.
 *     top: The build folder, to skip SKIPPED_FOLDERS right inside it.
 *
 * Returns:
 *     A promise of full file paths.
 */
async function findImages(folder, top = folder) {
  const found = [];
  for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      if (folder === top && SKIPPED_FOLDERS.has(entry.name)) continue;
      found.push(...(await findImages(full, top)));
    } else if (entry.isFile() && EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      found.push(full);
    }
  }
  return found;
}

/**
 * Tells whether a PNG is animated (an APNG), which sharp would flatten.
 *
 * Args:
 *     bytes: The PNG's contents.
 *
 * Returns:
 *     True if it has an animation control chunk before its picture data.
 */
function isAnimatedPng(bytes) {
  const acTL = bytes.indexOf("acTL");
  const IDAT = bytes.indexOf("IDAT");
  return acTL !== -1 && (IDAT === -1 || acTL < IDAT);
}

/**
 * Makes a smaller copy of a wide JPEG, PNG or WebP.
 *
 * Args:
 *     bytes: The image's contents.
 *     format: "jpeg", "png" or "webp".
 *     options: The plugin's options.
 *
 * Returns:
 *     A promise of the new contents, or null if the image is animated or
 *     sharp can't read it.
 */
async function resized(bytes, format, options) {
  const sharp = require("sharp");
  const info = await sharp(bytes).metadata();
  if ((info.pages || 1) > 1 || (format === "png" && isAnimatedPng(bytes))) return null;
  // autoOrient so the width checked is the width shown.
  const shownWidth = (info.orientation || 1) >= 5 ? info.height : info.width;
  const hasMetadata = Boolean(info.exif || info.xmp || info.iptc || info.comments);
  const tooWide = shownWidth > options.resizeImages.maxWidthPixels;
  if (!tooWide && !(options.removeLocation && hasMetadata)) return { bytes, tooWide, hasMetadata };

  let image = sharp(bytes).rotate().resize({ width: options.resizeImages.maxWidthPixels, withoutEnlargement: true });
  image = options.removeLocation ? image.keepIccProfile() : image.keepMetadata();
  const { quality } = options.resizeImages;
  if (format === "jpeg") image = image.jpeg({ quality, mozjpeg: true });
  else if (format === "webp") image = image.webp({ quality });
  else image = image.png({ compressionLevel: 9 });
  return { bytes: await image.toBuffer(), tooWide, hasMetadata };
}

/**
 * Works out an image's new contents.
 *
 * Args:
 *     bytes: The image's contents.
 *     options: The plugin's options.
 *     fullSize: true to never resize it (only clean it).
 *
 * Returns:
 *     A promise of { bytes, resized, removed }: the new contents (the same
 *     Buffer when nothing changes), whether it was resized, and what was
 *     removed.
 */
async function optimize(bytes, options, fullSize = false) {
  const format = sniffType(bytes.toString("latin1"));
  if (options.resizeImages.enabled && !fullSize && ["jpeg", "png", "webp"].includes(format)) {
    // When sharp can't read it, the cleaner below says why in plainer words.
    const result = await resized(bytes, format, options).catch(() => null);
    // Re-saving can make an image bigger: then the original is kept (and,
    // below, cleaned without re-saving).
    if (result && result.bytes !== bytes && result.bytes.length < bytes.length) {
      const removed = options.removeLocation && result.hasMetadata ? ["hidden details"] : [];
      return { bytes: result.bytes, resized: result.tooWide, removed };
    }
  }
  if (!options.removeLocation) return { bytes, resized: false, removed: [] };
  const cleaned = removeLocation(bytes.toString("latin1"));
  if (!cleaned.removed.length) return { bytes, resized: false, removed: [] };
  return { bytes: Buffer.from(cleaned.data, "latin1"), resized: false, removed: cleaned.removed };
}

/**
 * Tells whether an image should be resized, by its file's place.
 *
 * Args:
 *     source: The image file's path, relative to the site's folder, with
 *         "/" between folders (like "blog-micro/assets/sunset.jpg").
 *     options: The plugin's options.
 *
 * Returns:
 *     True if resizing is on, the file is in an included folder, and its
 *     name doesn't ask for full size.
 */
function shouldResize(source, options) {
  if (!options.resizeImages.enabled || FULL_SIZE_NAME.test(path.posix.basename(source))) return false;
  const folders = options.resizeImages.folders || DEFAULT_OPTIONS.resizeImages.folders;
  return createMatcher(folders)(source.replace(/^\.\//, ""));
}

/**
 * Works out an image's new contents, reusing an earlier build's result.
 *
 * Args:
 *     bytes: The image's contents.
 *     options: The plugin's options.
 *     resize: Whether it may be resized (from shouldResize).
 *     cacheDir: Where results are kept between builds, or null for none.
 *
 * Returns:
 *     A promise of { bytes, resized, removed }, as optimize gives.
 *
 * Raises:
 *     Error: If it can't be read.
 */
async function processImage(bytes, options, resize, cacheDir) {
  const settings = JSON.stringify({ removeLocation: options.removeLocation, resizeImages: options.resizeImages, may: resize });
  const key = createHash("sha256").update(CACHE_VERSION).update(settings).update(bytes).digest("hex");
  const cached = cacheDir && path.join(cacheDir, key);
  if (cached) {
    try {
      const kept = JSON.parse(await fs.readFile(`${cached}.json`, "utf8"));
      return { ...kept, bytes: kept.same ? bytes : await fs.readFile(cached) };
    } catch {
      // Not done before.
    }
  }
  const result = await optimize(bytes, options, !resize);
  if (cached) {
    await fs.mkdir(cacheDir, { recursive: true });
    const same = result.bytes === bytes;
    if (!same) await replaceFile(cached, result.bytes);
    await replaceFile(`${cached}.json`, JSON.stringify({ same, resized: result.resized, removed: result.removed }));
  }
  return result;
}

/**
 * Replaces a file's contents so nothing ever reads it half written (other
 * plugins read the build folder at the same time).
 *
 * Args:
 *     file: The file's path.
 *     bytes: Its new contents.
 */
async function replaceFile(file, bytes) {
  const temporary = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  await fs.writeFile(temporary, bytes);
  await fs.rename(temporary, file);
}

/**
 * Runs a task on every item, a few at a time.
 *
 * Args:
 *     items: The items.
 *     limit: How many at once.
 *     task: An async function of one item.
 */
async function eachLimited(items, limit, task) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await task(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/**
 * Cleans and resizes every image in a built site.
 *
 * Args:
 *     outDir: The build folder.
 *     options: The plugin's options.
 *     cacheDir: Where results are kept between builds, or null for none.
 *     log: { warn } for messages.
 *     sources: How to find each image's own file, for resizeImages.folders:
 *         { siteDir, staticDirectories, bundled }. siteDir and
 *         staticDirectories (relative to it) find files copied from the
 *         static folders; bundled: true skips resizing files in
 *         BUNDLED_FOLDERS, which were resized while bundling. Without it,
 *         folders is matched against paths in the build folder.
 *
 * Returns:
 *     A promise of counts: { images, resized, cleaned, failed, savedBytes }.
 */
async function optimizeFolder(outDir, options, cacheDir, log = console, sources = {}) {
  const counts = { images: 0, resized: 0, cleaned: 0, failed: 0, savedBytes: 0 };
  const files = await findImages(outDir);
  await eachLimited(files, CONCURRENCY, async (file) => {
    counts.images++;
    const name = path.relative(outDir, file).split(path.sep).join("/");
    const bytes = await fs.readFile(file);
    let result;
    try {
      result = await processImage(bytes, options, await mayResize(name, options, sources), cacheDir);
    } catch (error) {
      counts.failed++;
      log.warn(`[${PLUGIN_NAME}] ${name} ${error.message}; left as it is.`);
      return;
    }
    if (result.bytes === bytes) return;
    if (result.resized) counts.resized++;
    if (result.removed.length) counts.cleaned++;
    counts.savedBytes += bytes.length - result.bytes.length;
    await replaceFile(file, result.bytes);
  });
  return counts;
}

/**
 * Tells whether a file in the build folder should be resized.
 *
 * Args:
 *     name: Its path in the build folder, with "/" between folders.
 *     options: The plugin's options.
 *     sources: As for optimizeFolder.
 *
 * Returns:
 *     A promise of true or false.
 */
async function mayResize(name, options, sources) {
  for (const folder of sources.staticDirectories || []) {
    const source = path.join(folder, name);
    try {
      await fs.access(path.resolve(sources.siteDir, source));
      return shouldResize(source.split(path.sep).join("/"), options);
    } catch {
      // Not from this folder.
    }
  }
  if (sources.bundled && BUNDLED_FOLDERS.some((folder) => name.startsWith(folder))) return false;
  return shouldResize(name, options);
}

/**
 * Adds files to the bundler's list of files that, when changed, make it
 * forget what it kept from earlier builds, so a change to this plugin's
 * code takes effect. (A change to docusaurus.config.js already does.)
 *
 * Args:
 *     config: The bundler config Docusaurus made.
 *     files: Full paths.
 */
function addCacheDependencies(config, files) {
  const lists = [config.experiments && config.experiments.cache && config.experiments.cache.buildDependencies, config.cache && config.cache.buildDependencies && config.cache.buildDependencies.config];
  for (const list of lists) if (Array.isArray(list)) list.push(...files);
}

/**
 * The Docusaurus plugin.
 *
 * Args:
 *     context: Docusaurus's context (siteDir).
 *     options: The validated options.
 */
function optimizeImagesPlugin(context, options) {
  const cacheDir = path.join(context.siteDir, "node_modules", ".cache", PLUGIN_NAME);
  return {
    name: PLUGIN_NAME,
    configureWebpack(config) {
      if (!options.removeLocation && !options.resizeImages.enabled) return {};
      addCacheDependencies(config, [__filename, require.resolve("./removeLocationLoader"), require.resolve("../utils/removeLocation")]);
      // Resizing only when building the site, so `npm start` stays quick.
      const loaderOptions = { options: { ...options, resizeImages: { ...options.resizeImages, enabled: options.resizeImages.enabled && config.mode === "production" } }, siteDir: context.siteDir, cacheDir };
      return {
        module: {
          rules: [{ test: /\.(jpe?g|png|webp|gif)$/i, enforce: "pre", use: [{ loader: require.resolve("./removeLocationLoader"), options: loaderOptions }] }],
        },
      };
    },
    async postBuild({ outDir }) {
      if (!options.removeLocation && !options.resizeImages.enabled) return;
      const sources = { siteDir: context.siteDir, staticDirectories: context.siteConfig.staticDirectories || ["static"], bundled: true };
      const counts = await optimizeFolder(outDir, options, cacheDir, console, sources);
      const megabytes = ((counts.savedBytes + bundled.savedBytes) / 1e6).toFixed(1);
      console.log(
        `[${PLUGIN_NAME}] While bundling, ${bundled.seen.size} images: ${bundled.resized} resized, ${bundled.cleaned} had hidden details removed. ` +
          `In the build folder, ${counts.images} images: ${counts.resized} resized, ${counts.cleaned} had hidden details removed, ` +
          `${counts.failed} left as they were. ${megabytes} MB smaller in all.`,
      );
    },
  };
}

optimizeImagesPlugin.validateOptions = ({ validate, options }) => validate(OPTIONS_SCHEMA, options);

module.exports = optimizeImagesPlugin;
module.exports.optimizeFolder = optimizeFolder;
module.exports.DEFAULT_OPTIONS = DEFAULT_OPTIONS;
module.exports.FULL_SIZE_NAME = FULL_SIZE_NAME;
module.exports.processImage = processImage;
module.exports.shouldResize = shouldResize;
module.exports.countBundled = countBundled;
