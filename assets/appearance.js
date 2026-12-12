(() => {
  const root = document.documentElement;
  // Register cross-document transitions before a streaming page can be revealed.
  void getComputedStyle(root).display;
  const system = matchMedia("(prefers-color-scheme: dark)");
  const tints = document.querySelectorAll('meta[name="theme-color"]');
  const mode = () => root.dataset.theme || (system.matches ? "dark" : "light");
  function refresh() {
    const dark = mode() === "dark";
    const button = document.getElementById("theme-toggle");
    if (button) {
      button.title = dark ? "Switch to light appearance" : "Switch to dark appearance";
      button.setAttribute("aria-label", button.title);
      button.querySelector("use").setAttribute("href", dark ? "#sun" : "#moon");
    }
    for (const tint of tints) {
      tint.content = tint.dataset[mode()];
      tint.media = "";
    }
  }
  function choose(theme) {
    if (theme !== "dark" && theme !== "light") return;
    root.dataset.theme = theme;
    try { localStorage.setItem("appearance", theme); } catch { /* Only this page changes. */ }
    refresh();
  }
  function restore() {
    try {
      const saved = localStorage.getItem("appearance");
      if (saved === "dark" || saved === "light") root.dataset.theme = saved;
      else delete root.dataset.theme;
    } catch { /* Keep the local choice when storage is unavailable. */ }
    refresh();
  }
  restore();
  if (document.prerendering) document.addEventListener("prerenderingchange", restore, { once: true });
  addEventListener("pageshow", event => { if (event.persisted) restore(); });
  addEventListener("storage", event => {
    if (event.key === "appearance" || event.key === null) restore();
  });
  document.addEventListener("bixing-project:appearance", event => choose(event.detail));
  system.addEventListener("change", refresh);
  addEventListener("DOMContentLoaded", () => {
    const button = document.getElementById("theme-toggle");
    if (!button) return;
    refresh();
    button.hidden = false;
    button.addEventListener("click", () => {
      const change = () => choose(mode() === "dark" ? "light" : "dark");
      if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return change();
      if ("switching" in root.dataset) return;
      root.dataset.switching = "";
      document.startViewTransition(change).finished.finally(() => delete root.dataset.switching);
    });
  });

  // Let the browser restore its scroll position before enabling smooth jumps.
  for (const type of ["pointerdown", "keydown"]) addEventListener(type, () => { root.dataset.glide = ""; }, { once: true, capture: true });
  const carry = event => {
    if (!event.viewTransition) return;
    const covered = Boolean(document.querySelector("dialog[open]"));
    for (const figure of document.querySelectorAll('img[style*="view-transition-name"]')) {
      const box = figure.getBoundingClientRect();
      const seen = Math.min(box.bottom, innerHeight) - Math.max(box.top, 0);
      figure.toggleAttribute("data-fades", covered || seen <= box.height / 2);
    }
  };
  addEventListener("pageswap", carry);
  addEventListener("pagereveal", carry);
  if (!document.currentScript.hasAttribute("data-entrance")) return;
  if (document.referrer.startsWith(location.origin + "/") || location.hash) root.dataset.entered = "";
  try {
    if (sessionStorage.getItem("entered")) root.dataset.entered = "";
    sessionStorage.setItem("entered", "1");
  } catch { /* Without storage the entrance may play again. */ }
})();
