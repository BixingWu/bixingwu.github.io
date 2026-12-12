const root = document.documentElement;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const arrival = performance.getEntriesByType?.("navigation")[0]?.type;
const returning = arrival === "back_forward" || arrival === "reload";
let pinned = false;

const nav = document.querySelector("nav");
const links = Array.from(nav.querySelectorAll("a"));
const sections = links.map(link => document.querySelector(link.hash));
const bar = document.querySelector(".site-bar");
let scheduled = false;
let currentLink = links[0];
let hoverLink = null;
let destination = null;
let bottomLink = null;
let resizedBottomScroll = null;
let markerLink = null;

function positionMarker(measure = false) {
  const focused = nav.querySelector("a:focus-visible");
  const marker = focused || hoverLink || currentLink;
  if (marker === markerLink && !measure) return;
  const track = nav.getBoundingClientRect();
  if (!track.width) return;
  const item = marker.getBoundingClientRect();
  // A fixed-width rule can travel and resize entirely on the compositor.
  const pad = parseFloat(getComputedStyle(marker).paddingLeft);
  nav.toggleAttribute("data-aligning", marker === markerLink);
  nav.style.setProperty("--mark-left", (item.left - track.left + pad) + "px");
  nav.style.setProperty("--mark-scale", (item.width - 2 * pad) / track.width);
  if (!markerLink) nav.dataset.marker = "";
  markerLink = marker;
}

const alignMarker = () => positionMarker(true);
if ("ResizeObserver" in window) {
  const markerResize = new ResizeObserver(alignMarker);
  markerResize.observe(nav);
  for (const link of links) markerResize.observe(link);
} else {
  document.fonts?.addEventListener("loadingdone", alignMarker);
}

// The bar scrolls away with the cover. Once the cover has passed it comes back pinned, with the name in it.
function pinBar(past) {
  if (past === pinned) return;
  const settled = bar.hasAttribute("data-settled");
  pinned = past;
  if (past) {
    bar.removeAttribute("data-leaving");
    // A page that loads part-way down already has its bar.
    bar.setAttribute("data-pinned", settled ? "" : "instant");
  } else if (!settled || reducedMotion.matches) {
    bar.removeAttribute("data-pinned");
  } else {
    bar.setAttribute("data-leaving", "");
  }
}
function finishBarExit(event) {
  if (event.animationName !== "bar-out" || pinned) return;
  bar.removeAttribute("data-pinned");
  bar.removeAttribute("data-leaving");
}
bar.addEventListener("animationend", finishBarExit);
bar.addEventListener("animationcancel", finishBarExit);
window.addEventListener("load", () => requestAnimationFrame(() => bar.setAttribute("data-settled", "")));

// Section positions change with the layout (fonts, zoom, viewport), not with each scroll tick.
let bounds;
function measureSections() {
  const barHeight = bar.offsetHeight;
  const tops = sections.map(section => section.getBoundingClientRect().top + scrollY);
  const targets = sections.map((section, i) => tops[i] - (parseFloat(getComputedStyle(section).scrollMarginTop) || 0));
  const limit = Math.max(0, root.scrollHeight - innerHeight);
  // Pin at the same pixel the browser lands on, including the anchor's scroll margin.
  const publications = targets[1];
  return {
    pinAt: (limit > barHeight ? Math.min(publications, limit) : publications) - 1,
    threshold: barHeight + 24,
    limit,
    tops, targets
  };
}

function updateNavigation() {
  const scroll = Math.max(0, window.scrollY);
  if (!bounds || !("ResizeObserver" in window)) bounds = measureSections();
  const { pinAt, threshold, limit, tops, targets } = bounds;
  const atEnd = scroll > 0 && Math.ceil(scroll) >= limit - 2;
  let active = 0;
  tops.forEach((top, index) => {
    if (top <= scroll + threshold) active = index;
  });
  if (atEnd || (bottomLink && scroll === resizedBottomScroll)) {
    active = bottomLink ? links.indexOf(bottomLink) : links.length - 1;
  } else {
    bottomLink = null;
  }
  // When the whole page fits, all anchors share the same scroll position.
  if (!limit) active = Math.max(0, links.findIndex(link => link.hash === location.hash));
  if (destination) {
    // A native smooth scroll may pass another section on the way to the clicked anchor.
    active = links.indexOf(destination);
    if (Math.abs(scroll - Math.max(0, Math.min(targets[active], limit))) < 2) {
      // Several anchors may share the bottom pixel. Keep the chosen one only there.
      bottomLink = atEnd ? destination : null;
      resizedBottomScroll = null;
      destination = null;
    }
  }
  if (currentLink !== links[active]) {
    const previous = currentLink;
    currentLink = links[active];
    positionMarker();
    previous.removeAttribute("aria-current");
    currentLink.setAttribute("aria-current", "location");
  }
  pinBar(scroll >= pinAt);
  scheduled = false;
}

function scheduleNavigation() {
  if (!scheduled) {
    scheduled = true;
    requestAnimationFrame(updateNavigation);
  }
}
window.addEventListener("scroll", scheduleNavigation, { passive: true });
function layoutChanged() {
  bounds = null;
  scheduleNavigation();
}
if ("ResizeObserver" in window) {
  const layout = new ResizeObserver(layoutChanged);
  for (const element of [document.body, bar, ...sections]) layout.observe(element);
}
window.addEventListener("resize", () => {
  bounds = measureSections();
  if (bottomLink) {
    const index = links.indexOf(bottomLink);
    // Keep the explicit choice at this exact position if resizing leaves it visible and still clamped.
    resizedBottomScroll = bounds.tops[index] < scrollY + innerHeight && bounds.targets[index] >= bounds.limit ? scrollY : null;
  }
  alignMarker();
  scheduleNavigation();
});
window.addEventListener("pageshow", layoutChanged);
function followHash() {
  bottomLink = null;
  destination = links.find(link => link.hash === location.hash) || null;
  scheduleNavigation();
}
window.addEventListener("hashchange", followHash);
// A history restoration or an interrupted glide can stop short of the anchor.
document.addEventListener("scrollend", () => {
  if (!destination) return;
  updateNavigation();
  destination = null;
  scheduleNavigation();
});
function resumeScrollTracking() {
  if (!destination && !bottomLink && !hoverLink) return;
  bottomLink = null;
  destination = null;
  if (hoverLink) { hoverLink = null; positionMarker(); }
  scheduleNavigation();
}
window.addEventListener("wheel", resumeScrollTracking, { passive: true });
window.addEventListener("touchmove", resumeScrollTracking, { passive: true });
window.addEventListener("keydown", event => {
  if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) resumeScrollTracking();
});
nav.addEventListener("click", event => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  destination = event.target.closest("a");
  scheduleNavigation();
});
nav.addEventListener("pointerover", event => {
  if (event.pointerType === "touch") return;
  hoverLink = event.target.closest("a");
  positionMarker();
});
nav.addEventListener("pointerleave", () => { hoverLink = null; positionMarker(); });
nav.addEventListener("focusin", () => positionMarker());
nav.addEventListener("focusout", () => requestAnimationFrame(() => positionMarker()));
reducedMotion.addEventListener("change", scheduleNavigation);
if (returning) scheduleNavigation();
else followHash();

// The seals are detailed SVGs. Load them together just before the experience section arrives.
const experience = document.getElementById("experience");
let seals;
function loadSeals() {
  seals?.disconnect();
  for (const slot of experience.querySelectorAll("[data-logo]")) {
    const img = new Image(56, 56);
    img.alt = "";
    img.decoding = "async";
    img.src = slot.dataset.logo;
    slot.removeAttribute("data-logo");
    slot.replaceChildren(img);
  }
}
if ("IntersectionObserver" in window && location.hash !== "#experience") {
  seals = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) loadSeals();
  }, { rootMargin: "420px 0px" });
  seals.observe(experience);
  nav.querySelector('a[href="#experience"]').addEventListener("click", loadSeals, { once: true });
  window.addEventListener("beforeprint", loadSeals, { once: true });
} else loadSeals();

// Reveal entries once as they scroll into view. Anything already on screen stays put, and so does a page the
// browser puts back where the reader left it (going back, reloading, opening a section): this script runs before
// that scroll is restored, when everything there would still look off-screen.
const restored = returning || Boolean(location.hash);
if ("IntersectionObserver" in window && !reducedMotion.matches && !restored) {
  const revealer = new IntersectionObserver(entries => {
    const arriving = entries.filter(entry => entry.isIntersecting)
      .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
    arriving.forEach((entry, index) => {
      // Entries that arrive together follow one another by a beat.
      entry.target.style.setProperty("--delay", `${Math.min(index, 3) * 45}ms`);
      entry.target.classList.add("reveal");
      revealer.unobserve(entry.target);
    });
  }, { rootMargin: "0px 0px 32px 0px" });
  for (const element of document.querySelectorAll(".works > h2, .paper, .contribution, .experience > h2, .placement")) {
    if (element.getBoundingClientRect().top < innerHeight) continue;
    revealer.observe(element);
  }
}

const dialog = document.getElementById("figure-dialog");
if (dialog && typeof dialog.showModal === "function") {
  const image = document.getElementById("figure-detail");
  const original = document.getElementById("figure-original");
  const source = document.getElementById("figure-source");
  const stage = document.getElementById("figure-stage");
  const zoom = document.getElementById("figure-zoom");
  const close = document.getElementById("figure-close");
  const title = document.getElementById("figure-dialog-title");
  let opener = null;
  let motion = null;
  let closing = false;
  let pressedBackdrop = false;

  function bitmapBounds(img) {
    const box = img.getBoundingClientRect();
    const ratio = Number(img.getAttribute("width")) / Number(img.getAttribute("height"));
    if (!Number.isFinite(ratio) || ratio <= 0) return box;
    const width = Math.min(box.width, box.height * ratio);
    const height = width / ratio;
    return { width, height, left: box.left + (box.width - width) / 2, top: box.top + (box.height - height) / 2 };
  }

  const canAnimate = () => !reducedMotion.matches && typeof dialog.animate === "function";
  function animateFigure(thumb, returning = false) {
    const frame = dialog.getBoundingClientRect();
    const full = bitmapBounds(image);
    if (!thumb.width || !thumb.height || !full.width || !full.height) return null;
    const left = full.left - frame.left;
    const top = full.top - frame.top;
    const scale = thumb.width / full.width;
    const x = thumb.left - frame.left - left * scale;
    const y = thumb.top - frame.top - top * scale;
    const small = {
      transform: `translate(${x}px, ${y}px) scale(${scale})`,
      clipPath: `inset(${top}px ${frame.width - left - full.width}px ${frame.height - top - full.height}px ${left}px)`,
      opacity: 0
    };
    // Allow the panel shadow to appear as its frame opens around the figure.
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

  function revealOriginal() {
    image.style.visibility = "";
    original.style.backgroundImage = "";
  }
  image.addEventListener("load", revealOriginal);

  function setZoom(enlarged) {
    stage.toggleAttribute("data-enlarged", enlarged);
    zoom.title = enlarged ? "Fit image" : "Zoom in";
    zoom.setAttribute("aria-label", zoom.title);
    if (enlarged) {
      stage.tabIndex = 0;
      // Request the extra pixels only after the reader asks for them.
      if (image.srcset) image.sizes = "min(142rem, 200vw - 4rem)";
    } else {
      stage.removeAttribute("tabindex");
      stage.scrollTo(0, 0);
    }
  }
  zoom.addEventListener("click", () => {
    if (closing) return;
    clearMotion();
    setZoom(!stage.hasAttribute("data-enlarged"));
  });

  function closeFigure() {
    if (!dialog.open || closing) return;
    closing = true;
    if (!canAnimate()) {
      dialog.close();
      return;
    }
    if (motion) {
      if (!motion.currentTime) {
        dialog.close();
        return;
      }
      motion.reverse();
    } else if (stage.hasAttribute("data-enlarged")) {
      // A panned detail no longer matches the thumbnail's bounds.
      motion = dialog.animate({ opacity: [1, 0] }, { duration: 180, easing: "ease-in", fill: "both" });
    } else {
      motion = animateFigure(bitmapBounds(opener.querySelector("img")), true);
    }
    dialog.setAttribute("data-closing", "");
    if (motion) motion.onfinish = () => dialog.close();
    else dialog.close();
  }

  // The enlargement is drawn from whichever size fills it on this screen (the original on a sharp, wide one); the
  // original itself stays a press away. It is fetched once the visitor shows they mean to open the figure (a moment's
  // hover or focus, or the press of a mouse), so it is sharp by the time it has grown into place. A finger is not
  // read this way: it lands on a figure as often to scroll past it as to open it.
  const figureSizes = "min(71rem, 100vw - 2rem)";
  const fetched = new WeakSet();
  function fetchAhead(link) {
    if (fetched.has(link)) return;
    fetched.add(link);
    const ahead = new Image();
    ahead.fetchPriority = "low";
    if (link.dataset.srcset) { ahead.sizes = figureSizes; ahead.srcset = link.dataset.srcset; }
    ahead.src = link.href;
  }
  const frugal = navigator.connection?.saveData || /2g|3g/.test(navigator.connection?.effectiveType);
  let intent = 0;
  document.querySelectorAll(".figure-link").forEach(link => {
    const soon = () => { clearTimeout(intent); if (!frugal) intent = setTimeout(() => fetchAhead(link), 200); };
    const never = () => clearTimeout(intent);
    link.addEventListener("pointerenter", event => { if (event.pointerType === "mouse") soon(); });
    link.addEventListener("focus", soon);
    link.addEventListener("pointerleave", never);
    link.addEventListener("blur", never);
    link.addEventListener("pointerdown", event => { if (event.pointerType === "mouse") fetchAhead(link); });
    link.addEventListener("click", event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (dialog.open) return;
      never();
      const thumbnail = link.querySelector("img");
      const thumb = canAnimate() && bitmapBounds(thumbnail);
      const scrollbar = innerWidth - root.clientWidth;
      clearMotion();
      opener = link;
      setZoom(false);
      closing = false;
      dialog.removeAttribute("data-closing");
      image.width = Number(thumbnail.getAttribute("width")) || thumbnail.naturalWidth;
      image.height = Number(thumbnail.getAttribute("height")) || thumbnail.naturalHeight;
      original.style.backgroundImage = `url("${thumbnail.currentSrc || thumbnail.src}")`;
      image.style.visibility = "hidden";
      if (link.dataset.srcset) { image.sizes = figureSizes; image.srcset = link.dataset.srcset; }
      else image.removeAttribute("srcset");
      image.src = link.href;
      if (image.complete && image.naturalWidth) revealOriginal();
      image.alt = thumbnail.alt;
      original.href = link.href;
      source.href = link.dataset.source;
      source.textContent = link.dataset.sourceLabel || "View in paper";
      title.textContent = link.dataset.label || link.dataset.paper;
      link.focus({ preventScroll: true });
      root.style.setProperty("--scrollbar", `${scrollbar}px`);
      dialog.showModal();
      close.focus({ preventScroll: true });
      if (thumb) motion = animateFigure(thumb);
      if (motion) motion.onfinish = clearMotion;
    });
  });
  close.addEventListener("click", closeFigure);
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    closeFigure();
  });
  function isBackdrop(event) {
    if (event.target !== dialog) return false;
    const box = dialog.getBoundingClientRect();
    return event.clientX < box.left || event.clientX > box.right ||
      event.clientY < box.top || event.clientY > box.bottom;
  }
  dialog.addEventListener("pointerdown", event => {
    pressedBackdrop = event.isPrimary && isBackdrop(event);
  });
  dialog.addEventListener("click", event => {
    if (pressedBackdrop && isBackdrop(event)) closeFigure();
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
  reducedMotion.addEventListener("change", () => {
    if (!reducedMotion.matches || !motion) return;
    clearMotion();
    if (closing) dialog.close();
  });
}
