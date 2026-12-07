# Posting from an Android phone

A home screen button that posts to any blog on a Docusaurus site. It runs
[`post-to-blog.js`](post-to-blog.js) in the free, open-source
[HTTP Shortcuts](https://http-shortcuts.rmy.ch) app, and saves posts to the
site's GitHub repository, which publishes them when the site is built from
it (Vercel, Netlify, GitHub Pages and so on).

Share photos, GIFs and videos to it from the gallery (or any app), and they
go in the post.

It works for other Docusaurus sites too: everything that's specific to a
site is in `SETTINGS` at the top of the script.

## What it does

1. If a post couldn't be saved last time, offers to send it first.
2. If you have a draft (see "Drafts and going back"), offers to continue it.
3. Asks which blog. The list comes from the site's `/blogs.json` (made by
   [`src/plugins/blogList.js`](../src/plugins/blogList.js) at each build), so
   a new blog shows up after the next deploy. With one blog, a preset blog,
   or a draft for a blog, it doesn't ask.
4. Asks for the post's text. Text shared to it from another app is filled
   in, to check or edit. With shared photos, GIFs or videos, the text can be
   left blank. Files it can't post (like HEIC photos, or files over 25 MB)
   are refused before anything is asked.
5. Asks for a title and tags, and (if turned on) whether to publish it or
   save it hidden from the site (`draft: true`). All optional: leave them
   blank.
6. For each photo, GIF and video, asks for a short description (alt text)
   for people who can't see it. Leave it blank to skip. With JPEG, PNG or
   WebP photos, it asks once whether the site should shrink them to 1600
   pixels wide (the default button) or keep them at full size and quality,
   which names them like `...-1.full.jpg` (see `fullSizePhotos`). Before
   anything is sent, it removes each file's location and other metadata
   (see "Location and other metadata").
7. Reads the blog's template (`_template.md` by default) from the repository
   and fills in the title, tags, draft and date. Everything else in the
   template is kept. No template? It uses `defaultFrontMatter` instead.
8. Shows the post and asks **Post this?** Nothing is saved before you tap
   **Post**. **Edit or save** lets you change any answer, or save the draft
   for later.
9. Saves it, for example as
   `blog-micro/2026-12-03-first-words-of-the-post.md`, with its media in
   the blog's `assets` folder (`blog-micro/assets/2026-12-03-first-words-of-the-post-1.jpg`),
   all in one commit, so the site rebuilds once. It shows the post's address
   on the site, and offers **Edit on GitHub**, which opens the file in
   GitHub's editor to fix or add to it.

On every question, the keyboard's Return key starts a new line instead of
moving on; tap **OK** to move on. In a title, lines are joined with spaces;
in tags, a new line separates tags like a comma does.

### Drafts and going back

The app names the answer box's buttons **OK** and **Cancel**, and a script
can't rename them, so here **Cancel means Back**:

- **Cancel on a question** goes back to the one before, with your answers
  filled in. On a question with buttons (like **Photo size**), the phone's
  Back does the same.
- **Cancel on the post's text** asks what to do: **Keep writing**, **Save
  draft and close**, or **Discard draft**. "Draft saved" shows what was
  kept, as of your last OK.
- **Deleting asks first.** Discard draft (and Discard it, for an unsent
  post) asks **Delete?** before deleting, and puts the text on the
  clipboard, in case the tap was a slip.
- **Back on "Post this?"** goes back to the last question. **Edit or save**
  there opens a menu: **Edit text**, **Edit title**, **Edit tags**, **Edit
  description(s)**, **Publish or hide**, **Change photo size**, **Save draft
  and close** and **Discard draft**. After an edit, you're back at "Post
  this?".

Each time you tap **OK**, everything answered so far is saved as a draft in
the `postingMemory` variable. If the shortcut is closed, the phone runs out
of battery, or the post can't be sent, tap the button again and choose
**Continue draft**: every answer is filled in again. Once the post is saved
to GitHub, the draft is deleted. There's one draft at a time; text shared
to the button while you have one is added to its end if you continue it.

Two things a draft can't keep:

- **What's in the box you're typing in, until you tap OK.** The app hands
  the script nothing when you tap Cancel or close it. To save partway
  through a long post, tap **OK**, then **Cancel** on the title to come
  back to the text.
- **Photos, GIFs and videos.** An app variable holds at most 30,000
  characters. The draft notes which files it had: share them to the button
  again and continue the draft. Their descriptions are kept and matched to
  the files by name, so the order you pick them in doesn't matter.

A draft over 30,000 characters can't be kept either, nor any draft without
the `postingMemory` variable. The shortcut says which, once, and copies the
text to the clipboard.

**For long posts, write in a notes app first.** A notes app saves as you
type, so nothing is lost, and you can share the finished text to the
button. [Markor](https://f-droid.org/packages/net.gsantner.markor/) is
free, open source, and writes Markdown, which the site uses.

### When the connection or a service is down

- **The site can't be reached:** it uses the blog list remembered from the
  last post (then `SETTINGS.blogs`), and says so on the "Post this?" screen.
- **GitHub can't give the template:** it tries three times, then uses the
  remembered copy, and says so.
- **The post can't be saved:** it keeps the post (and copies the text to the
  clipboard). Tap the button again later and it offers to send it.
- **The answer to "save" is lost:** it checks on GitHub whether the post was
  saved before trying again, so a post is never saved twice. That check is
  also made when a kept post is sent later.
- **The same post twice** (a second tap): it asks before saving another post
  with the same name on the same day.

Photos and videos can't be kept for later (an app variable holds at most
30,000 characters): if a post with media can't be saved, its writing is
kept as a draft (and its text copied to the clipboard), and you share the
media again.

Remembering needs the `postingMemory` variable (setup step 3). Each post
makes three requests: the blog list, the template, and the save. A post
with media makes a few more: one per file, a check that its names are
free, and five for the commit.

## Setup (once)

### 1. Install HTTP Shortcuts

Install **HTTP Request Shortcuts** from
[F-Droid](https://f-droid.org/packages/ch.rmy.android.http_shortcuts). It
needs Android 8 or newer. Sharing photos and videos to the shortcut needs
version 4.8.0 or newer, the first where a scripting shortcut can receive
shared files
([changelog](https://github.com/Waboodoo/HTTP-Shortcuts/blob/develop/CHANGELOG.md)).

### 2. Make a GitHub token

The token lets the app save files to one repository, and nothing else.

1. On GitHub, open **Settings > Developer settings > Personal access tokens
   > Fine-grained tokens > Generate new token**
   ([docs](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens#creating-a-fine-grained-personal-access-token)).
2. **Repository access:** Only select repositories > your site's repository.
3. **Permissions > Repository permissions > Contents:** Read and write.
   (GitHub adds Metadata: Read-only by itself.) If you turn on
   `openPullRequest`, also **Pull requests:** Read and write.
4. **Expiration:** your choice. When it expires, posting says "GitHub didn't
   accept the token"; make a new one and paste it in (step 3).
5. Copy the token. Keep it out of notes, chats and the repository.

What the token can do: change the contents of files in that repository,
which includes publishing posts. It can't reach other repositories or change
the repository's settings, and GitHub asks for a separate "Workflows"
permission (which this token doesn't have) to change the files in
`.github/workflows`. If your phone is lost, delete the token on GitHub (same
page) and the button stops working.

### 3. Add the variables

In HTTP Shortcuts, open the menu (**⋮**) > **Variables**
([docs](https://http-shortcuts.rmy.ch/variables)) and add these three
**Static Variables**. The names must match the `...Variable` settings in the
script.

| Name | Settings |
|---|---|
| `githubToken` | Paste the token. Turn on **Treat value as secret**. |
| `sharedText` | Leave it empty. In its advanced settings, turn on **Allow Receiving Value from Share Dialog** and choose the text (not the title). The script empties it after each use. |
| `postingMemory` | Leave it empty. The script keeps your draft, the blog list, templates and any unsent post here. Optional, but without it no draft is kept and nothing is remembered for when the connection is down. |

### 4. Make the shortcut

1. Tap **+** > **Scripting Shortcut**, and name it `Post`.
2. In its **Scripting** section, paste all of
   [`post-to-blog.js`](post-to-blog.js)
   ([raw file](https://raw.githubusercontent.com/quinn-p-mchugh/personal-website/main/phone-posting/post-to-blog.js)).
3. Change `SETTINGS` at the top if your site isn't this one (see below).
4. Save, then long-press the shortcut and place it on your home screen.
5. Turn on **Allow receiving files from share dialog** in the shortcut's
   settings, so photos and videos can be shared to it.
6. Try it once without posting: set `dryRun: true`, run it, and check the
   file it shows. Then share a photo to it, still with `dryRun: true`.
   The first line shows the photo's size and how its Base64 starts. A
   JPEG's starts `/9j/`, a PNG's `iVBOR`, a GIF's `R0lG`. Anything else, or
   a message that the file "didn't come through byte for byte", means the
   app isn't handing over the file intact: don't post media until that's
   fixed. Set `dryRun` back to `false` to post for real.
7. Optional, Android 11 or newer: under **Trigger & Execution Settings**,
   turn on Direct Share, so `Post` shows at the top of the share menu.

### One button per blog (optional)

Make a copy of the shortcut for each blog you post to often, and in each
copy set `presetBlog` to the blog's name as the menu shows it, or its folder
(like `"blog-micro"`), in any letter case. That button then skips the
"which blog?" question.

## Settings

All in `SETTINGS` at the top of the script; each is explained there.

| Setting | Default | What it's for |
|---|---|---|
| `repository`, `branch` | this site, `main` | Where posts are saved. A blank `branch` uses the repository's default branch. |
| `openPullRequest` | `false` | `true` saves each post on its own branch and opens a pull request, for repositories that don't allow saving to the main branch. |
| `githubApiUrl` | GitHub's | Only for GitHub Enterprise Server. |
| `siteUrl`, `blogListUrl` | this site | Links to posts, and where the site lists its blogs. A blank `blogListUrl` uses only `blogs`. |
| `blogs` | none | The blogs to offer when there's no blog list: `[{ label: "Blog", folder: "blog", route: "blog" }]`. |
| `presetBlog` | ask | Always post to this blog. |
| `fileName`, `slugWords` | `{year}-{month}-{day}-{slug}.md`, 6 | How files are named, inside the blog's folder. Use `.mdx` or `{year}-{month}-{day}-{slug}/index.md` if your site does. |
| `templateFile`, `whenNoTemplate`, `defaultFrontMatter` | `_template.md`, `default`, none | Which template to read (in the blog's folder, or from the repository's top with a leading `/`), and what to do without one. |
| `fields`, `dateFormat`, `timestampFields` | `title`, `tags`, `date`, `draft`; `local`; `created`, `modified` | Which front matter fields are filled in, and how the date is written. Set a field to `""` to leave it alone. |
| `askTitle`, `askTags`, `askDraft`, `confirmBeforePosting` | on, on, off, on | Which questions are asked. `askDraft` asks whether to publish or save hidden from the site; `confirmBeforePosting` shows "Post this?", with **Edit or save**. |
| `escapeMdx` | on | Keeps `{`, `}`, `<` and lines starting `import`/`export` from breaking the site's build (see "Formatting"). |
| `mediaFolder` | `assets` | Where shared photos, GIFs and videos are saved, inside the blog's folder. |
| `maxMediaMB` | `25` | The largest file allowed. The phone holds a file in memory a few times over while sending it, and every file stays in the repository's history for good. |
| `maxMediaFiles` | `20` | The most files one post can have. |
| `askDescriptions` | on | Ask for a description (alt text) of each photo, GIF and video. |
| `fullSizePhotos` | `ask` | Whether photos keep their full size on the site: `ask` once per post with photos, `never` (the site shrinks them, no question), or `always`. Full-size photos are named `.full` (like `...-1.full.jpg`). |
| `removeLocation` | on | Remove each file's location and other metadata before it's sent (see "Location and other metadata"). Off posts files exactly as they are, location included. |
| `commitMessage` | `Post "{slug}" to {blog} from my phone` | The commit message. |
| `tokenVariable`, `sharedTextVariable`, `memoryVariable` | as in step 3 | The app variables' names. |
| `dryRun` | `false` | Show the file without saving it. |

For a setting that differs for one blog, add it to `BLOG_SETTINGS`, under
the blog's folder:

```js
const BLOG_SETTINGS = {
  "blog-ideas": { templateFile: "idea-template.md", askTags: false },
};
```

### Templates

A template is any Markdown file, usually with front matter:

```md
---
title: ""
tags: []
authors: qmchugh
hide_table_of_contents: true
draft: true
---
```

The fields in `fields` are filled in (and added if missing); the rest is
kept, including commented-out lines like `#slug:`. If the template's body
has `{content}`, the post's text goes there, so a template can add text
around every post; otherwise the text replaces the body. A blog without a
template file gets `defaultFrontMatter`, so set `authors` there if your blog
needs it.

## Using it

- **Short posts:** tap `Post` and type.
- **Longer posts, or text from elsewhere:** write in any app (Markor,
  Obsidian, a browser selection), tap **Share**, then `Post`.
- **Titles:** on this site, posts with a title cross-post as the title and a
  link; posts without one cross-post in full.
- **Formatting:** Markdown works (`**bold**`, `[link](https://…)`). With
  `escapeMdx` on, `{`, `}` and `<`, and lines starting with `import` or
  `export`, are escaped so they show as typed: unescaped, they would stop
  the whole site from building (Docusaurus reads posts as MDX). HTML tags
  and MDX components typed on the phone show as text.
- **Photos, GIFs and videos:** select them in the gallery (or any app), tap
  **Share**, then `Post`. They go after the text, in the order shared.
  Photos and GIFs are images; videos get a player. These work: JPEG, PNG,
  WebP, GIF, MP4, WebM and MOV. MOV (QuickTime) doesn't play in every
  browser, Firefox for one: MP4 is safest.
- **HEIC photos:** browsers can't show them, so they're refused. In the
  camera's settings, choose JPEG (on some phones "Most compatible").
- **Media on Mastodon and Bluesky:** untitled posts go out with their first
  4 images (with your descriptions as alt text). Videos are attached on
  Mastodon; Bluesky gets a link to the post instead, because Bridgy doesn't
  upload videos there. Titled posts go out as "Title: link", without media.
- **Changing or deleting a post:** edit or delete its file on GitHub (the
  GitHub app works). A post already cross-posted must be changed there too.

## Location and other metadata

Phone photos and videos usually record where they were taken, and this
repository is public. So before a file leaves the phone, the script cuts its
metadata out (`removeLocation`, on by default). The picture and sound
aren't re-encoded, so their quality doesn't change.

It works from a list of what to keep, not what to remove, so a location
stored somewhere unexpected goes too. And it goes by what a file really is,
not its name: a JPEG named `.gif` is cleaned as a JPEG and saved as `.jpg`.

| File | Kept | Removed |
|---|---|---|
| JPEG | The picture, its color profile, and the orientation (in a new EXIF block holding nothing else, so photos don't show sideways) | Everything else: EXIF (location, camera, time taken), XMP, Photoshop/IPTC, comments, and anything after the picture, like the short video in a "motion photo" |
| PNG | The picture, and chunks that say how to show it (color, transparency, animation) | Everything else: EXIF, text (XMP, camera details), times |
| WebP | The picture, its animation and color profile | Everything else: EXIF, XMP |
| GIF | The frames and the looping setting | Comments, XMP and other application data |
| MP4, MOV | Everything else, including the date recorded | The details boxes (`udta`, `meta`), which hold Android's `©xyz` and the iPhone's `com.apple.quicktime.location…` location, the 3GPP `loci` box, and XMP. They're blanked in place, so the file's size and layout don't change. |
| WebM | Everything | Nothing: WebM files from phones don't carry a location |

HEIC and AVIF files are refused, since the script can't check them (and
browsers can't show HEIC). A file whose layout it can't read is refused too,
rather than posted with its location.

The dry run lists what was removed from each file.

The phone app can't load libraries, so this cleaning is the script's own
code, shared with the site's build:
[`src/utils/removeLocation.js`](../src/utils/removeLocation.js), copied into
the script between `BEGIN removeLocation` and `END removeLocation`. After
changing the shared file, copy its block into the script again; a test
checks they match. Media committed from a computer is cleaned by ExifTool
instead; see "Photos and location" in the
[main README](../README.md#photos-and-location).

## When something goes wrong

The shortcut shows a "Not posted" message saying why. Nothing is saved
unless it says "Posted" (or "Saved", for posts hidden from the site).

| Message | What to do |
|---|---|
| Set the githubToken variable first | Do setup step 3. |
| GitHub didn't accept the token | It expired or was mistyped: make a new one (step 2) and paste it in. |
| The token isn't allowed to do this | Give it **Contents: Read and write** for the repository (and **Pull requests** with `openPullRequest`). |
| GitHub couldn't find it | Check `repository`, and that the token covers it. |
| GitHub says too many requests | Wait a few minutes. |
| GitHub seems to be having trouble | Try later; [githubstatus.com](https://www.githubstatus.com) shows what's going on. |
| It's kept: tap the button again later | The post wasn't saved but is kept. Tap the button when you're back online and choose **Send it now**. |
| It couldn't be kept | Add the `postingMemory` variable. The text is on your clipboard. |
| Draft not kept | The draft is over 30,000 characters, or there's no `postingMemory` variable (the message says which). The text is on your clipboard: paste it into a notes app. |
| No blogs to post to | The site's blog list couldn't be read and nothing is remembered: check the site, or set `blogs`. |
| … doesn't exist, and whenNoTemplate is "stop" | Add the template, or set `whenNoTemplate: "default"`. |
| … couldn't be read, and no copy is remembered | GitHub is unreachable and this blog's template hasn't been read before. Try again later. |
| presetBlog is "…" | Use one of the blog names listed. |
| … is a HEIC photo, or a HEIC/HEIF photo | Set the camera to JPEG, or convert the photo, then share it again. |
| … isn't a photo, GIF or video the site can show | Share a JPEG, PNG, WebP, GIF, MP4, WebM or MOV file. |
| … over the 25 MB limit | Shrink or trim it first (the gallery's editor can), or raise `maxMediaMB`. |
| … couldn't be checked for location data, or isn't a photo, GIF or video that can be | The file's layout is unusual or damaged, or it isn't what its name says. Save it again from the gallery (or edit and save it), then share that copy. |
| That's … files; a post can have at most 20 | Split them over two posts, or raise `maxMediaFiles`. |
| … is an AVIF photo | Share it as JPEG, PNG or WebP. |
| … didn't come through from the app byte for byte | The app handed over a changed file, so nothing was saved. Check the app is version 4.8.0 or newer. |
| Photos and videos can't be kept for later | The post wasn't saved. Share the media to `Post` again when you're back online; the text is on your clipboard. |
| … names … are all taken today | Five posts with that name already exist today. Add a title, which names the file. |

If `Post` doesn't appear in the share menu, insert the `sharedText`
variable with the script editor's variable button where the script reads it
(`readVariable(SETTINGS.sharedTextVariable)`), so the app sees that the
shortcut uses it.

If the app waits a long time on a bad connection, look for a timeout in
the shortcut's settings and shorten it. Big videos are the other way
around: sending 25 MB over a slow connection can take minutes, so if they
fail with a timeout, raise it. (Untested: how long the app waits by
default, and how a phone copes with several 25 MB files at once.)

## Changing it

- **A new blog:** nothing to change here. Deploy the site with the blog
  (and its template, if it uses one). Its menu name is its `blogTitle`,
  without the words all the blogs' titles start with; set `labels` in the
  blog list plugin's options to choose another.
- After changing the script, paste the new version into the app again,
  keeping your own `SETTINGS`.
- Tests: `npm run test:unit` runs the script against a fake app, site and
  GitHub (`tests/unit/phonePosting.test.js`).
