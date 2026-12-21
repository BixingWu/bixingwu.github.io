// A reading file contains settings and private notes as well as projected text. Only map
// simple, one-line fields. Leave the original separators, notes and formatting in place.
function readingFields(text, pages) {
  const parts = text.split(/(\r\n?|\n)/);
  const sections = [];
  let current = null;
  let header = true;
  let notes = false;
  let comment = 0;
  let settings = parts[0].trim() === "---";
  for (let i = 0; i < parts.length; i += 2) {
    const line = parts[i].trim();
    if (settings) {
      if (i && line === "---") settings = false;
      continue;
    }
    // Like parse_slide(), skip whole comment blocks, including private evidence
    // references. Keep the original lines in parts so edits preserve every byte.
    if (comment && line === "---") throw new Error("Unclosed comment in slides.md at line " + comment + ".");
    if (line === "---") {
      current = null;
      header = true;
      notes = false;
      continue;
    }
    if (notes) continue;
    if (comment || line.startsWith("<!--")) {
      comment = line.includes("-->") ? 0 : comment || i / 2 + 1;
      header = false;
      continue;
    }
    if (!line) {
      if (current) header = false;
      continue;
    }
    if (/^notes?:$/i.test(line)) { notes = true; continue; }
    if (!current) {
      current = { items: [], links: [], images: 0 };
      sections.push(current);
    }
    const setting = header && line.match(/^([a-z][a-z-]*)\s*:(?:\s+(.*))?$/);
    if (setting) {
      if (setting[1] === "slot") {
        if (current.slot || !/^0*[1-9]\d*$/.test(setting[2])) throw new Error("Check the slot at line " + (i / 2 + 1) + ".");
        current.slot = setting[2].replace(/^0+/, "");
      }
      if (setting[1] === "source") current.links = Array.from(line.matchAll(/\]\(([^)]+)\)/g), m => m[1]);
      if (setting[1] !== "kicker" || !setting[2]) continue;
    } else header = false;
    if (line === "+++" || line === "===") continue;
    if (line.startsWith("![")) { ++current.images; continue; }
    const prefix = line.match(/^(?:kicker\s*:|#{1,2})\s+/)?.[0] || "";
    const value = line.slice(prefix.length);
    current.items.push({ index: i, value, offset: parts[i].indexOf(line) + prefix.length,
      kind: prefix ? prefix.replace(/\s/g, "") : "text" });
  }
  if (settings) throw new Error("Close the settings in slides.md with a line containing ---.");
  if (comment) throw new Error("Unclosed comment in slides.md at line " + comment + ".");
  const slots = new Map(sections.map(section => [section.slot, section]));
  const mismatch = reason => new Error(reason + " Choose the matching slides.md or use the local preview.");
  if (sections.length !== pages.length) {
    const count = n => n + (n === 1 ? " slide" : " slides");
    throw mismatch("This file has " + count(sections.length) + ". The presentation has " + count(pages.length) + ".");
  }
  if (slots.size !== sections.length || slots.has(undefined)) throw mismatch("Each slide needs a unique slot.");
  const rows = pages.map((page, index) => {
    const section = slots.get(page.slot);
    const where = "Slide " + (index + 1) + " (slot " + page.slot + ") ";
    if (!section) throw mismatch(where + "is missing.");
    if (section.images !== page.images) throw mismatch(where + "has a different figure count.");
    if (JSON.stringify(section.links) !== JSON.stringify(page.links)) throw mismatch(where + "has different sources.");
    if (section.items.length !== page.items.length || section.items.some((item, i) => item.kind !== page.items[i].kind)) {
      throw mismatch(where + "has a different text layout.");
    }
    return section.items;
  });
  return { parts, rows };
}

// The paired editor supports one style per phrase. Only plain text and these
// three marks cross the frame boundary, never HTML from a local file.
const readingMark = /\*\*([^\s*](?:[^*]*?[^\s*])?)\*\*|\[([^\[\]*]+)\]\{\.(blue|red)\}/g;

function markReading(text, style) {
  if (style === "bold") return "**" + text + "**";
  if (style === "blue" || style === "red") return "[" + text + "]{." + style + "}";
  return text;
}

function readingRuns(value) {
  const runs = [];
  let start = 0;
  for (const match of value.matchAll(readingMark)) {
    if (match.index > start) runs.push(value.slice(start, match.index));
    runs.push({ text: match[1] ?? match[2], style: match[3] || "bold" });
    start = match.index + match[0].length;
  }
  if (start < value.length) runs.push(value.slice(start));
  return runs;
}

function formatReadingSelection(field, style) {
  const { value, selectionStart, selectionEnd } = field;
  const raw = value.slice(selectionStart, selectionEnd);
  let text = raw.trim();
  if (raw && !text) return false;
  let start = selectionStart + raw.indexOf(text);
  let end = start + text.length;
  // A caret within an existing phrase can switch or clear its emphasis.
  for (const match of value.matchAll(readingMark)) {
    const after = match.index + match[0].length;
    if (start >= after || end <= match.index) continue;
    if (start < match.index || end > after) return false;
    start = match.index;
    end = after;
    text = match[1] ?? match[2];
    break;
  }
  if (!text || /[\[\]*]/.test(text)) return false;
  field.setRangeText(markReading(text, style), start, end, "select");
  field.focus();
  return true;
}

function reviseReading(text, pages, index, values) {
  const { parts, rows } = readingFields(text, pages);
  const row = rows[index];
  if (row.length !== values.length) throw new Error("Reopen the slide to reload the file.");
  row.forEach(({ index, value, offset }, i) => {
    const next = values[i].trim();
    if (next === value) return;
    if (!next || /[\r\n]|^(?:---$|\+\+\+$|===$|notes?:|!\[|#|[|<>{]|=>|⇒|[-*^]\s|\d+[.)]\s)/i.test(next) ||
        /\]\s*[({]|<br\s*\/?>/i.test(next.replace(readingMark, "$1$2"))) {
      throw new Error("Use one line per field. For layout or Markdown changes, open the local preview.");
    }
    parts[index] = parts[index].slice(0, offset) + next + parts[index].slice(offset + value.length);
  });
  const result = parts.join("");
  readingFields(result, pages);
  return result;
}

async function saveReadingFile(handle, snapshot, updated) {
  const conflict = "The file changed elsewhere. Copy your edits, then cancel and reopen this slide.";
  if (await handle.requestPermission({ mode: "readwrite" }) !== "granted") throw new Error("Allow writing to save to this file.");
  if (await (await handle.getFile()).text() !== snapshot) throw new Error(conflict);
  const stream = await handle.createWritable({ mode: "exclusive" });
  try {
    await stream.write(updated);
    if (await (await handle.getFile()).text() !== snapshot) throw new Error(conflict);
    await stream.close();
  } catch (err) {
    await stream.abort().catch(() => {});
    throw err;
  }
  if (await (await handle.getFile()).text() !== updated) throw new Error("Could not verify the save. Check the file before continuing.");
}

// Remember only the browser's handle, never a path, a copy of the source or credentials.
function readingHandle(id, value) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("reading-files", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("files");
    request.onerror = request.onblocked = () => reject(new Error("Browser storage unavailable."));
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("files", value === undefined ? "readonly" : "readwrite");
      const store = tx.objectStore("files");
      tx.onabort = () => reject(tx.error);
      try {
        const result = value === undefined ? store.get(id) : value ? store.put(value, id) : store.delete(id);
        tx.oncomplete = () => resolve(result.result);
      } catch (err) { reject(err); }
      db.close();
    };
  });
}

function createSlideEditor({ slides, viewer, lockButton, slideNumber, id }) {
  const edit = document.getElementById("edit-slide");
  const dialog = document.getElementById("slide-editor");
  const form = document.getElementById("edit-form");
  const fields = document.getElementById("edit-fields");
  const formats = document.getElementById("edit-formats");
  const help = document.getElementById("edit-help");
  const error = document.getElementById("edit-error");
  const status = document.getElementById("edit-status");
  const unlink = document.getElementById("edit-disconnect");
  const connect = document.getElementById("edit-connect");
  const cancel = document.getElementById("edit-cancel");
  const save = document.getElementById("edit-save");
  const selector = ".report-kind, .rd-kicker, h1, h2, .byline > span, .rd-sec > p";
  const pages = slides.map(slide => {
    let paragraph = 0;
    const items = Array.from(slide.querySelectorAll(selector), node => {
      if (Array.from(node.children).some(part => part.childElementCount ||
          !part.matches("strong, span.em-red, span.em-blue"))) return null;
      const body = node.matches(".rd-sec > p");
      const label = body ? "Text " + ++paragraph : node.matches("h1, h2") ? "Title" :
        node.matches(".byline > span") ? (node.matches(":first-child") ? "Presenter" : "Date") : "Heading";
      const kind = node.matches("h1") ? "#" : node.matches("h2") ? "##" : node.matches(".rd-kicker") ? "kicker:" : "text";
      const value = Array.from(node.childNodes, part => markReading(part.textContent,
        part.nodeName === "STRONG" ? "bold" : part.className?.replace(/^em-/, ""))).join("");
      return { label, body, kind, value };
    });
    return { slot: slide.dataset.notePage, items, images: slide.querySelectorAll(".rd-fig").length,
      links: Array.from(slide.querySelectorAll(".rd-src a"), a => a.getAttribute("href")) };
  });
  if (!edit || !dialog || pages.some(page => !page.items.length || page.items.includes(null))) return;
  lockButton.classList.remove("footer-tool");
  lockButton.textContent = "Lock on this device";
  form.querySelector(".edit-actions").prepend(lockButton);

  const supported = typeof window.showOpenFilePicker === "function";
  const published = pages.map(page => page.items);
  let displayed = published;
  let handle, index, focusIndex, snapshot, timer;
  let chooseAnother = false;
  let revision = 0;
  function notify(message) {
    clearTimeout(timer);
    status.textContent = message;
    timer = setTimeout(() => { status.textContent = ""; }, 3600);
  }
  function display(rows) {
    let changed = false;
    let drafts = 0;
    rows.forEach((row, i) => {
      const values = row.map(item => item.value);
      if (values.some((value, j) => value !== published[i][j].value)) drafts++;
      if (values.some((value, j) => value !== displayed[i][j].value)) {
        changed = true;
        viewer.contentWindow.postMessage({ type: "bixing-slide:edit", number: i + 1, selector,
          values: values.map(readingRuns) }, "*");
      }
    });
    edit.toggleAttribute("data-draft", drafts > 0);
    edit.title = "Edit slide (E) or double-click text" +
      (drafts ? " · Local text differs on " + drafts + (drafts === 1 ? " slide" : " slides") : "");
    edit.setAttribute("aria-label", edit.title);
    displayed = rows;
    return changed;
  }
  async function read(file) {
    if (file.name !== "slides.md") throw new Error("Choose the slides.md for this presentation.");
    const blob = await file.getFile();
    if (blob.size > 2 * 1024 * 1024) throw new Error("Choose the Markdown source for this reading.");
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await blob.arrayBuffer());
    if (new TextEncoder().encode(text).length !== blob.size) throw new Error("Use the local preview for this file encoding.");
    return { text, rows: readingFields(text, pages).rows };
  }
  // On return from an external editor, refresh text without prompting for
  // access. A dialog or a disconnect always takes precedence over a late read.
  async function syncFile() {
    if (!handle || dialog.open || document.hidden) return;
    const file = handle;
    const request = ++revision;
    try {
      if (await file.queryPermission() !== "granted") {
        if (request === revision && display(published)) notify("Showing published slides. Reconnect slides.md to edit.");
        return;
      }
      const { rows } = await read(file);
      if (request === revision && display(rows)) notify("Showing local text from slides.md");
    } catch {
      if (request !== revision) return;
      display(published);
      notify("Showing the published slides. Open Edit to check slides.md.");
    }
  }
  window.addEventListener("focus", syncFile);
  document.addEventListener("visibilitychange", syncFile);
  async function restore() {
    edit.hidden = false;
    if (!supported) return;
    viewer.contentWindow.postMessage({ type: "bixing-slide:edit-ready", selector }, "*");
    edit.disabled = true;
    try {
      const request = ++revision;
      const stored = await readingHandle(id);
      if (request !== revision) return;
      handle = stored;
      await syncFile();
    } catch { /* Let the presenter reconnect from the pencil. */ }
    finally { edit.disabled = false; }
  }
  async function disconnect() {
    ++revision;
    chooseAnother = false;
    handle = null;
    snapshot = null;
    display(published);
    await readingHandle(id, null).catch(() => {});
  }
  function busy(value) {
    for (const button of dialog.querySelectorAll("button")) button.disabled = value;
    for (const input of fields.querySelectorAll("input, textarea")) input.readOnly = value;
  }
  function showFields() {
    fields.replaceChildren();
    const ready = snapshot != null;
    formats.hidden = !ready;
    unlink.hidden = !handle;
    save.hidden = !ready;
    connect.hidden = ready || !supported;
    connect.textContent = chooseAnother ? "Choose another file" : handle ? "Reconnect" : "Choose file";
    help.textContent = ready ? "Save updates slides.md on this device. The shared presentation stays unchanged." :
      !supported ? "To edit the source, open this page in desktop Chrome or use the local preview." :
      chooseAnother ? "Select slides.md from the folder for this version of the talk." :
      handle ? "Reconnect this presentation’s slides.md to edit the file." :
      "Choose this presentation’s slides.md. Your changes will be saved directly to that file.";
    if (!ready) return;
    pages[index].items.forEach((item, i) => {
      const label = document.createElement("label");
      const field = document.createElement(item.body ? "textarea" : "input");
      if (item.body) field.rows = 3;
      field.value = displayed[index][i].value;
      field.autofocus = focusIndex == null ? item.label === "Title" : i === focusIndex;
      field.title = "slides.md · line " + (displayed[index][i].index / 2 + 1);
      label.append(item.label, field);
      fields.append(label);
    });
  }
  async function open(choose) {
    ++revision;
    edit.disabled = true;
    error.textContent = "";
    snapshot = null;
    busy(true);
    try {
      let file = handle;
      if (choose && (!file || chooseAnother)) {
        [file] = await window.showOpenFilePicker({ id: "reading", multiple: false,
          types: [{ description: "Reading source", accept: { "text/markdown": [".md"] } }] });
      } else {
        chooseAnother = false;
        if (!file) return;
        const permission = choose ? await file.requestPermission({ mode: "read" }) : await file.queryPermission();
        if (permission !== "granted") {
          if (choose) throw new Error("Allow file access to reconnect.");
          return;
        }
      }
      const { text, rows } = await read(file);
      display(rows);
      snapshot = text;
      chooseAnother = false;
      if (file !== handle) {
        handle = file;
        await readingHandle(id, handle).catch(() => {});
      }
    } catch (err) {
      if (err.name !== "AbortError") {
        chooseAnother = true;
        error.textContent = err.name === "NotFoundError" ?
          "The connected file moved or was removed. Choose slides.md in the current folder." : err.message;
        display(published);
      }
    } finally {
      edit.disabled = false;
      showFields();
      busy(false);
      if (!dialog.open) dialog.showModal();
      (fields.querySelector("[autofocus]") || (connect.hidden ? cancel : connect)).focus();
    }
  }
  let activeField;
  fields.addEventListener("focusin", event => { activeField = event.target; });
  formats.onmousedown = event => event.preventDefault();
  formats.onclick = event => {
    const style = event.target.dataset.style;
    if (!style) return;
    error.textContent = activeField && formatReadingSelection(activeField, style)
      ? "" : "Select a phrase or click inside an existing highlight.";
  };
  function beginEdit(field) {
    const current = slideNumber() - 1;
    if (edit.disabled || edit.hidden || !pages[current] || document.querySelector("dialog[open]")) return;
    if (field !== undefined && (!Number.isSafeInteger(field) || !pages[current].items[field])) return;
    index = current;
    focusIndex = field;
    document.getElementById("edit-title").textContent = "Edit · Slide " + (index + 1);
    open(false);
  }
  edit.onclick = () => beginEdit();
  document.addEventListener("keydown", event => {
    if (!supported || event.defaultPrevented || event.isComposing || event.repeat ||
        event.metaKey || event.ctrlKey || event.altKey || event.key.toLowerCase() !== "e" ||
        event.target.isContentEditable || event.target.closest("input, textarea, select")) return;
    beginEdit();
  });
  connect.onclick = () => open(true);
  unlink.onclick = async () => { await disconnect(); dialog.close(); };
  cancel.onclick = () => dialog.close();
  dialog.addEventListener("close", () => { snapshot = null; activeField = null; fields.replaceChildren(); });
  dialog.addEventListener("cancel", event => { if (cancel.disabled) event.preventDefault(); });
  dialog.addEventListener("keydown", event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s" && !event.isComposing) {
      event.preventDefault();
      if (!save.hidden && !save.disabled) form.requestSubmit();
    }
  });
  form.onsubmit = async event => {
    event.preventDefault();
    if (!handle || snapshot == null || save.disabled) return;
    busy(true);
    try {
      const values = Array.from(fields.querySelectorAll("input, textarea"), field => field.value);
      const updated = reviseReading(snapshot, pages, index, values);
      if (updated !== snapshot) {
        await saveReadingFile(handle, snapshot, updated);
        display(readingFields(updated, pages).rows);
        notify("Slide " + (index + 1) + " saved to slides.md");
      }
      dialog.close();
    } catch (err) {
      error.textContent = err.message;
    } finally { busy(false); }
  };
  return { restore, disconnect, beginEdit };
}
