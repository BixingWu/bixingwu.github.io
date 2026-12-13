// A reading file contains settings and private notes as well as projected text. Only map
// simple, one-line fields. Leave the original separators, notes and formatting in place.
function readingFields(text, pages) {
  const parts = text.split(/(\r\n?|\n)/);
  const sections = [];
  let current = null;
  let header = true;
  let notes = false;
  for (let i = 0; i < parts.length; i += 2) {
    const line = parts[i].trim();
    if (line === "---") {
      current = null;
      header = true;
      notes = false;
      continue;
    }
    if (!line || notes) continue;
    if (/^notes?:$/i.test(line)) { notes = true; continue; }
    if (!current) {
      current = { items: [], links: [], images: 0 };
      sections.push(current);
    }
    const setting = header && line.match(/^([a-z][a-z-]*):\s+(.*)$/);
    if (setting) {
      if (setting[1] === "slot") current.slot = setting[2];
      if (setting[1] === "source") current.links = Array.from(line.matchAll(/\]\(([^)]+)\)/g), m => m[1]);
      if (setting[1] !== "kicker") continue;
    } else header = false;
    if (line === "+++" || line === "===") continue;
    if (line.startsWith("![")) { ++current.images; continue; }
    const prefix = line.match(/^(?:kicker:|#{1,2})\s+/)?.[0] || "";
    const value = line.slice(prefix.length);
    current.items.push({ index: i, value, offset: parts[i].indexOf(line) + prefix.length,
      kind: prefix ? prefix.trim() : "text" });
  }
  if (/^---(?:\r?\n|\r)/.test(text.trimStart())) sections.shift();
  const slots = new Map(sections.map(section => [section.slot, section]));
  const mismatch = "This file doesn't match the presentation. Choose the matching slides.md or use the local preview.";
  if (slots.size !== pages.length || sections.length !== pages.length) throw new Error(mismatch);
  const rows = pages.map(page => {
    const section = slots.get(page.slot);
    if (!section || section.images !== page.images || JSON.stringify(section.links) !== JSON.stringify(page.links) ||
        section.items.length !== page.items.length || section.items.some((item, i) => item.kind !== page.items[i].kind)) {
      throw new Error(mismatch);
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
    if (!next || /[\r\n]|^(?:---$|\+\+\+$|===$|notes?:|!\[|#|[|>{]|=>|⇒|[-*]\s|\d+[.)]\s|<!--)/i.test(next) ||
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
  let handle, index, snapshot, timer;
  function display(rows) {
    rows.forEach((row, i) => {
      const values = row.map(item => item.value);
      if (values.some((value, j) => value !== displayed[i][j].value)) {
        viewer.contentWindow.postMessage({ type: "bixing-slide:edit", number: i + 1, selector,
          values: values.map(readingRuns) }, "*");
      }
    });
    displayed = rows;
  }
  async function read(file) {
    if (file.name !== "slides.md") throw new Error("Choose the slides.md for this presentation.");
    const blob = await file.getFile();
    if (blob.size > 2 * 1024 * 1024) throw new Error("Choose the Markdown source for this reading.");
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await blob.arrayBuffer());
    if (new TextEncoder().encode(text).length !== blob.size) throw new Error("Use the local preview for this file encoding.");
    const { rows } = readingFields(text, pages);
    display(rows);
    return text;
  }
  async function restore() {
    edit.hidden = false;
    if (!supported) return;
    edit.disabled = true;
    try {
      handle = await readingHandle(id);
      if (handle && await handle.queryPermission() === "granted") await read(handle);
    } catch { /* Let the presenter reconnect from the pencil. */ }
    finally { edit.disabled = false; }
  }
  async function disconnect() {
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
    connect.textContent = handle ? "Reconnect" : "Choose file";
    help.textContent = ready ? "Save writes to slides.md on this device. It won’t publish your changes." :
      !supported ? "To edit the source, open this page in desktop Chrome or use the local preview." :
      handle ? "Reconnect this presentation’s slides.md to edit the file." :
      "Choose this presentation’s slides.md. Your changes will be saved directly to that file.";
    if (!ready) return;
    pages[index].items.forEach((item, i) => {
      const label = document.createElement("label");
      const field = document.createElement(item.body ? "textarea" : "input");
      if (item.body) field.rows = 3;
      field.value = displayed[index][i].value;
      field.autofocus = item.label === "Title";
      label.append(item.label, field);
      fields.append(label);
    });
  }
  async function open(choose) {
    error.textContent = "";
    snapshot = null;
    busy(true);
    try {
      if (choose && !handle) {
        const [picked] = await window.showOpenFilePicker({ id: "reading", multiple: false,
          types: [{ description: "Reading source", accept: { "text/markdown": [".md"] } }] });
        snapshot = await read(picked);
        handle = picked;
        await readingHandle(id, handle).catch(() => {});
      } else if (handle && (choose ? await handle.requestPermission({ mode: "readwrite" }) :
          await handle.queryPermission()) === "granted") {
        snapshot = await read(handle);
      }
    } catch (err) {
      if (err.name !== "AbortError") error.textContent = err.message;
    } finally {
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
  edit.onclick = () => {
    index = slideNumber() - 1;
    if (!pages[index] || dialog.open) return;
    document.getElementById("edit-title").textContent = "Edit · Slide " + (index + 1);
    open(false);
  };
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
        clearTimeout(timer);
        status.textContent = "Slide " + (index + 1) + " saved to slides.md";
        timer = setTimeout(() => { status.textContent = ""; }, 2400);
      }
      dialog.close();
    } catch (err) {
      error.textContent = err.message;
    } finally { busy(false); }
  };
  return { restore, disconnect };
}
