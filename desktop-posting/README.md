# Posting from a computer

A small window for posting to the blogs from Windows, macOS or Linux. It
runs the phone's script ([`phone-posting/post-to-blog.js`](../phone-posting/post-to-blog.js))
unchanged, so it asks the same questions, keeps drafts the same way, and
removes location from photos the same way. The window is your
Chromium-based browser (Edge, Chrome, Brave or Chromium) in app mode: no
tabs, no address bar.

Nothing to install beyond Node.js: it uses only what comes with Node.

## What it does

1. **New post:** drop photos, GIFs, videos or a text file on the window
   (or **Choose files**), then **Write a post**. Or start with no files.
2. Then the phone's questions, one screen at a time: which blog, the
   text, title, tags, a description of each photo (shown above the box),
   and **Post this?** See [what the phone script does](../phone-posting/README.md#what-it-does).
3. Once it's posted, **Edit on GitHub** opens the file in your usual
   browser. Then you're back at **New post** for the next one.

Started with files (from **Send to**, **Open with** or the command line),
it skips the first screen and goes straight to the questions. A `.md` or
`.txt` file's text becomes the post's text, to check or edit, like
sharing text to the phone button.

### Keys

| Key | What it does |
|---|---|
| Ctrl+Enter (Cmd+Enter on a Mac) | OK |
| Esc | Cancel, which goes back a question (as on the phone) |
| 1 to 9 | Pick from a list |
| Enter | Presses the highlighted button |

On the phone, **Cancel means Back**; the window keeps the same words, so
the script's hints ("Cancel goes back") still fit.

## Setup (once)

### 1. Node.js

Install [Node.js](https://nodejs.org/) 22 or newer (the LTS version is
fine). On Windows, `winget install OpenJS.NodeJS.LTS` does it.

### 2. A GitHub token

Make a fine-grained token as in [the phone's setup, step 2](../phone-posting/README.md#2-make-a-github-token):
only this repository, **Contents: Read and write**. Make a separate one
for this computer, so you can delete either without stopping the other.

Save it, alone, in a file named `token` in the app's folder:

| System | The app's folder |
|---|---|
| Windows | `%APPDATA%\blog-post` (paste that into File Explorer's address bar) |
| macOS | `~/Library/Application Support/blog-post` |
| Linux | `~/.config/blog-post` |

On macOS and Linux, make it yours only (the app refuses it otherwise):

```sh
chmod 600 ~/.config/blog-post/token
```

Or set the `BLOG_POST_TOKEN` environment variable to it instead.

Without a token, the window says where to put it.

### 3. Launchers

From the repository's folder:

```sh
node desktop-posting/post.js --install
```

| System | What it adds |
|---|---|
| Windows | **Blog Post** in the Start menu, with the key **Ctrl+Alt+P**, and in the **Send to** menu (right-click files > Show more options > Send to). |
| macOS | **Blog Post** in `~/Applications`. |
| Linux | **Blog Post** in the apps menu, and under **Open with** for photos, videos and text files. |

`--uninstall` removes them. If you move the repository's folder, run
`--install` again.

To change the Windows key: right-click the Start menu shortcut > Open
file location > Properties > Shortcut key.

## Settings

The phone's settings all work here: put the ones you want to change in
`settings.json` in the app's folder. Its layout:

```json
{
  "settings": { "askDraft": true },
  "blogSettings": { "blog-ideas": { "askTags": false } }
}
```

`settings` changes `SETTINGS` and `blogSettings` changes `BLOG_SETTINGS`
in the phone's script ([the settings](../phone-posting/README.md#settings)).
They're read for each post, so there's nothing to restart. One differs
from the phone: commits say "from my computer" (`commitMessage`). The
three `...Variable` settings don't apply here.

## Where it keeps things

In the app's folder:

| File | What it is |
|---|---|
| `token` | The GitHub token. |
| `settings.json` | Your settings (optional). |
| `memory.json` | The phone app's `postingMemory`: the draft, an unsent post, and the remembered blog list and templates. |
| `error.log` | Errors from starting up, since the app has no console. |
| `browser-profile/` | The window's own browser profile (see below). |

The draft is separate from the phone's: a draft started on the phone
isn't continued here.

## Safety

The window talks to a small web server the app runs on your computer. It
holds your token, so it answers only that window:

- It listens on `127.0.0.1` only, so other computers can't reach it.
- The window's address holds a random key, made fresh each time the app
  starts, and the server turns away any request without it. Other
  websites open in your browser can't read or send it.
- It turns away requests whose address or origin is another website's,
  so a site can't point its name at your computer to get around that.
- The page loads nothing from the internet.
- The window has its own browser profile, so your browser's extensions
  don't run in it.

The token never goes to the window: only the app sends it, to GitHub.

The app stops when its window closes, or a minute after the window
stops checking in.

## When something goes wrong

| What happens | What to do |
|---|---|
| "Not ready to post" | The message says what's missing: usually the token (setup step 2), or `settings.json` isn't valid. |
| "Something went wrong" | The script stopped on an error. Your draft is kept (as of your last OK). |
| A message from the phone's script | See [the phone's table](../phone-posting/README.md#when-something-goes-wrong): they're the same messages. |
| It opens as a browser tab, not a window | It didn't find a Chromium-based browser. Set `BLOG_POST_BROWSER` to the browser's full path. |
| Nothing opens (Windows) | Run `node desktop-posting\post.js --foreground` in a terminal to see the error, and look in `error.log`. |
| "Blog Post" is blocked on a Mac | It shouldn't be, since it's made on your Mac, not downloaded. If it is: System Settings > Privacy & Security > Open Anyway. |
| Requests fail behind a company proxy | Node's fetch ignores proxy settings unless `NODE_USE_ENV_PROXY=1` is set (Node 22.21 or 24 and newer; [docs](https://nodejs.org/en/learn/http/enterprise-network-configuration)). |

## How it works (for changing it)

The phone app's functions (`prompt`, `showDialog`, `sendHttpRequest`
and so on) hand their answer straight back, so the script never waits
for a promise. In Node, asking a question or sending a request needs one.
So [`lib/bridge.js`](lib/bridge.js) runs the script in a worker thread,
where each app function sends a message to the main thread and waits
(`Atomics.wait`) until the answer comes back. The main thread does the
real work.

| File | What it does |
|---|---|
| `post.js` | The command: reads arguments, adds launchers, starts the app. |
| `lib/app.js` | The flow: start screen, one post, back to the start screen. |
| `lib/bridge.js`, `lib/worker.js` | Run the script in a worker, waiting for each answer. |
| `lib/host.js` | The phone app's functions, made for the computer. |
| `lib/script.js` | Loads the phone's script and puts your settings in after its own. |
| `lib/session.js` | One screen at a time, answered by number. |
| `lib/server.js` | The local server and its checks (see Safety). |
| `lib/store.js` | Settings, token, and the stand-in for the app's variables. |
| `lib/files.js` | The photos and videos for a post. |
| `lib/http.js` | Web requests, answered like the phone app's. |
| `lib/system.js` | Opens the window and links, and copies to the clipboard. |
| `lib/install.js` | The launchers. |
| `ui/` | The window: one page, its script and its styles. |

The settings go in after the line `const BLOG_SETTINGS = {};` in the
phone's script; if that line changes, the app says so instead of guessing.

Tests: `npm run test:unit` runs `tests/unit/desktopPosting.test.js`, which
posts through the phone's script against a fake GitHub, and checks the
server's safety checks.

### Tested on

Linux, with the window in Chromium. The Windows parts (the hidden
console, the Start menu and **Send to** shortcuts, `clip.exe`) and the
macOS app are written from the documentation but not yet tried on those
systems.
