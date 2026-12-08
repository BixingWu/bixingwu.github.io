/* Live preview for "reading.py watch". The preview server adds this script to the page it serves.
   A built report.html never contains it. */
(() => {
  const remember = {
    get(key) { try { return sessionStorage.getItem("reading-watch:" + key); } catch { return null; } },
    set(key, value) { try { sessionStorage.setItem("reading-watch:" + key, value); } catch { /* optional */ } }
  };
  const deckReady = typeof displaySlide === "function" && typeof slides !== "undefined" && slides.length > 0;
  const stage = document.getElementById("slides");
  const token = window.readingWatch?.token || "";
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  let state = null;
  let version = null;
  let picked = null;
  let draft = null;
  let skipClick = false;

  const style = document.createElement("style");
  style.textContent = `
    #rw-chip, #rw-error, #rw-notes { font: 12px/1.45 ui-monospace, "SF Mono", Menlo, Consolas, monospace; color-scheme: light; }
    #rw-chip { position: fixed; z-index: 50; top: 0; left: 50%; transform: translateX(-50%); display: flex; gap: .9em;
      max-width: 92vw; padding: 2px 10px 3px; border-radius: 0 0 6px 6px; background: rgb(30 34 40 / 82%); color: #e9edf2;
      white-space: nowrap; cursor: default; user-select: none; }
    #rw-chip a, #rw-chip button { all: unset; cursor: pointer; color: #9cc3ff; }
    #rw-chip button:hover, #rw-chip a:hover { text-decoration: underline; }
    #rw-chip .warn { color: #ffb4a8; }
    #rw-error { position: fixed; z-index: 60; inset: 0 0 auto 0; padding: 14px 18px; background: #7a1010; color: #fff;
      font-size: 14px; white-space: pre-wrap; box-shadow: 0 2px 12px rgb(0 0 0 / 30%); }
    #rw-error b { color: #ffd6cf; font-weight: 600; }
    #rw-notes { position: fixed; z-index: 40; left: 0; right: 0; bottom: 3.1rem; max-height: 34vh; overflow: auto; padding: 12px 18px;
      border-top: 1px solid #c9ced6; background: rgb(250 251 252 / 97%); color: #1c1f23;
      font: 16px/1.6 -apple-system, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif; white-space: pre-wrap; }
    #rw-notes:empty::before { content: "这一页还没有讲稿。在 slides.md 这一页末尾写 Note: 再写讲稿。"; color: #7b838d; }
    [data-l].rw-picked { outline: 2px solid #3c78d8; outline-offset: 2px; }
    #rw-toast { position: fixed; z-index: 70; left: 50%; bottom: 4.2rem; transform: translateX(-50%); max-width: 80vw; padding: 8px 14px;
      border-radius: 6px; background: rgb(30 34 40 / 92%); color: #f1f4f8; font: 13px/1.45 ui-monospace, "SF Mono", Menlo, Consolas, monospace;
      box-shadow: 0 4px 18px rgb(0 0 0 / 25%); }
    #rw-toast.bad { background: #7a1010; }
    .rd-box.rw-draft { border-style: dashed; }
    body.rw-drop::after { content: "Drop the picture to add it to this slide"; position: fixed; z-index: 65; inset: 12px; display: grid;
      place-items: center; border: 3px dashed #3c78d8; border-radius: 10px; background: rgb(255 255 255 / 80%); color: #1c4587;
      font: 600 22px/1.3 system-ui, sans-serif; pointer-events: none; }
    body.rd-stage #rw-chip, body.rd-stage #rw-notes { display: none; }
    @media print { #rw-chip, #rw-error, #rw-notes, #rw-toast { display: none !important; } }
  `;
  document.head.append(style);
  const chip = document.createElement("div");
  chip.id = "rw-chip";
  const errorBox = document.createElement("div");
  errorBox.id = "rw-error";
  errorBox.hidden = true;
  const notes = document.createElement("div");
  notes.id = "rw-notes";
  notes.hidden = remember.get("notes") !== "on";
  const toastBox = document.createElement("div");
  toastBox.id = "rw-toast";
  toastBox.hidden = true;
  document.body.append(chip, errorBox, notes, toastBox);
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

  async function addPicture(file) {
    if (!deckReady || !file) return;
    toast("Saving the picture…");
    const result = await send("/__paste", file, { "X-Slide": String(current), "Content-Type": "application/octet-stream" });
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
    if (line) {
      const where = document.createElement("button");
      where.type = "button";
      where.textContent = state.source + ":" + line;
      where.title = state.editor ? "Open this line in the editor" : "Copy this location";
      where.addEventListener("click", () => open(line));
      chip.append(where);
    }
    if (deckReady && stage) {
      const tall = Math.round(stage.scrollHeight - stage.clientHeight);
      const wide = Math.round(stage.scrollWidth - stage.clientWidth);
      if (tall > 2 || wide > 2) {
        const warn = document.createElement("span");
        warn.className = "warn";
        warn.textContent = "too much for this slide: " + (tall > 2 ? "+" + tall + "px tall" : "+" + wide + "px wide");
        chip.append(warn);
      }
    }
    const warnings = slide?.warnings || [];
    if (warnings.length) {
      const warn = document.createElement("button");
      warn.type = "button";
      warn.className = "warn";
      const first = warnings[0].message;
      warn.textContent = (first.length > 64 ? first.slice(0, 62) + "…" : first) + (warnings.length > 1 ? "  +" + (warnings.length - 1) : "");
      warn.title = warnings.map(item => state.source + ":" + item.line + "  " + item.message).join("\n");
      warn.addEventListener("click", () => open(warnings[0].line));
      chip.append(warn);
    }
    const hint = document.createElement("span");
    const alt = mac ? "⌥" : "Alt";
    hint.textContent = "N notes · " + alt + "-click line · " + alt + "-drag outline · " + (mac ? "⌘V" : "Ctrl+V") + " figure";
    hint.style.opacity = ".6";
    chip.append(hint);
    notes.textContent = slide?.notes || "";
    errorBox.hidden = !state.error;
    if (state.error) {
      errorBox.textContent = "";
      const head = document.createElement("b");
      head.textContent = (state.error.line ? state.source + ":" + state.error.line : "Build") + "  ";
      errorBox.append(head, state.error.message + "\n\nThe page shows the last version that built. Fix the line and save.");
    }
  }

  async function poll() {
    try {
      const response = await fetch("/__state", { cache: "no-store" });
      const next = await response.json();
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
    const saved = Number(remember.get("slide"));
    if (saved > 1) displaySlide(Math.min(saved, slides.length));
    document.addEventListener("bixing-notes:page", event => {
      remember.set("slide", String(event.detail.slide));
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
      const result = await send("/__outline", JSON.stringify({ line, remove: hit }), { "Content-Type": "application/json" });
      toast(result.error || "Outline removed · " + state.source + ":" + line, Boolean(result.error), !result.error);
      return;
    }
    skipClick = true;
    box.classList.remove("rw-draft");
    const outline = [Math.min(from[0], to[0]), Math.min(from[1], to[1]), width, height].map(value => Math.round(value * 10) / 10);
    const result = await send("/__outline", JSON.stringify({ line, box: outline }), { "Content-Type": "application/json" });
    if (result.error) box.remove();
    toast(result.error || 'Outline saved · box="' + outline.join(" ") + '" · ' + state.source + ":" + line, Boolean(result.error), !result.error);
  }, true);

  // A screenshot pasted on the page, or a picture dropped on it, goes into figs/ and onto this slide.
  document.addEventListener("paste", event => {
    const file = Array.from(event.clipboardData?.files || []).find(item => item.type.startsWith("image/"));
    if (!file) return;
    event.preventDefault();
    addPicture(file);
  });
  const carriesFiles = event => Array.from(event.dataTransfer?.types || []).includes("Files");
  document.addEventListener("dragover", event => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    document.body.classList.add("rw-drop");
  });
  document.addEventListener("dragleave", event => { if (!event.relatedTarget) document.body.classList.remove("rw-drop"); });
  document.addEventListener("drop", event => {
    document.body.classList.remove("rw-drop");
    if (!carriesFiles(event)) return;
    event.preventDefault();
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
    if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest?.("input, textarea, select")) return;
    if (event.key !== "n" && event.key !== "N") return;
    notes.hidden = !notes.hidden;
    remember.set("notes", notes.hidden ? "off" : "on");
  });
  const waiting = remember.get("toast");
  if (waiting) {
    remember.set("toast", "");
    toast(waiting);
  }
  poll();
  setInterval(poll, 500);
})();
