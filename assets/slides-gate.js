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
  // idle: the form waits, with a share link's code filled in when the page came from one. busy: a code the reader gave
  // is being tried. opening: a code saved on this device is being tried, after the link's own when there is one.
  // open: the deck is shown.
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
  let viewerHead = document.getElementById("viewer-head")?.innerHTML || "";
  function viewerPrefix() {
    // The sandbox cannot read storage. Give the guide only an explicit appearance, before its first paint.
    const theme = privatePage && document.documentElement.dataset.theme;
    const start = theme === "dark" || theme === "light" ? `<html data-theme="${theme}">` : "";
    return `<!doctype html>${start}<meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="${policy}">${viewerHead}`;
  }
  const encoder = new TextEncoder();
  const context = encoder.encode("bixingwu.com/slides/v1/" + id);
  const storageKey = "slides:access:" + id;
  const previewKey = "slides:preview-open:" + id;
  const lockedKey = "slides:locked:" + id;
  let pending;
  let accessCode = "";
  let viewerReady = false;
  let notePages = [];
  let paperLinks = [];
  let editor;
  let reader = false;
  let feedbackTimer;
  let revealTimer;
  // After a download that could not be completed, the codes it was for are kept, so trying again needs nothing retyped.
  let unopened = [];
  // The code a share link filled in, until the reader opens it or writes another, and the mark the tab kept it under.
  let linkValue = null;
  let linkMark = null;
  // Where a share link's code waits until the page is opened (slides/baseof.html).
  const links = window.slidesLinks;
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

  function codeCharacters(value) {
    const code = (value || "").normalize("NFKC").toLowerCase()
      .replace(/[il]/g, "1").replace(/o/g, "0").replace(/[\s\p{Dash_Punctuation}]/gu, "");
    return /^[0123456789abcdefghjkmnpqrstvwxyz]{1,12}$/.test(code) ? code : "";
  }
  function canonicalCode(value) {
    const code = codeCharacters(value);
    return code.length === 12 ? code : "";
  }
  function savedCode() {
    try { return canonicalCode(localStorage.getItem(storageKey)); } catch { return ""; }
  }
  function remember(code) {
    try {
      if (code && rememberChoice?.checked) localStorage.setItem(storageKey, code);
      else localStorage.removeItem(storageKey);
    } catch { /* The shared link still works without device storage. */ }
  }
  // Let the compositor interpolate between samples instead of restarting a transition for every chunk.
  let progressTimer = 0;
  let arrived = null;
  function paintProgress() {
    progressTimer = 0;
    if (!progress || heading.hidden) return;
    if (progress.hidden) progress.hidden = false;
    const mode = arrived === null ? "busy" : "load";
    if (progress.dataset.mode !== mode) progress.dataset.mode = mode;
    if (arrived !== null) progress.style.setProperty("--p", String(arrived));
  }
  function showProgress(fraction) {
    arrived = fraction;
    if (!pending || !progress) return;
    if (progress.hidden || fraction === null) {
      clearTimeout(progressTimer);
      paintProgress();
    } else if (!progressTimer) {
      progressTimer = setTimeout(paintProgress, 80);
    }
  }
  function hideProgress() {
    clearTimeout(progressTimer);
    progressTimer = 0;
    if (progress && !progress.hidden) progress.hidden = true;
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
  lockDialog?.addEventListener("close", async () => {
    if (lockDialog.returnValue !== "lock") {
      lockButton.focus({ preventScroll: true });
      return;
    }
    try { localStorage.removeItem(storageKey); } catch { /* Nothing was stored. */ }
    try { sessionStorage.setItem(lockedKey, "1"); } catch { /* The form still appears, without the note. */ }
    // A share link's code still waiting elsewhere in this tab goes too.
    forgetLink();
    if (editor) await editor.disconnect();
    location.replace(location.pathname + location.search);
  });

  function hashParts() {
    return location.hash.slice(1).split("&").filter(Boolean);
  }
  function clearSharedCode() {
    const rest = hashParts().filter(part => !new URLSearchParams(part).has("p")).join("&");
    history.replaceState(history.state, "", location.pathname + location.search + (rest ? "#" + rest : ""));
  }
  // A share link's code leaves the address as the page starts (slides/baseof.html), and so does one in any address that
  // arrives later, even before its event has come. It is never on screen while the deck opens, nor in the address the
  // deck is shown at.
  function stripLink() {
    if (links) {
      links.take();
      return;
    }
    const later = new URLSearchParams(location.hash.slice(1)).get("p");
    if (later === null) return;
    window.slidesLink = later;
    clearSharedCode();
  }
  function takeLinkCode() {
    stripLink();
    const code = typeof window.slidesLink === "string" ? window.slidesLink : null;
    delete window.slidesLink;
    return code;
  }
  // Until the page is opened, a share link's code waits with the entry of the tab's history it arrived in. It goes from
  // every entry of the tab once the deck opens, once the code proves wrong, once the reader writes another, and on Lock.
  function forgetLink() {
    linkValue = null;
    links?.forget();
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
    if (reader) return;
    document.dispatchEvent(new CustomEvent("bixing-notes:page", { detail: { slide: number, notePage: notePages[number - 1] } }));
  }

  // A viewing code works on any device. The editor is paired separately, per browser
  // profile and presentation. Only the public digest ever leaves the browser.
  async function loadPairedEditor() {
    const tools = document.getElementById("editor-tools");
    if (!tools) return false;
    const identify = location.hash === "#browser-id";
    const name = "slides:editor:" + id;
    const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
    try {
      let seed = localStorage.getItem(name);
      if (!seed && identify) {
        seed = hex(crypto.getRandomValues(new Uint8Array(32)));
        localStorage.setItem(name, seed);
      }
      if (!seed) return false;
      const digest = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(id + ":" + seed))));
      if (identify) {
        history.replaceState(history.state, "", location.pathname + location.search);
        document.getElementById("browser-id").value = digest;
        document.getElementById("browser-dialog").showModal();
      }
      if (digest !== tools.dataset.browser) return false;
      const script = document.createElement("script");
      script.src = tools.dataset.src;
      script.integrity = tools.dataset.integrity;
      return await new Promise(resolve => {
        script.onload = () => resolve(typeof createSlideEditor === "function");
        script.onerror = () => resolve(false);
        document.head.append(script);
      });
    } catch { return false; }
  }
  function prepareSlides(html, paired) {
    if (!/\bdata-note-page\s*=/i.test(html)) return [];
    // Read note slots and original paper links before any slide script can run.
    const markup = document.createElement("template");
    markup.innerHTML = html;
    const slides = Array.from(markup.content.querySelectorAll("#slides > section.slide"));
    if (slides.length && slides.every(slide => slide.matches(".rd[data-note-page]"))) {
      paperLinks = slides.map(slide => Array.from(slide.querySelectorAll(".rd-src a"), a => a.getAttribute("href")));
      if (paired) {
        const tools = document.getElementById("editor-tools").content;
        footer.append(tools.querySelector("#edit-slide"));
        document.body.append(tools);
        editor = createSlideEditor({ slides, viewer, lockButton, slideNumber, id });
        if (editor) viewerHead += document.getElementById("editor-viewer").innerHTML;
      }
      reader = !editor;
    }
    return slides.map(slide => slide.dataset.notePage);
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
    if (reader) {
      // Readers need the navigation row, but no notes editor or local file controls.
      document.body.classList.add("mn-host");
      footer.dataset.reader = "";
      lockButton.hidden = !savedCode();
      lockButton.textContent = "Forget access";
      lockButton.setAttribute("aria-label", lockButton.textContent);
    } else if (lockButton) lockButton.hidden = false;
    if (fullscreenButton) fullscreenButton.hidden = !fullscreenAvailable;
    viewer.focus({ preventScroll: true });
  }
  function finishEntrance() {
    viewer.classList.remove("is-entering");
  }
  viewer.addEventListener("animationend", finishEntrance);
  viewer.addEventListener("animationcancel", finishEntrance);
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
    editor?.restore();
  });
  window.addEventListener("message", event => {
    const message = event.data;
    if (!accessCode || !viewerReady || event.source !== viewer.contentWindow || event.origin !== "null") return;
    if (privatePage) {
      // A private page keeps its own title. The deck's title would be written into the browser's history and tabs.
      if (message?.type === "bixing-project:share") copyShareLink();
      if (message?.type === "bixing-project:appearance" && (message.theme === "dark" || message.theme === "light")) {
        document.dispatchEvent(new CustomEvent("bixing-project:appearance", { detail: message.theme }));
      }
      // Route through the host's own links, never a URL supplied by the sandbox.
      if (message?.type === "bixing-project:home") document.querySelector(".meeting-bar .home-link")?.click();
      if (message?.type === "bixing-project:directory") document.querySelector(".meeting-bar .crumbs a:not(.home-link)")?.click();
      return;
    }
    if (message?.type === "bixing-slide:edit-request") {
      // The frame can ask to focus a field. Only the host form can pick or write a file.
      if (navigator.userActivation?.isActive && !fullscreenElement() && message.number === slideNumber()) {
        editor?.beginEdit(message.field);
      }
      return;
    }
    if (message?.type === "bixing-slide:paper") {
      // Only the host can open a tab. The viewer supplies an index, never a destination.
      if (!navigator.userActivation?.isActive || !Number.isSafeInteger(message.index) || message.index < 0) return;
      const href = paperLinks[slideNumber() - 1]?.[message.index];
      if (/^https:\/\/arxiv\.org\/abs\/\d{4}\.\d{4,5}(?:v\d+)?$/.test(href)) {
        window.open(href, "_blank", "noopener,noreferrer");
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
      // A final slide can still have reveals. Older decks send only the page number.
      if (number === total && typeof message.moreSteps === "boolean") {
        nav.querySelector("#next").disabled = !message.moreSteps;
      }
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

  // Share an in-flight derivation between the offered link and the reader's click.
  const keys = new Map();
  function keyFor(code) {
    if (!keys.has(code)) {
      const key = crypto.subtle.importKey("raw", encoder.encode(code), "PBKDF2", false, ["deriveKey"])
        .then(material => crypto.subtle.deriveKey({
          name: "PBKDF2", salt: context, iterations: 600000, hash: "SHA-256"
        }, material, { name: "AES-GCM", length: 256 }, false, ["decrypt"]));
      key.catch(() => { if (keys.get(code) === key) keys.delete(code); });
      keys.set(code, key);
    }
    return keys.get(code);
  }
  function decrypt(payload, key) {
    return crypto.subtle.decrypt({
      name: "AES-GCM", iv: payload.subarray(4, 16), additionalData: context, tagLength: 128
    }, key, payload.subarray(16));
  }
  // The ciphertext is the same whatever the code, so it is fetched once per visit, and every code is tried against
  // the same bytes. A known visit may already have started the request (slides/page.html). A
  // download that drops or stalls is asked for again before anything is reported, and one that still cannot be
  // completed is asked for afresh by the next try.
  const payloadRequest = { mode: "same-origin", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" };
  let download = null;
  function loadPayload() {
    if (download) return download;
    const fonts = document.getElementById("report-fonts");
    if (fonts && !fonts.rel) fonts.rel = "stylesheet";
    let early = window.slidesDeck;
    delete window.slidesDeck;
    download = (async () => {
      for (let attempt = 1; ; attempt++) {
        try {
          return await readPayload(early || fetch(gate.dataset.payload || "./deck.bin", payloadRequest));
        } catch (error) {
          if (!error.retry || attempt === 3) throw error;
          early = null;
          await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
        }
      }
    })();
    download.catch(() => { download = null; });
    return download;
  }
  // Reads the deck as it arrives and reports how much is in. No bytes for a while means the connection has stalled.
  async function readPayload(asked) {
    const interrupted = () => Object.assign(new Error("Interrupted presentation"), { retry: true });
    showProgress(null);
    let response;
    try { response = await asked; } catch { throw interrupted(); }
    if (!response.ok) throw new Error("Unavailable presentation");
    // Content-Length describes the wire bytes. A compressed response is already decoded by fetch.
    const length = Number(response.headers.get("content-length"));
    const expected = Number.isSafeInteger(length) && length > 0 && !response.headers.has("content-encoding") ? length : 0;
    let bytes;
    if (response.body) {
      const reader = response.body.getReader();
      // Fill the final buffer directly for ordinary decks. Bound the allocation based on headers alone.
      if (expected && expected <= 8 * 1024 * 1024) bytes = new Uint8Array(expected);
      const chunks = [];
      let received = 0;
      let stalled = false;
      // Keep a single watchdog alive even when many small chunks arrive together.
      const timeout = 15000;
      let deadline = performance.now() + timeout;
      function checkStall() {
        const remaining = deadline - performance.now();
        if (remaining > 0) {
          watch = setTimeout(checkStall, remaining);
          return;
        }
        stalled = true;
        reader.cancel().catch(() => {});
      }
      let watch = setTimeout(checkStall, timeout);
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (stalled) throw interrupted();
          if (done) break;
          deadline = performance.now() + timeout;
          if (expected && received + value.length > expected) {
            reader.cancel().catch(() => {});
            throw interrupted();
          }
          if (bytes) bytes.set(value, received);
          else chunks.push(value);
          received += value.length;
          if (expected) showProgress(received / expected);
        }
      } catch (error) {
        throw error.retry ? error : interrupted();
      } finally {
        clearTimeout(watch);
      }
      if (expected && received !== expected) throw interrupted();
      if (!bytes) {
        bytes = new Uint8Array(received);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.length;
        }
      }
    } else {
      try { bytes = new Uint8Array(await response.arrayBuffer()); } catch { throw interrupted(); }
    }
    if (bytes.length < 32 || String.fromCharCode(...bytes.subarray(0, 4)) !== "BWS1") throw new Error("Invalid presentation");
    return bytes;
  }

  function resetEntry() {
    pending = null;
    button.disabled = false;
    input.removeAttribute("aria-invalid");
    form.removeAttribute("aria-busy");
    status.textContent = "";
    hideProgress();
    if (!heading.hidden) setState("idle");
  }
  // how: "field" for a code or link the reader entered, "link" for a share link's code the reader chose to open, and
  // "auto" for a code saved on this device, after a share link's own code when the page came from one.
  async function unlock(value, how = "auto", startSlide = "") {
    // Once a code has opened the deck, nothing else is tried: Lock starts the page again.
    if (accessCode) return;
    const fromField = how === "field";
    const saved = savedCode();
    const given = canonicalCode(value);
    // Codes kept from a download that failed are tried again when the reader asks, not by themselves.
    const codes = [...new Set([given, saved, ...(given || how === "auto" ? [] : unopened)].filter(Boolean))];
    // With nothing to try and nothing given, whatever the page shows stays as it is.
    if (!codes.length && value === null) return;
    resetEntry();
    if (!codes.length) {
      showCodeError("Enter a 12-character code or paste this " + item + "’s share link.", fromField);
      return;
    }
    unopened = [];
    const request = { codes };
    pending = request;
    button.disabled = true;
    form.setAttribute("aria-busy", "true");
    if (!heading.hidden) {
      setState(how === "auto" ? "opening" : "busy");
      status.textContent = "Opening " + item + "…";
    }
    // Derive the preferred key during the download. A saved fallback only costs work if needed.
    keyFor(codes[0]);
    showProgress(arrived);
    let wrongCode = false;
    let opened = false;
    try {
      const payload = await loadPayload();
      if (pending !== request) return;
      // The deck is here; a key may still be on its way. The bar keeps moving meanwhile.
      showProgress(null);
      for (const code of codes) {
        if (pending !== request) return;
        let plain;
        try {
          const key = await keyFor(code);
          if (pending !== request) return;
          plain = await decrypt(payload, key);
        } catch { continue; }
        if (pending !== request) return;
        const html = new TextDecoder().decode(plain);
        if (!privatePage) {
          const paired = await loadPairedEditor();
          if (pending !== request) return;
          notePages = prepareSlides(html, paired);
        }
        // The policy must precede the author's markup. The outer doctype keeps standards mode.
        viewer.setAttribute("sandbox", "allow-scripts");
        viewer.referrerPolicy = "no-referrer";
        viewerReady = false;
        if (nav) nav.hidden = true;
        footer?.removeAttribute("data-navigation");
        accessCode = code;
        if (!heading.hidden) viewer.classList.add("is-loading");
        // The deck takes this page's address as its base. A link that has only just arrived leaves the address first,
        // and is handled with the others once its event comes (openLocation).
        stripLink();
        viewer.srcdoc = viewerPrefix() + html.replace(/^\s*<!doctype\s+html(?:\s[^>]*)?>/i, "");
        opened = true;
        // The open viewer will never try another code. Lock starts a new page.
        download = null;
        keys.clear();
        remember(code);
        input.value = "";
        input.disabled = true;
        forgetLink();
        setCodeVisible(false);
        if (!privatePage && startSlide) history.replaceState(history.state, "", location.pathname + location.search + "#" + startSlide);
        viewer.hidden = false;
        // The load event reveals the deck. Do not wait for it forever.
        clearTimeout(revealTimer);
        revealTimer = setTimeout(revealViewer, 8000);
        return;
      }
      if (request !== pending) return;
      if (saved) remember("");
      keys.clear();
      wrongCode = true;
      throw new Error("Invalid access code");
    } catch {
      if (request === pending) {
        hideProgress();
        if (!heading.hidden) setState("idle");
        if (!wrongCode) {
          unopened = codes;
          status.textContent = "The " + documentName + " could not be loaded. Check the connection and try again.";
        } else {
          // A code that proved wrong is not kept for later.
          forgetLink();
          if (fromField) showCodeError("This code doesn’t open the " + documentName + ". Check it, or paste the share link.", true);
          else if (given) {
            showCodeError("This link doesn’t open the " + documentName + ". Ask the presenter for the current one.", false);
            // The link's code the reader chose to open leaves the field, which is then ready for the current one. The
            // field takes the focus from the button, or back from wherever the try left it; if the reader has since moved
            // on, the focus stays there.
            if (how === "link") {
              input.value = "";
              if (document.activeElement === button || document.activeElement === document.body) input.focus({ preventScroll: true });
            }
          } else showCodeError("The code saved on this device no longer opens the " + documentName + ". Enter the current one.", false);
        }
      }
    } finally {
      if (request === pending) {
        pending = null;
        form.removeAttribute("aria-busy");
        // Once the deck has opened, the form takes nothing more while it loads.
        if (!opened) {
          button.disabled = false;
          // Opening from the button disables it, which takes the focus away. When the try fails, the focus comes back.
          if (how !== "auto" && document.activeElement === document.body) button.focus({ preventScroll: true });
        }
      }
    }
  }

  function submitEntry() {
    const value = input.value.trim();
    if (linkValue !== null && value === linkValue.trim()) {
      unlock(linkValue, "link");
      return;
    }
    if (!/^https?:\/\//i.test(value)) {
      unlock(value, "field");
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
    unlock(fragment.get("p") || "", "field", anchor);
  }
  // A share link fills in its code and waits for the reader to open it. Its key is derived meanwhile, so opening is quick.
  // A code cut short is not filled in: the field is left for the reader. A newer link takes over from a try under way,
  // and the focus that try took from the button comes back.
  function offerLink(value) {
    const refocus = Boolean(pending) && document.activeElement === document.body;
    resetEntry();
    setCodeVisible(false);
    const code = canonicalCode(value);
    if (!code) {
      input.value = "";
      forgetLink();
      showCodeError("Enter a 12-character code or paste this " + item + "’s share link.", false);
      if (refocus) input.focus({ preventScroll: true });
      return;
    }
    input.value = value;
    linkValue = input.value;
    linkMark = links?.mark() ?? null;
    keyFor(code);
    status.textContent = "Code filled in from the share link.";
    if (refocus) button.focus({ preventScroll: true });
  }
  // While the field holds a share link's code as it came, what is typed or pasted takes its place, wherever the caret
  // stands. A click into the field or the eye selects the code to show this.
  function linkUntouched() {
    return linkValue !== null && input.value === linkValue;
  }
  input.addEventListener("beforeinput", event => {
    if (linkUntouched() && !event.isComposing && String(event.inputType).startsWith("insert")) input.select();
  });
  // The browser places the caret once the click is over, so the selection waits for it.
  input.addEventListener("click", () => setTimeout(() => {
    if (linkUntouched() && document.activeElement === input) input.select();
  }));
  // The share link's code is opened straight from the button rather than by submitting the form, so the browser does not
  // take it for a password the reader typed and offer to save it.
  button.addEventListener("click", event => {
    if (linkValue === null || input.value !== linkValue) return;
    event.preventDefault();
    unlock(linkValue, "link");
  });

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
      if (linkUntouched()) input.select();
    });
  }
  if (rememberChoice) {
    // Consent is per document. A shared computer should not retain the next visitor's code by default.
    rememberChoice.checked = Boolean(savedCode());
    rememberChoice.addEventListener("change", () => {
      if (!rememberChoice.checked) remember("");
    });
  }

  input.addEventListener("input", event => {
    forgetLink();
    if (pending || status.hasChildNodes()) resetEntry();
    if (event.isComposing) return;
    const value = input.value;
    const added = !String(event.inputType || "").startsWith("delete");
    if (/^\s*https?:/i.test(value)) {
      // A pasted share link opens at once.
      if (event.inputType === "insertFromPaste") submitEntry();
      return;
    }
    // Group a code as xxxx-xxxx-xxxx while it is typed at the end of the field.
    const code = added ? codeCharacters(value) : "";
    if (code && input.selectionStart === value.length) {
      const plain = value.replace(/[\s\p{Dash_Punctuation}]/gu, "");
      if (code.length >= 2 && code.length < 12 && !download && !navigator.connection?.saveData) {
        loadPayload().catch(() => {});
      }
      const grouped = plain.match(/.{1,4}/gu).join("-");
      if (grouped !== value) input.value = grouped;
    }
    // Twelve valid characters are a whole code: try it without waiting for Enter.
    if (code.length === 12) submitEntry();
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    submitEntry();
  });
  // Pasting a code or a link anywhere on the locked page fills the field and opens.
  document.addEventListener("paste", event => {
    if (accessCode || heading.hidden || gate.dataset.state === "opening" || shareDialog.open) return;
    if (event.target instanceof Element && event.target.closest("input, textarea, [contenteditable]")) return;
    const text = event.clipboardData?.getData("text")?.trim();
    if (!text) return;
    event.preventDefault();
    forgetLink();
    input.value = text;
    submitEntry();
  });
  // A share link's code waits for the reader to open it, unless this device already holds a code for this page: then the
  // page opens by itself, as it does without a link, and tries the link's code first. A scanner that only loads the link
  // holds no code, so it never opens the page. Once the deck is open, a link only moves it to its slide: its code is the
  // one already open, or one that cannot open this copy. A code already being tried goes on being tried, and an address
  // with no link leaves a try under way, or codes kept after a failed download, as they are.
  function openLocation() {
    const linked = takeLinkCode();
    if (accessCode) {
      if (linked !== null) forgetLink();
      applySlideHash();
    } else if (linked === null) {
      if (linkValue === null && !pending && !unopened.length) unlock(null);
    } else if (!pending?.codes.includes(canonicalCode(linked))) {
      if (savedCode()) unlock(linked);
      else offerLink(linked);
    }
  }
  window.addEventListener("hashchange", openLocation);
  // Back to an entry of this page, a share link's code the tab has since let go leaves it.
  window.addEventListener("popstate", () => links?.kept());
  // A page the browser kept aside and shows again may still offer a code this tab has since opened, locked or replaced
  // elsewhere. It leaves the field.
  window.addEventListener("pageshow", event => {
    if (!event.persisted || linkValue === null || pending || (links?.mark() ?? null) === linkMark) return;
    links?.kept();
    input.value = "";
    linkValue = null;
    resetEntry();
    setCodeVisible(false);
  });
  // Enable the form once a submission will be handled locally.
  input.disabled = false;
  button.disabled = false;
  setState("idle");
  // Consume an early request without decrypting a new visitor's share link.
  if (window.slidesDeck) loadPayload().catch(() => { /* The next try asks again. */ });
  openLocation();
  try {
    if (sessionStorage.getItem(lockedKey)) {
      sessionStorage.removeItem(lockedKey);
      if (!accessCode && !pending) status.textContent = "Locked. This device no longer holds the code.";
    }
  } catch { /* The form is enough. */ }
})();
