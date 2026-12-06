/**
 * A webpack loader that removes location and other hidden details from an
 * image as the site is bundled, before Docusaurus either writes it into a
 * page (images under 10 KB) or copies it to the build folder. Added by
 * src/plugins/optimizeImages.js when its removeLocation option is on.
 *
 * It runs before every other loader ("pre"), which Docusaurus's own
 * markdown image loading still lets through. A file it can't read is passed
 * on unchanged; the build step after it warns about it.
 *
 * Docs: https://webpack.js.org/api/loaders/#raw-loader
 *       https://webpack.js.org/configuration/module/#ruleenforce
 */
const { removeLocation } = require("../utils/removeLocation");

module.exports = function removeLocationLoader(source) {
  try {
    const result = removeLocation(source.toString("latin1"));
    if (result.removed.length) return Buffer.from(result.data, "latin1");
  } catch {
    // Left for the build step to report.
  }
  return source;
};

module.exports.raw = true;
