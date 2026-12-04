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

/**
 * Runs the script once against fakes.
 *
 * Args:
 *     options: { answers: prompt answers in order; buttons: dialog button
 *         results in order ("button1"...; default button1); choose: the
 *         blog menu's answer; files: repository files by path; variables;
 *         settings: SETTINGS changes; failures: function(request) returning
 *         a fake failure or null; loseFirstAnswer: save the first file
 *         but answer with a network error }.
 *
 * Returns:
 *     { ended, dialogs, saved, files, variables, requests, opened }.
 */
function run(options = {}) {
  const files = { "blog-micro/_template.md": TEMPLATE, "blog-ideas/_template.md": TEMPLATE, ...(options.files || {}) };
  const variables = { githubToken: "token", sharedText: "", postingMemory: "", ...(options.variables || {}) };
  const answers = [...(options.answers || ["Hello world", "", ""])];
  const buttons = [...(options.buttons || [])];
  const dialogs = [];
  const requests = [];
  const saved = [];
  const opened = [];
  let lostAnswer = false;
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
    showSelection: (items) => {
      dialogs.push({ title: "menu", message: items.join(" | ") });
      return options.choose === undefined ? items[0] : options.choose;
    },
    prompt: (question, prefill, promptOptions) => {
      dialogs.push({ title: "prompt", message: question, prefill, multiline: Boolean(promptOptions && promptOptions.multiline) });
      return answers.length ? answers.shift() : "";
    },
    showDialog: (message, title) => {
      dialogs.push({ title, message });
      return { result: buttons.length ? buttons.shift() : "button1" };
    },
    abort: () => {
      throw new Error("ended");
    },
    openUrl: (url) => opened.push(url),
    copyToClipboard: () => {},
    wait: () => {},
    sendHttpRequest: (url, request = {}) => {
      const method = request.method || "GET";
      requests.push(`${method} ${url}`);
      const failure = options.failures && options.failures({ url, method, request, requests });
      if (failure) return failure;
      if (url.endsWith("/blogs.json")) return ok(options.blogList || BLOG_LIST);
      if (!url.startsWith(API)) return { status: "networkError", networkError: "unknown address" };
      const rest = url.slice(API.length);
      if (rest === "") return ok({ default_branch: "main" });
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
  return { ended, dialogs, saved, files, variables, requests, opened };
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

test("Cancel on any question, or on the last check, saves nothing", () => {
  assert.equal(run({ answers: ["Hi", null] }).saved.length, 0);
  assert.equal(run({ buttons: ["button2"] }).saved.length, 0);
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
