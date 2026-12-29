(() => {
  const page = document.querySelector('.s7');
  const photo = document.getElementById('probe-photo');
  const field = document.getElementById('probe-field');
  const dense = document.getElementById('probe-dense');
  const flat = document.getElementById('probe-flat');
  const moser = window.OculaMoser;
  const targets = [[.47, .42], [.485, .31], [.527, .434], [.865, .573]];
  const aspect = field.width / field.height;
  const uniform = moser.solveMoserGrid(.5, .5, 0, aspect, 10, 6);
  let [x, y] = targets[0];
  let index = 0, frame, timer, pixels;
  let automatic = !matchMedia('(prefers-reduced-motion: reduce)').matches;

  function visible() {
    return !page.hidden && !document.hidden && photo.complete && photo.naturalWidth > 0;
  }

  function draw() {
    if (!visible()) return;
    pixels ??= moser.getSourcePixels(photo, photo.naturalWidth, photo.naturalHeight);
    const grid = moser.solveMoserGrid(x, y, .43, aspect, 10, 6);
    const roiBox = moser.makeRoiBox(x, y, .26, .26);
    moser.drawSourceOverlay(field.getContext('2d'), photo, field.width, field.height,
      grid, x, y, { roiBox, unit: field.width / 780, foveaFill: .18 });
    // An alpha of zero keeps the same source extent and antialiasing for both views.
    for (const [canvas, layout] of [[dense, grid], [flat, uniform]]) {
      moser.drawFoveatedResampledRegion(canvas.getContext('2d'), pixels,
        canvas.width, canvas.height, layout, 160, 96, roiBox);
    }
  }

  function moveNext() {
    const start = performance.now();
    const [sx, sy] = [x, y];
    index = (index + 1) % targets.length;
    const [tx, ty] = targets[index];
    function move(now) {
      if (!automatic || !visible()) return;
      const t = Math.max(0, Math.min(1, (now - start) / 620));
      const ease = t * t * (3 - 2 * t);
      x = sx + (tx - sx) * ease;
      y = sy + (ty - sy) * ease;
      draw();
      if (t < 1) frame = requestAnimationFrame(move);
      else timer = setTimeout(moveNext, 2450);
    }
    frame = requestAnimationFrame(move);
  }

  function sync() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    if (!visible()) return;
    frame = requestAnimationFrame(draw);
    if (automatic) timer = setTimeout(moveNext, 2450);
  }

  function toggle() {
    if (!visible()) return;
    automatic = !automatic;
    sync();
  }

  function locate(px, py) {
    automatic = false;
    x = Math.max(.025, Math.min(.975, px));
    y = Math.max(.035, Math.min(.965, py));
    sync();
  }

  field.style.touchAction = 'none';
  field.tabIndex = 0;
  function point(event) {
    const rect = field.getBoundingClientRect();
    locate((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
  }
  field.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    event.stopPropagation();
    field.setPointerCapture(event.pointerId);
    point(event);
  });
  field.addEventListener('pointermove', event => {
    if (field.hasPointerCapture(event.pointerId)) point(event);
  });
  field.addEventListener('keydown', event => {
    if (event.metaKey || event.altKey || event.ctrlKey) return;
    if (event.key === 'Enter') { event.stopPropagation(); toggle(); return; }
    const step = { w: [0, -.035], a: [-.02, 0], s: [0, .035], d: [.02, 0] }[event.key.toLowerCase()];
    if (step) {
      event.preventDefault();
      locate(x + step[0], y + step[1]);
    }
  });
  document.addEventListener('ocula:toggle', toggle);
  document.addEventListener('ocula:page', sync);
  document.addEventListener('visibilitychange', sync);
  photo.addEventListener('load', sync, { once: true });
  sync();
})();
