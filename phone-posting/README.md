# Posting from my Android phone

A home screen button that posts to any of my blogs. It runs
[`post-to-blog.js`](post-to-blog.js) in the free, open-source
[HTTP Shortcuts](https://http-shortcuts.rmy.ch) app.

## What it does

1. Asks which blog (Microblog, Resources, Highlights, Ideas or Blog).
2. Asks for the post's text, unless you shared text to it from another app.
3. Asks for a title and tags. Both are optional: leave them blank for an
   untitled post with no tags.
4. Reads that blog's `_template.md` from this repository and fills in the
   title, tags, `draft: false` and the date (and `created`/`modified`, if the
   template has them). Everything else in the template is kept as it is, so
   change a template here and phone posts follow.
5. Saves the post to `main` as, for example,
   `blog-micro/2026/2026-12-03-first-words-of-the-post.md`.

Saving to `main` starts the rest: Vercel rebuilds the site (a few minutes),
then the "Cross-post to Mastodon and Bluesky" workflow sends the post to Mastodon and
Bluesky.

## Setup (once)

### 1. Install HTTP Shortcuts

Install **HTTP Request Shortcuts** from
[F-Droid](https://f-droid.org/packages/ch.rmy.android.http_shortcuts).

### 2. Make a GitHub token

The token lets the app save files to this repository, and nothing else.

1. On GitHub, open **Settings > Developer settings > Personal access tokens
   > Fine-grained tokens > Generate new token**
   ([docs](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens#creating-a-fine-grained-personal-access-token)).
2. **Repository access:** Only select repositories > `personal-website`.
3. **Permissions > Repository permissions > Contents:** Read and write.
   (GitHub adds Metadata: Read-only by itself.)
4. **Expiration:** your choice. When it expires, posting says "GitHub didn't
   accept the token"; make a new one and paste it in (step 3).
5. Copy the token. Keep it out of notes, chats and this repository.

### 3. Add the variables

In HTTP Shortcuts, open the menu (**⋮**) > **Variables**
([docs](https://http-shortcuts.rmy.ch/variables)) and add:

| Name | Type | Settings |
|---|---|---|
| `githubToken` | Static Variable | Paste the token. Turn on **Treat value as secret**. |
| `sharedText` | Static Variable | Leave the value empty. In its advanced settings, turn on **Allow Receiving Value from Share Dialog** and choose the text (not the title). |

The names must match exactly.

### 4. Make the shortcut

1. Tap **+** > **Scripting Shortcut**, and name it `Post`.
2. In its **Scripting** section, paste all of
   [`post-to-blog.js`](post-to-blog.js)
   ([raw file](https://raw.githubusercontent.com/quinn-p-mchugh/personal-website/main/phone-posting/post-to-blog.js)).
3. Save, then long-press the shortcut and place it on your home screen.
4. Optional, Android 11 or newer: under **Trigger & Execution Settings**,
   turn on Direct Share, so `Post` shows at the top of the share menu.

### One button per blog (optional)

Make a copy of the shortcut for each blog you post to often, and in each
copy change the line near the top:

```js
const PRESET_BLOG = "Microblog";
```

That button then skips the "which blog?" question.

## Using it

- **Short posts:** tap `Post` and type.
- **Longer posts, or text from elsewhere:** write in any app (Markor,
  Obsidian, a browser selection), tap **Share**, then `Post`.
- **Titles:** posts with a title cross-post as the title and a link; posts
  without one cross-post in full. See the crosspost plugin's README.
- **Changing or deleting a post:** edit or delete its file on GitHub (the
  GitHub app works). A post already on Mastodon or Bluesky must be changed
  there too.

## When something goes wrong

The shortcut shows a "Not posted" message saying why. Nothing is saved
unless it says "Posted".

| Message | What to do |
|---|---|
| Set the githubToken variable first | Do setup step 3. |
| GitHub didn't accept the token | It expired or was mistyped: make a new one (step 2) and paste it into `githubToken`. |
| The token can't write to … | Give the token **Contents: Read and write** for `personal-website`. |
| GitHub couldn't find the file or repository | Check the token covers `personal-website`, and that the blog's folder still has `_template.md`. |
| … `_template.md` can't be used | The template must start with front matter between `---` lines. |
| Couldn't reach GitHub | Check your connection and try again. |

If `Post` doesn't appear in the share menu, open the shortcut's script,
delete the word `"sharedText"` in `variableOrEmpty("sharedText")`, and insert
the variable with the editor's variable button instead, so the app sees that
the shortcut uses it.

## Changing it

- **A new blog:** add it to `BLOGS` in `post-to-blog.js`, with its folder,
  its address on the site (`routeBasePath` in `docusaurus.config.js`) and
  whether posts go in year folders. Its folder needs a `_template.md`.
- After changing the script, paste the new version into the app again.
