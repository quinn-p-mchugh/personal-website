/**
 * Tests for desktop-posting/: the desktop app that runs the phone's
 * posting script (phone-posting/post-to-blog.js) in a small window.
 * The window itself isn't opened: its server is called directly, and the
 * script's questions are answered by a stand-in for the window.
 * Run with: npm run test:unit   (Node's built-in test runner)
 */
"use strict";

const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const { createApp, preparePost } = require("../../desktop-posting/lib/app");
const { runScript } = require("../../desktop-posting/lib/bridge");
const files = require("../../desktop-posting/lib/files");
const host = require("../../desktop-posting/lib/host");
const { requestTimeout, toAppResult, sendHttpRequest, BASE_TIMEOUT_MS } = require("../../desktop-posting/lib/http");
const install = require("../../desktop-posting/lib/install");
const { configDirectory, configFiles } = require("../../desktop-posting/lib/paths");
const { applySettings, readPhoneScript } = require("../../desktop-posting/lib/script");
const server = require("../../desktop-posting/lib/server");
const { createSession } = require("../../desktop-posting/lib/session");
const store = require("../../desktop-posting/lib/store");
const system = require("../../desktop-posting/lib/system");
const { parseArguments, shouldDetach, fillInbox } = require("../../desktop-posting/post");

const MEDIA = path.join(__dirname, "fixtures", "phone-media");

/**
 * Makes an empty folder that's removed after the tests.
 *
 * Returns:
 *     Its path.
 */
function tempFolder() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "desktop-posting-"));
  process.on("exit", () => fs.rmSync(folder, { recursive: true, force: true }));
  return folder;
}

/**
 * Starts a fake of the site's blog list and GitHub's file API, keeping
 * saved files in memory.
 *
 * Returns:
 *     A promise of { url, files, requests, close() }.
 */
function startFakeGithub() {
  const saved = { "blog-micro/_template.md": '---\ntitle: ""\ntags: []\ndraft: true\n---\n' };
  const requests = [];
  const fake = http.createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      const url = new URL(request.url, "http://x");
      requests.push({ method: request.method, path: url.pathname, body, auth: request.headers.authorization });
      const reply = (code, data) => response.writeHead(code).end(typeof data === "string" ? data : JSON.stringify(data));
      const base = `http://127.0.0.1:${fake.address().port}`;
      if (url.pathname === "/blogs.json") return reply(200, { siteUrl: base, baseUrl: "/", blogs: [{ id: "blog-micro", folder: "blog-micro", route: "blog-micro", label: "Micro Blog", addresses: "dateless" }] });
      const match = /^\/repos\/[^/]+\/[^/]+\/contents\/(.+)$/.exec(url.pathname);
      if (!match) return reply(404, "");
      const filePath = decodeURIComponent(match[1]);
      if (request.method === "PUT") {
        const { content, message } = JSON.parse(body);
        saved[filePath] = { text: Buffer.from(content, "base64").toString("utf8"), message };
        return reply(201, {});
      }
      return saved[filePath] === undefined ? reply(404, "") : reply(200, saved[filePath]);
    });
  });
  return new Promise((resolve) => {
    fake.listen(0, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${fake.address().port}`, files: saved, requests, close: () => fake.close() }));
  });
}

/**
 * Answers the app's screens as a person would, from a list.
 *
 * Args:
 *     session: From createSession.
 *     answer: function(view) returning the answer for each screen.
 *
 * Returns:
 *     The screens seen, in order (filled in as they come).
 */
function answerScreens(session, answer) {
  const seen = [];
  const original = session.ask.bind(session);
  session.ask = (view) => {
    seen.push(view);
    const promise = original(view);
    setImmediate(() => session.answer(session.current().seq, answer(view)));
    return promise;
  };
  return seen;
}

describe("script", () => {
  test("puts settings after the script's own, with the desktop's commit message", () => {
    const code = applySettings(readPhoneScript(), { branch: "drafts" }, { "blog-micro": { askTags: false } });
    assert.match(code, /const DESKTOP_SETTINGS = \{"commitMessage":"Post \\"\{slug\}\\" to \{blog\} from my computer","branch":"drafts"\};/);
    assert.match(code, /Object\.assign\(BLOG_SETTINGS, \{"blog-micro":\{"askTags":false\}\}\);/);
    assert.ok(code.indexOf("DESKTOP_SETTINGS") > code.indexOf("const BLOG_SETTINGS = {};"));
  });

  test("refuses a script without the line to put settings after", () => {
    assert.throws(() => applySettings("const SETTINGS = {};", {}), /exactly one line/);
  });
});

describe("paths", () => {
  test("uses each system's usual place for app settings", () => {
    assert.equal(configDirectory("win32", { APPDATA: "C:\\Users\\q\\AppData\\Roaming" }, "C:\\Users\\q"), "C:\\Users\\q\\AppData\\Roaming\\blog-post");
    assert.equal(configDirectory("darwin", {}, "/Users/q"), "/Users/q/Library/Application Support/blog-post");
    assert.equal(configDirectory("linux", {}, "/home/q"), "/home/q/.config/blog-post");
    assert.equal(configDirectory("linux", { XDG_CONFIG_HOME: "/x" }, "/home/q"), "/x/blog-post");
    assert.equal(configDirectory("win32", { BLOG_POST_CONFIG_DIR: "D:\\posts" }, "C:\\"), "D:\\posts");
  });

  test("names the files inside", () => {
    const names = configFiles("/c");
    assert.equal(names.settings, path.join("/c", "settings.json"));
    assert.equal(names.token, path.join("/c", "token"));
  });
});

describe("store", () => {
  test("reads settings.json, and refuses a bad layout or the fixed variable names", () => {
    const folder = tempFolder();
    const file = path.join(folder, "settings.json");
    assert.deepEqual(store.loadSettings(file), { settings: {}, blogSettings: {} });
    fs.writeFileSync(file, JSON.stringify({ settings: { askTags: false } }));
    assert.deepEqual(store.loadSettings(file), { settings: { askTags: false }, blogSettings: {} });
    fs.writeFileSync(file, JSON.stringify({ settings: [] }));
    assert.throws(() => store.loadSettings(file), /should look like/);
    fs.writeFileSync(file, JSON.stringify({ settings: { tokenVariable: "x" } }));
    assert.throws(() => store.loadSettings(file), /tokenVariable/);
    fs.writeFileSync(file, "{ nope");
    assert.throws(() => store.loadSettings(file), /isn't valid JSON/);
  });

  test("finds the token in the environment first, then the file", () => {
    const folder = tempFolder();
    const file = path.join(folder, "token");
    assert.equal(store.readToken(file, {}, "linux"), "");
    fs.writeFileSync(file, " from-file \n", { mode: 0o600 });
    fs.chmodSync(file, 0o600);
    assert.equal(store.readToken(file, {}, "linux"), "from-file");
    assert.equal(store.readToken(file, { BLOG_POST_TOKEN: "from-env" }, "linux"), "from-env");
  });

  test("refuses a token file other accounts can read, except on Windows", () => {
    assert.equal(store.isReadableByOthers(0o100644, "linux"), true);
    assert.equal(store.isReadableByOthers(0o100600, "darwin"), false);
    assert.equal(store.isReadableByOthers(0o100644, "win32"), false);
  });

  test("stands in for the app's variables, keeping the draft in a file", () => {
    const memoryFile = path.join(tempFolder(), "memory.json");
    const variables = store.createVariableStore({ token: "t", sharedText: "hi", memoryFile });
    assert.equal(variables.get("githubToken"), "t");
    assert.equal(variables.get("sharedText"), "hi");
    assert.equal(variables.get("postingMemory"), "");
    variables.set("postingMemory", '{"draft":{}}');
    assert.equal(fs.readFileSync(memoryFile, "utf8"), '{"draft":{}}');
    variables.set("sharedText", "");
    assert.equal(variables.get("sharedText"), "");
    assert.throws(() => variables.get("other"), /no such variable/);
    assert.throws(() => variables.set("githubToken", "x"), /no such variable/);
  });
});

describe("http", () => {
  test("gives slow uploads more time", () => {
    assert.equal(requestTimeout(""), BASE_TIMEOUT_MS);
    assert.ok(requestTimeout("x".repeat(1e6)) > BASE_TIMEOUT_MS + 10000);
  });

  test("answers like the phone app", async () => {
    assert.deepEqual(toAppResult(201, "ok"), { status: "success", response: { statusCode: 201, body: "ok", headers: {} } });
    assert.equal(toAppResult(404, "").status, "httpError");
    const fakeFetch = async () => new Response("body", { status: 500 });
    assert.equal((await sendHttpRequest("https://example.org", {}, fakeFetch)).response.statusCode, 500);
    const failingFetch = async () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } });
    };
    assert.deepEqual(await sendHttpRequest("https://example.org", {}, failingFetch), { status: "networkError", networkError: "ENOTFOUND" });
    assert.equal((await sendHttpRequest("file:///etc/passwd", {}, fakeFetch)).status, "networkError");
  });
});

describe("files", () => {
  test("tells types from names", () => {
    assert.equal(files.mediaTypeFromName("A.JPG"), "image/jpeg");
    assert.equal(files.mediaTypeFromName("clip.mov"), "video/quicktime");
    assert.equal(files.mediaTypeFromName("x.heic"), "image/heic");
    assert.equal(files.mediaTypeFromName("notes"), "");
    assert.equal(files.isTextFile("post.md"), true);
    assert.equal(files.isTextFile("photo.png"), false);
  });

  test("reads command-line files: media for the post, text files as its text", () => {
    const note = path.join(tempFolder(), "note.md");
    fs.writeFileSync(note, "Written elsewhere");
    const { media, texts } = files.readInputFiles([path.join(MEDIA, "photo.jpg"), note]);
    assert.deepEqual(texts, ["Written elsewhere"]);
    assert.equal(media.length, 1);
    assert.equal(media[0].name, "photo.jpg");
    assert.equal(media[0].type, "image/jpeg");
  });

  test("hands files to the script byte for byte", () => {
    const fileStore = files.createFileStore();
    const bytes = Buffer.from([0, 127, 128, 255]);
    const id = fileStore.add({ name: "a.gif", bytes });
    assert.deepEqual(fileStore.list(), [{ id, name: "a.gif", type: "image/gif", size: 4 }]);
    assert.deepEqual(Buffer.from(fileStore.read(id, "ISO-8859-1"), "latin1"), bytes);
    assert.throws(() => fileStore.add({ name: "huge.mp4", bytes: { length: files.MAX_INPUT_BYTES + 1 } }), /too big/);
    fileStore.clear();
    assert.deepEqual(fileStore.list(), []);
  });
});

describe("host", () => {
  test("shows the script's HTML messages as plain text", () => {
    assert.equal(host.dialogHtmlToText("a &lt;b&gt; &amp; c<br>d"), "a <b> & c\nd");
  });

  test("finds the file a question is about", () => {
    const list = [{ id: "file-1", name: "a.jpg" }, { id: "file-2", name: "b.jpg" }];
    assert.equal(host.mediaForQuestion("Describe the photo (b.jpg) for people", list), "file-2");
    assert.equal(host.mediaForQuestion("Title?", list), "");
  });

  test("turns the window's answers into the phone app's", () => {
    assert.equal(host.toPromptAnswer({ text: "hi" }), "hi");
    assert.equal(host.toPromptAnswer({ back: true }), null);
    assert.deepEqual(host.toDialogResult({ button: 1 }, 2), { result: "button2" });
    assert.deepEqual(host.toDialogResult({ button: 2 }, 2), { result: "canceled" });
    assert.deepEqual(host.toDialogResult({ back: true }, 1), { result: "canceled" });
    assert.equal(host.toSelection({ button: 1 }, ["a", "b"]), "b");
    assert.equal(host.toSelection({ back: true }, ["a"]), null);
    assert.deepEqual(host.menuItems({ k: "Label" }), { labels: ["Label"], values: ["k"] });
  });

  test("gives a message without buttons an OK button", async () => {
    let shown;
    const functions = host.createHost({ ask: async (view) => ((shown = view), { button: 0 }), files: files.createFileStore() });
    assert.deepEqual(await functions.showDialog("Saved<br>ok", "Done"), { result: "button1" });
    assert.deepEqual(shown, { kind: "dialog", title: "Done", message: "Saved\nok", buttons: ["OK"] });
  });
});

describe("session", () => {
  test("takes only the current question's answer", async () => {
    const session = createSession();
    const asked = session.ask({ kind: "prompt" });
    const { seq } = session.current();
    assert.equal(session.answer(seq - 1, { text: "old" }), false);
    assert.equal(session.answer(seq, { text: "now" }), true);
    assert.deepEqual(await asked, { text: "now" });
    assert.equal(session.current().kind, "working");
    assert.equal(session.answer(seq, { text: "again" }), false);
  });

  test("hands out a new screen as soon as there is one", async () => {
    const session = createSession();
    const known = session.current().seq;
    const waiting = session.waitForChange(known, 10000);
    session.ask({ kind: "menu" });
    assert.equal((await waiting).kind, "menu");
    assert.equal((await session.waitForChange(known + 1, 10)).kind, "menu");
  });

  test("closing answers the open question with Back", async () => {
    const session = createSession();
    const asked = session.ask({ kind: "start" });
    session.close();
    assert.deepEqual(await asked, { back: true });
    assert.equal(session.current().kind, "closed");
  });
});

describe("bridge", () => {
  test("gives the script the app's functions, waiting for each answer", async () => {
    const shown = [];
    const run = runScript({
      code: 'const name = prompt("Name?", ""); const reply = sendHttpRequest("u"); wait(1); showDialog(name + " " + reply.status + " " + selectedFiles.length);',
      handlers: {
        prompt: () => new Promise((resolve) => setTimeout(() => resolve("Ana"), 20)),
        sendHttpRequest: async () => ({ status: "success" }),
        showDialog: (message) => shown.push(message),
      },
      selectedFiles: [{ id: "file-1" }],
    });
    assert.deepEqual(await run.done, { outcome: "finished", message: "" });
    assert.deepEqual(shown, ["Ana success 1"]);
  });

  test("ends at abort(), and passes on what the script or the app throws", async () => {
    const shown = [];
    const stopped = runScript({ code: 'abort(); showDialog("never");', handlers: { showDialog: (m) => shown.push(m) } });
    assert.equal((await stopped.done).outcome, "stopped");
    assert.deepEqual(shown, []);
    const caught = runScript({ code: 'try { getVariable("x"); } catch (e) { showDialog(e.message); }', handlers: { getVariable: () => { throw new Error("no such variable"); }, showDialog: (m) => shown.push(m) } });
    assert.equal((await caught.done).outcome, "finished");
    assert.deepEqual(shown, ["no such variable"]);
    assert.deepEqual(await runScript({ code: "throw new Error('broken')", handlers: {} }).done, { outcome: "failed", message: "broken" });
  });

  test("leaves selectedFiles undefined when no files were given, as the phone app does", async () => {
    const shown = [];
    const run = runScript({ code: "showDialog(typeof selectedFiles);", handlers: { showDialog: (m) => shown.push(m) } });
    await run.done;
    assert.deepEqual(shown, ["undefined"]);
  });
});

describe("server", () => {
  test("checks the address, the origin and the key", () => {
    assert.equal(server.isAllowedHost("127.0.0.1:4000", 4000), true);
    assert.equal(server.isAllowedHost("localhost:4000", 4000), true);
    assert.equal(server.isAllowedHost("evil.example:4000", 4000), false);
    assert.equal(server.isAllowedHost("127.0.0.1:4001", 4000), false);
    assert.equal(server.isAllowedOrigin(undefined, 4000), true);
    assert.equal(server.isAllowedOrigin("http://127.0.0.1:4000", 4000), true);
    assert.equal(server.isAllowedOrigin("https://evil.example", 4000), false);
    const key = server.createKey();
    assert.equal(server.hasKey(key, key), true);
    assert.equal(server.hasKey(`${key}x`, key), false);
    assert.equal(server.hasKey(undefined, key), false);
  });

  test("serves the window and its API only to the window", async (t) => {
    const key = server.createKey();
    const session = createSession();
    const inbox = { files: files.createFileStore(), texts: [] };
    const local = server.createServer({ key, session, inbox });
    const port = await server.listen(local);
    t.after(() => local.close());
    const base = `http://127.0.0.1:${port}`;
    const withKey = { "X-Post-Key": key };

    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-security-policy"), /default-src 'none'/);
    assert.equal((await fetch(`${base}/api/view`)).status, 403);
    assert.equal((await fetch(`${base}/api/view`, { headers: { "X-Post-Key": "wrong" } })).status, 403);
    assert.equal((await fetch(`${base}/../package.json`)).status, 404);

    const asked = session.ask({ kind: "prompt", question: "Q?" });
    const view = await (await fetch(`${base}/api/view?since=-1`, { headers: withKey })).json();
    assert.equal(view.kind, "prompt");
    const post = (body) => fetch(`${base}/api/answer`, { method: "POST", headers: { ...withKey, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    assert.deepEqual(await (await post({ seq: view.seq, value: { text: "A" } })).json(), { accepted: true });
    assert.deepEqual(await asked, { text: "A" });

    const photo = fs.readFileSync(path.join(MEDIA, "photo.png"));
    const upload = await fetch(`${base}/api/files`, { method: "POST", headers: { ...withKey, "X-File-Name": encodeURIComponent("my photo.png"), "Content-Type": "image/png" }, body: photo });
    const added = await upload.json();
    assert.deepEqual({ name: added.name, kind: added.kind }, { name: "my photo.png", kind: "media" });
    const preview = await fetch(`${base}/api/files/${added.id}`, { headers: withKey });
    assert.equal(preview.headers.get("content-type"), "image/png");
    assert.deepEqual(Buffer.from(await preview.arrayBuffer()), photo);
    await fetch(`${base}/api/files`, { method: "POST", headers: { ...withKey, "X-File-Name": "post.md" }, body: "Text" });
    assert.deepEqual(inbox.texts, ["Text"]);
    await fetch(`${base}/api/files/clear`, { method: "POST", headers: withKey });
    assert.deepEqual([inbox.files.list(), inbox.texts], [[], []]);
  });

  test("never serves a dropped file as a page", () => {
    const sent = [];
    const response = { writeHead: (code) => sent.push(code), end: () => {} };
    server.serveMedia(response, { type: "text/html", bytes: Buffer.from("<script>") });
    server.serveMedia(response, { type: "image/svg+xml", bytes: Buffer.from("<svg>") });
    assert.deepEqual(sent, [415, 415]);
  });
});

describe("system", () => {
  test("finds a Chromium-based browser on each system", () => {
    const exists = (file) => file.includes("chrome") || file.includes("Google Chrome");
    assert.equal(system.findBrowser("win32", { LOCALAPPDATA: "C:\\L" }, exists), "C:\\L\\Google\\Chrome\\Application\\chrome.exe");
    assert.equal(system.findBrowser("win32", { ProgramFiles: "C:\\P" }, (file) => file.endsWith("msedge.exe")), "C:\\P\\Microsoft\\Edge\\Application\\msedge.exe");
    assert.equal(system.findBrowser("darwin", {}, exists), "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
    assert.equal(system.findBrowser("linux", { PATH: "/usr/bin" }, (file) => file === path.join("/usr/bin", "chromium")), path.join("/usr/bin", "chromium"));
    assert.equal(system.findBrowser("linux", { PATH: "/usr/bin" }, () => false), "");
    assert.equal(system.findBrowser("linux", { BLOG_POST_BROWSER: "/opt/b" }, () => false), "/opt/b");
  });

  test("opens the window as an app, with its own profile", () => {
    assert.deepEqual(system.browserArgs("http://127.0.0.1:1/#key=k", "/p").slice(0, 2), ["--app=http://127.0.0.1:1/#key=k", "--user-data-dir=/p"]);
  });

  test("opens only web links, without a shell", () => {
    assert.deepEqual(system.openUrlCommand("https://github.com/a?b=1&c=2", "win32"), { command: "rundll32", args: ["url.dll,FileProtocolHandler", "https://github.com/a?b=1&c=2"] });
    assert.equal(system.openUrlCommand("https://x.org/", "darwin").command, "open");
    assert.throws(() => system.openUrlCommand("file:///C:/Windows/System32/calc.exe", "win32"), /not a web link/);
  });

  test("sends clip.exe Unicode it can read", () => {
    assert.equal(system.clipboardCommands("win32")[0].command, "clip");
    assert.deepEqual([...system.encodeForClipboard("é", "utf16le-bom")], [0xff, 0xfe, 0xe9, 0x00]);
    assert.equal(system.clipboardCommands("linux", { WAYLAND_DISPLAY: "w" })[0].command, "wl-copy");
  });
});

describe("install", () => {
  test("puts launchers in each system's usual places", () => {
    assert.deepEqual(install.launcherPaths("win32", { APPDATA: "C:\\A" }, "C:\\H"), {
      startMenu: "C:\\A\\Microsoft\\Windows\\Start Menu\\Programs\\Blog Post.lnk",
      sendTo: "C:\\A\\Microsoft\\Windows\\SendTo\\Blog Post.lnk",
    });
    assert.deepEqual(install.launcherPaths("darwin", {}, "/Users/q"), { app: "/Users/q/Applications/Blog Post.app" });
    assert.deepEqual(install.launcherPaths("linux", {}, "/home/q"), { desktopEntry: "/home/q/.local/share/applications/blog-post.desktop" });
  });

  test("quotes paths so none is read as code", () => {
    assert.equal(install.desktopExecArg('/a b/$x"%'), '"/a b/\\\\$x\\\\"%%"');
    assert.match(install.desktopEntry("/usr/bin/node", "/r/post.js"), /^Exec="\/usr\/bin\/node" "\/r\/post.js" %F$/m);
    assert.equal(install.shellQuote("it's"), "'it'\\''s'");
    assert.equal(install.macLauncherScript("/n", "/p"), "#!/bin/sh\nexec '/n' '/p' \"$@\"\n");
    assert.deepEqual(install.windowsShortcutEnv({ link: "L", nodePath: "C:\\node.exe", scriptPath: "C:\\r\\post.js", hotkey: "" }), {
      BLOG_POST_LINK: "L",
      BLOG_POST_TARGET: "C:\\node.exe",
      BLOG_POST_ARGS: '"C:\\r\\post.js"',
      BLOG_POST_DIR: "C:\\r",
      BLOG_POST_HOTKEY: "",
    });
    assert.doesNotMatch(install.WINDOWS_SHORTCUT_SCRIPT, /C:\\/);
  });
});

describe("command line", () => {
  test("reads files, text and options", () => {
    const options = parseArguments(["a.jpg", "--text", "Hi", "b.md", "--no-window"]);
    assert.deepEqual(options.files, ["a.jpg", "b.md"]);
    assert.equal(options.text, "Hi");
    assert.equal(options.noWindow, true);
    assert.throws(() => parseArguments(["--nope"]));
  });

  test("hides the console only on Windows, and not when asked to keep it", () => {
    assert.equal(shouldDetach(parseArguments([]), "win32"), true);
    assert.equal(shouldDetach(parseArguments(["--foreground"]), "win32"), false);
    assert.equal(shouldDetach(parseArguments([]), "linux"), false);
  });

  test("says which file couldn't be read, and adds none", () => {
    const inbox = { files: files.createFileStore(), texts: [] };
    const message = fillInbox(parseArguments([path.join(MEDIA, "photo.jpg"), "/no/such/file.jpg"]), inbox);
    assert.match(message, /no such file/i);
    assert.deepEqual(inbox.files.list(), []);
  });
});

describe("app", () => {
  /**
   * Makes the app with its files in a new folder, a fake GitHub and the
   * phone's script.
   *
   * Args:
   *     github: From startFakeGithub.
   *     token: The token to save ("" for none).
   *
   * Returns:
   *     { config, session, inbox, app }.
   */
  function makeApp(github, token = "secret-token") {
    const config = configFiles(tempFolder());
    fs.writeFileSync(config.settings, JSON.stringify({ settings: { githubApiUrl: github.url, blogListUrl: `${github.url}/blogs.json`, siteUrl: github.url } }));
    if (token) fs.writeFileSync(config.token, token, { mode: 0o600 });
    const session = createSession();
    const inbox = { files: files.createFileStore(), texts: ["Shared text"] };
    const opened = [];
    const app = createApp({ session, inbox, configFiles: config, http: sendHttpRequest, system: { openUrl: (url) => opened.push(url), copyText: () => {} } });
    return { config, session, inbox, app, opened };
  }

  test("posts with the phone's script, through the window", async (t) => {
    const github = await startFakeGithub();
    t.after(() => github.close());
    const { session, app, config, opened } = makeApp(github);
    const seen = answerScreens(session, (view) => {
      if (view.kind === "prompt") return { text: view.prefill };
      if (view.title === "Posted") return { button: 0 }; // Edit on GitHub
      return { button: 0 };
    });
    const result = await app.postOnce();
    assert.equal(result.outcome, "finished");
    const postPath = Object.keys(github.files).find((key) => key.endsWith("shared-text.md"));
    assert.ok(postPath, `saved: ${Object.keys(github.files)}`);
    assert.match(github.files[postPath].text, /\n\nShared text\n$/);
    assert.equal(github.files[postPath].message, 'Post "shared-text" to Micro Blog from my computer');
    assert.ok(github.requests.every((request) => request.path === "/blogs.json" || request.auth === "Bearer secret-token"));
    assert.equal(seen.find((view) => view.kind === "prompt").prefill, "Shared text");
    assert.equal(seen.at(-1).title, "Posted");
    assert.equal(opened.length, 1);
    assert.match(opened[0], /\/edit\/main\/blog-micro\/.+-shared-text\.md$/);
    // Posted: the draft is gone, the blog list is remembered.
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(config.memory, "utf8"))).sort(), ["blogList", "templates"]);
  });

  test("says how to add a token, without running the script", async (t) => {
    const github = await startFakeGithub();
    t.after(() => github.close());
    const { session, app, config } = makeApp(github, "");
    const seen = answerScreens(session, () => ({ button: 0 }));
    assert.equal((await app.postOnce()).outcome, "not-ready");
    assert.equal(seen[0].title, "Not ready to post");
    assert.ok(seen[0].message.includes(config.token));
    assert.deepEqual(github.requests, []);
  });

  test("reports a setting that doesn't exist", async (t) => {
    const github = await startFakeGithub();
    t.after(() => github.close());
    const { session, app, config } = makeApp(github);
    fs.writeFileSync(config.settings, JSON.stringify({ settings: { askTagz: false } }));
    const seen = answerScreens(session, () => ({ button: 0 }));
    assert.equal((await app.postOnce()).outcome, "failed");
    assert.match(seen.at(-1).message, /"askTagz", which isn't a setting/);
  });

  test("reads settings and the token for each post", () => {
    const config = configFiles(tempFolder());
    fs.writeFileSync(config.token, "t", { mode: 0o600 });
    assert.match(preparePost(config, "x\nconst BLOG_SETTINGS = {};\ny").code, /DESKTOP_SETTINGS/);
  });
});
