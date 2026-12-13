/* Live preview for "reading.py watch". The preview server adds this script to the page it serves.
   A built report.html never contains it. */
(() => {
  const scope = "reading-watch:" + location.pathname;
  const remember = {
    get(key) { try { return sessionStorage.getItem(scope + key); } catch { return null; } },
    set(key, value) { try { sessionStorage.setItem(scope + key, value); } catch { /* optional */ } }
  };
  const deckReady = typeof displaySlide === "function" && typeof slides !== "undefined" && slides.length > 0;
  const stage = document.getElementById("slides");
  const token = window.readingWatch?.token || "";
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  let state = null;
  let version = window.readingWatch?.version ?? null;
  let picked = null;
  let draft = null;
  let skipClick = false;

  const style = document.createElement("style");
  style.textContent = `
    #rw-chip, #rw-error { font: 12px/1.45 ui-monospace, "SF Mono", Menlo, Consolas, monospace; color-scheme: light; }
    #deck-footer:has(#rw-chip) { grid-template-columns: auto minmax(0,1fr) auto auto; }
    #rw-chip { grid-column: 4; grid-row: 1; display: flex; align-items: center; white-space: nowrap;
      gap: .3rem; font: 500 14px/1.5 system-ui, sans-serif; }
    #rw-chip button { all: unset; cursor: pointer; color: #224c7e; padding: .5rem .55rem; border-radius: 4px; }
    #rw-chip #rw-edit { display: grid; place-items: center; width: 44px; height: 44px; padding: 0; }
    #rw-chip button:hover { background: #eef3f8; }
    #rw-chip .warn { color: #a03828; }
    #rw-chip button:focus-visible { outline: 2px solid currentColor; }
    @media (max-width: 49rem) {
      #deck-footer:has(#rw-chip) { grid-template-columns: auto minmax(0,1fr) auto; column-gap: .2rem; }
      #deck-footer:has(#rw-chip) .deck-pages { grid-column: 2; }
      #deck-footer:has(#rw-chip) #meeting-notes { grid-column: 1/-1; grid-row: 2; }
      #rw-chip { grid-column: 3; gap: 0; justify-self: end; font-size: 13px; }
      #rw-chip .line { display: none; }
      #rw-chip button { padding: .6rem .3rem; }
    }
    @media (max-width: 29rem) {
      #rw-chip:has(.warn) { grid-column: 1/-1; grid-row: 2; gap: .8rem; }
      #deck-footer:has(#rw-chip .warn) #meeting-notes { grid-row: 3; }
    }
    #rw-editor { width: min(52rem, 94vw); padding: 1.1rem; border: 0; border-radius: 8px; color: #222;
      background: white; font: 15px/1.4 system-ui, sans-serif; }
    #rw-editor::backdrop { background: rgb(20 26 35 / 45%); }
    #rw-editor textarea { display: block; width: 100%; height: 58vh; margin: .8rem 0; padding: .7rem;
      font: 15px/1.55 ui-monospace, "SF Mono", Menlo, monospace; color: inherit; border: 1px solid #abb4c0; }
    #rw-editor div { display: flex; gap: .7rem; align-items: center; }
    #rw-editor span { flex: 1; font-size: 13px; color: #9a1c10; overflow-wrap: anywhere; }
    #rw-help { margin: .55rem 0; color: #555; font-size: 14px; }
    #rw-editor.idea { width: min(34rem, 94vw); }
    #rw-editor.idea textarea { height: min(12rem, 38dvh); font: 16px/1.6 system-ui, sans-serif; }
    #rw-editor button { padding: .45rem .8rem; border: 0; border-radius: 4px; cursor: pointer; font: inherit; }
    #rw-editor button:last-child { background: #1c4587; color: white; }
    #rw-editor button:disabled { opacity: .5; cursor: default; }
    #rw-error { position: fixed; z-index: 60; inset: 0 0 auto 0; padding: 14px 18px; background: #7a1010; color: #fff;
      font-size: 14px; white-space: pre-wrap; box-shadow: 0 2px 12px rgb(0 0 0 / 30%); }
    #rw-error b { color: #ffd6cf; font-weight: 600; }
    [data-l].rw-picked { outline: 2px solid #3c78d8; outline-offset: 2px; }
    #rw-toast { position: fixed; z-index: 70; left: 50%; bottom: 4.2rem; transform: translateX(-50%); max-width: 80vw; padding: 8px 14px;
      border-radius: 6px; background: rgb(30 34 40 / 92%); color: #f1f4f8; font: 13px/1.45 ui-monospace, "SF Mono", Menlo, Consolas, monospace;
      box-shadow: 0 4px 18px rgb(0 0 0 / 25%); }
    #rw-toast.bad { background: #7a1010; }
    .rd-box.rw-draft { border-style: dashed; }
    body.rw-drop::after { content: "Drop the picture to add it to this slide"; position: fixed; z-index: 65; inset: 12px; display: grid;
      place-items: center; border: 3px dashed #3c78d8; border-radius: 10px; background: rgb(255 255 255 / 80%); color: #1c4587;
      font: 600 22px/1.3 system-ui, sans-serif; pointer-events: none; }
    body.rd-stage #rw-chip { display: none; }
    @media print { #rw-chip, #rw-error, #rw-toast, #rw-editor { display: none !important; } }
  `;
  document.head.append(style);
  const chip = document.createElement("div");
  chip.id = "rw-chip";
  const errorBox = document.createElement("div");
  errorBox.id = "rw-error";
  errorBox.hidden = true;
  const toastBox = document.createElement("div");
  toastBox.id = "rw-toast";
  toastBox.hidden = true;
  (document.getElementById("deck-footer") || document.body).append(chip);
  document.body.append(errorBox, toastBox);
  chip.title = "Hold " + (mac ? "Option" : "Alt") + " and drag to outline a figure or click to locate its source. Paste an image to add it.";
  let toastTimer = 0;

  function toast(message, bad = false, keep = false) {
    toastBox.textContent = message;
    toastBox.classList.toggle("bad", bad);
    toastBox.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastBox.hidden = true; }, bad ? 9000 : 4500);
    // The page reloads when the file changes. Show the message again after that.
    if (keep) remember.set("toast", message);
  }

  async function send(path, body, headers = {}) {
    try {
      const response = await fetch(path, { method: "POST", headers: { "X-Reading-Token": token, ...headers }, body });
      if (!response.ok) return { error: "The preview server refused this (" + response.status + "). Restart reading.py watch." };
      return await response.json();
    } catch {
      return { error: "The preview server is not running." };
    }
  }

  const editor = document.createElement("dialog");
  editor.id = "rw-editor";
  editor.setAttribute("aria-labelledby", "rw-title");
  editor.innerHTML = `<strong id="rw-title"></strong>
    <p id="rw-help" hidden>Describe what you want to change on this slide. Save your ideas, then ask the assistant to apply them from Thoughts.md.</p>
    <textarea spellcheck="false" autofocus></textarea>
    <div><span role="alert"></span><button>Cancel</button><button>Save slide</button></div>`;
  document.body.append(editor);
  const field = editor.querySelector("textarea");
  const feedback = editor.querySelector("span");
  const [cancel, save] = editor.querySelectorAll("button");
  const editButton = document.createElement("button");
  editButton.id = "rw-edit";
  editButton.type = "button";
  editButton.title = "Edit";
  editButton.setAttribute("aria-label", "Edit");
  editButton.setAttribute("aria-haspopup", "dialog");
  editButton.innerHTML = '<svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5.5 18.5 9M4 20l4.5-1 11-11a2.47 2.47 0 0 0-3.5-3.5l-11 11z"/></svg>';
  editButton.setAttribute("aria-keyshortcuts", "E");
  editButton.addEventListener("click", () => openEditor());
  const canWriteIdea = slide => state?.ideas === true && Boolean(slide?.slot);
  cancel.onclick = () => editor.close();
  editor.addEventListener("cancel", event => { if (cancel.disabled) event.preventDefault(); });
  editor.addEventListener("keydown", event => {
    event.stopPropagation();
    if (event.isComposing || event.keyCode === 229) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      save.click();
    }
  });

  async function openEditor(idea = false) {
    if (!deckReady || editor.open || draft || state?.error) return;
    if (idea && !canWriteIdea(state?.slides[current - 1])) return;
    const page = { slide: current, version };
    const request = data => send(idea ? "__idea" : "__edit", JSON.stringify(data), { "Content-Type": "application/json" });
    editor.classList.toggle("idea", idea);
    editor.querySelector("strong").textContent = idea ? "Slide " + current + " · Thoughts.md" : "Edit · Slide " + current;
    editor.querySelector("#rw-help").hidden = !idea;
    field.setAttribute("aria-label", idea ? "Ideas for this slide" : "Slide Markdown");
    if (idea) field.setAttribute("aria-describedby", "rw-help");
    else field.removeAttribute("aria-describedby");
    field.placeholder = idea ? "Keep the figure and lead with the finding on the right." : "";
    save.textContent = idea ? "Save ideas" : "Save slide";
    feedback.textContent = field.value = "";
    field.readOnly = save.disabled = cancel.disabled = true;
    editor.showModal();
    const result = await request(page);
    cancel.disabled = false;
    if (result.error) { feedback.textContent = result.error; return; }
    if (idea) page.revision = result.revision;
    field.value = result.text;
    field.readOnly = save.disabled = false;
    field.setSelectionRange(0, 0);
    field.focus();
    save.onclick = async () => {
      field.readOnly = save.disabled = cancel.disabled = true;
      const saved = await request({ ...page, text: field.value });
      field.readOnly = save.disabled = cancel.disabled = false;
      if (saved.error) {
        feedback.textContent = saved.error;
        field.focus();
        return;
      }
      editor.close();
      toast(idea ? "Ideas saved to Thoughts.md." :
        "Slide " + page.slide + " saved to slides.md");
    };
  }

  async function addPicture(file) {
    if (!deckReady || !file) return;
    toast("Saving the picture…");
    const result = await send("__paste", file, { "X-Slide": String(current), "Content-Type": "application/octet-stream" });
    if (result.error) toast(result.error, true);
    else toast((result.filled ? "Filled " + result.file : "Added " + result.file + " to this slide") + " · " + state.source + ":" + result.line, false, true);
  }

  function open(line) {
    const place = state.source + ":" + line;
    if (state.editor) {
      location.href = state.editor.replace("{path}", encodeURI(state.path)).replace("{line}", String(line));
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(place).catch(() => {});
    }
  }

  function render() {
    if (!state) return;
    chip.textContent = "";
    const number = deckReady ? current : 0;
    const slide = state.slides[number - 1];
    const line = picked ?? slide?.line;
    if (slide && !state.error) chip.append(editButton);
    if (line && (picked || state.editor)) {
      const where = document.createElement("button");
      where.type = "button";
      where.className = "line";
      where.textContent = state.source + ":" + line;
      where.title = state.editor ? "Open this line in the editor" : "Copy this location";
      where.addEventListener("click", () => open(line));
      chip.append(where);
    }
    const warnings = [...(slide?.warnings || [])];
    if (deckReady && stage && stage.clientWidth > 688 &&
        (stage.scrollHeight > stage.clientHeight + 2 || stage.scrollWidth > stage.clientWidth + 2)) {
      warnings.push({ line, message: "This slide exceeds the window. Check the layout before exporting." });
    }
    if (warnings.length) {
      const warn = document.createElement("button");
      warn.type = "button";
      warn.className = "warn";
      warn.textContent = warnings.length === 1 ? "1 issue" : warnings.length + " issues";
      warn.title = warnings.map(item => state.source + ":" + item.line + "  " + item.message).join("\n");
      warn.addEventListener("click", () => toast(warn.title, true));
      chip.append(warn);
    }
    errorBox.hidden = !state.error;
    if (state.error) {
      errorBox.textContent = "";
      const head = document.createElement("b");
      head.textContent = (state.error.line ? state.source + ":" + state.error.line : "Build") + "  ";
      errorBox.append(head, state.error.message + "\n\nThe page shows the last version that built. Fix the line and save.");
    }
  }

  async function poll() {
    if (editor.open) return;
    try {
      const response = await fetch("__state", { cache: "no-store" });
      const next = await response.json();
      if (editor.open || (state && version === next.version)) return;
      const changed = version !== null && next.version !== version;
      version = next.version;
      state = next;
      if (changed && !next.error) {
        location.reload();
        return;
      }
      render();
    } catch { /* The server stopped. Keep the page as it is. */ }
  }

  if (deckReady) {
    // A slide's notes stay with its slot when pages move or split.
    const slot = remember.get("slot");
    const saved = slides.findIndex(slide => slide.dataset.notePage === slot) + 1 || Number(remember.get("slide"));
    if (saved > 1) displaySlide(Math.min(saved, slides.length));
    function rememberSlide() {
      remember.set("slide", String(current));
      remember.set("slot", slides[current - 1]?.dataset.notePage || "");
    }
    rememberSlide();
    document.addEventListener("bixing-notes:page", () => {
      rememberSlide();
      picked = null;
      document.querySelectorAll(".rw-picked").forEach(element => element.classList.remove("rw-picked"));
      render();
    });
  }
  window.addEventListener("resize", render);
  document.fonts?.ready.then(render);
  // Alt-drag on a figure draws an outline and writes it into that figure's line in slides.md.
  // Alt-click on the edge of an outline removes it.
  function place(event, frame) {
    const clamp = value => Math.min(100, Math.max(0, value));
    return [clamp((event.clientX - frame.left) / frame.width * 100), clamp((event.clientY - frame.top) / frame.height * 100)];
  }
  document.addEventListener("pointerdown", event => {
    if (!event.altKey || event.button !== 0 || !state) return;
    const shot = event.target.closest?.(".rd-shot");
    const figure = shot?.closest("figure[data-l]");
    if (!figure) return;
    event.preventDefault();
    event.stopPropagation();
    const frame = shot.getBoundingClientRect();
    const box = document.createElement("i");
    box.className = "rd-box rw-draft";
    box.hidden = true;
    shot.append(box);
    draft = { shot, figure, frame, box, from: place(event, frame), to: null };
  }, true);
  document.addEventListener("pointermove", event => {
    if (!draft) return;
    event.preventDefault();
    draft.to = place(event, draft.frame);
    const [x0, y0] = draft.from, [x1, y1] = draft.to;
    Object.assign(draft.box.style, { left: Math.min(x0, x1) + "%", top: Math.min(y0, y1) + "%",
      width: Math.abs(x1 - x0) + "%", height: Math.abs(y1 - y0) + "%" });
    draft.box.hidden = false;
  }, true);
  document.addEventListener("pointerup", async event => {
    if (!draft) return;
    const { figure, box, from, to, frame, shot } = draft;
    draft = null;
    event.stopPropagation();
    const line = Number(figure.dataset.l);
    const width = to ? Math.abs(to[0] - from[0]) : 0, height = to ? Math.abs(to[1] - from[1]) : 0;
    if (width < 1.2 || height < 1.2) {
      box.remove();
      // A plain Alt-click. On the edge of an existing outline it removes that outline.
      const outlines = Array.from(shot.querySelectorAll(".rd-box"));
      const hit = outlines.findIndex(item => {
        const edge = item.getBoundingClientRect();
        const inside = (grow) => event.clientX >= edge.left - grow && event.clientX <= edge.right + grow
          && event.clientY >= edge.top - grow && event.clientY <= edge.bottom + grow;
        return inside(5) && !(event.clientX > edge.left + 7 && event.clientX < edge.right - 7
          && event.clientY > edge.top + 7 && event.clientY < edge.bottom - 7);
      });
      if (hit < 0) return;
      skipClick = true;
      const result = await send("__outline", JSON.stringify({ line, remove: hit }), { "Content-Type": "application/json" });
      toast(result.error || "Outline removed · " + state.source + ":" + line, Boolean(result.error), !result.error);
      return;
    }
    skipClick = true;
    box.classList.remove("rw-draft");
    const outline = [Math.min(from[0], to[0]), Math.min(from[1], to[1]), width, height].map(value => Math.round(value * 10) / 10);
    const result = await send("__outline", JSON.stringify({ line, box: outline }), { "Content-Type": "application/json" });
    if (result.error) box.remove();
    toast(result.error || 'Outline saved · box="' + outline.join(" ") + '" · ' + state.source + ":" + line, Boolean(result.error), !result.error);
  }, true);

  // A screenshot pasted on the page, or a picture dropped on it, goes into figs/ and onto this slide.
  document.addEventListener("paste", event => {
    if (editor.open || event.target.closest?.("input, textarea, [contenteditable]")) return;
    const file = Array.from(event.clipboardData?.files || []).find(item => item.type.startsWith("image/"));
    if (!file) return;
    event.preventDefault();
    addPicture(file);
  });
  const carriesFiles = event => Array.from(event.dataTransfer?.types || []).includes("Files");
  document.addEventListener("dragover", event => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    if (editor.open) return;
    document.body.classList.add("rw-drop");
  });
  document.addEventListener("dragleave", event => { if (!event.relatedTarget) document.body.classList.remove("rw-drop"); });
  document.addEventListener("drop", event => {
    document.body.classList.remove("rw-drop");
    if (!carriesFiles(event)) return;
    event.preventDefault();
    if (editor.open) return;
    addPicture(Array.from(event.dataTransfer.files).find(item => item.type.startsWith("image/")));
  });

  document.addEventListener("click", event => {
    if (skipClick) {
      skipClick = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!event.altKey || !state) return;
    const element = event.target.closest?.("[data-l]");
    if (!element) return;
    event.preventDefault();
    document.querySelectorAll(".rw-picked").forEach(other => other.classList.remove("rw-picked"));
    element.classList.add("rw-picked");
    picked = Number(element.dataset.l);
    render();
    open(picked);
  }, true);
  document.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.altKey || event.ctrlKey || event.metaKey ||
        event.target.isContentEditable || event.target.closest?.("input, textarea, select") || document.querySelector("dialog[open]")) return;
    if (event.key === "e" || event.key === "E") { event.preventDefault(); openEditor(); return; }
    if (event.key === "i" || event.key === "I") {
      if (deckReady && canWriteIdea(state?.slides[current - 1])) { event.preventDefault(); openEditor(true); }
      return;
    }
  });
  const waiting = remember.get("toast");
  if (waiting) {
    remember.set("toast", "");
    toast(waiting);
  }
  poll();
  setInterval(poll, 500);
})();
