(() => {
  const root = document.documentElement;
  const theme = document.getElementById("theme-toggle");
  if (theme) {
    const system = matchMedia("(prefers-color-scheme: dark)");
    const dark = () => root.dataset.theme ? root.dataset.theme === "dark" : system.matches;
    function updateThemeButton() {
      const label = dark() ? "Switch to light appearance" : "Switch to dark appearance";
      theme.title = label;
      theme.setAttribute("aria-label", label);
      theme.querySelector("use")?.setAttribute("href", dark() ? "#sun" : "#moon");
    }
    function switchTheme() {
      const mode = dark() ? "light" : "dark";
      root.dataset.theme = mode;
      try { localStorage.setItem("appearance", mode); } catch { /* Keep this page's choice. */ }
      // The browser's chrome follows the choice.
      for (const tint of document.querySelectorAll('meta[name="theme-color"]')) {
        if (tint.dataset[mode]) tint.content = tint.dataset[mode];
        tint.media = tint.media.includes("max-width") ? "(max-width: 56rem)" : "";
      }
      updateThemeButton();
    }
    theme.addEventListener("click", () => {
      // The whole page changes as one picture (style.css).
      root.dataset.switching = "";
      if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) {
        switchTheme();
        document.body.offsetWidth; // The new colours are set before easing returns.
        delete root.dataset.switching;
        return;
      }
      document.startViewTransition(switchTheme).finished.finally(() => delete root.dataset.switching);
    });
    system.addEventListener("change", updateThemeButton);
    document.addEventListener("prerenderingchange", updateThemeButton);
    updateThemeButton();
    theme.hidden = false;
  }

  const paper = document.querySelector(".paper-body");
  if (!paper) return;

  const contents = document.getElementById("paper-contents");
  if (contents) {
    const narrow = matchMedia("(max-width: 54rem)");
    const summary = contents.querySelector("summary");
    const locationLabel = summary.querySelector(".contents-location");
    const sections = [...contents.querySelectorAll('a[href^="#"]')].map(link => ({
      link, target: document.getElementById(decodeURIComponent(link.hash.slice(1))),
    })).filter(section => section.target);
    let current;
    let pending = 0;
    function locateSection() {
      pending = 0;
      const line = narrow.matches ? summary.offsetHeight + 24 : 64;
      let next;
      for (const section of sections) {
        if (!section.target.getClientRects().length) continue;
        if (section.target.getBoundingClientRect().top > line) break;
        next = section;
      }
      if (window.scrollY + root.clientHeight >= root.scrollHeight - 2) next = sections.at(-1);
      if (current === next) return;
      current?.link.removeAttribute("aria-current");
      next?.link.setAttribute("aria-current", "location");
      if (locationLabel) locationLabel.textContent = next?.link.textContent.trim() || "";
      current = next;
    }
    function queueLocation() {
      if (!pending) pending = requestAnimationFrame(locateSection);
    }
    const setContents = () => { contents.open = !narrow.matches; queueLocation(); };
    contents.classList.add("interactive-contents");
    setContents();
    narrow.addEventListener("change", setContents);
    window.addEventListener("scroll", queueLocation, { passive: true });
    window.addEventListener("resize", queueLocation);
    window.addEventListener("pageshow", queueLocation);
    paper.addEventListener("toggle", queueLocation, true);
    contents.addEventListener("toggle", () => {
      if (!narrow.matches || !contents.open || !current) return;
      const group = current.link.closest(".contents-appendices");
      if (group) group.open = true;
      const list = contents.querySelector("ol");
      const linkTop = current.link.getBoundingClientRect().top - list.getBoundingClientRect().top;
      if (linkTop < 0 || linkTop + current.link.offsetHeight > list.clientHeight) {
        list.scrollTop += linkTop - (list.clientHeight - current.link.offsetHeight) / 2;
      }
    });
    contents.addEventListener("click", event => {
      if (narrow.matches && ordinaryClick(event) && event.target.closest('a[href^="#"]')) contents.open = false;
    });
    document.addEventListener("pointerdown", event => {
      if (narrow.matches && contents.open && !contents.contains(event.target)) contents.open = false;
    });
    document.addEventListener("focusin", event => {
      if (narrow.matches && contents.open && !contents.contains(event.target)) contents.open = false;
    });
    contents.addEventListener("keydown", event => {
      if (event.key === "Escape" && narrow.matches && contents.open) {
        contents.open = false;
        summary.focus();
      }
    });
  }

  // A paper opened at its start is set only as far as the reader has come (paper-content.css). The rest is set
  // while they are idle, a few blocks at a time, so the page soon has its true length and the scroll bar its true
  // size. It waits for the paper's type, which would otherwise set the whole paper over again as it arrives; the
  // type for passages not yet set is asked for once the page has loaded, so it does not hold up what is in view.
  // Until then a jump is made at once rather than glided (style.css).
  if (root.hasAttribute("data-deferred")) {
    const blocks = paper.querySelectorAll(".ltx_p, .ltx_bibitem, figure, table.ltx_equation, table.ltx_equationgroup");
    const idle = window.requestIdleCallback || (callback => setTimeout(() => callback({ timeRemaining: () => 6 }), 40));
    const askForType = () => new Promise(done => idle(() => {
      // Formulas are set in their own face, and ask nothing of the paper's.
      let text = "";
      const walker = document.createTreeWalker(paper, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
        node => node.nodeName === "math" ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT);
      for (let node; (node = walker.nextNode());) if (node.nodeType === Node.TEXT_NODE) text += node.data;
      document.fonts.load("1em Newsreader", text).then(done, done);
    }));
    let next = 0;
    const setSome = deadline => {
      while (next < blocks.length && deadline.timeRemaining() > 3) {
        for (const end = Math.min(next + 12, blocks.length); next < end; next++) blocks[next].setAttribute("data-set", "");
        void paper.offsetHeight; // Laid out here, in the idle time, rather than in the next frame.
      }
      if (next < blocks.length) return idle(setSome);
      root.removeAttribute("data-deferred");
      for (const block of blocks) block.removeAttribute("data-set");
    };
    addEventListener("load", () => askForType().then(() => document.fonts.ready).then(() => idle(setSome)));
  }

  function revealFragment() {
    let id;
    try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
    const target = document.getElementById(id);
    if (!target || !paper.contains(target)) return;
    let opened = false;
    for (let parent = target.parentElement; parent && parent !== paper; parent = parent.parentElement) {
      if (parent.tagName === "DETAILS" && !parent.open) {
        parent.open = true;
        opened = true;
      }
    }
    if (opened) target.scrollIntoView({ block: "start", behavior: "instant" });
  }
  revealFragment();
  window.addEventListener("hashchange", revealFragment);

  function ordinaryClick(event) {
    return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
  }
  for (const paragraph of paper.querySelectorAll(".ltx_para[id], p[id]")) {
    if (paragraph.tagName === "P" && paragraph.closest(".ltx_para[id]")) continue;
    const link = document.createElement("a");
    link.className = "paragraph-link";
    link.href = "#" + encodeURIComponent(paragraph.id);
    link.textContent = "¶";
    link.title = "Copy link to this paragraph";
    link.setAttribute("aria-label", link.title);
    paragraph.append(link);
  }

  const status = document.createElement("span");
  status.className = "reader-status";
  status.setAttribute("role", "status");
  document.body.append(status);
  let markedControl = null;
  let resetStatus;
  function announce(control, message) {
    clearTimeout(resetStatus);
    if (markedControl) delete markedControl.dataset.copied;
    markedControl = control;
    if (control) control.dataset.copied = "";
    status.textContent = message;
    resetStatus = setTimeout(() => {
      if (markedControl) delete markedControl.dataset.copied;
      markedControl = null;
      status.textContent = "";
    }, 2000);
  }

  async function copyText(value) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      const active = document.activeElement;
      const field = document.createElement("textarea");
      field.value = value;
      field.readOnly = true;
      field.tabIndex = -1;
      field.style.cssText = "position:fixed;inset:0 auto auto 0;opacity:0;pointer-events:none";
      document.body.append(field);
      field.select();
      let copied = false;
      try { copied = document.execCommand("copy"); } catch { /* The caller offers a manual alternative. */ }
      field.remove();
      active?.focus({ preventScroll: true });
      return copied;
    }
  }

  paper.addEventListener("click", async event => {
    const link = event.target.closest("a.paragraph-link");
    if (!link || !ordinaryClick(event)) return;
    event.preventDefault();
    if (await copyText(link.href)) announce(link, "Paragraph link copied.");
    else {
      location.hash = link.hash;
      announce(null, "Copy the paragraph link from the address bar.");
    }
  });

  const bibtex = document.getElementById("paper-bibtex");
  const bibtexButton = document.getElementById("copy-bibtex");
  if (bibtex && bibtexButton) {
    bibtexButton.hidden = false;
    bibtexButton.addEventListener("click", async () => {
      if (await copyText(bibtex.textContent.trim())) announce(bibtexButton, "BibTeX copied.");
      else {
        const details = bibtex.closest("details");
        if (details) details.open = true;
        const range = document.createRange();
        range.selectNodeContents(bibtex);
        const selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        announce(null, "BibTeX selected. Use your device’s copy command.");
      }
    });
  }

  const dialog = document.getElementById("reader-figure");
  const image = dialog?.querySelector("img");
  const close = dialog?.querySelector("[data-close-figure]");
  if (!image || !close || typeof dialog.showModal !== "function") return;
  const caption = dialog.querySelector("[data-figure-caption]");
  const original = dialog.querySelector("[data-original-figure]");
  const zoom = dialog.querySelector("[data-zoom-figure]");
  const stage = document.getElementById("reader-figure-stage");
  function fitFigure() {
    if (!stage || !zoom) return;
    stage.removeAttribute("tabindex");
    stage.removeAttribute("data-enlarged");
    image.style.removeProperty("width");
    stage.scrollTo(0, 0);
    zoom.textContent = "Zoom in";
  }
  if (stage && zoom) {
    zoom.addEventListener("click", () => {
      if (stage.hasAttribute("data-enlarged")) { fitFigure(); return; }
      const width = image.getBoundingClientRect().width;
      if (!width) return;
      image.style.width = Math.ceil(width * 2) + "px";
      stage.setAttribute("data-enlarged", "");
      stage.tabIndex = 0;
      zoom.textContent = "Fit image";
    });
  }
  // As on the front page, a figure grows out of its place in the paper and returns to it. The preview already on the
  // page sets the enlargement's size at once; the original takes its place when it has arrived.
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let opener;
  let motion = null;
  let closing = false;
  function animateFigure(thumb, returning = false) {
    if (still.matches || typeof dialog.animate !== "function") return null;
    const frame = dialog.getBoundingClientRect();
    const full = image.getBoundingClientRect();
    if (!thumb.width || !thumb.height || !full.width || !full.height) return null;
    const left = full.left - frame.left;
    const top = full.top - frame.top;
    const scale = thumb.width / full.width;
    const small = {
      transform: `translate(${thumb.left - frame.left - left * scale}px, ${thumb.top - frame.top - top * scale}px) scale(${scale})`,
      clipPath: `inset(${top}px ${frame.width - left - full.width}px ${frame.height - top - full.height}px ${left}px)`,
      opacity: 0
    };
    const large = { transform: "none", clipPath: "inset(-6rem)", opacity: 1 };
    const handoff = { offset: returning ? .95 : .05, opacity: 1 };
    return dialog.animate(returning ? [large, handoff, small] : [small, handoff, large], {
      duration: returning ? 280 : 350,
      easing: returning ? "cubic-bezier(.30,.08,.28,1)" : "cubic-bezier(.24,.08,.20,1)",
      fill: "both"
    });
  }
  function clearMotion() {
    motion?.cancel();
    motion = null;
  }
  function closeFigure() {
    if (!dialog.open || closing) return;
    closing = true;
    dialog.setAttribute("data-closing", "");
    if (motion) {
      // Closed before it had begun to open, it simply goes.
      if (!motion.currentTime) return dialog.close();
      motion.reverse();
    } else {
      const thumbnail = opener?.querySelector("img");
      // An enlargement that has been zoomed into no longer matches its figure: it simply fades.
      if (thumbnail && !stage?.hasAttribute("data-enlarged")) motion = animateFigure(thumbnail.getBoundingClientRect(), true);
      else if (!still.matches && typeof dialog.animate === "function") motion = dialog.animate({ opacity: [1, 0] }, { duration: 180, easing: "ease-in", fill: "both" });
    }
    if (motion) motion.onfinish = () => dialog.close();
    else dialog.close();
  }
  const article = paper.closest(".reader-article") || paper;
  // The original is fetched once the reader shows they mean to open a figure (a moment's hover or focus, or the press
  // of a mouse), so it is there to take the preview's place as the enlargement grows. A finger is not read this way:
  // it lands on a figure as often to scroll past it as to open it.
  const fetched = new Set();
  const fetchAhead = link => {
    if (!link || fetched.has(link.href)) return;
    fetched.add(link.href);
    new Image().src = link.href;
  };
  const frugal = Boolean(navigator.connection?.saveData);
  let intent = 0;
  const soon = event => {
    const link = event.target.closest?.("a[data-figure-zoom]");
    clearTimeout(intent);
    if (link && !frugal) intent = setTimeout(() => fetchAhead(link), 200);
  };
  article.addEventListener("pointerover", event => { if (event.pointerType === "mouse") soon(event); });
  article.addEventListener("focusin", soon);
  article.addEventListener("pointerout", () => clearTimeout(intent));
  article.addEventListener("pointerdown", event => {
    if (event.pointerType === "mouse") fetchAhead(event.target.closest?.("a[data-figure-zoom]"));
  });
  article.addEventListener("click", event => {
    const link = event.target.closest("a[data-figure-zoom]");
    if (!link || !ordinaryClick(event) || dialog.open) return;
    event.preventDefault();
    clearMotion();
    closing = false;
    dialog.removeAttribute("data-closing");
    opener = link;
    const thumbnail = link.querySelector("img");
    const thumb = thumbnail?.getBoundingClientRect();
    image.alt = thumbnail?.alt || "Enlarged figure";
    image.src = (thumbnail?.naturalWidth && thumbnail.currentSrc) || link.href;
    if (image.src !== link.href) {
      const full = new Image();
      full.src = link.href;
      full.decode().then(() => { if (opener === link) image.src = link.href; }, () => {});
    }
    if (original) original.href = link.href;
    const figure = link.closest("figure");
    if (caption) {
      // The caption comes along as the paper sets it, formulas and all. A copy keeps no ids and leads nowhere.
      const source = figure?.querySelector(figure.classList.contains("overview-figure") ? "figcaption > span" : "figcaption");
      const copy = source?.cloneNode(true);
      copy?.querySelectorAll("[id]").forEach(node => node.removeAttribute("id"));
      copy?.querySelectorAll("a[href]").forEach(node => node.removeAttribute("href"));
      caption.replaceChildren(...(copy?.childNodes ?? []));
    }
    fitFigure();
    root.style.setProperty("--scrollbar", `${innerWidth - root.clientWidth}px`);
    dialog.showModal();
    close.focus({ preventScroll: true });
    if (thumb) motion = animateFigure(thumb);
    if (motion) motion.onfinish = clearMotion;
  });
  close.addEventListener("click", closeFigure);
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    closeFigure();
  });
  function onBackdrop(event) {
    if (event.target !== dialog) return false;
    const box = dialog.getBoundingClientRect();
    return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
  }
  let pressedBackdrop = false;
  dialog.addEventListener("pointerdown", event => { pressedBackdrop = event.isPrimary && onBackdrop(event); });
  dialog.addEventListener("click", event => {
    if (pressedBackdrop && onBackdrop(event)) closeFigure();
    pressedBackdrop = false;
  });
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    clearMotion();
    dialog.removeAttribute("data-closing");
    closing = false;
    if (document.activeElement === document.body) opener?.focus({ preventScroll: true });
    opener = null;
  });
  still.addEventListener("change", () => {
    if (!still.matches || !motion) return;
    clearMotion();
    if (closing) dialog.close();
  });
})();
