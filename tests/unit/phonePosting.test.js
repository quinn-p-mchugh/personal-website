/**
 * Tests for phone-posting/post-to-blog.js, run outside the phone: the HTTP
 * Shortcuts app's functions (prompt, showDialog, sendHttpRequest...) are
 * replaced by fakes, and GitHub and the site by an in-memory copy.
 * Run with: npm run test:unit   (Node's built-in test runner)
 */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const SCRIPT = fs.readFileSync(path.join(__dirname, "../../phone-posting/post-to-blog.js"), "utf8");
const API = "https://api.github.com/repos/quinn-p-mchugh/personal-website";
const BLOG_LIST = {
  siteUrl: "https://quinnmchugh.net",
  baseUrl: "/",
  blogs: [
    { id: "blog-micro", folder: "blog-micro", route: "blog-micro", label: "Micro Blog", addresses: "dateless" },
    { id: "blog-ideas", folder: "blog-ideas", route: "ideas", label: "Idea Feed" },
    { id: "blog-music", folder: "blog-music", route: "music", label: "Music Recs" },
  ],
};
const TEMPLATE = "---\ntitle: \"\"\n#slug:\ntags: []\nauthors: qmchugh\nhide_table_of_contents: true\ndraft: true\n---\n";

/** An answer that keeps the box's prefilled text, as tapping OK does. */
const KEEP = Symbol("keep");

/**
 * Runs the script once against fakes.
 *
 * Args:
 *     options: { answers: prompt answers in order (null or undefined
 *         for Cancel, KEEP for OK on the prefilled text); buttons: dialog button
 *         results in order ("button1", "button2", or "canceled" for the
 *         phone's Back; default button1); selections: menu answers in
 *         order (null for Back); choose: any other menu's answer; files: repository files by path; variables;
 *         settings: SETTINGS changes; failures: function(request) returning
 *         a fake failure or null; loseFirstAnswer: save the first file
 *         but answer with a network error; media: shared files, each
 *         { name, type, bytes (a Buffer), size? }; misread: readFile
 *         returns text that isn't the file's bytes; moveBranchOnce:
 *         someone else saves to the branch just before the post;
 *         closeAtPrompt: the shortcut is closed when this many answer
 *         boxes have been shown, as when the app is swiped away }.
 *
 * Returns:
 *     { ended, dialogs, saved, files, variables, requests, opened, git,
 *     clipboard }.
 */
function run(options = {}) {
  const files = { "blog-micro/_template.md": TEMPLATE, "blog-ideas/_template.md": TEMPLATE, ...(options.files || {}) };
  const variables = { githubToken: "token", sharedText: "", postingMemory: "", ...(options.variables || {}) };
  const answers = [...(options.answers || ["Hello world", "", ""])];
  const buttons = [...(options.buttons || [])];
  const dialogs = [];
  // Every dialog is noted here; a script that keeps asking is stopped.
  dialogs.push = function push(...items) {
    if (this.length > 200) throw new Error("asked over 200 times: a loop");
    return Array.prototype.push.apply(this, items);
  };
  const requests = [];
  const saved = [];
  const opened = [];
  const clipboard = [];
  let lostAnswer = false;
  // A fake of GitHub's Git Data API: blobs, trees, commits and the branch.
  const git = { head: "commit-0", count: 0, blobs: {}, trees: {}, commits: {} };
  const newSha = (kind) => `${kind}-${(git.count += 1)}`;
  const shared = (options.media || []).map((file, index) => ({ id: `file-${index}`, name: file.name, type: file.type, size: file.size === undefined ? file.bytes.length : file.size }));
  const ok = (body, statusCode = 200) => ({ status: "success", response: { statusCode, body: typeof body === "string" ? body : JSON.stringify(body) } });
  const fail = (statusCode, body = "") => ({ status: "httpError", response: { statusCode, body } });
  const app = {
    getVariable: (name) => {
      if (!(name in variables)) throw new Error("no such variable");
      return variables[name];
    },
    setVariable: (name, value) => {
      if (!(name in variables)) throw new Error("no such variable");
      variables[name] = value;
    },
    showSelection: (items, title) => {
      dialogs.push({ title: "menu", message: items.join(" | "), menuTitle: title });
      if (options.selections && options.selections.length) return options.selections.shift();
      return options.choose === undefined ? items[0] : options.choose;
    },
    prompt: (question, prefill, promptOptions) => {
      if (options.closeAtPrompt !== undefined && dialogs.filter((dialog) => dialog.title === "prompt").length === options.closeAtPrompt) throw new Error("closed");
      dialogs.push({ title: "prompt", message: question, prefill, multiline: Boolean(promptOptions && promptOptions.multiline) });
      const answer = answers.length ? answers.shift() : "";
      return answer === KEEP ? prefill : answer;
    },
    showDialog: (message, title) => {
      dialogs.push({ title, message });
      return { result: buttons.length ? buttons.shift() : "button1" };
    },
    abort: () => {
      throw new Error("ended");
    },
    openUrl: (url) => opened.push(url),
    copyToClipboard: (text) => clipboard.push(text),
    wait: () => {},
    selectedFiles: options.media ? shared : undefined,
    getDirectory: () => ({
      readFile: (id, encoding) => {
        const file = options.media[Number(id.split("-")[1])];
        return file.bytes.toString(options.misread ? "utf8" : encoding === "ISO-8859-1" ? "latin1" : "utf8");
      },
    }),
    sendHttpRequest: (url, request = {}) => {
      const method = request.method || "GET";
      requests.push(`${method} ${url}`);
      const failure = options.failures && options.failures({ url, method, request, requests });
      if (failure) return failure;
      if (url.endsWith("/blogs.json")) return ok(options.blogList || BLOG_LIST);
      if (!url.startsWith(API)) return { status: "networkError", networkError: "unknown address" };
      const rest = url.slice(API.length);
      if (rest === "") return ok({ default_branch: "main" });
      const body = request.body ? JSON.parse(request.body) : {};
      if (rest.startsWith("/git/ref/heads/")) return ok({ object: { sha: git.head } });
      if (method === "GET" && rest.startsWith("/git/commits/")) return ok({ sha: rest.split("/").pop(), tree: { sha: "tree-base" } });
      if (method === "POST" && rest === "/git/blobs") {
        const sha = newSha("blob");
        git.blobs[sha] = Buffer.from(body.content, body.encoding);
        return ok({ sha }, 201);
      }
      if (method === "POST" && rest === "/git/trees") {
        const sha = newSha("tree");
        git.trees[sha] = body.tree;
        return ok({ sha }, 201);
      }
      if (method === "POST" && rest === "/git/commits") {
        const sha = newSha("commit");
        git.commits[sha] = body;
        return ok({ sha }, 201);
      }
      if (method === "PATCH" && rest.startsWith("/git/refs/heads/")) {
        if (options.moveBranchOnce && !git.moved) {
          git.moved = true;
          git.head = "commit-from-someone-else";
        }
        if (git.commits[body.sha].parents[0] !== git.head) return fail(422, '{"message":"Update is not a fast forward"}');
        git.head = body.sha;
        for (const entry of git.trees[git.commits[body.sha].tree]) {
          files[entry.path] = entry.sha ? git.blobs[entry.sha] : entry.content;
          saved.push(entry.path);
        }
        if (options.loseFirstAnswer && !lostAnswer) {
          lostAnswer = true;
          return { status: "networkError", networkError: "connection reset" };
        }
        return ok({});
      }
      const contents = /^\/contents\/([^?]*)/.exec(rest);
      if (contents) {
        const filePath = contents[1].split("/").map(decodeURIComponent).join("/");
        if (method === "PUT") {
          if (files[filePath] !== undefined) return fail(422, '{"message":"Invalid request. \\"sha\\" wasn\'t supplied."}');
          files[filePath] = Buffer.from(JSON.parse(request.body).content, "base64").toString("utf8");
          saved.push(filePath);
          if (options.loseFirstAnswer && !lostAnswer) {
            lostAnswer = true;
            return { status: "networkError", networkError: "connection reset" };
          }
          return ok({}, 201);
        }
        if (files[filePath] !== undefined) return ok(files[filePath]);
        const inside = Object.keys(files).filter((key) => key.startsWith(`${filePath}/`));
        if (inside.length) return ok(inside.map((key) => ({ name: key.slice(filePath.length + 1).split("/")[0], type: key.slice(filePath.length + 1).includes("/") ? "dir" : "file" })));
        return fail(404);
      }
      return fail(404);
    },
  };
  let code = SCRIPT;
  for (const [key, value] of Object.entries(options.settings || {})) {
    const pattern = new RegExp(`(\\n  ${key}: )[^\\n]*,\\n`);
    assert.match(code, pattern, `setting ${key} exists`);
    code = code.replace(pattern, `$1${JSON.stringify(value)},\n`);
  }
  let ended = "finished";
  try {
    // The app already defines confirm(): the script must not clash with it.
    new Function(...Object.keys(app), `const confirm = () => true;\n${code}`)(...Object.values(app));
  } catch (error) {
    ended = error.message;
  }
  return { ended, dialogs, saved, files, variables, requests, opened, git, clipboard };
}

const titles = (result) => result.dialogs.map((dialog) => dialog.title);
const lastMessage = (result) => result.dialogs.at(-1).message;
const today = (() => {
  const now = new Date();
  const pad = (number) => String(number).padStart(2, "0");
  return { year: String(now.getFullYear()), day: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` };
})();

test("posts to the chosen blog, from its template, after a last check", () => {
  const result = run({ answers: ["Hello {world} <3", "My Title", "Food, #food, Climate"] });
  assert.equal(result.ended, "finished");
  assert.deepEqual(titles(result), ["menu", "prompt", "prompt", "prompt", "Post this?", "Posted"]);
  const filePath = `blog-micro/${today.day}-my-title.md`;
  assert.deepEqual(result.saved, [filePath]);
  const file = result.files[filePath];
  assert.match(file, /^---\ntitle: "My Title"\n#slug:\ntags: \["Food","Climate"\]\nauthors: qmchugh\nhide_table_of_contents: true\ndraft: false\ndate: \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\n---\n\nHello \\\{world\\\} \\<3\n$/);
  assert.match(result.dialogs.at(-1).message, /at https:\/\/quinnmchugh\.net\/blog-micro\/my-title\./, "a dateless address");
  assert.equal(result.opened[0], `https://github.com/quinn-p-mchugh/personal-website/edit/main/${filePath}`, "Edit on GitHub opens the file in GitHub's editor");
});

test("Return adds a line instead of moving on; lines are joined where one is wanted", () => {
  const result = run({ answers: ["Line one\nLine two", "My\nTitle", "Food\nClimate, Art"] });
  assert.ok(result.dialogs.filter((dialog) => dialog.title === "prompt").every((dialog) => dialog.multiline), "every answer box takes several lines");
  const file = result.files[result.saved[0]];
  assert.match(file, /title: "My Title"/);
  assert.match(file, /tags: \["Food","Climate","Art"\]/);
  assert.match(file, /\nLine one\nLine two\n$/);
});

const draftOf = (result) => JSON.parse(result.variables.postingMemory || "{}").draft;
const prompts = (result) => result.dialogs.filter((dialog) => dialog.title === "prompt");

test("Cancel goes back one question, with the answers kept", () => {
  const result = run({ answers: ["Hi", null, "Hi again", "My Title", null, "My Title 2", "Food"] });
  assert.equal(result.ended, "finished");
  assert.deepEqual(prompts(result).map((dialog) => dialog.prefill), ["", "", "Hi", "", "", "My Title", ""]);
  assert.match(prompts(result)[1].message, /\(Cancel goes back\)$/);
  assert.match(prompts(result)[0].message, /\(OK saves a draft\. Cancel drops typing since your last OK\.\)$/);
  const file = result.files[result.saved[0]];
  assert.match(file, /title: "My Title 2"/);
  assert.match(file, /tags: \["Food"\]/);
  assert.match(file, /\nHi again\n$/);
});

test("Back on the last check goes back to the last question", () => {
  const result = run({ answers: ["Hi", "", "Food", "Climate"], buttons: ["canceled"] });
  assert.deepEqual(titles(result).slice(1), ["prompt", "prompt", "prompt", "Post this?", "prompt", "Post this?", "Posted"]);
  assert.equal(prompts(result)[3].prefill, "Food");
  assert.match(result.files[result.saved[0]], /tags: \["Climate"\]/);
});

test("Cancel on the text: keep writing, save the draft and close, or discard it", () => {
  const saved = run({ answers: ["Draft words", null, null], selections: ["Micro Blog", "Save draft and close"] });
  assert.equal(saved.saved.length, 0);
  assert.equal(titles(saved).at(-1), "Draft saved");
  assert.match(lastMessage(saved), /Saved, as of your last OK:<br><br>Draft words/, "shows what was kept");
  assert.deepEqual(saved.dialogs.at(-2).message, "Keep writing | Save draft and close | Discard draft");
  assert.equal(draftOf(saved).text, "Draft words");
  assert.equal(draftOf(saved).folder, "blog-micro");

  const discarded = run({ answers: ["Draft words", null, null], selections: ["Micro Blog", "Discard draft"] });
  assert.equal(discarded.saved.length, 0);
  assert.equal(discarded.dialogs.at(-1).title, "Delete?", "asked first");
  assert.equal(draftOf(discarded), undefined);
  assert.deepEqual(discarded.clipboard, ["Draft words"], "a last copy");

  const slip = run({ answers: ["Draft words", null, null, "Draft words", "", ""], selections: ["Micro Blog", "Discard draft"], buttons: ["button2"] });
  assert.equal(slip.saved.length, 1, "Keep it: back to writing");

  const keepWriting = run({ answers: [null, "Hi", "", ""], selections: ["Micro Blog", null] });
  assert.equal(keepWriting.saved.length, 1, "Back on the menu means keep writing");

  const nothing = run({ answers: [null], selections: ["Micro Blog", "Save draft and close"] });
  assert.equal(draftOf(nothing), undefined, "nothing written: no draft");
  assert.equal(titles(nothing).at(-1), "menu");

  const blank = run({ answers: ["", "Hi", "", ""], selections: ["Micro Blog", "Keep writing"] });
  assert.equal(blank.dialogs[2].menuTitle, "The post has no text");
  assert.equal(blank.saved.length, 1);
});

test("the draft is kept after each answer, so closing the app keeps it", () => {
  const closed = run({ answers: ["My long post", "A title"], closeAtPrompt: 1 });
  assert.equal(closed.ended, "closed");
  assert.deepEqual(draftOf(closed), { blog: "Micro Blog", folder: "blog-micro", when: draftOf(closed).when, media: "", mediaNames: [], text: "My long post", title: "", tags: "", hidden: false, descriptions: [], fullSize: null });
  const later = run({ answers: ["My long post", "A title"], closeAtPrompt: 2 });
  assert.equal(draftOf(later).title, "A title");
});

test("a saved draft: continue it (prefilled), discard it, or leave it", () => {
  const memory = JSON.stringify({ draft: { blog: "Idea Feed", folder: "blog-ideas", when: "2026-12-01 09:30", text: "Old words", title: "Old title", tags: "Food, Art", hidden: false, descriptions: [], fullSize: null } });
  const continued = run({ variables: { postingMemory: memory }, answers: [KEEP, KEEP, KEEP] });
  assert.equal(continued.dialogs[0].title, "Continue your draft?");
  assert.match(continued.dialogs[0].message, /Your draft for Idea Feed from 2026-12-01 09:30:<br><br>Old words/);
  assert.ok(!titles(continued).includes("menu"), "the draft's blog: no blog menu");
  assert.deepEqual(prompts(continued).map((dialog) => dialog.prefill), ["Old words", "Old title", "Food, Art"]);
  assert.match(continued.saved[0], /^blog-ideas\//);
  assert.match(continued.files[continued.saved[0]], /title: "Old title"/);
  assert.equal(draftOf(continued), undefined, "posted: the draft is gone");

  const withShared = run({ variables: { postingMemory: memory, sharedText: "New bit" }, answers: [KEEP, KEEP, KEEP] });
  assert.match(withShared.dialogs[0].message, /adds the text you shared to its end/);
  assert.equal(prompts(withShared)[0].prefill, "Old words\n\nNew bit");

  const discarded = run({ variables: { postingMemory: memory }, buttons: ["button2", "button1"] });
  assert.equal(titles(discarded)[1], "Delete?");
  assert.equal(titles(discarded)[2], "menu", "then a new post: the blog menu");
  assert.equal(prompts(discarded)[0].prefill, "");
  assert.equal(draftOf(discarded), undefined);

  const slip = run({ variables: { postingMemory: memory }, buttons: ["button2", "button2", "canceled"] });
  assert.deepEqual(titles(slip), ["Continue your draft?", "Delete?", "Continue your draft?"], "Keep it: asked again");
  assert.equal(draftOf(slip).text, "Old words");

  const left = run({ variables: { postingMemory: memory }, buttons: ["canceled"] });
  assert.equal(left.dialogs.length, 1);
  assert.equal(draftOf(left).text, "Old words", "Back leaves it for later");
});

test("Edit or save on the last check: change one answer, then back to the check", () => {
  const result = run({ answers: ["Hi", "Old title", "", "New title"], buttons: ["button2"], selections: ["Micro Blog", "Edit title"] });
  assert.equal(result.dialogs.find((dialog) => dialog.menuTitle === "Edit or save").message, "Edit text | Edit title | Edit tags | Save draft and close | Discard draft");
  assert.equal(prompts(result)[3].prefill, "Old title");
  assert.equal(titles(result).filter((title) => title === "Post this?").length, 2);
  assert.match(result.files[result.saved[0]], /title: "New title"/);

  const photo = { name: "a.jpg", type: "image/jpeg", bytes: JPEG };
  const options = run({ media: [photo], answers: ["Hi", "", "", ""], buttons: ["button1", "button1", "button2"], selections: ["Micro Blog", null], settings: { askDraft: true } });
  assert.equal(options.dialogs.find((dialog) => dialog.menuTitle === "Edit or save").message, "Edit text | Edit title | Edit tags | Edit description | Publish or hide | Change photo size | Save draft and close | Discard draft");
  assert.equal(options.saved.length, 2, "Back on the menu returns to the check");

  const closed = run({ answers: ["Hi", "", ""], buttons: ["button2"], selections: ["Micro Blog", "Save draft and close"] });
  assert.equal(closed.saved.length, 0);
  assert.equal(draftOf(closed).text, "Hi");
});

test("a draft with media: descriptions follow their files; the check says what's described", () => {
  const photo = { name: "a.jpg", type: "image/jpeg", bytes: JPEG };
  const gif = { name: "b.gif", type: "image/gif", bytes: GIF };
  const first = run({ media: [photo, gif], answers: ["Hi", "", "", "A cat"], closeAtPrompt: 4 });
  assert.deepEqual(draftOf(first).mediaNames, ["a.jpg", "b.gif"]);
  const memory = first.variables.postingMemory;

  const noMedia = run({ variables: { postingMemory: memory }, buttons: ["canceled"] });
  assert.match(noMedia.dialogs[0].message, /It had 1 photo, 1 GIF, which a draft can't keep: share them to Post again/);

  const reordered = run({ variables: { postingMemory: memory }, media: [gif, photo], answers: [KEEP, KEEP, KEEP, KEEP, KEEP], buttons: ["button1", "button1"] });
  assert.deepEqual(prompts(reordered).slice(3).map((dialog) => dialog.prefill), ["", "A cat"], "matched by name");
  assert.match(reordered.dialogs.find((dialog) => dialog.title === "Post this?").message, /Described: 1 of 2 \(none for b\.gif\)/);

  // Continued without the files, their descriptions stay in the draft.
  const textOnly = run({ variables: { postingMemory: memory }, answers: ["Hi", "", ""], closeAtPrompt: 1 });
  assert.deepEqual(draftOf(textOnly).descriptions, ["A cat"]);
  assert.deepEqual(draftOf(textOnly).mediaNames, ["a.jpg", "b.gif"]);
});

test("no postingMemory variable: says drafts can't be kept, and why", () => {
  const app = run({ answers: ["Hi", "", ""], settings: { memoryVariable: "missingVariable" } });
  assert.match(app.dialogs.find((dialog) => dialog.title === "Draft not kept").message, /there's no missingVariable variable/);
  assert.equal(app.saved.length, 1);
});

test("a discarded unsent post is asked about first", () => {
  const offline = (request) => (request.method === "PUT" ? { status: "networkError", networkError: "no connection" } : null);
  const memory = run({ failures: offline }).variables.postingMemory;
  const slip = run({ variables: { postingMemory: memory }, buttons: ["button2", "button2", "canceled"] });
  assert.deepEqual(titles(slip), ["Unsent post", "Delete?", "Unsent post"]);
  assert.ok(JSON.parse(slip.variables.postingMemory).unsent, "still kept");
  const gone = run({ variables: { postingMemory: memory }, buttons: ["button2", "button1"], answers: [null], selections: ["Micro Blog"] });
  assert.equal(JSON.parse(gone.variables.postingMemory).unsent, undefined);
});

test("a draft too long to keep: said once, and the text goes on the clipboard", () => {
  const long = "word ".repeat(7000).trim();
  const result = run({ answers: [long, "", ""] });
  assert.equal(titles(result).filter((title) => title === "Draft not kept").length, 1);
  assert.equal(result.saved.length, 1, "it can still be posted");
  assert.equal(draftOf(result), undefined);
});

test("a discarded unsent post puts all of its text on the clipboard, not the preview", () => {
  const offline = (request) => (request.method === "PUT" ? { status: "networkError", networkError: "no connection" } : null);
  const long = "word ".repeat(300).trim();
  const memory = run({ answers: [long, "", ""], failures: offline }).variables.postingMemory;
  const gone = run({ variables: { postingMemory: memory }, buttons: ["button2", "button1"], answers: [null], selections: ["Micro Blog", "Discard draft"] });
  assert.ok(gone.clipboard[0].includes(long), "the whole text, not 200 characters");
});

test("Back on a saved draft leaves shared text for next time", () => {
  const memory = JSON.stringify({ draft: { blog: "Idea Feed", folder: "blog-ideas", when: "2026-12-01 09:30", text: "Old words", title: "", tags: "", hidden: false, descriptions: [], fullSize: null } });
  const left = run({ variables: { postingMemory: memory, sharedText: "New bit" }, buttons: ["canceled"] });
  assert.equal(left.variables.sharedText, "New bit");
  assert.equal(draftOf(left).text, "Old words");
});

test("says a draft is kept only when it is", () => {
  const filePath = `blog-micro/${today.day}-hello-world.md`;
  // Buttons: the "Draft not kept" notice, Post this?, then Don't post.
  const noVariable = run({ files: { [filePath]: "x" }, settings: { memoryVariable: "missingVariable" }, buttons: ["button1", "button1", "button2"] });
  assert.equal(noVariable.dialogs.at(-1).title, "Not posted");
  assert.equal(lastMessage(noVariable), "Not posted.");
  const withVariable = run({ files: { [filePath]: "x" }, buttons: ["button1", "button2"] });
  assert.match(lastMessage(withVariable), /Your draft is kept/);

  // A photo with no writing that can't be saved: no draft to speak of.
  const photo = { name: "a.jpg", type: "image/jpeg", bytes: JPEG };
  const offline = run({ media: [photo], answers: ["", "", "", ""], failures: (request) => (request.method === "PATCH" ? { status: "networkError", networkError: "no connection" } : null) });
  assert.equal(offline.saved.length, 0);
  assert.doesNotMatch(lastMessage(offline), /kept as a draft/);
  assert.match(lastMessage(offline), /Photos and videos can't be kept for later/);
});

test("a continued draft saved hidden can be published, even with askDraft off", () => {
  const memory = JSON.stringify({ draft: { blog: "Idea Feed", folder: "blog-ideas", when: "2026-12-01 09:30", text: "Old words", title: "", tags: "", hidden: true, descriptions: [], fullSize: null } });
  // Buttons: Continue draft, Publish, Post.
  const result = run({ variables: { postingMemory: memory }, answers: [KEEP, KEEP, KEEP], buttons: ["button1", "button1", "button1"] });
  assert.ok(titles(result).includes("Publish?"));
  assert.match(result.files[result.saved[0]], /\ndraft: false\n/);
});

test("a draft too long to keep: the blog list is still remembered", () => {
  const long = "word ".repeat(7000).trim();
  const closed = run({ answers: [long], closeAtPrompt: 1 });
  const memory = JSON.parse(closed.variables.postingMemory);
  assert.equal(memory.draft, undefined);
  assert.ok(memory.blogList, "kept for when the site is down");
});

test("a draft that wasn't continued lends its files to no other post", () => {
  const memory = JSON.stringify({ draft: { text: 5, media: "3 photos", mediaNames: ["a.jpg", "b.jpg", "c.jpg"], descriptions: ["A", "B", "C"] } });
  const result = run({ variables: { postingMemory: memory }, answers: ["New post"], closeAtPrompt: 1 });
  assert.ok(!titles(result).includes("Continue your draft?"), "not offered");
  assert.equal(draftOf(result).text, "New post");
  assert.deepEqual(draftOf(result).mediaNames, []);
  assert.deepEqual(draftOf(result).descriptions, []);
});

test("a post is dated when it's saved, not when the shortcut opened", () => {
  const RealDate = Date;
  const times = [new RealDate(2026, 11, 1, 23, 50), new RealDate(2026, 11, 2, 0, 10)];
  globalThis.Date = class extends RealDate {
    constructor(...args) {
      if (args.length) super(...args);
      else super(times.length > 1 ? times.shift() : times[0]);
    }
  };
  let result;
  try {
    result = run({ files: { "blog-micro/2026-12-01-hello-world.md": "x"} });
  } finally {
    globalThis.Date = RealDate;
  }
  assert.deepEqual(result.saved, ["blog-micro/2026-12-02-hello-world.md"], "the new day, and yesterday's post isn't a clash");
});

test("posts go straight into the blog's folder; missing templates", () => {
  const ideas = run({ choose: "Idea Feed" });
  assert.deepEqual(ideas.saved, [`blog-ideas/${today.day}-hello-world.md`]);
  const music = run({ choose: "Music Recs", settings: { defaultFrontMatter: { authors: "qmchugh" } } });
  assert.deepEqual(music.saved, [`blog-music/${today.day}-hello-world.md`], "no template: defaults");
  assert.match(music.files[music.saved[0]], /^---\nauthors: "qmchugh"\ntitle: ""\ntags: \[\]\ndraft: false\ndate: /);
  const strict = run({ choose: "Music Recs", settings: { whenNoTemplate: "stop" } });
  assert.equal(strict.saved.length, 0);
  assert.match(lastMessage(strict), /doesn't exist/);
});

test("other template names, no template, a {content} body, other fields", () => {
  const pattern = run({ settings: { fileName: "{year}/{year}-{month}-{day}-{slug}.mdx" } });
  assert.deepEqual(pattern.saved, [`blog-micro/${today.year}/${today.day}-hello-world.mdx`], "a file name pattern with a folder");
  assert.match(lastMessage(pattern), /at https:\/\/quinnmchugh\.net\/blog-micro\/hello-world\./, "dateless: no folder in the address");
  const dated = run({ choose: "Idea Feed", settings: { fileName: "{year}/{year}-{month}-{day}-{slug}.md" } });
  assert.match(lastMessage(dated), new RegExp(`/ideas/${today.day.replace(/-/g, "/")}/${today.year}/hello-world\\.`), "dated: Docusaurus's address, folder included");
  const named = run({ files: { "templates/post.md": "---\nlayout: x\n---\nIntro\n\n{content}\n\n<!-- end -->\n" }, settings: { templateFile: "/templates/post.md", fields: { title: "title", tags: "", date: "created", draft: "" }, dateFormat: "day" } });
  const file = named.files[named.saved[0]];
  assert.match(file, /^---\nlayout: x\ntitle: ""\ncreated: \d{4}-\d\d-\d\d\n---\n\nIntro\n\nHello world\n\n<!-- end -->\n$/);
  const none = run({ settings: { templateFile: "", fields: { title: "", tags: "", date: "", draft: "" } } });
  assert.equal(none.files[none.saved[0]], "Hello world\n", "no template and no fields: just the text");
});

test("one blog: no menu; a preset blog by any name", () => {
  const one = run({ blogList: { blogs: [{ folder: "blog-micro", route: "" }] } });
  assert.equal(titles(one)[0], "prompt");
  const preset = run({ settings: { presetBlog: "BLOG-IDEAS" } });
  assert.match(preset.saved[0], /^blog-ideas\//);
  const wrong = run({ settings: { presetBlog: "Nope" } });
  assert.match(lastMessage(wrong), /isn't one of: Micro Blog, Idea Feed, Music Recs/);
});

test("shared text is filled in, then emptied so it isn't posted again", () => {
  const result = run({ variables: { sharedText: "From another app" }, answers: [undefined] });
  assert.equal(result.dialogs[1].prefill, "From another app");
  assert.equal(result.variables.sharedText, "");
});

test("the site down: the remembered blog list, else SETTINGS.blogs", () => {
  const first = run();
  const memory = first.variables.postingMemory;
  assert.ok(JSON.parse(memory).blogList, "the list is remembered");
  const siteDown = (request) => (request.url.endsWith("/blogs.json") ? { status: "networkError", networkError: "timeout" } : null);
  const second = run({ variables: { postingMemory: memory }, failures: siteDown });
  assert.equal(second.saved.length, 1);
  assert.match(second.dialogs.find((dialog) => dialog.title === "Post this?").message, /blog list from your last post/);
  const fresh = run({ failures: siteDown, settings: { blogs: [{ label: "Blog", folder: "blog-micro", route: "blog" }] } });
  assert.equal(fresh.saved.length, 1);
  const nothing = run({ failures: siteDown });
  assert.match(lastMessage(nothing), /No blogs to post to/);
});

test("GitHub's template read down: the remembered template", () => {
  const memory = run().variables.postingMemory;
  const templateDown = (request) => (request.url.includes("_template.md") ? { status: "httpError", response: { statusCode: 503, body: "" } } : null);
  const result = run({ variables: { postingMemory: memory }, failures: templateDown });
  assert.equal(result.saved.length, 1);
  assert.equal(result.requests.filter((request) => request.includes("_template.md")).length, 3, "tried three times first");
  const noCopy = run({ failures: templateDown });
  assert.match(lastMessage(noCopy), /no copy is remembered/);
});

test("a lost answer while saving: checked on GitHub, never saved twice", () => {
  // The file is saved, but the answer never arrives.
  const result = run({ loseFirstAnswer: true });
  assert.equal(result.saved.length, 1);
  assert.equal(result.requests.filter((request) => request.startsWith("PUT")).length, 1, "not sent again");
  assert.equal(titles(result).at(-1), "Posted");
});

test("no connection while saving: the post is kept and sent next time", () => {
  const offline = (request) => (request.method === "PUT" ? { status: "networkError", networkError: "no connection" } : null);
  const failed = run({ failures: offline });
  assert.equal(failed.saved.length, 0);
  assert.match(lastMessage(failed), /It's kept/);
  const kept = JSON.parse(failed.variables.postingMemory).unsent;
  assert.ok(kept.content.includes("Hello world"));
  const retry = run({ variables: { postingMemory: failed.variables.postingMemory }, buttons: ["button1", "button2"] });
  assert.equal(JSON.parse(failed.variables.postingMemory).draft, undefined, "the unsent post replaces the draft");
  assert.deepEqual(retry.saved, [kept.path]);
  assert.equal(JSON.parse(retry.variables.postingMemory).unsent, undefined);
});

test("a kept post that was saved after all isn't posted twice", () => {
  const offline = (request) => (request.method === "PUT" ? { status: "networkError", networkError: "no connection" } : null);
  const failed = run({ failures: offline });
  const kept = JSON.parse(failed.variables.postingMemory).unsent;
  const retry = run({ variables: { postingMemory: failed.variables.postingMemory }, files: { [kept.path]: "already there" }, buttons: ["button1", "button2"] });
  assert.equal(retry.saved.length, 0);
  assert.equal(JSON.parse(retry.variables.postingMemory).unsent, undefined);
});

test("a second post with the same name asks first", () => {
  const filePath = `blog-micro/${today.day}-hello-world.md`;
  const declined = run({ files: { [filePath]: "x" }, buttons: ["button1", "button2"] });
  assert.equal(declined.saved.length, 0);
  const again = run({ files: { [filePath]: "x" } });
  assert.deepEqual(again.saved, [filePath.replace(".md", "-2.md")]);
});

test("errors are explained", () => {
  const status = (code, body = "") => (request) => (request.method === "PUT" ? { status: "httpError", response: { statusCode: code, body } } : null);
  assert.match(lastMessage(run({ failures: status(401) })), /didn't accept the token/);
  assert.match(lastMessage(run({ failures: status(403, "API rate limit exceeded") })), /too many requests/);
  assert.match(lastMessage(run({ failures: status(403) })), /isn't allowed/);
  assert.match(lastMessage(run({ variables: { githubToken: "" } })), /Set the githubToken variable/);
});

test("the branch: the repository's default when blank; pull requests", () => {
  const blank = run({ settings: { branch: "" } });
  assert.ok(blank.requests.some((request) => request === `GET ${API}`));
  const pull = run({
    settings: { openPullRequest: true },
    failures: (request) => {
      if (request.url.endsWith("/git/ref/heads/main")) return { status: "success", response: { statusCode: 200, body: '{"object":{"sha":"abc"}}' } };
      if (request.url.endsWith("/git/refs")) return { status: "success", response: { statusCode: 201, body: "{}" } };
      if (request.url.endsWith("/pulls")) return { status: "success", response: { statusCode: 201, body: '{"html_url":"https://github.com/x/pull/1"}' } };
      return null;
    },
  });
  assert.equal(pull.saved.length, 1);
  assert.match(lastMessage(pull), /pull request is open: https:\/\/github\.com\/x\/pull\/1/);
  assert.match(pull.opened[0], /\/edit\/phone-post%2F/, "Edit opens the file on the pull request's branch");
});

test("a dry run saves nothing", () => {
  const result = run({ settings: { dryRun: true } });
  assert.equal(result.saved.length, 0);
  assert.equal(titles(result).at(-1), "Dry run: nothing saved");
});

// Small files tagged with a made-up location, made with ffmpeg and
// exiftool; see fixtures/phone-media/README.md.
const FIXTURES = path.join(__dirname, "fixtures/phone-media");
const fixture = (name) => fs.readFileSync(path.join(FIXTURES, name));
const JPEG = fixture("photo.jpg");
const MP4 = fixture("android.mp4");
// An animated GIF with nothing to remove, so it must arrive byte for byte.
const GIF = fixture("animated.gif");

test("photos, GIFs and videos: saved in the assets folder, in one commit, shown in the post", () => {
  const result = run({
    media: [
      { name: "IMG_1.jpg", type: "image/jpeg", bytes: JPEG },
      { name: "dance.gif", type: "image/gif", bytes: GIF },
      { name: "clip.mp4", type: "video/mp4", bytes: MP4 },
    ],
    answers: ["Look {at} this", "", "", "A cat on a [mat]", "", 'A "quoted" clip'],
  });
  assert.equal(result.ended, "finished");
  assert.match(result.dialogs[1].message, /with 1 photo, 1 GIF, 1 video; text optional/);
  assert.match(result.dialogs.find((dialog) => dialog.title === "Post this?").message, /With 1 photo, 1 GIF, 1 video/);
  const base = `blog-micro/assets/${today.day}-look-at-this`;
  const post = `blog-micro/${today.day}-look-at-this.md`;
  assert.deepEqual(result.saved, [post, `${base}-1.jpg`, `${base}-2.gif`, `${base}-3.mp4`], "one commit with all four files");
  assert.equal(result.requests.filter((request) => request.startsWith("PATCH")).length, 1);
  assert.ok(result.files[`${base}-2.gif`].equals(GIF), "a GIF arrives byte for byte");
  assert.equal(result.files[`${base}-3.mp4`].length, MP4.length, "a video keeps its size");
  const body = result.files[post].split("---\n").pop();
  assert.equal(
    body,
    `\nLook \\{at\\} this\n\n![A cat on a \\[mat\\]](./assets/${today.day}-look-at-this-1.jpg)\n\n![](./assets/${today.day}-look-at-this-2.gif)\n\n` +
      `<video controls playsInline preload="metadata" src={require("./assets/${today.day}-look-at-this-3.mp4").default} aria-label={"A \\"quoted\\" clip"}></video>\n`,
  );
});

/**
 * Posts one file and gives what was saved.
 *
 * Args:
 *     name: The fixture's name.
 *     type: Its MIME type.
 *
 * Returns:
 *     { saved, original }: the saved file and the original, as Buffers.
 */
function postOne(name, type) {
  const original = fixture(name);
  const result = run({ media: [{ name, type, bytes: original }], answers: ["Hi", "", "", ""] });
  assert.equal(result.ended, "finished", name);
  const saved = result.files[result.saved.find((file) => file.includes("/assets/"))];
  return { saved, original };
}

/** Text a location could be written as, in the fixtures: degrees or EXIF's numbers. */
const LOCATION = /12[.,]3456|12,20\.7|65[.,]4321|\+12\.3456\+065\.4321|Testville|TestPhone/;

test("photos lose their location and other metadata; the picture is unchanged", () => {
  for (const [name, type] of [["photo.jpg", "image/jpeg"], ["photo.png", "image/png"], ["photo.webp", "image/webp"]]) {
    const { saved, original } = postOne(name, type);
    const text = saved.toString("latin1");
    assert.doesNotMatch(text, LOCATION, `${name}: no location`);
    assert.doesNotMatch(text, /TestPhone|GPS|xmpmeta/, `${name}: no camera details, GPS or XMP`);
    assert.ok(saved.length < original.length, `${name}: smaller`);
  }
  // The JPEG's picture data (from its first SOS block) is byte for byte the same.
  const { saved, original } = postOne("photo.jpg", "image/jpeg");
  const sos = (buffer) => buffer.subarray(buffer.indexOf(Buffer.from([0xff, 0xda])));
  assert.ok(sos(saved).equals(sos(original)));
});

test("a JPEG keeps its orientation, in a block holding nothing else", () => {
  const { saved } = postOne("photo.jpg", "image/jpeg");
  const exif = saved.indexOf("Exif\0\0");
  assert.ok(exif > 0, "an EXIF block is kept for the orientation");
  // Big-endian TIFF, one entry: tag 0x0112 (orientation), SHORT, 1, value 6.
  assert.deepEqual([...saved.subarray(exif + 6, exif + 30)], [0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0]);
});

test("videos lose their location without changing size or layout", () => {
  for (const name of ["android.mp4", "apple.mov"]) {
    const { saved, original } = postOne(name, name.endsWith(".mov") ? "video/quicktime" : "video/mp4");
    assert.equal(saved.length, original.length, `${name}: same size`);
    assert.doesNotMatch(saved.toString("latin1"), LOCATION, `${name}: no location`);
    const mdat = (buffer) => buffer.subarray(buffer.indexOf("mdat"));
    assert.ok(mdat(saved).equals(mdat(original)) || saved.indexOf("mdat") < saved.indexOf("moov"), `${name}: the picture data is untouched`);
  }
});

test("a file that can't be checked for location isn't posted", () => {
  const broken = run({ media: [{ name: "a.jpg", type: "image/jpeg", bytes: Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x10, 0x00, 1, 2]) }], answers: ["Hi", "", "", ""] });
  assert.equal(broken.saved.length, 0);
  assert.match(lastMessage(broken), /a\.jpg couldn't be checked for location data \(the file ends early\), so it wasn't posted/);
  const avif = run({ media: [{ name: "a.avif", type: "image/avif", bytes: JPEG }] });
  assert.match(lastMessage(avif), /AVIF photo, which this script can't check for location data/);
  const heic = run({ media: [{ name: "a.jpg", type: "image/jpeg", bytes: Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic"), Buffer.alloc(16)]) }], answers: ["Hi", "", "", ""] });
  assert.match(lastMessage(heic), /a\.jpg is a HEIC\/HEIF photo, which browsers can't show/, "the bytes decide, not the name");
});

test("media links work from a post in a folder; a photo alone needs no text", () => {
  const result = run({ media: [{ name: "a.png", type: "", bytes: fixture("photo.png") }], answers: ["", "", "", ""], settings: { fileName: "{year}/{year}-{month}-{day}-{slug}.md" } });
  assert.equal(result.ended, "finished");
  const post = result.saved.find((file) => file.endsWith(".md"));
  assert.match(post, new RegExp(`^blog-micro/${today.year}/${today.day}-post-\\d{4}\\.md$`));
  assert.match(result.files[post], /\n!\[\]\(\.\.\/assets\/\d{4}-\d\d-\d\d-post-\d{4}-1\.png\)\n$/, "the type comes from the name when the app gives none");
});

test("files the site can't show, or too big, are refused before anything is asked", () => {
  const heic = run({ media: [{ name: "IMG_2.heic", type: "image/heic", bytes: JPEG }] });
  assert.match(lastMessage(heic), /HEIC photo/);
  assert.equal(heic.dialogs.length, 1);
  const pdf = run({ media: [{ name: "a.pdf", type: "application/pdf", bytes: JPEG }] });
  assert.match(lastMessage(pdf), /isn't a photo, GIF or video/);
  const big = run({ media: [{ name: "long.mp4", type: "video/mp4", bytes: MP4, size: 26000000 }] });
  assert.match(lastMessage(big), /26\.0 MB, over the 25 MB limit/);
  assert.equal(big.saved.length, 0);
});

test("a file that doesn't come through byte for byte is never saved", () => {
  const result = run({ media: [{ name: "a.jpg", type: "image/jpeg", bytes: JPEG }], misread: true });
  assert.equal(result.saved.length, 0);
  assert.match(lastMessage(result), /didn't come through from the app byte for byte/);
});

test("with media: a taken name asks first; a lost answer isn't saved twice; a failure keeps the text", () => {
  const media = [{ name: "a.jpg", type: "image/jpeg", bytes: JPEG }];
  const taken = run({ media, files: { [`blog-micro/${today.day}-hello-world.md`]: "x" } });
  assert.ok(taken.saved.includes(`blog-micro/${today.day}-hello-world-2.md`));
  assert.ok(taken.saved.includes(`blog-micro/assets/${today.day}-hello-world-2-1.jpg`));
  const lost = run({ media, loseFirstAnswer: true });
  assert.equal(lost.requests.filter((request) => request.startsWith("PATCH")).length, 1, "not sent again");
  assert.equal(titles(lost).at(-1), "Posted");
  const moved = run({ media, moveBranchOnce: true });
  assert.equal(titles(moved).at(-1), "Posted", "the branch moved on: tried again on top of it");
  assert.equal(moved.requests.filter((request) => request.startsWith("PATCH")).length, 2);
  const blocked = run({ media, failures: (request) => (request.method === "PATCH" ? { status: "httpError", response: { statusCode: 422, body: "protected branch" } } : null) });
  assert.equal(blocked.requests.filter((request) => request.startsWith("PATCH")).length, 1, "a refusal that isn't a race isn't retried");
  assert.match(lastMessage(blocked), /wouldn't add the post to main \(protected branch\)\. If the branch is protected, set openPullRequest/);
  const offline = run({ media, failures: (request) => (request.method === "PATCH" ? { status: "networkError", networkError: "no connection" } : null) });
  assert.equal(offline.saved.length, 0);
  assert.match(lastMessage(offline), /Your writing is kept as a draft, but photos and videos can't be: share them to Post again/);
  assert.equal(JSON.parse(offline.variables.postingMemory).unsent, undefined, "a post linking to missing files is never kept");
  assert.equal(JSON.parse(offline.variables.postingMemory).draft.media, "1 photo", "its writing is kept as a draft instead");
});

test("a dry run with media shows each file's start, to check it on the phone", () => {
  const result = run({ media: [{ name: "a.jpg", type: "image/jpeg", bytes: JPEG }], settings: { dryRun: true } });
  assert.equal(result.saved.length, 0);
  assert.match(lastMessage(result), /image\/jpeg, \d+ bytes, starts \/9j\/.*; removed: EXIF \(location, camera, time\), Photoshop\/IPTC, XMP/);
});

test("the phone script's cleaning code is an exact copy of src/utils/removeLocation.js's", () => {
  const block = (text) => text.slice(text.indexOf("// BEGIN removeLocation"), text.indexOf("// END removeLocation"));
  const shared = block(fs.readFileSync(path.join(__dirname, "../../src/utils/removeLocation.js"), "utf8"));
  assert.ok(shared.length > 1000);
  assert.equal(block(SCRIPT), shared, "copy the block from src/utils/removeLocation.js into the phone script");
});

test("a motion photo loses its hidden extra (and its location); a photo shared as a GIF is cleaned as a photo", () => {
  const motion = run({ media: [{ name: "PXL_MP.jpg", type: "image/jpeg", bytes: Buffer.concat([JPEG, JPEG]) }], answers: ["Hi", "", "", ""] });
  const saved = motion.files[motion.saved.find((file) => file.includes("/assets/"))];
  assert.doesNotMatch(saved.toString("latin1"), LOCATION);
  assert.ok(saved.length < JPEG.length, "only the first picture is kept");
  const mislabelled = run({ media: [{ name: "a.gif", type: "image/gif", bytes: JPEG }], answers: ["Hi", "", "", ""] });
  const asPhoto = mislabelled.saved.find((file) => file.includes("/assets/"));
  assert.match(asPhoto, /-1\.jpg$/, "named by what it really is");
  assert.doesNotMatch(mislabelled.files[asPhoto].toString("latin1"), LOCATION);
  assert.match(mislabelled.files[mislabelled.saved[0]], /!\[\]\(\.\/assets\/.*-1\.jpg\)/);
});

test("removeLocation off: files are posted as they are", () => {
  const { files, saved } = run({ media: [{ name: "a.jpg", type: "image/jpeg", bytes: JPEG }], answers: ["Hi", "", "", ""], settings: { removeLocation: false } });
  assert.ok(files[saved.find((file) => file.includes("/assets/"))].equals(JPEG));
});

test("more files than maxMediaFiles are refused before anything is asked", () => {
  const result = run({ media: Array.from({ length: 21 }, (unused, index) => ({ name: `${index}.gif`, type: "image/gif", bytes: GIF })) });
  assert.match(lastMessage(result), /That's 21 files; a post can have at most 20/);
  assert.equal(result.dialogs.length, 1);
});

test("fullSizePhotos: asks once per post with photos; full-size photos are named .full", () => {
  const photo = { name: "a.jpg", type: "image/jpeg", bytes: JPEG };
  const asked = run({ media: [photo, { ...photo, name: "b.jpg" }], answers: ["Hi", "", "", "", ""], buttons: ["button2"] });
  const questions = asked.dialogs.filter((dialog) => dialog.title === "Photo size");
  assert.equal(questions.length, 1);
  assert.match(questions[0].message, /shrink the 2 photos to 1600 pixels wide, or keep full size/);
  const paths = asked.saved.filter((file) => file.includes("/assets/"));
  assert.equal(paths.length, 2);
  for (const file of paths) assert.match(file, /-\d\.full\.jpg$/);
  assert.match(asked.files[asked.saved[0]], /!\[\]\(\.\/assets\/.*-1\.full\.jpg\)/);

  const shrunk = run({ media: [photo], answers: ["Hi", "", "", ""] });
  assert.match(shrunk.saved.find((file) => file.includes("/assets/")), /-1\.jpg$/, "the first button lets the site shrink it");

  const never = run({ media: [photo], answers: ["Hi", "", "", ""], settings: { fullSizePhotos: "never" } });
  assert.equal(never.dialogs.filter((dialog) => dialog.title === "Photo size").length, 0);
  const always = run({ media: [photo], answers: ["Hi", "", "", ""], settings: { fullSizePhotos: "always" } });
  assert.match(always.saved.find((file) => file.includes("/assets/")), /\.full\.jpg$/);

  const gifOnly = run({ media: [{ name: "a.gif", type: "image/gif", bytes: GIF }], answers: ["Hi", "", "", ""] });
  assert.equal(gifOnly.dialogs.filter((dialog) => dialog.title === "Photo size").length, 0, "GIFs are never shrunk: no question");

  const back = run({ media: [photo], answers: ["Hi", "", "", "", "Recheck"], buttons: ["canceled", "button2"] });
  assert.deepEqual(titles(back).slice(-6), ["prompt", "Photo size", "prompt", "Photo size", "Post this?", "Posted"], "Back goes to the description, then on");
  assert.match(back.files[back.saved.find((file) => file.endsWith(".md"))], /!\[Recheck\]\(\.\/assets\/.*-1\.full\.jpg\)/);
});
