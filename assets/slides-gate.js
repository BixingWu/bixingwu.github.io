(() => {
  const gate = document.getElementById("slides-gate");
  if (!gate) return;
  const id = gate.dataset.id;
  const privatePage = gate.dataset.kind === "project";
  const item = privatePage ? "project" : "presentation";
  const heading = document.getElementById("gate-heading");
  const form = document.getElementById("unlock-form");
  const input = document.getElementById("access-key");
  const button = document.getElementById("unlock-slides");
  const status = document.getElementById("unlock-status");
  const viewer = document.getElementById("slide-viewer");
  const copyButton = document.getElementById("copy-share-link");
  const copyLabel = document.getElementById("share-link-label");
  const copyStatus = document.getElementById("share-link-status");
  const shareDialog = document.getElementById("share-link-dialog");
  const shareField = document.getElementById("share-link-value");
  if (!/^[0-9a-f]{32}$/.test(id) || !window.isSecureContext || !window.crypto?.subtle) {
    status.textContent = "Open the original HTTPS link in a browser that supports secure decryption.";
    button.disabled = true;
    input.disabled = true;
    return;
  }

  const mediaPolicy = privatePage ? "media-src data: blob:;" : "media-src data:;";
  const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; " + mediaPolicy + " connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'";
  const prefix = `<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="${policy}">`;
  const encoder = new TextEncoder();
  const context = encoder.encode("bixingwu.com/slides/v1/" + id);
  const storageKey = "slides:access:" + id;
  const previewKey = "slides:preview-open:" + id;
  let pending;
  let accessCode = "";
  let viewerReady = false;
  let notePages = [];
  let feedbackTimer;
  const footer = document.getElementById("slide-footer");
  const nav = footer?.querySelector(".deck-tools");
  const navigation = nav && createSlideNavigation(nav, {
    step: delta => toolbarAction("step", { delta }),
    go: number => toolbarAction("go", { number }),
    toggle: () => toolbarAction("toggle"),
    prepareJump: () => toolbarAction("prepare-jump")
  });
  nav?.querySelector("#toggle-previews").setAttribute("aria-controls", viewer.id);

  function toolbarAction(action, extra = {}) {
    if (!viewerReady || !accessCode || nav.hidden) return;
    viewer.contentWindow.postMessage({ type: "bixing-toolbar:action", action, ...extra }, "*");
  }

  function canonicalCode(value) {
    const code = (value || "").normalize("NFKC").toLowerCase()
      .replace(/[il]/g, "1").replace(/o/g, "0").replace(/[\s\p{Dash_Punctuation}]/gu, "");
    return /^[0123456789abcdefghjkmnpqrstvwxyz]{12}$/.test(code) ? code : "";
  }
  function savedCode() {
    try { return canonicalCode(localStorage.getItem(storageKey)); } catch { return ""; }
  }
  function remember(code) {
    try {
      if (code) localStorage.setItem(storageKey, code);
      else localStorage.removeItem(storageKey);
    } catch { /* The shared link still works without device storage. */ }
  }
  function showCodeError(message, fromField) {
    status.textContent = message;
    input.setAttribute("aria-invalid", "true");
    if (fromField) {
      input.focus({ preventScroll: true });
      input.select();
    }
  }
  async function copyShareLink() {
    if (!accessCode) return;
    const link = new URL(location.pathname, location.origin);
    link.hash = "p=" + accessCode.match(/.{4}/g).join("-");
    clearTimeout(feedbackTimer);
    try {
      await navigator.clipboard.writeText(link.href);
      if (privatePage) {
        viewer.contentWindow.postMessage({ type: "bixing-project:copied" }, "*");
        return;
      }
      copyLabel.textContent = "Copied";
      copyStatus.textContent = "Share link copied.";
      feedbackTimer = setTimeout(() => {
        copyLabel.textContent = "Copy share link";
        copyStatus.textContent = "";
      }, 2200);
    } catch {
      if (copyLabel) copyLabel.textContent = "Copy share link";
      if (copyStatus) copyStatus.textContent = "";
      shareField.value = link.href;
      if (!shareDialog.open) shareDialog.showModal();
      shareField.focus();
      shareField.select();
    }
  }
  copyButton?.addEventListener("mousedown", event => {
    // Keep the editor steady until the link is copied.
    if (event.button === 0 && document.activeElement?.id === "meeting-notes-text") event.preventDefault();
  });
  copyButton?.addEventListener("click", copyShareLink);
  shareDialog.addEventListener("close", () => {
    shareField.value = "";
    if (privatePage) viewer.contentWindow.postMessage({ type: "bixing-project:focus-share" }, "*");
    else copyButton.focus({ preventScroll: true });
  });
  function hashParts() {
    return location.hash.slice(1).split("&").filter(Boolean);
  }
  function clearSharedCode() {
    const rest = hashParts().filter(part => !new URLSearchParams(part).has("p")).join("&");
    history.replaceState(history.state, "", location.pathname + location.search + (rest ? "#" + rest : ""));
  }
  function slideNumber() {
    const part = hashParts().find(value => /^[1-9]\d*$/.test(value));
    const number = Number(part);
    return Number.isSafeInteger(number) ? number : 1;
  }
  function applySlideHash() {
    if (!viewerReady || privatePage) return;
    const number = slideNumber();
    // The sandbox has an opaque origin, so messaging is bound to this frame's window.
    viewer.contentWindow.postMessage({ type: "bixing-slide:go", number }, "*");
    selectNotesPage(number);
  }
  function selectNotesPage(number) {
    document.dispatchEvent(new CustomEvent("bixing-notes:page", { detail: { slide: number, notePage: notePages[number - 1] } }));
  }
  function readNotePages(html) {
    if (!/\bdata-note-page\s*=/i.test(html)) return [];
    // A template stays inert while the host reads each slide's stable notes slot.
    const markup = document.createElement("template");
    markup.innerHTML = html;
    return Array.from(markup.content.querySelectorAll("#slides > section.slide"), slide => slide.dataset.notePage);
  }
  viewer.addEventListener("load", () => {
    if (!accessCode) return;
    viewerReady = true;
    if (privatePage) return;
    try {
      const preference = localStorage.getItem(previewKey);
      if (preference === "true" || preference === "false") {
        viewer.contentWindow.postMessage({ type: "bixing-preview:restore", open: preference === "true" }, "*");
      }
    } catch { /* The preview panel also works without persistence. */ }
    applySlideHash();
    if (navigation) viewer.contentWindow.postMessage({ type: "bixing-toolbar:attach" }, "*");
  });
  window.addEventListener("message", event => {
    const message = event.data;
    if (!accessCode || !viewerReady || event.source !== viewer.contentWindow || event.origin !== "null") return;
    if (privatePage) {
      if (message?.type === "bixing-project:share") copyShareLink();
      if (message?.type === "bixing-project:title" && typeof message.title === "string") {
        const title = message.title.trim();
        if (title) document.title = title.slice(0, 140);
      }
      return;
    }
    if (navigation && message?.type === "bixing-toolbar:state") {
      const { number, total, open } = message;
      if (!Number.isSafeInteger(number) || !Number.isSafeInteger(total) ||
          number < 1 || number > total || typeof open !== "boolean") return;
      navigation.update({ number, total, open });
      footer.setAttribute("data-navigation", "");
      return;
    }
    if (navigation && !nav.hidden && message?.type === "bixing-toolbar:focus-preview") {
      navigation.focusToggle();
      return;
    }
    if (message?.type === "bixing-preview:preference" && typeof message.open === "boolean") {
      try { localStorage.setItem(previewKey, String(message.open)); } catch { /* Keep the in-session choice. */ }
      return;
    }
    if (message?.type !== "bixing-slide:change" || !Number.isSafeInteger(message.number) || message.number < 1) return;
    const hash = message.number === 1 ? "" : "#" + message.number;
    if (location.hash !== hash) history.replaceState(history.state, "", location.pathname + location.search + hash);
    selectNotesPage(message.number);
  });

  async function decrypt(payload, code) {
    const material = await crypto.subtle.importKey("raw", encoder.encode(code), "PBKDF2", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey({
      name: "PBKDF2", salt: context, iterations: 600000, hash: "SHA-256"
    }, material, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    return crypto.subtle.decrypt({
      name: "AES-GCM", iv: payload.subarray(4, 16), additionalData: context, tagLength: 128
    }, key, payload.subarray(16));
  }

  function resetEntry() {
    pending?.abort();
    pending = null;
    button.disabled = false;
    input.removeAttribute("aria-invalid");
    form.removeAttribute("aria-busy");
    status.textContent = "";
  }
  async function unlock(value, fromField = false, startSlide = "") {
    resetEntry();
    const saved = savedCode();
    const codes = [...new Set([canonicalCode(value), saved].filter(Boolean))];
    if (!codes.length) {
      if (value !== null) showCodeError("Enter a 12-character code or paste this " + item + "’s share link.", fromField);
      return;
    }
    const request = new AbortController();
    pending = request;
    button.disabled = true;
    form.setAttribute("aria-busy", "true");
    status.textContent = "Opening " + item + "…";
    let wrongCode = false;
    try {
      const response = await fetch(gate.dataset.payload || "./deck.bin", {
        mode: "same-origin", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal: request.signal
      });
      if (!response.ok) throw new Error("Unavailable presentation");
      const payload = new Uint8Array(await response.arrayBuffer());
      if (payload.length < 32 || String.fromCharCode(...payload.subarray(0, 4)) !== "BWS1") throw new Error("Invalid presentation");
      for (const code of codes) {
        if (pending !== request) return;
        let plain;
        try { plain = await decrypt(payload, code); } catch { continue; }
        if (pending !== request) return;
        const html = new TextDecoder().decode(plain);
        if (!privatePage) notePages = readNotePages(html);
        // The policy must precede the author's markup. The outer doctype keeps standards mode.
        viewer.setAttribute("sandbox", "allow-scripts");
        viewer.referrerPolicy = "no-referrer";
        viewerReady = false;
        if (nav) nav.hidden = true;
        footer?.removeAttribute("data-navigation");
        accessCode = code;
        viewer.srcdoc = prefix + html.replace(/^\s*<!doctype\s+html(?:\s[^>]*)?>/i, "");
        remember(code);
        input.value = "";
        clearSharedCode();
        if (!privatePage && startSlide) history.replaceState(history.state, "", location.pathname + location.search + "#" + startSlide);
        heading.hidden = true;
        status.textContent = "";
        viewer.hidden = false;
        if (copyButton) copyButton.hidden = false;
        viewer.focus({ preventScroll: true });
        return;
      }
      if (request === pending && saved) remember("");
      wrongCode = true;
      throw new Error("Invalid access code");
    } catch {
      if (request === pending) {
        const documentName = privatePage ? "project" : "slides";
        if (wrongCode) showCodeError("This code doesn’t open the " + documentName + ". Check the share link.", fromField);
        else status.textContent = "The " + documentName + " could not be loaded. Try again.";
      }
    } finally {
      if (request === pending) {
        pending = null;
        button.disabled = false;
        form.removeAttribute("aria-busy");
      }
    }
  }

  input.addEventListener("input", resetEntry);
  form.addEventListener("submit", event => {
    event.preventDefault();
    const value = input.value.trim();
    if (!/^https?:\/\//i.test(value)) {
      unlock(value, true);
      return;
    }
    let link;
    try { link = new URL(value); } catch { /* The input feedback below also covers malformed links. */ }
    if (!link || link.origin !== location.origin || link.pathname.replace(/\/$/, "") !== location.pathname.replace(/\/$/, "")) {
      showCodeError("Paste the share link for this " + item + ".", true);
      return;
    }
    const fragment = new URLSearchParams(link.hash.slice(1));
    const anchor = [...fragment.keys()].find(key => /^[1-9]\d*$/.test(key) && Number.isSafeInteger(Number(key)));
    unlock(fragment.get("p") || "", true, anchor);
  });
  function openLocation() {
    const explicit = new URLSearchParams(location.hash.slice(1)).get("p");
    if (explicit !== null || !accessCode) unlock(explicit);
    else applySlideHash();
  }
  window.addEventListener("hashchange", openLocation);
  // Enable the form once a submission will be handled locally.
  input.disabled = false;
  button.disabled = false;
  openLocation();
})();
