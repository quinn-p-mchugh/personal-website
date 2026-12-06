/**
 * A webpack loader for images that are part of the site's pages: it removes
 * location and other hidden details, and (when building, with resizing on)
 * shrinks wide images, before Docusaurus either writes the image into a page
 * (images under 10 KB) or copies it to the build folder. Added by
 * src/plugins/optimizeImages.js, which does the work; here, each image's own
 * file is still known, so resizeImages.folders can choose images by folder.
 *
 * It runs before every other loader ("pre"), which Docusaurus's own
 * markdown image loading still lets through. A file it can't read is passed
 * on unchanged; the build step after it warns about it.
 *
 * Options (set by optimizeImages.js): { options, siteDir, cacheDir }.
 *
 * Docs: https://webpack.js.org/api/loaders/#raw-loader
 *       https://webpack.js.org/configuration/module/#ruleenforce
 */
const path = require("node:path");
const { processImage, shouldResize, countBundled } = require("./optimizeImages");

module.exports = function removeLocationLoader(source) {
  const callback = this.async();
  const { options, siteDir, cacheDir } = this.getOptions();
  const file = path.relative(siteDir, this.resourcePath).split(path.sep).join("/");
  processImage(source, options, shouldResize(file, options), cacheDir).then(
    (result) => {
      countBundled(this.resourcePath, source.length, result);
      callback(null, result.bytes);
    },
    // Left for the build step to report.
    () => callback(null, source),
  );
};

module.exports.raw = true;
