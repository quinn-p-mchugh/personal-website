/**
 * The local web server behind the app's window. It only listens on this
 * computer (127.0.0.1), and only answers the window it opened:
 *
 * - every API request must carry the random key from the window's
 *   address (in an X-Post-Key header, which other websites can't add
 *   without the server allowing it, and it doesn't);
 * - the Host header must be this server's own address, so a website that
 *   points its own name at 127.0.0.1 ("DNS rebinding") is turned away;
 * - a request from another website's page (its Origin header) is turned
 *   away.
 *
 * Pages: GET / (the window), /app.js, /style.css.
 * API: GET /api/view?since=N (the current screen, waiting up to
 * LONG_POLL_MS for one newer than N), POST /api/answer ({ seq, value }),
 * POST /api/files (one dropped file: its bytes, with X-File-Name),
 * POST /api/files/clear, GET /api/files/<id> (a dropped photo or video,
 * for previews).
 */
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { isTextFile, MAX_INPUT_BYTES } = require("./files");

const UI_DIRECTORY = path.join(__dirname, "..", "ui");

/** The window's own files, by address: nothing else is served. */
const PAGES = Object.freeze({
  "/": { file: "index.html", type: "text/html; charset=utf-8" },
  "/app.js": { file: "app.js", type: "text/javascript; charset=utf-8" },
  "/style.css": { file: "style.css", type: "text/css; charset=utf-8" },
});

/** How long GET /api/view waits for a new screen. */
const LONG_POLL_MS = 20000;

/** The largest JSON request body. */
const MAX_JSON_BYTES = 1000 * 1000;

/** Sent with every response: no outside scripts, frames, caching or referrers. */
const SECURITY_HEADERS = Object.freeze({
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' blob:; media-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
});

/**
 * Makes the random key that the window must send.
 *
 * Returns:
 *     A URL-safe key of 32 random bytes.
 */
function createKey() {
  return crypto.randomBytes(32).toString("base64url");
}

/**
 * Tells whether a request's Host header is this server's own address.
 *
 * Args:
 *     host: The Host header.
 *     port: The server's port.
 *
 * Returns:
 *     true for 127.0.0.1:<port> or localhost:<port>.
 */
function isAllowedHost(host, port) {
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

/**
 * Tells whether a request's Origin header, if any, is this server's own.
 * Browsers add Origin to requests from other websites' pages.
 *
 * Args:
 *     origin: The Origin header (undefined when absent).
 *     port: The server's port.
 *
 * Returns:
 *     true when absent or this server's own.
 */
function isAllowedOrigin(origin, port) {
  return origin === undefined || origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`;
}

/**
 * Compares the key a request sent with the real one, in constant time.
 *
 * Args:
 *     sent: The X-Post-Key header (may be undefined).
 *     key: The real key.
 *
 * Returns:
 *     true when they match.
 */
function hasKey(sent, key) {
  const a = Buffer.from(String(sent || ""));
  const b = Buffer.from(key);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Sends a response.
 *
 * Args:
 *     response: The response.
 *     statusCode: The status code.
 *     body: Text, a Buffer, or an object (sent as JSON).
 *     type: The Content-Type, for text and Buffers.
 */
function send(response, statusCode, body, type = "text/plain; charset=utf-8") {
  const isJson = !Buffer.isBuffer(body) && typeof body === "object";
  const data = isJson ? JSON.stringify(body) : body;
  response.writeHead(statusCode, { ...SECURITY_HEADERS, "Content-Type": isJson ? "application/json" : type });
  response.end(data);
}

/**
 * Reads a request's body.
 *
 * Args:
 *     request: The request.
 *     limit: The most bytes allowed.
 *
 * Returns:
 *     A promise of the body as a Buffer.
 *
 * Raises:
 *     Error: (the promise rejects, with statusCode 413) if it's too big.
 */
function readBody(request, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error("too big"), { statusCode: 413 }));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks)));
    request.on("error", reject);
  });
}

/**
 * Reads a JSON request body.
 *
 * Args:
 *     request: The request.
 *
 * Returns:
 *     A promise of the parsed body.
 *
 * Raises:
 *     Error: (the promise rejects, with statusCode 400) if it isn't JSON.
 */
async function readJson(request) {
  const body = await readBody(request, MAX_JSON_BYTES);
  try {
    return JSON.parse(body.toString("utf8"));
  } catch (error) {
    throw Object.assign(new Error("not JSON"), { statusCode: 400 });
  }
}

/**
 * Serves one of the window's own files.
 *
 * Args:
 *     response: The response.
 *     page: An entry of PAGES.
 */
function servePage(response, page) {
  send(response, 200, fs.readFileSync(path.join(UI_DIRECTORY, page.file)), page.type);
}

/**
 * Takes in a file dropped on the window: a photo or video for the post,
 * or a text file whose text becomes the post's text.
 *
 * Args:
 *     request: The request (body: the file's bytes; X-File-Name: its name,
 *         URI-encoded; Content-Type: its type).
 *     inbox: { files: from createFileStore, texts: [string] }.
 *
 * Returns:
 *     A promise of { id, name, size, kind: "media" or "text" }.
 */
async function receiveFile(request, inbox) {
  const name = path.basename(decodeURIComponent(String(request.headers["x-file-name"] || "file")));
  const bytes = await readBody(request, MAX_INPUT_BYTES);
  if (isTextFile(name)) {
    inbox.texts.push(bytes.toString("utf8"));
    return { id: "", name, size: bytes.length, kind: "text" };
  }
  const type = String(request.headers["content-type"] || "").split(";")[0].trim();
  const id = inbox.files.add({ name, type: type === "application/octet-stream" ? "" : type, bytes });
  return { id, name, size: bytes.length, kind: "media" };
}

/**
 * Serves a dropped photo or video, for the window's previews. Nothing but
 * photos and videos is served, so a dropped file can't run as a page.
 *
 * Args:
 *     response: The response.
 *     file: From the file store (undefined when there's none).
 */
function serveMedia(response, file) {
  if (!file) return send(response, 404, "No such file");
  if (!/^(image|video)\/[\w.+-]+$/.test(file.type) || file.type === "image/svg+xml") return send(response, 415, "Not a photo or video");
  return send(response, 200, file.bytes, file.type);
}

/**
 * Answers one API request.
 *
 * Args:
 *     request: The request.
 *     response: The response.
 *     url: The request's parsed address.
 *     context: { session, inbox }.
 *
 * Returns:
 *     A promise, done when answered.
 */
async function handleApi(request, response, url, { session, inbox }) {
  const route = `${request.method} ${url.pathname}`;
  if (route === "GET /api/view") {
    const since = Number(url.searchParams.get("since"));
    return send(response, 200, await session.waitForChange(Number.isFinite(since) ? since : -1, LONG_POLL_MS));
  }
  if (route === "POST /api/answer") {
    const { seq, value } = await readJson(request);
    return send(response, 200, { accepted: session.answer(seq, value) });
  }
  if (route === "POST /api/files") return send(response, 200, await receiveFile(request, inbox));
  if (route === "POST /api/files/clear") {
    inbox.files.clear();
    inbox.texts.length = 0;
    return send(response, 200, { cleared: true });
  }
  const media = /^\/api\/files\/(file-\d+)$/.exec(url.pathname);
  if (request.method === "GET" && media) return serveMedia(response, inbox.files.get(media[1]));
  return send(response, 404, "Not found");
}

/**
 * Makes the server (it isn't listening yet: see listen).
 *
 * Args:
 *     options: { key: from createKey; session: from createSession;
 *         inbox: { files, texts }; onActivity(): called on each API
 *         request from the window }.
 *
 * Returns:
 *     The http.Server.
 */
function createServer({ key, session, inbox, onActivity = () => {} }) {
  const server = http.createServer(async (request, response) => {
    const port = server.address().port;
    if (!isAllowedHost(request.headers.host, port) || !isAllowedOrigin(request.headers.origin, port)) {
      return send(response, 403, "Forbidden");
    }
    const url = new URL(request.url, `http://127.0.0.1:${port}`);
    if (request.method === "GET" && PAGES[url.pathname]) return servePage(response, PAGES[url.pathname]);
    if (!url.pathname.startsWith("/api/")) return send(response, 404, "Not found");
    if (!hasKey(request.headers["x-post-key"], key)) return send(response, 403, "Forbidden");
    onActivity();
    try {
      return await handleApi(request, response, url, { session, inbox });
    } catch (error) {
      if (!response.headersSent) send(response, error.statusCode || 500, error.statusCode ? error.message : `Error: ${error.message}`);
      return undefined;
    }
  });
  return server;
}

/**
 * Starts the server on a free port of 127.0.0.1.
 *
 * Args:
 *     server: From createServer.
 *
 * Returns:
 *     A promise of the port.
 */
function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

/**
 * Makes the window's address. The key is after the #, which browsers
 * never send to a server or put in a Referer.
 *
 * Args:
 *     port: The server's port.
 *     key: From createKey.
 *
 * Returns:
 *     The address.
 */
function windowUrl(port, key) {
  return `http://127.0.0.1:${port}/#key=${key}`;
}

module.exports = {
  LONG_POLL_MS,
  SECURITY_HEADERS,
  createKey,
  isAllowedHost,
  isAllowedOrigin,
  hasKey,
  receiveFile,
  serveMedia,
  createServer,
  listen,
  windowUrl,
};
