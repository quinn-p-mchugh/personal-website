/**
 * Sends web requests for the script, answering the way the phone app's
 * sendHttpRequest() does.
 * Docs: https://http-shortcuts.rmy.ch/scripting (sendHttpRequest)
 */
"use strict";

/** How long a request without a body may take. */
const BASE_TIMEOUT_MS = 30000;

/**
 * Extra time per byte sent, for slow uploads: about 50 kB a second, so a
 * 25 MB video (about 33 MB as Base64) gets around 11 minutes.
 */
const TIMEOUT_MS_PER_BYTE = 1 / 50;

/**
 * Works out how long a request may take, from the size of what it sends.
 *
 * Args:
 *     body: The request's body ("" or undefined for none).
 *
 * Returns:
 *     The time allowed, in milliseconds.
 */
function requestTimeout(body) {
  const size = body ? Buffer.byteLength(String(body)) : 0;
  return Math.round(BASE_TIMEOUT_MS + size * TIMEOUT_MS_PER_BYTE);
}

/**
 * Shapes a response like the phone app's result.
 *
 * Args:
 *     statusCode: The HTTP status code.
 *     body: The response's text.
 *     headers: The response's headers, by lowercase name.
 *
 * Returns:
 *     { status: "success" (2xx) or "httpError", response: { statusCode,
 *     body, headers } }.
 */
function toAppResult(statusCode, body, headers = {}) {
  const status = statusCode >= 200 && statusCode < 300 ? "success" : "httpError";
  return { status, response: { statusCode, body, headers } };
}

/**
 * Shapes a failure to reach the server like the phone app's result.
 *
 * Args:
 *     error: What went wrong.
 *
 * Returns:
 *     { status: "networkError", networkError: a short description }.
 */
function toNetworkError(error) {
  const reason = error && error.cause && error.cause.code ? error.cause.code : error && error.name === "TimeoutError" ? "timed out" : String(error && error.message ? error.message : error);
  return { status: "networkError", networkError: reason };
}

/**
 * Sends a request.
 *
 * Args:
 *     url: The address (http or https only).
 *     options: { method, headers, body }, as the script gives them.
 *     fetchImpl: The fetch function (a stand-in, in tests).
 *
 * Returns:
 *     A promise of the result, shaped as toAppResult or toNetworkError
 *     make it. It never rejects.
 */
async function sendHttpRequest(url, options = {}, fetchImpl = fetch) {
  if (!/^https?:\/\//i.test(String(url))) return toNetworkError(new Error(`not a web address: ${url}`));
  const { method = "GET", headers = {}, body } = options;
  try {
    const response = await fetchImpl(url, {
      method,
      headers,
      body: body === undefined || body === "" ? undefined : body,
      signal: AbortSignal.timeout(requestTimeout(body)),
    });
    const text = await response.text();
    return toAppResult(response.status, text, Object.fromEntries(response.headers));
  } catch (error) {
    return toNetworkError(error);
  }
}

module.exports = { BASE_TIMEOUT_MS, requestTimeout, toAppResult, toNetworkError, sendHttpRequest };
