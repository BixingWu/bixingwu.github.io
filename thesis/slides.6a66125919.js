'use strict';
const pages = Array.from(document.querySelectorAll('main > section'));
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let current = -1, enlarged = null, gesture = null, manuallyPaused = false;

function readIndex() {
  const n = Number(location.hash.slice(1));
  return Number.isInteger(n) && n >= 1 && n <= pages.length ? n - 1 : 0;
}
function media() {
  return pages[current].querySelectorAll('video');
}
function updateMovies() {
  for (const clip of media()) {
    if (manuallyPaused || document.hidden) clip.pause();
    else {
      clip.muted = true;
      clip.play().catch(() => { /* A tap can resume playback on low-power devices. */ });
    }
  }
}
function toggleMovies() {
  if (pages[current].classList.contains('s7')) {
    document.dispatchEvent(new Event('ocula:toggle'));
    return;
  }
  manuallyPaused = [...media()].some(clip => !clip.paused);
  updateMovies();
}
function toggleFigure(figure) {
  if (enlarged) enlarged.classList.remove('enlarged');
  enlarged = figure || null;
  if (enlarged) enlarged.classList.add('enlarged');
}
function show(index) {
  if (index === current || index < 0 || index >= pages.length) return;
  toggleFigure(null);
  if (current !== -1) for (const clip of media()) clip.pause();
  current = index;
  pages.forEach((slide, i) => { slide.hidden = i !== current; });
  const page = pages[current];
  document.dispatchEvent(new Event('ocula:page'));
  for (const clip of media()) {
    if (clip.readyState >= 1) clip.currentTime = 0;
  }
  manuallyPaused = reducedMotion.matches;
  updateMovies();
  window.scrollTo(0, 0);
  document.title = page.querySelector('.title').innerText.replace(/\s+/g,' ') + ' · Zhejiang University';
  const hash = current === 0 ? '' : '#' + (current + 1);
  if (location.hash !== hash) {
    try { history.replaceState(null, '', location.href.split('#')[0] + hash); }
    catch { location.hash = hash; }
  }
}
async function fullScreen() {
  const root = document.documentElement;
  try {
    if (document.fullscreenElement || document.webkitFullscreenElement)
      await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else if (root.requestFullscreen || root.webkitRequestFullscreen)
      await (root.requestFullscreen || root.webkitRequestFullscreen).call(root);
  } catch { /* Browser policies can reserve full screen for the host window. */ }
}
window.addEventListener('keydown', e => {
  if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
  const key = e.key.toLowerCase();
  if (enlarged && ['escape',' ','enter'].includes(key)) toggleFigure(null);
  else if (key === 'f') fullScreen();
  else if (key === 'p') toggleMovies();
  else if (key === 'home') show(0);
  else if (key === 'end') show(pages.length - 1);
  else if (['arrowright','arrowdown','pagedown','enter',' '].includes(key)) show(current + (e.shiftKey ? -1 : 1));
  else if (['arrowleft','arrowup','pageup','backspace'].includes(key)) show(current - 1);
  else return;
  e.preventDefault();
});
window.addEventListener('pointerdown', e => {
  if (!e.isPrimary || e.button !== 0) { gesture = null; return; }
  gesture = { x:e.clientX, y:e.clientY, time:e.timeStamp, page:current };
});
window.addEventListener('pointercancel', () => { gesture = null; });
window.addEventListener('pointerup', e => {
  const from = gesture;
  gesture = null;
  if (!from || !e.isPrimary || from.page !== current || window.visualViewport?.scale > 1.05) return;
  const dx = e.clientX - from.x, dy = e.clientY - from.y;
  if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy)*1.4) {
    show(current + (dx < 0 ? 1 : -1));
    return;
  }
  if (Math.hypot(dx,dy) > 8 || e.timeStamp - from.time > 650 || !getSelection().isCollapsed) return;
  if (enlarged) toggleFigure(null);
  else if (e.target.closest('.figure')) toggleFigure(e.target.closest('.figure'));
  else if (e.target.closest('.movie')) toggleMovies();
  else show(current + (e.clientX < innerWidth*.28 ? -1 : 1));
});
window.addEventListener('hashchange', () => show(readIndex()));
document.addEventListener('visibilitychange', updateMovies);
show(readIndex());
