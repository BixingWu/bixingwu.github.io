const root = document.documentElement;
const toggle = document.getElementById("theme-toggle");
const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const tints = document.querySelectorAll('meta[name="theme-color"]');
const narrow = window.matchMedia("(max-width: 56rem)");
const cover = document.querySelector(".cover");
let pinned = false;

function currentTheme() {
  return root.dataset.theme || (systemTheme.matches ? "dark" : "light");
}

function updateToggle() {
  const dark = currentTheme() === "dark";
  const label = dark ? "Switch to light appearance" : "Switch to dark appearance";
  toggle.setAttribute("aria-label", label);
  toggle.title = label;
  toggle.querySelector("use").setAttribute("href", dark ? "#sun" : "#moon");
  tintChrome();
}

// The browser's own chrome continues whatever is under it: the wall while a phone shows the cover, the page after.
function tintChrome() {
  const dark = currentTheme() === "dark";
  const onWall = narrow.matches && !pinned && !cover.classList.contains("plain");
  const colour = onWall ? (dark ? "#294368" : "#8ba8d0") : (dark ? "#0b0d13" : "#fbfaf7");
  for (const tint of tints) {
    tint.removeAttribute("media");
    tint.content = colour;
  }
}
narrow.addEventListener("change", tintChrome);

function switchTheme() {
  root.dataset.theme = currentTheme() === "dark" ? "light" : "dark";
  try { localStorage.setItem("appearance", root.dataset.theme); } catch { /* Keep the choice for this page. */ }
  updateToggle();
}

toggle.hidden = false;
toggle.addEventListener("click", () => {
  // The whole page changes as one picture (style.css).
  root.dataset.switching = "";
  if (!document.startViewTransition || reducedMotion.matches) {
    switchTheme();
    document.body.offsetWidth; // The new colours are set before easing returns.
    delete root.dataset.switching;
    return;
  }
  document.startViewTransition(switchTheme).finished.finally(() => delete root.dataset.switching);
});
updateToggle();
systemTheme.addEventListener("change", updateToggle);
document.addEventListener("prerenderingchange", updateToggle);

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
let markerLeft = 0;
let markerRight = 0;

function positionMarker(measure = false) {
  const focused = nav.querySelector("a:focus-visible");
  const marker = focused || hoverLink || currentLink;
  if (marker === markerLink && !measure) return;
  const track = nav.getBoundingClientRect();
  if (!track.width) return;
  const item = marker.getBoundingClientRect();
  // Relative edges keep the rule in place while the track itself resizes.
  const left = (item.left - track.left) / track.width;
  const right = (track.right - item.right) / track.width;
  let direction = left < markerLeft ? "back" : "forward";
  if (marker === markerLink) {
    const difference = Math.max(Math.abs(left - markerLeft), Math.abs(right - markerRight));
    if (difference * track.width < 0.25) return;
    direction = "align";
  }
  if (nav.dataset.direction !== direction) nav.dataset.direction = direction;
  if (!markerLink || markerLeft !== left) nav.style.setProperty("--mark-left", (left * 100).toFixed(4) + "%");
  if (!markerLink || markerRight !== right) nav.style.setProperty("--mark-right", (right * 100).toFixed(4) + "%");
  if (!markerLink) nav.dataset.marker = "";
  markerLink = marker;
  markerLeft = left;
  markerRight = right;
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
function pinBar() {
  const past = cover.getBoundingClientRect().bottom <= bar.offsetHeight + 1;
  if (past === pinned) return;
  const settled = bar.hasAttribute("data-settled");
  pinned = past;
  tintChrome();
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
bar.addEventListener("animationend", event => {
  if (event.animationName !== "bar-out" || pinned) return;
  bar.removeAttribute("data-pinned");
  bar.removeAttribute("data-leaving");
});
window.addEventListener("load", () => requestAnimationFrame(() => bar.setAttribute("data-settled", "")));

function anchorInset(section) {
  return parseFloat(getComputedStyle(section).scrollMarginTop) || 0;
}

function updateNavigation() {
  const scroll = Math.max(0, window.scrollY);
  pinBar();
  const threshold = bar.offsetHeight + 24;
  const limit = Math.max(0, root.scrollHeight - innerHeight);
  const atEnd = scroll > 0 && Math.ceil(scroll) >= limit - 2;
  let active = 0;
  sections.forEach((section, index) => {
    if (section.getBoundingClientRect().top <= threshold) active = index;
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
    const section = sections[active];
    const top = scroll + section.getBoundingClientRect().top - anchorInset(section);
    if (Math.abs(scroll - Math.max(0, Math.min(top, limit))) < 2) {
      // Several anchors may share the bottom pixel. Keep the chosen one only there.
      bottomLink = atEnd ? destination : null;
      resizedBottomScroll = null;
      destination = null;
    }
  }
  if (currentLink !== links[active]) {
    currentLink.removeAttribute("aria-current");
    currentLink = links[active];
    currentLink.setAttribute("aria-current", "location");
  }
  positionMarker();
  scheduled = false;
}

function scheduleNavigation() {
  if (!scheduled) {
    scheduled = true;
    requestAnimationFrame(updateNavigation);
  }
}
window.addEventListener("scroll", scheduleNavigation, { passive: true });
window.addEventListener("resize", () => {
  if (bottomLink) {
    const section = sections[links.indexOf(bottomLink)];
    const top = section.getBoundingClientRect().top;
    const remaining = root.scrollHeight - innerHeight - scrollY;
    // Keep the explicit choice at this exact position if resizing leaves it visible and still clamped.
    resizedBottomScroll = top < innerHeight && top - anchorInset(section) >= remaining ? scrollY : null;
  }
  alignMarker();
  scheduleNavigation();
});
window.addEventListener("load", scheduleNavigation);
function followHash() {
  bottomLink = null;
  destination = links.find(link => link.hash === location.hash) || null;
  scheduleNavigation();
}
window.addEventListener("hashchange", followHash);
function resumeScrollTracking() {
  bottomLink = null;
  destination = null;
  hoverLink = null;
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
nav.addEventListener("focusout", scheduleNavigation);
reducedMotion.addEventListener("change", scheduleNavigation);
followHash();

// Reveal entries once as they scroll into view. Anything already on screen stays put, and so does a page the
// browser puts back where the reader left it (going back, reloading, opening a section): this script runs before
// that scroll is restored, when everything there would still look off-screen.
const arrival = performance.getEntriesByType?.("navigation")[0]?.type;
const restored = arrival === "back_forward" || arrival === "reload" || Boolean(location.hash);
if ("IntersectionObserver" in window && !reducedMotion.matches && !restored) {
  const revealer = new IntersectionObserver(entries => {
    const arriving = entries.filter(entry => entry.isIntersecting)
      .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
    arriving.forEach((entry, index) => {
      // Entries that arrive together follow one another by a beat.
      entry.target.style.setProperty("--delay", `${Math.min(index, 3) * 70}ms`);
      entry.target.classList.add("is-visible");
      revealer.unobserve(entry.target);
    });
  }, { rootMargin: "0px 0px -6% 0px", threshold: 0.08 });
  for (const element of document.querySelectorAll(".works > h2, .paper, .contribution, .experience > h2, .placement")) {
    if (element.getBoundingClientRect().top < innerHeight * 0.94) continue;
    element.classList.add("reveal");
    revealer.observe(element);
  }
}

const dialog = document.getElementById("figure-dialog");
if (dialog && typeof dialog.showModal === "function") {
  const image = document.getElementById("figure-detail");
  const original = document.getElementById("figure-original");
  const source = document.getElementById("figure-source");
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

  function animateFigure(thumb, returning = false) {
    if (reducedMotion.matches || typeof dialog.animate !== "function") return null;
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

  function closeFigure() {
    if (!dialog.open || closing) return;
    closing = true;
    dialog.setAttribute("data-closing", "");
    if (reducedMotion.matches) {
      dialog.close();
      return;
    }
    if (motion) {
      if (!motion.currentTime) {
        dialog.close();
        return;
      }
      motion.reverse();
    } else {
      motion = animateFigure(bitmapBounds(opener.querySelector("img")), true);
    }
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
    if (link.dataset.srcset) { ahead.sizes = figureSizes; ahead.srcset = link.dataset.srcset; }
    ahead.src = link.href;
  }
  const frugal = Boolean(navigator.connection?.saveData);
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
      clearMotion();
      opener = link;
      closing = false;
      dialog.removeAttribute("data-closing");
      const thumbnail = link.querySelector("img");
      const thumb = bitmapBounds(thumbnail);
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
      root.style.setProperty("--scrollbar", `${innerWidth - root.clientWidth}px`);
      dialog.showModal();
      close.focus({ preventScroll: true });
      motion = animateFigure(thumb);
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
