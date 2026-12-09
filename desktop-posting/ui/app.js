/**
 * The app's window. It shows one screen at a time, as the local server
 * hands them out (see ../lib/server.js), and sends back the answers.
 *
 * Screens: "start" (drop files, then Write a post), "prompt" (a question
 * with a text box), "dialog" (a message with buttons), "menu" (a list to
 * pick from), "working" and "closed".
 *
 * Keys: Ctrl+Enter (Cmd+Enter on a Mac) is OK; Esc is Cancel or Back;
 * 1 to 9 pick from a menu.
 */
"use strict";

(() => {
  const screen = document.getElementById("screen");
  const isMac = /Mac/i.test(navigator.platform);
  const KEY = readKey();
  let seq = -1;
  let previews = [];

  /**
   * Gets the key from the window's address (after #), then hides it from
   * the address and keeps it for reloads of this window.
   *
   * Returns:
   *     The key, or "" when there's none.
   */
  function readKey() {
    const match = /key=([\w-]+)/.exec(location.hash);
    if (!match) return sessionStorage.getItem("key") || "";
    sessionStorage.setItem("key", match[1]);
    history.replaceState(null, "", location.pathname);
    return match[1];
  }

  /**
   * Calls the local server's API, with the key.
   *
   * Args:
   *     path: Like "/api/view".
   *     options: fetch's options.
   *
   * Returns:
   *     A promise of the response.
   */
  function api(path, options = {}) {
    return fetch(path, { ...options, headers: { ...(options.headers || {}), "X-Post-Key": KEY } });
  }

  /**
   * Makes an element.
   *
   * Args:
   *     tag: Its tag name.
   *     props: Properties to set, like { className, textContent }.
   *     children: Elements or text to put in it.
   *
   * Returns:
   *     The element.
   */
  function el(tag, props = {}, ...children) {
    const element = Object.assign(document.createElement(tag), props);
    for (const child of children) if (child) element.append(child);
    return element;
  }

  /**
   * Makes a button.
   *
   * Args:
   *     label: Its text.
   *     onClick: What it does.
   *     primary: true for the main button.
   *
   * Returns:
   *     The button.
   */
  function button(label, onClick, primary = false) {
    return el("button", { type: "button", textContent: label, className: primary ? "primary" : "", onclick: onClick });
  }

  /**
   * Frees the previous screen's previews.
   */
  function releasePreviews() {
    for (const url of previews) URL.revokeObjectURL(url);
    previews = [];
  }

  /**
   * Replaces the screen's content.
   *
   * Args:
   *     title: The window's title.
   *     nodes: The new content.
   */
  function show(title, ...nodes) {
    releasePreviews();
    document.title = title || "Blog Post";
    screen.onkeydown = null;
    screen.replaceChildren(...nodes.filter(Boolean));
  }

  /**
   * Sends the answer to the current screen.
   *
   * Args:
   *     value: { text }, { button }, { back: true } or { start: true }.
   */
  function answer(value) {
    renderWorking();
    api("/api/answer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ seq, value }) }).catch(() => {});
  }

  /**
   * Makes a preview of a photo or video.
   *
   * Args:
   *     url: Its object URL.
   *     type: Its MIME type.
   *     className: The element's class.
   *
   * Returns:
   *     An img or video element.
   */
  function mediaElement(url, type, className) {
    if (type.startsWith("video/")) return el("video", { src: url, className, controls: className === "preview", muted: true });
    return el("img", { src: url, className, alt: "" });
  }

  /**
   * Fetches a shared file from the server and shows it in a holder.
   *
   * Args:
   *     id: The file's id.
   *     holder: Where to put it.
   */
  async function loadPreview(id, holder) {
    try {
      const response = await api(`/api/files/${encodeURIComponent(id)}`);
      if (!response.ok) return;
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      previews.push(url);
      holder.replaceChildren(mediaElement(url, blob.type, "preview"));
    } catch (error) {
      // A preview is only a help.
    }
  }

  /**
   * Sends one dropped or chosen file to the server.
   *
   * Args:
   *     file: A File.
   *
   * Returns:
   *     A promise of { id, name, size, kind }.
   */
  async function upload(file) {
    const response = await api("/api/files", {
      method: "POST",
      headers: { "X-File-Name": encodeURIComponent(file.name), "Content-Type": file.type || "application/octet-stream" },
      body: file,
    });
    if (!response.ok) throw new Error(await response.text());
    return response.json();
  }

  /**
   * Lists a file on the start screen.
   *
   * Args:
   *     list: The list.
   *     file: The File.
   *     kind: "media" or "text".
   */
  function listFile(list, file, kind) {
    const item = el("li");
    if (kind === "media" && /^(image|video)\//.test(file.type)) {
      const url = URL.createObjectURL(file);
      previews.push(url);
      item.append(mediaElement(url, file.type, ""));
    }
    item.append(kind === "text" ? `${file.name} (its text becomes the post's text)` : file.name);
    list.append(item);
  }

  /**
   * Shows the start screen: drop or choose files, then write.
   */
  function renderStart() {
    const list = el("ul", { className: "files" });
    const status = el("p", { className: "quiet", role: "status" });
    const input = el("input", { type: "file", multiple: true, className: "visually-hidden", accept: "image/*,video/*,.md,.markdown,.txt" });
    const addFiles = async (files) => {
      for (const file of files) {
        try {
          const { kind } = await upload(file);
          listFile(list, file, kind);
          status.textContent = "";
        } catch (error) {
          status.textContent = `${file.name} wasn't added: ${error.message}`;
        }
      }
    };
    input.onchange = () => addFiles([...input.files]);
    const drop = el(
      "div",
      { className: "drop" },
      el("p", { textContent: "Drop photos, GIFs, videos or a text file here." }),
      button("Choose files", () => input.click()),
      input,
    );
    const write = button("Write a post", () => answer({ start: true }), true);
    const clear = button("Clear files", async () => {
      await api("/api/files/clear", { method: "POST" });
      list.replaceChildren();
    });
    show("New post", el("h1", { textContent: "New post" }), drop, list, status, el("div", { className: "buttons" }, clear, write));
    screen.ondragover = (event) => drop.classList.add("over");
    screen.ondragleave = () => drop.classList.remove("over");
    screen.ondrop = (event) => {
      drop.classList.remove("over");
      addFiles([...event.dataTransfer.files]);
    };
    write.focus();
  }

  /**
   * Shows a question with a text box.
   *
   * Args:
   *     view: { question, prefill, media: a file id or "" }.
   */
  function renderPrompt(view) {
    const box = el("textarea", { id: "answer", value: view.prefill, rows: 6 });
    const ok = () => answer({ text: box.value });
    const cancel = () => answer({ back: true });
    const holder = el("div");
    if (view.media) loadPreview(view.media, holder);
    show(
      "Blog Post",
      holder,
      el("label", { className: "question", htmlFor: "answer", textContent: view.question }),
      box,
      el("p", { className: "quiet", textContent: `${isMac ? "Cmd" : "Ctrl"}+Enter: OK. Esc: Cancel.` }),
      el("div", { className: "buttons" }, button("Cancel", cancel), button("OK", ok, true)),
    );
    screen.onkeydown = (event) => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) ok();
      else if (event.key === "Escape") cancel();
    };
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }

  /**
   * Tells whether a message offers to go back. The script's messages say
   * so ("Press Back to ..."), as the phone has a Back button of its own.
   *
   * Args:
   *     view: { message, buttons }.
   *
   * Returns:
   *     true to show a Back button.
   */
  function offersBack(view) {
    return view.buttons.length > 1 && /\bBack\b/.test(view.message);
  }

  /**
   * Shows a message with buttons.
   *
   * Args:
   *     view: { title, message, buttons }.
   */
  function renderDialog(view) {
    const buttons = view.buttons.map((label, index) => button(label, () => answer({ button: index }), index === 0));
    const primary = buttons[0];
    // The main button goes last (rightmost), as in most desktop dialogs.
    // A message that mentions Back gets a Back button (the phone's own).
    const back = offersBack(view) ? button("Back", () => answer({ back: true })) : null;
    if (back) back.classList.add("back");
    const row = el("div", { className: "buttons" }, back, ...[...buttons].reverse());
    show(view.title, el("h1", { textContent: view.title }), el("p", { className: "message", textContent: view.message }), row);
    screen.onkeydown = (event) => {
      if (event.key === "Escape") answer({ back: true });
    };
    primary.focus();
  }

  /**
   * Shows a list to pick from.
   *
   * Args:
   *     view: { title, items }.
   */
  function renderMenu(view) {
    const items = view.items.map((label, index) => button(label, () => answer({ button: index }), false));
    show(
      view.title,
      el("h1", { textContent: view.title }),
      el("div", { className: "menu", role: "group", ariaLabel: view.title }, ...items),
      el("div", { className: "buttons" }, button("Back", () => answer({ back: true }))),
    );
    screen.onkeydown = (event) => {
      const number = Number(event.key);
      if (event.key === "Escape") answer({ back: true });
      else if (number >= 1 && number <= items.length) answer({ button: number - 1 });
    };
    items[0].focus();
  }

  /** Shows that the app is working. */
  function renderWorking() {
    show("Blog Post", el("p", { className: "quiet", textContent: "One moment…", ariaBusy: "true" }));
  }

  /**
   * Shows that the app has stopped.
   *
   * Args:
   *     message: What to say.
   */
  function renderClosed(message) {
    show("Blog Post", el("p", { textContent: message }));
  }

  /**
   * Shows a screen from the server.
   *
   * Args:
   *     view: The screen.
   */
  function render(view) {
    screen.ondragover = null;
    screen.ondragleave = null;
    screen.ondrop = null;
    if (view.kind === "start") renderStart();
    else if (view.kind === "prompt") renderPrompt(view);
    else if (view.kind === "dialog") renderDialog(view);
    else if (view.kind === "menu") renderMenu(view);
    else if (view.kind === "closed") renderClosed("Done. You can close this window.");
    else renderWorking();
  }

  /**
   * Waits a moment.
   *
   * Args:
   *     milliseconds: How long.
   *
   * Returns:
   *     A promise, resolved after that.
   */
  function delay(milliseconds) {
    return new Promise((resolve) => setTimeout(resolve, milliseconds));
  }

  /**
   * Keeps asking the server for the current screen (it answers when
   * there's a new one, or after a while), and shows each new one.
   */
  async function poll() {
    let failures = 0;
    for (;;) {
      try {
        const response = await api(`/api/view?since=${seq}`);
        if (!response.ok) throw new Error(String(response.status));
        const view = await response.json();
        failures = 0;
        if (view.seq !== seq) {
          seq = view.seq;
          render(view);
        }
        if (view.kind === "closed") return;
      } catch (error) {
        failures += 1;
        if (failures >= 3) {
          renderClosed("The app has stopped. You can close this window.");
          return;
        }
        await delay(1000);
      }
    }
  }

  // Dropping a file outside the drop area would open it in the window.
  window.addEventListener("dragover", (event) => event.preventDefault());
  window.addEventListener("drop", (event) => event.preventDefault());
  if (!KEY) renderClosed("Open this window from the Blog Post app.");
  else poll();
})();
