/**
 * Removes location and other metadata from photos, GIFs and videos,
 * without re-encoding them: the picture and sound stay exactly as they
 * were, and only metadata blocks are cut out (or, in videos, blanked).
 *
 * Used by:
 * - phone-posting/post-to-blog.js, which carries an exact copy of the part
 *   between the BEGIN and END lines (it must be one file to paste into the
 *   phone app; tests/unit/phonePosting.test.js checks the copies match);
 * - src/plugins/optimizeImages.js and removeLocationLoader.js (the site's
 *   build).
 * Media committed from a computer is cleaned by ExifTool instead
 * (scripts/strip-media.js), which can use a real library there.
 *
 * The rule is "keep only what the picture needs": every block a format
 * doesn't need to show the picture is dropped, whatever it holds, so a
 * location in a block nobody expected is dropped too. Files are handled as
 * "binary" text, one character per byte (Node: buffer.toString("latin1")).
 *
 * Docs:
 *   JPEG: https://www.w3.org/Graphics/JPEG/itu-t81.pdf (markers, B.1)
 *   EXIF: https://www.cipa.jp/std/documents/e/DC-X008-Translation-2019-E.pdf
 *   PNG: https://www.w3.org/TR/png-3/ (chunks)
 *   WebP: https://developers.google.com/speed/webp/docs/riff_container
 *   GIF: https://www.w3.org/Graphics/GIF/spec-gif89a.txt
 *   MP4/MOV: https://developer.apple.com/documentation/quicktime-file-format
 *   3GPP location box (loci): https://www.etsi.org/deliver/etsi_ts/126200_126299/126244/
 * Tests: tests/unit/removeLocation.test.js
 */

// BEGIN removeLocation (copied exactly into phone-posting/post-to-blog.js)

/** What each file type is, for files whose type comes from their bytes. */
const FILE_TYPES = {
  jpeg: { mime: "image/jpeg", extension: "jpg", kind: "photo" },
  png: { mime: "image/png", extension: "png", kind: "photo" },
  webp: { mime: "image/webp", extension: "webp", kind: "photo" },
  avif: { mime: "image/avif", extension: "avif", kind: "photo" },
  gif: { mime: "image/gif", extension: "gif", kind: "GIF" },
  mp4: { mime: "video/mp4", extension: "mp4", kind: "video" },
  mov: { mime: "video/quicktime", extension: "mov", kind: "video" },
  webm: { mime: "video/webm", extension: "webm", kind: "video" },
};

/**
 * Reads a whole number from binary text.
 *
 * Args:
 *     data: Binary text.
 *     index: Where the number starts.
 *     bytes: 2 or 4.
 *     little: true for little-endian (least significant byte first).
 *
 * Returns:
 *     The number.
 *
 * Raises:
 *     Error: If the number runs past the end of the data.
 */
function readNumber(data, index, bytes, little) {
  if (index < 0 || index + bytes > data.length) throw new Error("the file ends early");
  let value = 0;
  for (let offset = 0; offset < bytes; offset += 1) {
    value = value * 256 + data.charCodeAt(index + (little ? bytes - 1 - offset : offset));
  }
  return value;
}

/**
 * Writes a whole number as binary text.
 *
 * Args:
 *     value: The number.
 *     bytes: 2 or 4.
 *     little: true for little-endian.
 *
 * Returns:
 *     Binary text.
 */
function writeNumber(value, bytes, little) {
  const characters = [];
  for (let offset = bytes - 1; offset >= 0; offset -= 1) characters.push(String.fromCharCode(Math.floor(value / 256 ** offset) % 256));
  return (little ? characters.reverse() : characters).join("");
}

/**
 * Works out a file's type from its first bytes, whatever it's called.
 *
 * Args:
 *     data: The file, as binary text.
 *
 * Returns:
 *     "jpeg", "png", "webp", "gif", "mp4", "mov", "webm", "heif", "avif",
 *     or "" for anything else.
 */
function sniffType(data) {
  if (data.startsWith("\xff\xd8\xff")) return "jpeg";
  if (data.startsWith("\x89PNG\r\n\x1a\n")) return "png";
  if (data.startsWith("RIFF") && data.slice(8, 12) === "WEBP") return "webp";
  if (/^GIF8[79]a/.test(data.slice(0, 6))) return "gif";
  if (data.startsWith("\x1a\x45\xdf\xa3")) return "webm";
  if (data.slice(4, 8) === "ftyp") {
    const brand = data.slice(8, 12);
    if (/^(heic|heix|hevc|hevx|heim|heis|hevm|hevs|mif1|msf1)$/.test(brand)) return "heif";
    if (/^avi[fs]$/.test(brand)) return "avif";
    return brand === "qt  " ? "mov" : "mp4";
  }
  // Old QuickTime files may start with another box.
  if (/^(moov|mdat|wide|free|skip|pnot)$/.test(data.slice(4, 8))) return "mov";
  return "";
}

/**
 * Finds a JPEG's orientation in its EXIF block: the one detail kept, since
 * without it photos taken with the phone turned can show sideways.
 *
 * Args:
 *     exif: The EXIF block's content, starting "Exif\0\0".
 *
 * Returns:
 *     The orientation (1 to 8), or 1 when it isn't there or can't be read.
 */
function exifOrientation(exif) {
  try {
    const tiff = 6;
    const little = exif.slice(tiff, tiff + 2) === "II";
    const ifd = tiff + readNumber(exif, tiff + 4, 4, little);
    const count = readNumber(exif, ifd, 2, little);
    for (let entry = 0; entry < count; entry += 1) {
      const at = ifd + 2 + entry * 12;
      if (readNumber(exif, at, 2, little) === 0x0112) {
        const value = readNumber(exif, at + 8, 2, little);
        return value >= 1 && value <= 8 ? value : 1;
      }
    }
  } catch (error) {
    // An unreadable block: no orientation.
  }
  return 1;
}

/**
 * Makes a JPEG EXIF block holding only an orientation.
 *
 * Args:
 *     orientation: 2 to 8.
 *
 * Returns:
 *     The whole block (marker included), as binary text.
 */
function orientationBlock(orientation) {
  // Big-endian TIFF header, then one entry: tag 0x0112, SHORT, count 1.
  const tiff = "MM\x00\x2a" + writeNumber(8, 4) + writeNumber(1, 2) + writeNumber(0x0112, 2) + writeNumber(3, 2) + writeNumber(1, 4) + writeNumber(orientation, 2) + "\x00\x00" + writeNumber(0, 4);
  const exif = "Exif\x00\x00" + tiff;
  return "\xff\xe1" + writeNumber(exif.length + 2, 2) + exif;
}

/**
 * Names a JPEG metadata block, for the list of what was removed.
 *
 * Args:
 *     marker: The block's marker (0xe0 to 0xef, or 0xfe).
 *     content: Its content.
 *
 * Returns:
 *     A short name.
 */
function jpegBlockName(marker, content) {
  if (marker === 0xe1 && content.startsWith("Exif\x00")) return "EXIF (location, camera, time)";
  if (marker === 0xe1 && content.startsWith("http://ns.adobe.com/")) return "XMP";
  if (marker === 0xe2 && content.startsWith("MPF\x00")) return "extra pictures (MPF)";
  if (marker === 0xed) return "Photoshop/IPTC";
  if (marker === 0xfe) return "comment";
  return `APP${marker - 0xe0} data`;
}

/**
 * Removes a JPEG's metadata. Kept: the blocks that draw the picture, JFIF,
 * the color profile (ICC), Adobe's color block, and a non-upright
 * orientation. Dropped: every other APPn block (EXIF, XMP, IPTC, MPF,
 * makers' own), comments, and anything after the picture ends, like a
 * motion photo's video or an Ultra HDR photo's second image.
 *
 * Args:
 *     data: The JPEG, as binary text.
 *
 * Returns:
 *     { data, removed }: the cleaned JPEG, and names of what was removed.
 *
 * Raises:
 *     Error: If its layout can't be read.
 */
function cleanJpeg(data) {
  const parts = ["\xff\xd8"];
  const removed = [];
  let orientation = 1;
  let index = 2;
  for (;;) {
    if (index + 1 >= data.length) throw new Error("the file ends early");
    if (data.charCodeAt(index) !== 0xff) throw new Error("a block is out of place");
    const marker = data.charCodeAt(index + 1);
    if (marker === 0xff) {
      index += 1; // fill byte
      continue;
    }
    if (marker === 0xd9) {
      parts.push("\xff\xd9");
      if (index + 2 < data.length) removed.push("data after the picture (like a motion photo's video)");
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(data.slice(index, index + 2));
      index += 2;
      continue;
    }
    const length = readNumber(data, index + 2, 2, false);
    const end = index + 2 + length;
    if (length < 2) throw new Error("a block is out of place");
    if (end > data.length) throw new Error("the file ends early");
    const content = data.slice(index + 4, end);
    const isMetadata = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
    const keep = !isMetadata ||
      (marker === 0xe0 && content.startsWith("JFIF\x00")) ||
      (marker === 0xe2 && content.startsWith("ICC_PROFILE\x00")) ||
      (marker === 0xee && content.startsWith("Adobe"));
    if (keep) {
      parts.push(data.slice(index, end));
    } else {
      const isExif = marker === 0xe1 && content.startsWith("Exif\x00");
      const turn = isExif ? exifOrientation(content) : 1;
      if (orientation === 1) orientation = turn;
      // A block holding only the orientation (as this makes) isn't news.
      if (!isExif || data.slice(index, end) !== orientationBlock(turn)) removed.push(jpegBlockName(marker, content));
    }
    index = end;
    if (marker === 0xda) {
      // The scan's picture data, up to the next marker. Inside it, 0xff is
      // followed by 0x00 (a stuffed byte) or a restart marker (d0 to d7).
      let at = index;
      for (;;) {
        at = data.indexOf("\xff", at);
        if (at === -1 || at + 1 >= data.length) throw new Error("the file ends early");
        const next = data.charCodeAt(at + 1);
        if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) at += 2;
        else if (next === 0xff) at += 1;
        else break;
      }
      parts.push(data.slice(index, at));
      index = at;
    }
  }
  if (orientation !== 1) {
    // After JFIF's block when there is one, which must come first.
    const place = parts.length > 1 && parts[1].startsWith("\xff\xe0") ? 2 : 1;
    parts.splice(place, 0, orientationBlock(orientation));
  }
  return { data: parts.join(""), removed };
}

/** PNG chunks other than the critical ones (IHDR, PLTE, IDAT, IEND) that only describe how to show the picture. */
const PNG_KEEP = new Set(["tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "sBIT", "bKGD", "pHYs", "hIST", "sPLT", "cICP", "mDCV", "mDCv", "cLLI", "cLLi", "acTL", "fcTL", "fdAT"]);

/**
 * Removes a PNG's metadata. Kept: critical chunks and those that describe
 * color, transparency, size and animation. Dropped: EXIF, text (where XMP
 * and camera details go), time, unknown chunks, and anything after IEND.
 *
 * Args:
 *     data: The PNG, as binary text.
 *
 * Returns:
 *     { data, removed }.
 *
 * Raises:
 *     Error: If its layout can't be read.
 */
function cleanPng(data) {
  const parts = [data.slice(0, 8)];
  const removed = [];
  let index = 8;
  for (;;) {
    const length = readNumber(data, index, 4, false);
    const type = data.slice(index + 4, index + 8);
    const end = index + 12 + length;
    if (end > data.length) throw new Error("the file ends early");
    // A capital first letter marks a chunk the picture can't do without.
    const critical = type.charCodeAt(0) >= 0x41 && type.charCodeAt(0) <= 0x5a;
    if (critical || PNG_KEEP.has(type)) parts.push(data.slice(index, end));
    else removed.push(type === "eXIf" ? "EXIF (location, camera, time)" : /^(tEXt|iTXt|zTXt)$/.test(type) ? "text (XMP, camera)" : `${type} chunk`);
    index = end;
    if (type === "IEND") break;
  }
  if (index < data.length) removed.push("data after the picture");
  return { data: parts.join(""), removed };
}

/** WebP chunks that draw the picture or its color. */
const WEBP_KEEP = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF", "ICCP"]);

/**
 * Removes a WebP's metadata: every chunk but the picture, animation and
 * color profile ones, the matching flags, and anything after the file's
 * stated end.
 *
 * Args:
 *     data: The WebP, as binary text.
 *
 * Returns:
 *     { data, removed }.
 *
 * Raises:
 *     Error: If its layout can't be read.
 */
function cleanWebp(data) {
  const end = 8 + readNumber(data, 4, 4, true);
  if (end > data.length) throw new Error("the file ends early");
  const parts = [];
  const removed = [];
  let index = 12;
  while (index + 8 <= end) {
    const type = data.slice(index, index + 4);
    const size = readNumber(data, index + 4, 4, true);
    if (index + 8 + size > end) throw new Error("the file ends early");
    const next = Math.min(end, index + 8 + size + (size % 2));
    let chunk = data.slice(index, next);
    if (WEBP_KEEP.has(type)) {
      // VP8X's flags say which metadata chunks follow: EXIF is 8, XMP 4.
      if (type === "VP8X") chunk = chunk.slice(0, 8) + String.fromCharCode(chunk.charCodeAt(8) & ~0x0c) + chunk.slice(9);
      parts.push(chunk);
    } else {
      removed.push(type === "EXIF" ? "EXIF (location, camera, time)" : type === "XMP " ? "XMP" : `${type.trim()} chunk`);
    }
    index = next;
  }
  if (end < data.length) removed.push("data after the picture");
  const body = "WEBP" + parts.join("");
  return { data: "RIFF" + writeNumber(body.length, 4, true) + body, removed };
}

/**
 * Finds the end of a run of GIF sub-blocks (each a length byte, then that
 * many bytes, ending with a zero length).
 *
 * Args:
 *     data: The GIF, as binary text.
 *     index: Where the first length byte is.
 *
 * Returns:
 *     Where the run ends (after the zero).
 */
function gifBlocksEnd(data, index) {
  let at = index;
  for (;;) {
    if (at >= data.length) throw new Error("the file ends early");
    const size = data.charCodeAt(at);
    at += 1 + size;
    if (size === 0) return at;
  }
}

/**
 * Removes a GIF's metadata: comments, and application blocks other than
 * the one that makes it loop (XMP goes in one). Frames, timing and
 * looping are kept; anything after the end is dropped.
 *
 * Args:
 *     data: The GIF, as binary text.
 *
 * Returns:
 *     { data, removed }.
 *
 * Raises:
 *     Error: If its layout can't be read.
 */
function cleanGif(data) {
  let index = 13;
  const flags = data.charCodeAt(10);
  if (flags & 0x80) index += 3 * 2 ** ((flags & 7) + 1);
  const parts = [data.slice(0, index)];
  const removed = [];
  for (;;) {
    if (index >= data.length) throw new Error("the file ends early");
    const block = data.charCodeAt(index);
    if (block === 0x3b) {
      parts.push(";");
      if (index + 1 < data.length) removed.push("data after the picture");
      break;
    }
    let end;
    if (block === 0x2c) {
      // A frame: its descriptor, its own colors, then its picture data.
      end = index + 10;
      const frameFlags = data.charCodeAt(index + 9);
      if (frameFlags & 0x80) end += 3 * 2 ** ((frameFlags & 7) + 1);
      end = gifBlocksEnd(data, end + 1);
      parts.push(data.slice(index, end));
    } else if (block === 0x21) {
      const label = data.charCodeAt(index + 1);
      end = gifBlocksEnd(data, index + 2);
      const application = label === 0xff ? data.slice(index + 3, index + 14) : "";
      if (label === 0xf9 || label === 0x01 || application === "NETSCAPE2.0" || application === "ANIMEXTS1.0") parts.push(data.slice(index, end));
      else removed.push(label === 0xfe ? "comment" : application.startsWith("XMP") ? "XMP" : "application data");
    } else {
      throw new Error("a block is out of place");
    }
    index = end;
  }
  return { data: parts.join(""), removed };
}

/**
 * Lists the boxes inside part of an MP4 or MOV file.
 *
 * Args:
 *     data: The file, as binary text.
 *     start: Where the first box starts.
 *     end: Where the last box ends.
 *
 * Returns:
 *     [{ type, start, end, header }]: header is the size of the box's own
 *     header (8, or 16 for a 64-bit size).
 *
 * Raises:
 *     Error: If a box runs past the end.
 */
function boxesIn(data, start, end) {
  const boxes = [];
  let index = start;
  while (index + 8 <= end) {
    let size = readNumber(data, index, 4, false);
    let header = 8;
    if (size === 1) {
      size = readNumber(data, index + 8, 4, false) * 4294967296 + readNumber(data, index + 12, 4, false);
      header = 16;
    } else if (size === 0) {
      size = end - index; // to the end
    }
    if (size < header || index + size > end) throw new Error("a box is out of place");
    boxes.push({ type: data.slice(index + 4, index + 8), start: index, end: index + size, header });
    index += size;
  }
  return boxes;
}

/** The UUID of an XMP box in MP4 files. */
const XMP_UUID = "\xbe\x7a\xcf\xcb\x97\xa9\x42\xe8\x9c\x71\x99\x94\x91\xe3\xaf\xac";

/**
 * Removes the metadata from an MP4 or MOV video without changing its size
 * or layout: each metadata box ("udta", "meta", XMP) is renamed "free",
 * which players skip, and filled with zeros. These hold the location
 * (Android's "©xyz" and "loci", Apple's "com.apple.quicktime.location"),
 * camera details and titles; the picture, sound, rotation and recording
 * date are elsewhere and kept.
 *
 * Args:
 *     data: The video, as binary text.
 *
 * Returns:
 *     { data, removed }.
 *
 * Raises:
 *     Error: If its layout can't be read.
 */
function cleanMp4(data) {
  const changes = [];
  const removed = [];
  const containers = new Set(["moov", "trak", "mdia", "minf", "stbl", "edts", "dinf", "mvex"]);
  const walk = (boxes) => {
    for (const box of boxes) {
      const isXmp = box.type === "XMP_" || (box.type === "uuid" && data.slice(box.start + box.header, box.start + box.header + 16) === XMP_UUID);
      if (box.type === "udta" || box.type === "meta" || box.type === "loci" || box.type === "\xa9xyz" || isXmp) {
        const content = data.slice(box.start + box.header, box.end);
        if (/\xa9xyz|loci|location/.test(content) || box.type === "loci" || box.type === "\xa9xyz") removed.push("location");
        removed.push(isXmp ? "XMP" : `video details (${box.type.replace("\xa9", "©")})`);
        changes.push([box.start + 4, "free"], [box.start + box.header, "\x00".repeat(box.end - box.start - box.header)]);
      } else if (containers.has(box.type)) {
        walk(boxesIn(data, box.start + box.header, box.end));
      }
    }
  };
  walk(boxesIn(data, 0, data.length));
  if (!changes.length) return { data, removed };
  const parts = [];
  let index = 0;
  for (const [start, replacement] of changes) {
    parts.push(data.slice(index, start), replacement);
    index = start + replacement.length;
  }
  parts.push(data.slice(index));
  return { data: parts.join(""), removed };
}

/**
 * Removes location and other metadata from a photo, GIF or video, by what
 * its bytes say it is. WebM files are kept as they are: phones don't write
 * a location into them.
 *
 * Args:
 *     data: The file, as binary text.
 *
 * Returns:
 *     { type, data, removed }: the type (see sniffType), the cleaned file,
 *     and names of what was removed, without repeats.
 *
 * Raises:
 *     Error: If it's a type that can't be checked (HEIC, AVIF, unknown) or
 *         its layout can't be read; the message completes "<name> ...".
 */
function removeLocation(data) {
  const type = sniffType(data);
  if (type === "heif") throw new Error("is a HEIC/HEIF photo, which browsers can't show");
  if (type === "avif") throw new Error("is an AVIF image, which can't be checked for location data");
  if (!type) throw new Error("isn't a photo, GIF or video that can be checked for location data");
  const cleaners = { jpeg: cleanJpeg, png: cleanPng, webp: cleanWebp, gif: cleanGif, mp4: cleanMp4, mov: cleanMp4 };
  let result;
  try {
    result = cleaners[type] ? cleaners[type](data) : { data, removed: [] };
  } catch (error) {
    throw new Error(`couldn't be checked for location data (${error.message})`);
  }
  return { type, data: result.data, removed: [...new Set(result.removed)] };
}

// END removeLocation

module.exports = { FILE_TYPES, removeLocation, sniffType };
