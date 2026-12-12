// Returning from a locked page carries its title back to the directory.
addEventListener("pagereveal", event => {
  const root = document.documentElement;
  let expected = false;
  try {
    expected = Date.now() - Number(sessionStorage.getItem("entry")) < 4000;
    sessionStorage.removeItem("entry");
  } catch { /* The title can fade instead. */ }
  root.toggleAttribute("data-returned", Boolean(event.viewTransition && expected));
  if (!event.viewTransition || expected) return;
  root.dataset.arriving = "";
  event.viewTransition.finished.finally(() => delete root.dataset.arriving);
});

// An entry can be saved or locked in another tab or while this list is cached.
function refreshProjects() {
  for (const link of document.querySelectorAll(".meeting-project[data-report]")) {
    let opened = false;
    try { opened = Boolean(localStorage.getItem("slides:access:" + link.dataset.report)); } catch { /* Storage is unavailable. */ }
    if (link.classList.contains("is-open") === opened) continue;
    link.classList.toggle("is-open", opened);
    link.querySelector(".project-state").textContent = opened ? "Opened on this device" : "Private";
    link.querySelector(".project-access use").setAttribute("href", opened ? "#unlock" : "#lock");
  }
}
addEventListener("DOMContentLoaded", refreshProjects);
addEventListener("pageshow", event => { if (event.persisted) refreshProjects(); });
addEventListener("storage", event => {
  // Notes and slide positions change frequently in other tabs.
  if (event.key === null || event.key.startsWith("slides:access:")) refreshProjects();
});
