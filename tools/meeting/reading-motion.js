/* Paper-reading decks: optional step reveals, presenter keys and a full-screen stage mode.
   It runs after the player and only wraps the player's displaySlide(). */
(() => {
  if (typeof displaySlide !== "function" || typeof slides === "undefined" || !slides.length) return;
  const stage = document.getElementById("slides");
  // Thumbnails and review captures drive the deck with automation. They get every slide complete.
  const stepping = navigator.webdriver !== true;
  const inFrame = window.parent !== window;

  if (stage.querySelector(".rd-paramecium")) {
    const desktop = matchMedia("(min-width: 43.01rem) and (min-height: 30.01rem)");
    // Measure only the active slide, including the actual line breaks and captions.
    // Beyond the two readable sizes, leave the content intact and scrollable.
    function fit() {
      const slide = slides[current - 1];
      if (!slide?.classList.contains("rd-paramecium")) return;
      delete slide.dataset.rdFit;
      slide.removeAttribute("data-rd-overflow");
      if (!desktop.matches || !stage.clientHeight) return;
      const tooTall = () => slide.offsetHeight > stage.clientHeight + 2;
      if (tooTall()) slide.dataset.rdFit = "compact";
      if (tooTall()) slide.dataset.rdFit = "tight";
      slide.toggleAttribute("data-rd-overflow", tooTall() || slide.scrollWidth > stage.clientWidth + 2);
    }
    // Recheck after a page change, font load or a resize of the stage (e.g. the sidebar).
    document.addEventListener("bixing-notes:page", fit);
    document.fonts?.addEventListener("loadingdone", fit);
    new ResizeObserver(fit).observe(stage);
    // A codec without header dimensions or a rotated photo can differ from the estimate.
    for (const image of stage.querySelectorAll(".rd-paramecium .rd-shot > img")) {
      const measure = () => {
        if (!image.naturalHeight) return;
        const figure = image.closest(".rd-fig");
        const ratio = image.naturalWidth / image.naturalHeight;
        if (Math.abs(ratio - Number(figure.style.getPropertyValue("--ar"))) < .0001) return;
        figure.style.setProperty("--ar", String(ratio));
        if (!image.closest(".slide").hidden) fit();
      };
      if (image.complete) measure();
      else image.addEventListener("load", measure, { once: true });
    }
    fit();
  }

  // Keep the annotation layer on the picture while a phone reader pans a wide diagram.
  for (const pane of stage.querySelectorAll(".rd-paramecium:not(.cover) .rd-pane")) {
    if (!pane.querySelector("img, svg")) continue;
    const zoom = document.createElement("button");
    zoom.className = "rd-zoom";
    zoom.type = "button";
    zoom.textContent = "Enlarge figure";
    zoom.setAttribute("aria-expanded", "false");
    zoom.addEventListener("click", () => {
      const enlarged = pane.classList.toggle("evidence-scroll");
      zoom.setAttribute("aria-expanded", String(enlarged));
      zoom.textContent = enlarged ? "Fit figure" : "Enlarge figure";
      const mark = enlarged && pane.querySelector(".rd-box");
      pane.scrollLeft = mark ? mark.offsetLeft + (mark.offsetWidth - pane.clientWidth) / 2 : 0;
    });
    pane.after(zoom);
  }

  // Steps: a slide written with "steps: on" carries data-step="1", "2", … on its later sections.
  for (const slide of slides) {
    const last = Math.max(0, ...Array.from(slide.querySelectorAll("[data-step]"), part => Number(part.dataset.step) || 0));
    if (!last) continue;
    slide.dataset.steps = String(last);
    if (!stepping) continue;
    const pips = document.createElement("span");
    pips.className = "rd-pips";
    pips.setAttribute("aria-hidden", "true");
    for (let index = 0; index < last; index++) pips.append(document.createElement("i"));
    const foot = slide.querySelector(".rd-foot .rd-src");
    if (foot) foot.before(pips);
  }
  if (stepping) stage.classList.add("rd-stepping");
  const stepsOf = slide => Number(slide.dataset.steps) || 0;

  function reveal(slide, at, play) {
    slide.dataset.at = String(at);
    for (const part of slide.querySelectorAll("[data-step]")) {
      const on = (Number(part.dataset.step) || 0) <= at;
      if (on === part.classList.contains("is-on")) continue;
      part.classList.toggle("is-on", on);
      part.classList.toggle("rd-play", on && play);
    }
    slide.querySelectorAll(".rd-pips i").forEach((pip, index) => pip.classList.toggle("on", index < at));
  }

  function leave(slide) {
    if (!slide) return;
    slide.classList.remove("rd-live");
    slide.querySelectorAll(".rd-play").forEach(part => part.classList.remove("rd-play"));
  }

  // A slide entered by stepping forward starts at its first step. Any other arrival shows it complete.
  function arrive(slide, building) {
    const live = building && stepping;
    slide.classList.toggle("rd-live", live);
    reveal(slide, live ? 0 : stepsOf(slide), false);
  }

  function stepRequest() {
    const event = window.event;
    // Only a person's own key, click, swipe or toolbar message moves one step at a time.
    if (!event || !event.isTrusted) return false;
    if (event.type === "keydown") return ["ArrowRight", "ArrowLeft", "PageDown", "PageUp", " "].includes(event.key);
    if (event.type === "click") return Boolean(event.target?.closest?.("#next, #previous"));
    if (event.type === "message") return event.data?.type === "bixing-toolbar:action" && event.data.action === "step";
    return event.type === "pointerup";
  }

  const showSlide = displaySlide;
  displaySlide = function (number, acknowledge = false) {
    const from = current;
    const delta = number - from;
    const stepped = from > 0 && Math.abs(delta) === 1 && stepRequest();
    if (stepping && stepped) {
      const slide = slides[from - 1];
      const next = (Number(slide.dataset.at) || 0) + delta;
      if (next >= 0 && next <= stepsOf(slide)) {
        reveal(slide, next, true);
        return;
      }
    }
    const leaving = slides[from - 1];
    showSlide(number, acknowledge);
    if (current === from) return;
    leave(leaving);
    arrive(slides[current - 1], stepped && delta === 1);
  };

  function toggleStage() {
    if (inFrame) {
      // The page that embeds the deck owns the screen. Ask it for full screen.
      window.parent.postMessage({ type: "bixing-toolbar:fullscreen" }, "*");
      return;
    }
    const on = !document.body.classList.contains("rd-stage");
    document.body.classList.toggle("rd-stage", on);
    const root = document.documentElement;
    if (on && !document.fullscreenElement) root.requestFullscreen?.().catch(() => {});
    if (!on && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  }
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement) document.body.classList.remove("rd-stage");
  });
  // Presenter remotes send Page Down and Page Up. Space also advances. F is full screen.
  document.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const target = event.target;
    if (document.querySelector("dialog[open]") || target.isContentEditable ||
        target.closest?.("input, select, textarea, button, a, summary, video, audio")) return;
    // A table that scrolls sideways on a small screen keeps its keys.
    const region = target.closest?.(".evidence-scroll, [role='region'][tabindex]");
    if (region && region.scrollWidth > region.clientWidth + 1) return;
    if (event.key === "f" || event.key === "F") {
      event.preventDefault();
      toggleStage();
      return;
    }
    const delta = event.key === "PageDown" || (event.key === " " && !event.shiftKey) ? 1
      : event.key === "PageUp" || (event.key === " " && event.shiftKey) ? -1 : 0;
    // A slide taller than a small screen keeps these keys for scrolling.
    if (!delta || stage.scrollHeight > stage.clientHeight + 2) return;
    event.preventDefault();
    displaySlide(current + delta);
  });

  arrive(slides[current - 1], true);
})();
