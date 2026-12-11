(() => {
  const gate = document.getElementById("slides-gate");
  if (!gate) return;
  // Tells the page's first script that this one has arrived.
  gate.dataset.ready = "";
  const id = gate.dataset.id;
  const privatePage = gate.dataset.kind === "project";
  const item = gate.dataset.item || (privatePage ? "project" : "presentation");
  const documentName = gate.dataset.item || (privatePage ? "project" : "slides");
  const heading = document.getElementById("gate-heading");
  const form = document.getElementById("unlock-form");
  const input = document.getElementById("access-key");
  const field = input.closest(".code-field");
  const button = document.getElementById("unlock-slides");
  const status = document.getElementById("unlock-status");
  const showCode = document.getElementById("toggle-code");
  const rememberChoice = document.getElementById("remember-code");
  const progress = document.getElementById("unlock-progress");
  const viewer = document.getElementById("slide-viewer");
  const copyButton = document.getElementById("copy-share-link");
  const copyLabel = document.getElementById("share-link-label");
  const copyStatus = document.getElementById("share-link-status");
  const shareDialog = document.getElementById("share-link-dialog");
  const shareField = document.getElementById("share-link-value");
  const fullscreenButton = document.getElementById("enter-fullscreen");
  const lockButton = document.getElementById("lock-slides");
  const lockDialog = document.getElementById("lock-dialog");
  // idle: the form waits. busy: the form's code is being tried. opening: a saved code or a link is being tried.
  function setState(state) { gate.dataset.state = state; }
  if (!/^[0-9a-f]{32}$/.test(id) || !window.isSecureContext || !window.crypto?.subtle) {
    setState("idle");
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
  const rememberKey = "slides:remember";
  const lockedKey = "slides:locked:" + id;
  let pending;
  let accessCode = "";
  let viewerReady = false;
  let notePages = [];
  let feedbackTimer;
  let revealTimer;
  let payloadCache = null;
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
      if (code && rememberChoice?.checked !== false) localStorage.setItem(storageKey, code);
      else localStorage.removeItem(storageKey);
    } catch { /* The shared link still works without device storage. */ }
  }
  function showProgress(fraction) {
    // Once the deck is on screen the card is gone, and so is its bar.
    if (!progress || heading.hidden) return;
    progress.hidden = false;
    if (fraction === null) {
      progress.dataset.mode = "busy";
      progress.style.removeProperty("--p");
    } else {
      progress.dataset.mode = "load";
      progress.style.setProperty("--p", String(Math.max(0, Math.min(1, fraction))));
    }
  }
  function hideProgress() {
    if (progress) progress.hidden = true;
  }
  function showCodeError(message, fromField) {
    status.textContent = message;
    input.setAttribute("aria-invalid", "true");
    if (fromField) {
      field?.classList.add("is-wrong");
      input.focus({ preventScroll: true });
      input.select();
    }
  }
  field?.addEventListener("animationend", () => field.classList.remove("is-wrong"));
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

  // Full screen shows the deck alone. The frame keeps its sandbox: the request is made by this page.
  const enterFullscreen = viewer.requestFullscreen || viewer.webkitRequestFullscreen;
  const fullscreenAvailable = Boolean(enterFullscreen && (document.fullscreenEnabled || document.webkitFullscreenEnabled));
  let previewsOpen = false;
  let reopenPreviews = false;
  function fullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement;
  }
  function toggleFullscreen() {
    if (!fullscreenAvailable || !accessCode || viewer.hidden) return;
    if (fullscreenElement()) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      return;
    }
    try {
      Promise.resolve(enterFullscreen.call(viewer)).then(() => viewer.focus({ preventScroll: true }), () => {});
    } catch { /* The browser declined; the deck stays in the page. */ }
  }
  fullscreenButton?.addEventListener("click", toggleFullscreen);
  // On the big screen the slide stands alone: the thumbnails step aside and come back afterwards.
  function fitFullscreen() {
    if (!viewerReady || !accessCode || privatePage) return;
    const alone = fullscreenElement() === viewer;
    if (alone ? !previewsOpen : !reopenPreviews) return;
    reopenPreviews = alone;
    // "restore" sets the panel without recording it as the reader's choice.
    viewer.contentWindow.postMessage({ type: "bixing-preview:restore", open: !alone }, "*");
  }
  document.addEventListener("fullscreenchange", fitFullscreen);
  document.addEventListener("webkitfullscreenchange", fitFullscreen);

  // Locking forgets the code on this device and starts the page again, so nothing decrypted stays in memory.
  lockButton?.addEventListener("click", () => {
    if (lockDialog.open) return;
    lockDialog.returnValue = "";
    lockDialog.showModal();
  });
  lockDialog?.addEventListener("close", () => {
    if (lockDialog.returnValue !== "lock") {
      lockButton.focus({ preventScroll: true });
      return;
    }
    try { localStorage.removeItem(storageKey); } catch { /* Nothing was stored. */ }
    try { sessionStorage.setItem(lockedKey, "1"); } catch { /* The form still appears, without the note. */ }
    location.replace(location.pathname + location.search);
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
  // The card gives way to the deck once the deck has loaded, so there is no blank page in between.
  function revealViewer() {
    clearTimeout(revealTimer);
    if (!accessCode || heading.hidden) return;
    heading.hidden = true;
    status.textContent = "";
    hideProgress();
    setState("open");
    viewer.classList.remove("is-loading");
    viewer.classList.add("is-entering");
    if (copyButton) copyButton.hidden = false;
    if (lockButton) lockButton.hidden = false;
    if (fullscreenButton) fullscreenButton.hidden = !fullscreenAvailable;
    viewer.focus({ preventScroll: true });
  }
  viewer.addEventListener("animationend", () => viewer.classList.remove("is-entering"));
  viewer.addEventListener("load", () => {
    if (!accessCode) return;
    viewerReady = true;
    revealViewer();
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
    if (message?.type === "bixing-toolbar:fullscreen") {
      toggleFullscreen();
      return;
    }
    if (navigation && message?.type === "bixing-toolbar:state") {
      const { number, total, open } = message;
      if (!Number.isSafeInteger(number) || !Number.isSafeInteger(total) ||
          number < 1 || number > total || typeof open !== "boolean") return;
      navigation.update({ number, total, open });
      previewsOpen = open;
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
  // The ciphertext is fetched once per visit. A second code is tried against the same bytes.
  async function loadPayload(signal, onProgress) {
    if (payloadCache) return payloadCache;
    const response = await fetch(gate.dataset.payload || "./deck.bin", {
      mode: "same-origin", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal
    });
    if (!response.ok) throw new Error("Unavailable presentation");
    const expected = Number(response.headers.get("content-length"));
    let payload;
    if (response.body && expected > 0) {
      const reader = response.body.getReader();
      const chunks = [];
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        received += value.length;
        onProgress(received / expected);
      }
      payload = new Uint8Array(received);
      let offset = 0;
      for (const chunk of chunks) {
        payload.set(chunk, offset);
        offset += chunk.length;
      }
    } else {
      payload = new Uint8Array(await response.arrayBuffer());
    }
    if (payload.length < 32 || String.fromCharCode(...payload.subarray(0, 4)) !== "BWS1") throw new Error("Invalid presentation");
    payloadCache = payload;
    return payload;
  }

  function resetEntry() {
    pending?.abort();
    pending = null;
    button.disabled = false;
    input.removeAttribute("aria-invalid");
    form.removeAttribute("aria-busy");
    status.textContent = "";
    hideProgress();
    if (!heading.hidden) setState("idle");
  }
  async function unlock(value, fromField = false, startSlide = "") {
    resetEntry();
    const saved = savedCode();
    const given = canonicalCode(value);
    const codes = [...new Set([given, saved].filter(Boolean))];
    if (!codes.length) {
      if (value !== null) showCodeError("Enter a 12-character code or paste this " + item + "’s share link.", fromField);
      return;
    }
    const request = new AbortController();
    pending = request;
    button.disabled = true;
    form.setAttribute("aria-busy", "true");
    if (!heading.hidden) {
      setState(fromField ? "busy" : "opening");
      status.textContent = "Opening " + item + "…";
    }
    showProgress(0);
    let wrongCode = false;
    try {
      const payload = await loadPayload(request.signal, fraction => {
        if (pending === request) showProgress(fraction);
      });
      if (pending !== request) return;
      // Deriving the key takes a moment by design. The bar keeps moving meanwhile.
      showProgress(null);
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
        if (!heading.hidden) viewer.classList.add("is-loading");
        viewer.srcdoc = prefix + html.replace(/^\s*<!doctype\s+html(?:\s[^>]*)?>/i, "");
        remember(code);
        input.value = "";
        setCodeVisible(false);
        clearSharedCode();
        if (!privatePage && startSlide) history.replaceState(history.state, "", location.pathname + location.search + "#" + startSlide);
        viewer.hidden = false;
        // The load event reveals the deck. Do not wait for it forever.
        clearTimeout(revealTimer);
        revealTimer = setTimeout(revealViewer, 8000);
        return;
      }
      if (request === pending && saved) remember("");
      wrongCode = true;
      throw new Error("Invalid access code");
    } catch {
      if (request === pending) {
        hideProgress();
        if (!heading.hidden) setState("idle");
        if (!wrongCode) status.textContent = "The " + documentName + " could not be loaded. Try again.";
        else if (fromField) showCodeError("This code doesn’t open the " + documentName + ". Check it, or paste the share link.", true);
        else if (given) showCodeError("This link doesn’t open the " + documentName + ". Ask the presenter for the current one.", false);
        else showCodeError("The code saved on this device no longer opens the " + documentName + ". Enter the current one.", false);
      }
    } finally {
      if (request === pending) {
        pending = null;
        button.disabled = false;
        form.removeAttribute("aria-busy");
      }
    }
  }

  function submitEntry() {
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
  }

  // The code stays masked unless the reader asks to see it.
  function setCodeVisible(visible) {
    input.type = visible ? "text" : "password";
    if (!showCode) return;
    const label = visible ? "Hide the code" : "Show the code";
    showCode.setAttribute("aria-pressed", String(visible));
    showCode.setAttribute("aria-label", label);
    showCode.title = label;
    showCode.querySelector("use")?.setAttribute("href", visible ? "#eye-off" : "#eye");
  }
  if (showCode) {
    showCode.hidden = false;
    showCode.addEventListener("click", () => {
      setCodeVisible(input.type === "password");
      input.focus({ preventScroll: true });
    });
  }
  if (rememberChoice) {
    try { if (localStorage.getItem(rememberKey) === "false") rememberChoice.checked = false; } catch { /* Keep the default. */ }
    rememberChoice.addEventListener("change", () => {
      try {
        if (rememberChoice.checked) localStorage.removeItem(rememberKey);
        else localStorage.setItem(rememberKey, "false");
      } catch { /* The choice holds for this visit. */ }
      if (!rememberChoice.checked) remember("");
    });
  }

  input.addEventListener("input", event => {
    resetEntry();
    if (event.isComposing) return;
    const value = input.value;
    const added = !String(event.inputType || "").startsWith("delete");
    if (/^\s*https?:/i.test(value)) {
      // A pasted share link opens at once.
      if (event.inputType === "insertFromPaste") submitEntry();
      return;
    }
    // Group a code as xxxx-xxxx-xxxx while it is typed at the end of the field.
    if (added && input.selectionStart === value.length && /^[0-9a-z\s\p{Dash_Punctuation}]+$/iu.test(value)) {
      const plain = value.replace(/[\s\p{Dash_Punctuation}]/gu, "");
      if (plain.length <= 12) {
        const grouped = plain.match(/.{1,4}/g).join("-");
        if (grouped !== value) input.value = grouped;
      }
    }
    // Twelve valid characters are a whole code: try it without waiting for Enter.
    if (added && canonicalCode(input.value)) submitEntry();
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    submitEntry();
  });
  // Pasting a code or a link anywhere on the locked page fills the field and opens.
  document.addEventListener("paste", event => {
    if (heading.hidden || gate.dataset.state === "opening" || shareDialog.open) return;
    if (event.target instanceof Element && event.target.closest("input, textarea, [contenteditable]")) return;
    const text = event.clipboardData?.getData("text")?.trim();
    if (!text) return;
    event.preventDefault();
    input.value = text;
    submitEntry();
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
  setState("idle");
  openLocation();
  try {
    if (sessionStorage.getItem(lockedKey)) {
      sessionStorage.removeItem(lockedKey);
      if (!accessCode && !pending) status.textContent = "Locked. This device no longer holds the code.";
    }
  } catch { /* The form is enough. */ }
})();
