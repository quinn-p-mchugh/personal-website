# AGENTS.md

Instructions for AI coding agents working on quinnmchugh.net, a personal website built with Docusaurus 3. People should start with the [README](README.md). This file links to the human docs rather than repeating them.

Each rule links its source or is a **house rule**: a decision the maintainer made after a mistake in this or an earlier project. Sections marked "House rules" contain only those, apart from the links shown.

## Purpose

- **Who it is for:** people who want to know who the maintainer is, read the blogs and project write-ups, or book a call. The posting tools are for the maintainer.
- **What it must do well:** publish the maintainer's own writing without losing any of it, and be accessible to everyone who reads it.
- **Limits already decided.** Do not "fix" these without asking:
  - Videos cross-post to Mastodon only. Bluesky gets a link to the post.
  - The phone and desktop tools refuse HEIC and AVIF photos.
  - The build resizes images in the `blog*/` folders only.

## Merging publishes

- **A push to `main` goes live.** Vercel publishes the site.
- **A new post on `main` is also sent to Mastodon and Bluesky** by the "Cross-post to Mastodon and Bluesky" workflow, unless it has `draft: true` or `crosspost: false`.
- **Never put a test post on `main`.** Use `dryRun: true` in the phone script, or the workflow's "Dry run" option, which is on by default.
- **The workflow commits to `main` too.** It saves each post's social addresses under `syndication` in the front matter. Pull before you start, and do not remove or edit those lines.

## Commands

Use Node.js 22 or newer. The build needs a real git clone, because it reads each page's last edit from the history.

```bash
npm ci                                          # install, and turn on the commit hook
npm start                                       # preview at http://localhost:3000
node --test tests/unit/postAddresses.test.js    # one unit test file
npm test                                        # the plugin's tests and the unit tests
npm run build                                   # build the site into build/
npx playwright install chromium                 # once, before the next command
npm run test:site                               # browser checks on the built site
```

Run targeted tests while iterating. Before saying a change is done, run `npm test`, `npm run build`, and then `npm run test:site`, which checks what is in `build/`.

`npm run test:unit` lists its files by name in `package.json`. Add a new unit test file to that list, or it will not run.

## Where things are

- `blog/`, `blog-micro/`, `blog-ideas/`, `blog-resources/`, `blog-highlights/`, `blog-music/`: the posts. `docs/`, `docs-projects/`, and `src/pages/`: the other pages. Each blog's `_template.md` is the starting point for a post.
- `docusaurus.config.js`: the site's settings, including cross-posting. `crosspost-templates/`: the text of the social posts.
- `src/utils/`, `src/plugins/`: post addresses, redirects, the blog list, and image cleaning. `src/theme/`: changed Docusaurus components. `src/css/`: styles.
- `plugins/docusaurus-plugin-crosspost/`: the cross-posting plugin, written for any Docusaurus site ([README](plugins/docusaurus-plugin-crosspost/README.md)).
- `phone-posting/post-to-blog.js`: the Android script ([README](phone-posting/README.md)). `desktop-posting/`: a window that runs the same script unchanged ([README](desktop-posting/README.md)).
- `scripts/strip-media.js`: removes locations from media when it is committed. See "Photos and location" in the [README](README.md#photos-and-location).
- `build/` and `.docusaurus/`: generated. Do not edit or commit them.

Two pieces must stay in step:
- The code between `BEGIN removeLocation` and `END removeLocation` in `src/utils/removeLocation.js` is copied into the phone script. Change both. A test compares them.
- The desktop tool looks for the line `const BLOG_SETTINGS = {};` in the phone script. Keep it.

## Boundaries

**Always**
- Fix plain errors within the task without asking. Bring judgment calls to the maintainer.
- Update the matching README in the same change when behavior changes.
- Read the full diff after a merge, a conflict, or a scripted edit.
- Keep old addresses working. If a page or post moves, add a redirect (`src/utils/redirects.js`).

**Ask the maintainer first**
- Any change to what people see: wording, labels, layout, colors, or order.
- Any edit to the text of a post or page. It is the maintainer's own writing, so suggest the change instead.
- A new dependency, tool, or service.
- Merging to `main`, publishing a post, or sending anything to Mastodon, Bluesky, or another project's issue tracker.

**Never**
- Commit secrets, including the GitHub token the posting tools use.
- Commit personal data, including locations inside photos and videos. This repository is public, and git history keeps what a later commit deletes. Do not use `git commit --no-verify` on media.
- Use a real place near the maintainer in test files. Use made-up data.
- Skip, disable, or loosen a test to get a passing run.

## How to work with the maintainer

House rules.

- **Do the main goal first.** Before finishing, reread the original request and check the result against it.
- **Confirm words with two meanings before building.** If the risk is small, say which meaning you used and continue.
- **Answer every question asked.** Do not bury an answer at the end of a long reply.
- **Recommend one approach.** Give the problem it solves, the evidence, and the cost, so the maintainer can decide without asking for context.
- **Push back** when a request has a weakness. Give the reason, then do what the maintainer decides.
- **Say what you removed and why,** including copy, files, and features.

## Before building

House rules.

- **Look for what exists.** Search this repository first, then Docusaurus's own options, then maintained libraries. Build from scratch only after saying why those do not fit.
- **Check that a dependency is maintained** ([OpenSSF Scorecard, "Maintained"](https://github.com/ossf/scorecard/blob/main/docs/checks.md)) and that it saves more work than it adds. Prefer options that need little upkeep.
- **Make the smallest change that solves the problem.** Leave unrelated cleanup for a separate change.
- **Build for everyone.** The plugin and the posting tools should work for other Docusaurus sites. Put this site's preferences in settings, with defaults that suit most people. Example: image resizing is off by default and turned on here.

## Building

- **Fix the cause, then apply the fix everywhere it belongs. House rule.** Change the shared style or function, not one copy of it. Check that a shared style does not leak: a style for one button once changed every button on the site.
- **No duplicated logic** ([Beck's design rules](https://martinfowler.com/bliki/BeckDesignRules.html)). The phone script is the one exception, because the app cannot load libraries.
- **Never lose the maintainer's writing. House rule.** Keep drafts, ask before deleting, and make every message true. Do not say "draft kept" or "posted" until it is.
- **Pin each fix with a test** that fails before the fix and passes after it. **House rule.**
- **Document functions the way the nearby code does:** a comment that says what the function does, then `Args:` and `Returns:` where they apply. Keep functions small and focused. **House rule.**
- **Support Windows, macOS, and Linux** in the desktop tool and commit hook. Say which systems you did not test. **House rule.**

## Checking

- **Verify claims at the primary source. House rule.** Link it, and say when you are unsure. Before saying something does not exist, check the official docs or source code, and say where you looked.
- **Check the outcome, not only the passing run. House rule.** After a deploy, open the live page. After a cross-post, open the post on Mastodon and Bluesky.
- **Show evidence** ([Claude Code best practices](https://code.claude.com/docs/en/best-practices)). Give the command and its output, or a screenshot. For a visual change, look at the page on a phone-sized and a desktop-sized screen, in light and dark mode. Say what you did not test.

## Writing that people read

This covers labels, buttons, messages, READMEs, and any copy you are asked to draft. It is not a reason to edit existing posts.

- **Start from what the reader needs. House rule.** Treat the maintainer's notes as background, not as copy to repeat.
- **Use plain words** ([digital.gov](https://digital.gov/guides/plain-language)).
- **Labels say exactly what they do** ([WCAG 2.4.6](https://www.w3.org/WAI/WCAG21/Understanding/headings-and-labels.html)). Use "Back", not "Cancel", where the button goes back and the app allows it.
- **Link text names the destination** ([WCAG 2.4.4](https://www.w3.org/WAI/WCAG21/Understanding/link-purpose-in-context.html)).
- **Never use color or an emoji alone to carry meaning** ([WCAG 1.4.1](https://www.w3.org/WAI/WCAG21/Understanding/use-of-color.html)).
- **Publish only claims you have checked. House rule.**
- **No em dashes in new text. Use the Oxford comma. House rules.**

## What the checks do not catch

- **Writing:** the "Check the writing" workflow (Vale) only comments. It never fails, so read its comments.
- **Links:** checked monthly, not on most pull requests. Check the links you add.
- **Location in media:** the workflow runs after the file is already public. The commit hook cannot clean WebM videos, so check those first with `node scripts/strip-media.js --check path/to/video.webm`.
- **Publishing:** nothing confirms that the live site shows a change. Open it.
