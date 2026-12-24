/* 雪夜小场景：布局、绒绒树、礼盒、标题、信封、飘雪，以及唯一的一个主循环。 */
const Scene = (() => {
  const { Spring, clamp, lerp, ease, random, pick, calm } = Motion;
  const $ = id => document.getElementById(id);
  const root = $('world'), view = $('view'), A = Paint.art;
  const ratio = name => A[name][3] / A[name][2];
  const L = { w: 1, h: 1, scale: 1, T: 1, X: 0, G: 0, u: 1 };
  let mode = 'scene', time = 0, playful = false, quiet = false, running = false;

  /* ---------- 布局 ---------- */
  function measure() {
    const w = root.clientWidth, h = root.clientHeight, tall = w / h < .95;
    const W = Math.min(w, h * 1.9), left = (w - W) / 2;
    const top = parseFloat(getComputedStyle(root).getPropertyValue('--safe-top')) || 0;
    let T, X, G;
    if (tall) { T = Math.min(h * .5, w * 1.07); X = w * .56; G = h * .845; }
    else {
      T = h * .80; X = left + W * .70; G = h * .865;
      // 窗口偏窄时树矮一点，给右上角的按钮让位。
      if (X + T * .075 > w - 92) T = Math.min(T, G - top - 82);
    }
    Object.assign(L, { w, h, tall, T, X, G, W, left, u: T * .62 / 240, s: clamp(T / 560, .62, 1.5) });
    L.tree = { x: X, y: G + T * .03, w: T / ratio('tree'), h: T };
    L.bunny = { x: X - T * (tall ? .315 : .33), y: G + T * .042 };
    if (tall) {
      const base = G - T - h * .028, tw = Math.min(w * .70, h * .40, Math.max(w * .42, (base - top - 74) / ratio('title'))), th = tw * ratio('title');
      L.title = { x: w / 2, y: base - Math.max(0, base - top - 74 - th) * .22, w: tw, h: th };
    } else {
      const tw = Math.min(W * .36, h * .68), th = tw * ratio('title'), tight = w / h < 1.42;
      L.title = { x: left + W * (tight ? .25 : .275), y: h * (tight ? .45 : .59), w: tw, h: th };
    }
    const sw = tall ? w * 2.5 : Math.max(w * 1.42, h * 1.9);
    L.snow = { x: X - T * (tall ? .05 : .28), y: G - T * .055, w: sw, h: sw * ratio('snow') };
    L.gift = T * .185;
    gifts.hat.x = X - T * .125; gifts.hat.y = G - T * .582; gifts.scarf.x = X + T * .135; gifts.scarf.y = G - T * .335;
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * thrift;
    L.scale = Math.max(1, Math.min(dpr, Math.sqrt(3.6e6 / (w * h)))) || 1;
    Paint.resize(w, h, L.scale);
    for (const [k, v] of [['tx', X], ['ty', G - T * .52], ['tg', G - T * .10], ['ts', T]]) root.style.setProperty('--' + k, Math.round(v) + 'px');
    if (mode === 'scene') Bunny.place(L.bunny.x, L.bunny.y, L.u);
    seedSky(); buttons();
  }
  /* 透明按钮盖在画面上，键盘和读屏也能操作。 */
  function buttons() {
    const set = (id, x, y, w, h) => { const s = $(id).style; s.left = x + 'px'; s.top = y + 'px'; s.width = w + 'px'; s.height = h + 'px'; };
    const g = L.gift, pad = Math.max(0, (52 - g) / 2);
    for (const id of ['hat', 'scarf']) set(id, gifts[id].x - g * .54 - pad, gifts[id].y - g * 1.12 - pad, g * 1.08 + pad * 2, g * 1.16 + pad * 2);
    set('bunny', L.bunny.x - 62 * L.u, L.bunny.y - 184 * L.u, 124 * L.u, 188 * L.u);
    const e = 92 * L.u; set('deliver', L.bunny.x - e * .55, L.bunny.y - 60 * L.u, e * 1.1, 62 * L.u);
  }

  /* ---------- 天空、远树、飘雪 ---------- */
  let stars = [], flakes = [], wind = new Spring(0, 8, 3);
  function seedSky() {
    const n = clamp(Math.round(L.w * L.h / 21000), 22, 64); let seed = 5; const r = () => (seed = seed * 48271 % 2147483647) / 2147483647;
    stars = Array.from({ length: n }, (_, i) => ({ x: r() * L.w, y: r() ** 1.4 * L.h * .62, s: 1.5 + r() * 2.6, p: r() * 6.3, v: .5 + r() * 1.3, gold: i % 13 === 0 }));
    const m = calm.matches ? 0 : clamp(Math.round(L.w * L.h / 10500), 34, 108);
    while (flakes.length > m) flakes.pop();
    while (flakes.length < m) flakes.push(flake({}, true));
  }
  function flake(f, anywhere) {
    const z = Math.random();
    return Object.assign(f, { z, x: random(-30, L.w + 30), y: anywhere ? random(-20, L.h) : random(-60, -14), s: 3.4 + z ** 3 * 11 + z * 4, v: 16 + z * 34, p: random(6.3), q: random(.5, 1.3), kind: z > .62 && Math.random() < .18 ? 'flake' : 'dot', a: .5 + z * .45, r: random(6.3) });
  }
  const NAVY = [.10, .15, .38], WARM = [1, .80, .50], ROSE = [1, .74, .82], SKY = [.62, .74, 1];
  function drawStars() {
    for (const s of stars) {
      const k = .30 + .70 * (Math.sin(time * s.v + s.p) * .5 + .5) ** 2;
      if (s.gold) Paint.sprite('spark', s.x, s.y, s.s * 3.4, s.s * 3.4, { alpha: k * .75, rot: Math.sin(time * .3 + s.p) * .2, sx: .7 + .3 * k, sy: .7 + .3 * k });
      else Paint.sprite('dot', s.x, s.y, s.s * 2.4, s.s * 2.4, { alpha: k * .8, add: .4 });
    }
  }
  function drawFlakes(near) {
    for (const f of flakes) {
      if (f.z > .52 !== near) continue;
      const x = f.x + Math.sin(time * f.q + f.p) * (7 + f.z * 12), edge = Math.min(1, (L.h - f.y) / 50);
      const s = f.s * (f.kind === 'dot' ? 2.1 : 1.35);
      // 近处的雪绕开小兔的脸，免得挡住眼睛。
      const face = near && Bunny.me.visible ? clamp(Math.hypot((x - faceAt[0]) / 62, (f.y - faceAt[1]) / 46) / Bunny.me.unit * 3 - 2.4) : 1;
      Paint.sprite(f.kind, x, f.y, s, s, { alpha: f.a * clamp(edge) * face, white: .3, rot: f.r + time * (f.q - .8) * .6 });
    }
  }
  /* 小兔蹦过来时留在雪地上的脚印，过一会儿被新雪盖住。 */
  const prints = [];
  function drawPrints(dt) {
    for (let i = prints.length - 1; i >= 0; i--) {
      const p = prints[i]; if ((p.age += dt) > 9) { prints.splice(i, 1); continue; }
      const a = clamp(p.age * 8) * clamp((9 - p.age) / 4) * .34, u = p.u;
      for (const z of [-1, 1]) { Paint.sprite('dot', p.x + z * 11 * u, p.y - 1.5 * u + z * .8 * u, 25 * u, 12 * u, { alpha: a, tint: [.34, .40, .68] }); Paint.sprite('dot', p.x + z * 11 * u, p.y + 1.5 * u, 24 * u, 8 * u, { alpha: a * .9 }); }
    }
  }
  let faceAt = [0, 0];
  const FAR = [[-.88, .215, 0], [-1.28, .165, -.01], [.60, .235, .004], [.82, .15, -.014], [-1.72, .20, .002]];
  function drawFar() {
    for (const [dx, s, dy] of FAR) { const h = L.T * s * 1.18; Paint.sprite('far', L.X + dx * L.T, L.G + (dy + .012) * L.T, h / ratio('far'), h, { alpha: .62 * rise.value, ay: 1 }); }
  }

  /* ---------- 圣诞树 ---------- */
  // 坐标取自原图 1046×1402。挂件：中心、半径、挂钩。
  const TW = 1046, TH = 1402, at = (x, y) => [x / TW, y / TH];
  const BULBS = [[259, 1162], [399, 1167], [632, 934], [516, 938], [402, 895], [321, 822], [249, 820], [705, 887], [771, 815], [616, 554], [546, 600], [459, 597], [426, 385], [472, 371], [587, 410]].map(p => at(...p));
  const HANG = [[581, 344, 40, 581, 314], [676, 548, 48, 676, 512], [328, 716, 48, 328, 678], [770, 916, 52, 770, 876], [309, 1103, 52, 309, 1065], [359, 597, 46, 359, 597], [702, 750, 42, 702, 750], [758, 1089, 52, 758, 1089]].map(([x, y, r, hx, hy], i) => ({ c: at(x, y), r: r * 1.75 / TH, h: at(hx, hy), a: new Spring(0, random(60, 95), 2.6), ball: i < 5 }));
  const rise = new Spring(0, 90, 11), jelly = new Spring(0, 130, 6.4), bend = new Spring(0, 70, 5.2), top = new Spring(0, 120, 5), flash = new Spring(0, 14, 5), brushX = new Spring(0, 120, 9), brushY = new Spring(0, 120, 9);
  const spot = new Float32Array(24), move = new Float32Array(24), P = [0, 0];
  function treeAt(u, v) {
    const t = L.tree, up = 1 - v, j = jelly.value, g = clamp(rise.value, 0, 1.3), free = Math.max(0, up - .10) / .9;
    const wide = (1 + j * .34 * Math.sin(Math.PI * clamp(v * .96 + .02)) - (1 - Math.min(1, g)) * .25) * (g < 1 ? .55 + .45 * g : 1 + (1 - g) * .35), high = g * (1 - j * .26);
    const breeze = Math.sin(time * .85 + up * 2.1) * .0042 * free;
    P[0] = t.x + (u - .5) * t.w * wide + t.h * (bend.value * .11 * free * free + breeze); P[1] = t.y - up * t.h * high + Math.abs(bend.value) * .012 * t.h * free;
    return P;
  }
  function drawTree() {
    if (rise.value <= .01) return;
    const t = L.tree;
    Paint.sprite('dot', t.x + t.w * .02, t.y - t.h * .035, t.w * 1.16, t.h * .115, { alpha: .34 * clamp(rise.value), tint: NAVY });
    spot.fill(0); let n = 0;
    const put = (c, r, a, h, dx, dy) => { spot.set([c[0], c[1], r, a], n * 4); move.set([h[0], h[1], dx, dy], n * 4); n++; };
    if (pointer.over && Math.abs(brushX.value) + Math.abs(brushY.value) > .0006) put(pointer.tree, .095, 0, pointer.tree, clamp(brushX.value, -.017, .017), clamp(brushY.value, -.012, .012));
    if (Math.abs(top.value) > .002) put(at(525, 118), .125, clamp(top.value * .24, -.30, .30), at(525, 222), 0, 0);
    for (const o of HANG.filter(o => Math.abs(o.a.value) > .003).sort((a, b) => Math.abs(b.a.value) - Math.abs(a.a.value))) { if (n > 5) break; put(o.c, o.r, clamp(o.a.value * (o.ball ? .5 : .35), -.46, .46), o.h, 0, 0); }
    Paint.mesh('tree', 7, 16, treeAt, {}, { time, spot, move });
    // 小灯和树顶星的暖光
    for (let i = 0; i < BULBS.length; i++) {
      const q = treeAt(...BULBS[i]), wave = clamp(flash.value) * (.5 + .5 * Math.sin(time * 9 - i * .9)), k = .30 + .24 * Math.sin(time * 1.5 + i * 2.4) + wave * .8, s = t.h * (.062 + wave * .05);
      Paint.sprite('dot', q[0], q[1], s, s, { alpha: k * clamp(rise.value), add: 1, tint: WARM });
    }
    const q = treeAt(...at(525, 118)), k = .26 + .06 * Math.sin(time * 1.3) + clamp(flash.value) * .30, s = t.h * (.34 + clamp(flash.value) * .14);
    Paint.sprite('dot', q[0], q[1], s, s, { alpha: k * clamp(rise.value), add: 1, tint: WARM });
  }
  function shake(power = 1, x = 0) {
    bend.kick((x || pick([-1, 1])) * 4.6 * power); jelly.kick(2.2 * power); top.kick(random(-9, 9) * power); flash.set(Math.max(flash.value, .9 * power)); flash.target = 0;
    for (const o of HANG) o.a.kick(random(-7, 7) * power);
  }
  /* 枝头的积雪抖落几团。 */
  function dropSnow(n = 5) {
    const tips = [[60, 1030], [980, 1030], [120, 830], [925, 830], [200, 640], [850, 640], [285, 470], [760, 470]];
    for (let i = 0; i < n; i++) { const p = treeAt(...at(...pick(tips))); spray({ x: p[0], y: p[1], n: 2, speed: 14, spread: 6.3, kinds: ['pom'], size: [5, 11], life: [1, 1.7], gravity: 150, drag: 1.4 }); }
  }

  /* ---------- 礼盒 ---------- */
  const box = (id, full, lid, base, lidH, baseY, baseH, tilt) => ({ id, full, lid, base, lidH, baseY, baseH, tilt, x: 0, y: 0, open: false, gone: false, size: new Spring(0, 170, 10), swing: new Spring(0, 90, 4.6), squash: new Spring(0, 240, 10), hover: new Spring(0, 200, 13), up: new Spring(0, 95, 8), turn: new Spring(0, 70, 7), glow: new Spring(0, 40, 11), tint: full === 'pink' ? ROSE : SKY });
  const gifts = { hat: box('hat', 'pink', 'pinkLid', 'pinkBox', 362 / 520, 270 / 520, 292 / 520, -.12), scarf: box('scarf', 'white', 'whiteLid', 'whiteBox', 384 / 548, 262 / 548, 293 / 548, .12) };
  function giftFrame(g) {
    const w = L.gift * clamp(g.size.value, 0, 1.4) * (1 + g.hover.value * .07), s = clamp(g.squash.value, -.3, .4), r = ratio(g.full), hang = .24;
    const c = Math.cos(g.tilt + g.swing.value * .16), n = Math.sin(g.tilt + g.swing.value * .16), sx = w * (1 + s * .7), sy = w * (1 - s), t = treeAt(.5 + (g.x - L.X) / L.tree.w, 1 - (L.tree.y - (g.y - L.gift * r * (1 - hang))) / L.tree.h);
    const X = t[0], Y = t[1];
    return [c * sx, n * sx, -n * sy, c * sy, X - c * sx * .5 + n * sy * r * hang, Y - n * sx * .5 - c * sy * r * hang];
  }
  const inside = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  function drawGift(g) {
    if (g.gone || g.size.value <= .01 || rise.value < .3) return;
    const m = giftFrame(g), r = ratio(g.full), c = inside(m, .5, r * .56), w = L.gift * g.size.value;
    Paint.sprite('dot', c[0] + w * .03, c[1] + w * .12, w * 1.5, w * 1.42, { alpha: .46 * clamp(g.size.value), tint: NAVY });
    if (g.hover.value > .02) Paint.sprite('dot', c[0], c[1], w * 2.1, w * 2.1, { alpha: g.hover.value * .30, add: 1, tint: g.tint });
    if (!g.open) return Paint.put(g.full, Paint.mul(m, [1, 0, 0, r, 0, 0]));
    Paint.put(g.base, Paint.mul(m, [1, 0, 0, g.baseH, 0, g.baseY]));
    const hole = inside(m, .5, g.baseY + .05), k = clamp(g.glow.value, 0, 1.2);
    Paint.sprite('dot', hole[0], hole[1], w * 1.5, w * .85, { alpha: k * .85, add: 1, tint: WARM });
    Paint.sprite('dot', hole[0], hole[1] - w * .45, w * 1.1, w * 2.1, { alpha: k * .42, add: 1, tint: WARM });
    Paint.put(g.lid, Paint.mul(m, Paint.matrix(.5 - g.turn.value * .30, g.lidH * .62 - g.up.value, 1, g.lidH, { rot: -g.turn.value, ay: .62 })), { alpha: clamp(1.6 - Math.max(0, g.up.value - .5) * 1.2) });
  }

  /* ---------- 标题 ---------- */
  const title = { show: new Spring(0, 95, 10), bulge: new Spring(0, 130, 10), waves: [], u: .5 };
  const SPARKS = [[183, 208, 1], [245, 287, .5], [1259, 208, 1], [1315, 287, .5]].map(([x, y, s]) => [x / 1471, y / 824, s]);
  function titleAt(u, v) {
    const t = L.title, k = title.show.value; let y = 0, sx = 0;
    for (const w of title.waves) { const d = (Math.abs(u - w.u) - w.age * 1.05) / .085; if (d > -3.5 && d < 3.5) { const p = Math.exp(-d * d) * Math.exp(-w.age * 1.4) * w.power; y -= p; sx += p * .25 * Math.sign(u - w.u); } }
    const b = Math.exp(-(((u - title.u) / .13) ** 2)) * title.bulge.value, drift = calm.matches ? 0 : Math.sin(time * .9 + u * 2.6) * .008;
    const grow = k >= 1 ? Math.min(k, 1.2) : clamp(k * 1.5 - u * .5), rows = v - .5;
    P[0] = t.x + (u - .5 + sx * .1) * t.w * (.90 + .10 * Math.min(1.1, k)); P[1] = t.y - t.h * .5 + rows * t.h * (.35 + .65 * grow) * (1 + b * .16) + (y * .30 + drift - b * .06 + (1 - Math.min(1, grow)) * .25) * t.h;
    return P;
  }
  function drawTitle() {
    if (title.show.value <= .01) return;
    const t = L.title; Paint.sprite('dot', t.x, t.y - t.h * .42, t.w * 1.5, t.h * 1.5, { alpha: .20 * clamp(title.show.value), tint: NAVY });
    Paint.mesh('title', 32, 6, titleAt, { alpha: clamp(title.show.value * 1.6) });
    for (const [i, [u, v, s]] of SPARKS.entries()) { const q = titleAt(u, v), k = Math.max(0, Math.sin(time * 1.1 + i * 1.7)) ** 6; Paint.sprite('dot', q[0], q[1], t.w * .16 * s, t.w * .16 * s, { alpha: k * .8 * clamp(title.show.value), add: 1, tint: WARM }); }
  }
  function ripple(x, power = 1) { if (calm.matches) return; title.waves.push({ u: clamp((x - L.title.x) / L.title.w + .5), age: 0, power }); if (title.waves.length > 4) title.waves.shift(); }

  /* ---------- 信封 ---------- */
  // 部件坐标取自 540×388 的设计稿，合页在上沿。
  const ENV = { back: [19, 20, 502, 350], front: [19, 61, 502, 309], flap: [25, 20, 491, 219], inner: [25, 149, 491, 219] }, D = 540, HINGE = 25.3 / D;
  const mail = { on: false, held: true, x: 0, y: 0, w: 0, rot: 0, open: 0, size: new Spring(0, 170, 10), swing: new Spring(0, 95, 5.5), squash: new Spring(0, 220, 10), hover: new Spring(0, 190, 13), glow: new Spring(0, 40, 10), paws: 1 };
  const part = ([x, y, w, h]) => [w / D, 0, 0, h / D, x / D, y / D];
  function drawMail() {
    if (!mail.on || mail.size.value <= .01) return;
    if (mail.held) { const p = Bunny.screen(96, 163); mail.x = p[0]; mail.y = p[1] + (calm.matches ? 0 : Math.sin(time * 2.6) * 1.1 * L.u); mail.w = 84 * L.u; mail.rot = Math.sin(time * 1.9) * .02; }
    const s = clamp(mail.squash.value, -.3, .35), k = mail.w * clamp(mail.size.value, 0, 1.5) * (1 + mail.hover.value * .07);
    const m = Paint.matrix(mail.x, mail.y, k, k, { rot: mail.rot + mail.swing.value * .14, sx: 1 + s * .7, sy: 1 - s, ay: .36 });
    const f = Math.cos(mail.open * Math.PI), wide = 1 + .12 * Math.sin(mail.open * Math.PI), put = (n, q, o) => Paint.put(n, Paint.mul(m, q), o);
    const c = inside(m, .5, .36);
    Paint.sprite('dot', c[0], c[1] + k * .06, k * 1.42, k * 1.12, { alpha: .34, tint: NAVY });
    if (mail.hover.value > .02) Paint.sprite('dot', c[0], c[1], k * 1.9, k * 1.5, { alpha: mail.hover.value * .32, add: 1, tint: ROSE });
    if (f < 0) { const [x, y, w, h] = ENV.inner; put('envflapin', [w / D * wide, 0, 0, -h / D * f, .5 + (x / D - .5) * wide, HINGE + (y - (388 - 25.3)) / D * -f]); }
    put('envback', part(ENV.back));
    if (mail.glow.value > .01) { const g = inside(m, .5, .22), v = clamp(mail.glow.value, 0, 1.3); Paint.sprite('dot', g[0], g[1], k * .95, k * .62, { alpha: v, add: 1, tint: WARM }); Paint.sprite('dot', g[0], g[1] - k * .2, k * .9, k * 1.4, { alpha: v * .6, add: 1, tint: WARM }); }
    put('envfront', part(ENV.front));
    if (f > 0) {
      const [x, y, w, h] = ENV.flap;
      put('envshade', [1, 0, 0, 388 / D * f, 0, HINGE * (1 - f)], { alpha: f });
      put('envflap', [w / D * wide, 0, 0, h / D * f, .5 + (x / D - .5) * wide, HINGE + (y / D - HINGE) * f]);
      const d = 146 / D; put('seal', [d, 0, 0, d * f, .5 - d / 2, HINGE + (214.3 / D - HINGE - d / 2) * f]);
    }
    if (mail.held && mail.paws) for (const z of [-1, 1]) { const p = inside(m, .5 + z * .235, .075), w = 21 * L.u * clamp(mail.size.value); Paint.sprite('paw', p[0], p[1], w, w * ratio('paw'), { rot: z * -.16, sx: z }); }
  }

  /* ---------- 小粒子 ---------- */
  const bits = [], layers = [];
  const DYED = { rosy: [1, .70, .79], icy: [.70, .83, 1] }; // 染成腮红粉和冰蓝的绒球
  function spray({ x, y, n = 12, speed = 160, angle = -Math.PI / 2, spread = 2.4, kinds = ['pom', 'rosy', 'star', 'flake', 'spark'], size = [9, 20], life = [.9, 1.7], gravity = 210, drag = 1.5, tint, behind = false }) {
    if (calm.matches) return;
    for (let i = 0; i < n && bits.length < 340; i++) {
      const a = angle + random(-spread / 2, spread / 2), v = speed * random(.45, 1.15) * L.s, kind = pick(kinds), dye = DYED[kind];
      bits.push({ name: dye ? 'pom' : kind, x: x + random(-4, 4), y: y + random(-4, 4), vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: random(6.3), vr: random(-3, 3), s: random(...size) * L.s, age: 0, life: random(...life), g: gravity * L.s, d: drag, p: random(6.3), tint: dye || tint, behind });
    }
  }
  function drawBits(dt, behind) {
    for (let i = bits.length - 1; i >= 0; i--) {
      const b = bits[i]; if (b.behind !== behind) continue; b.age += dt;
      if (b.age >= b.life) { bits.splice(i, 1); continue; }
      if (b.age < 0) continue;
      const k = Math.exp(-b.d * dt); b.vx *= k; b.vy = b.vy * k + b.g * dt; b.x += (b.vx + Math.sin(b.age * 4 + b.p) * 12) * dt; b.y += b.vy * dt; b.r += b.vr * dt;
      const t = b.age / b.life, s = b.s * Motion.bounce(Math.min(1, t * 5)) * (1 - ease(clamp((t - .62) / .38)) * .85);
      if (b.soft) { Paint.sprite('dot', b.x, b.y, b.s * (.5 + t * .9), b.s * (.45 + t * .8), { alpha: b.soft * Math.sin(Math.min(1, t * 1.02) * Math.PI) }); continue; }
      Paint.sprite(b.name, b.x, b.y, s, s * ratio(b.name), { rot: b.r, alpha: clamp((1 - t) * 3.2), tint: b.tint, white: b.name === 'pom' ? b.tint ? .10 : .42 : 0 });
    }
  }
  const puff = (x, y, n = 8, size = [6, 13]) => spray({ x, y, n, speed: 95, angle: -Math.PI / 2, spread: 3.6, kinds: ['pom'], size, life: [.45, .95], gravity: 120, drag: 3.2 });
  /* 开心时冒出来的小星星，慢慢往上飘。 */
  const twinkle = (x, y, n = 5) => spray({ x, y, n, speed: 66, spread: 1.8, kinds: ['star', 'spark', 'rosy', 'star', 'pom'], size: [9, 18], life: [1.1, 1.9], gravity: -26, drag: 1.7 });

  /* ---------- 指针 ---------- */
  const pointer = { x: 0, y: 0, vx: 0, vy: 0, over: false, tree: [.5, .5], near: 0, moved: 0 };
  let trail = 0;
  function track(e) {
    const now = performance.now(), dt = Math.max(8, now - pointer.moved), dx = e.clientX - pointer.x, dy = e.clientY - pointer.y;
    pointer.moved = now; pointer.x = e.clientX; pointer.y = e.clientY;
    if (mode !== 'scene' || quiet) return;
    const vx = clamp(dx / dt, -2.4, 2.4), vy = clamp(dy / dt, -2.4, 2.4), t = L.tree;
    pointer.tree = [(e.clientX - t.x) / t.w + .5, 1 - (t.y - e.clientY) / t.h];
    const [u, v] = pointer.tree; pointer.over = v > .02 && v < .88 && Math.abs(u - .5) < .10 + v * .46;
    if (dt < 120) {
      wind.kick(vx * 5);
      if (pointer.over) {
        brushX.kick(vx * .16); brushY.kick(vy * .10); bend.kick(vx * .20);
        for (const o of HANG) { const d = Math.hypot((o.c[0] - u) * t.w, (o.c[1] - v) * t.h) / t.h; if (d < .07) { o.a.kick(-vx * 2.6); o.a.speed = clamp(o.a.speed, -7, 7); } }
        if (Math.hypot((u - .5) * t.w, (v - .085) * t.h) < t.h * .10) { top.kick(vx * 3); top.speed = clamp(top.speed, -12, 12); }
      }
    }
    const q = L.title; title.u = (e.clientX - q.x) / q.w + .5; title.bulge.target = Math.abs(title.u - .5) < .54 && e.clientY > q.y - q.h * 1.05 && e.clientY < q.y + q.h * .06 ? 1 : 0;
    Bunny.look(e.clientX, e.clientY, e.pointerType === 'mouse' ? 1.5 : 1.3);
    // 划过夜空，落下几点星光。
    if (dt < 120 && (trail += Math.hypot(dx, dy)) > 76) { trail = 0; if (!e.target.closest?.('button')) spray({ x: e.clientX, y: e.clientY + 6, n: 1, speed: 16, spread: 6.3, kinds: ['spark', 'spark', 'pom', 'flake'], size: [6, 12], life: [.6, 1.1], gravity: 46 }); }
  }
  function tap(e) {
    if (mode !== 'scene' || quiet || e.target.closest('button,.talk')) return;
    track(e);
    const [u, v] = pointer.tree, t = L.tree, q = L.title;
    if (Math.hypot((u - .5) * t.w, (v - .085) * t.h) < t.h * .105) { top.kick(pick([-26, 26])); jelly.kick(1.4); flash.set(1); flash.target = 0; spray({ x: e.clientX, y: e.clientY, n: 12, speed: 150, spread: 6.3, kinds: ['star', 'spark', 'spark', 'pom'], size: [8, 17], gravity: 90 }); }
    else if (pointer.over) { shake(.8, e.clientX < t.x ? 1 : -1); dropSnow(6); }
    else if (title.bulge.target) { ripple(e.clientX, 1); spray({ x: e.clientX, y: e.clientY, n: 6, speed: 90, spread: 6.3, kinds: ['pom', 'rosy', 'spark', 'star'], size: [7, 14], gravity: 60 }); }
    else puff(e.clientX, e.clientY, 6, [5, 11]);
  }

  /* ---------- 绘制 ---------- */
  function drawGround() {
    const s = L.snow, r = clamp(rise.value * 1.2, 0, 1); Paint.sprite('snow', s.x, s.y + (1 - r) * s.h * .4, s.w, s.h, { ay: 0, alpha: r });
  }
  function drawShadow() {
    if (!Bunny.me.visible) return;
    const m = Bunny.me, lift = clamp(1 - m.hop / 60, .4, 1), w = 128 * m.unit * (.75 + .25 * lift);
    Paint.sprite('dot', m.x, m.y - 1.5 * m.unit, w * 1.22, 27 * m.unit, { alpha: .50 * lift, tint: NAVY });
  }
  function drawWorld() {
    drawFar(); drawGround(); drawPrints(step); drawTree(); drawTitle(); drawGift(gifts.hat); drawGift(gifts.scarf); drawBits(step, true); drawShadow(); Bunny.draw(); drawMail();
  }
  const aura = new Spring(0, 26, 9), gleam = new Spring(0, 24, 9); let auraAt = [0, 0, 1];
  function drawAura() {
    const v = clamp(aura.value, 0, 1.3); if (v < .01) return;
    const [x, y, s] = auraAt, g = clamp(gleam.value); Paint.aura(x, y, s, v, [.72, .78, 1], ROSE.map((c, i) => lerp(c, WARM[i], g)));
  }
  let step = 0;
  /* 给粒子拍照用：画一遍雪夜，但时间不往前走。 */
  function portrait() { const s = step; step = 0; drawWorld(); step = s; }
  function draw(dt) {
    step = dt; faceAt = Bunny.screen(96, 78); Paint.begin(); drawStars(); drawFlakes(false);
    if (mode !== 'scene') drawAura();
    if (mode === 'magic') { Magic.draw(); drawBits(dt, true); }
    else if (mode === 'letter') { drawFlakes(true); drawBits(dt, true); Bunny.draw(); }
    else drawWorld();
    for (const fn of layers) fn(dt);
    drawBits(dt, false); if (mode !== 'letter') drawFlakes(true); Paint.flush();
  }

  /* ---------- 主循环 ---------- */
  const loose = [rise, jelly, bend, top, flash, brushX, brushY, wind, aura, gleam, title.show, title.bulge, mail.size, mail.swing, mail.squash, mail.hover, mail.glow];
  let last = 0, thrift = 1, slow = 16, count = 0, trial = 0, fixed = false, steady = false;
  function update(dt) {
    time += dt; Magic.update(dt);
    for (const s of loose) s.step(dt);
    for (const o of HANG) o.a.step(dt);
    for (const g of Object.values(gifts)) for (const k of ['size', 'swing', 'squash', 'hover', 'up', 'turn', 'glow']) g[k].step(dt);
    for (const w of title.waves) w.age += dt;
    title.waves = title.waves.filter(w => w.age < 2);
    for (const f of flakes) { f.y += f.v * dt * (mode === 'magic' ? 1.5 : 1); f.x += (wind.value * (4 + f.z * 9) + 5) * dt; if (f.y > L.h + 16) flake(f); else if (f.x > L.w + 50) f.x = -40; else if (f.x < -50) f.x = L.w + 40; }
    Bunny.update(dt, mode === 'letter' ? 1 : playful && !quiet && mode === 'scene' ? 2 : 0);
    for (const fn of each) fn(dt);
  }
  const each = []; // 每一帧顺带要做的事
  /* 连续掉帧时降低清晰度；降了也没变快，就恢复原样不再折腾。换画布会顿一下，所以只在小兔安静等人点的时候换。 */
  function thin(gap) {
    slow = slow * .97 + gap * .03;
    if (++count < 100 || !steady) return;
    if (trial && slow > trial * .86) { thrift /= .8; fixed = true; trial = 0; return measure(); }
    trial = 0;
    if (slow > 21 && thrift > .55) { trial = slow; thrift *= .8; count = 0; measure(); }
  }
  /* 屏幕多久刷新一次：取最近四十次里偏短的间隔。90 赫兹每次都画；120 赫兹以上平时隔一次画一次省电，粒子飞舞时跟得上就每次都画。 */
  const gaps = []; let beat = 16.7, seen = 0, idle = 0;
  function rhythm(gap) { if (gap < 2 || gap > 100) return; gaps.push(gap); if (gaps.length > 39) { beat = gaps.sort((a, b) => a - b)[10]; gaps.length = 0; } }
  const every = () => mode === 'magic' && Magic.nimble ? 1 : Math.max(1, Math.round(13.5 / beat));
  let hurry = false;
  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    if (document.hidden) { last = seen = now; return; }
    rhythm(now - seen); seen = now;
    if (++idle < every()) return;
    idle = 0; const gap = now - last; last = now;
    Motion.work(hurry ? 10 : 4);
    const dt = Math.min(gap / 1000, .05) * Motion.rate;
    if (gap < 200 && mode === 'scene' && !quiet && !fixed) thin(gap);
    Motion.tick(dt); update(dt); draw(dt);
  }
  function run() { if (running) return; running = true; last = performance.now(); requestAnimationFrame(frame); }

  let resizing;
  new ResizeObserver(() => { cancelAnimationFrame(resizing); resizing = requestAnimationFrame(() => { if (!ready) return; if (mode === 'magic') Magic.finish(); measure(); for (const fn of onresize) fn(); draw(0); }); }).observe(root);
  let ready = false; const onresize = [];
  function start(images) {
    Paint.start(view, images, /[?&]plain\b/.test(location.search)); ready = true; measure();
    // 把每样东西都先在看不见的地方画一遍，显卡备好了再开场，小兔第一次露面就不会卡。
    if (!calm.matches) {
      const up = [rise, title.show, gifts.hat.size, gifts.scarf.size], m = Bunny.me; let ms = 99;
      Bunny.aside(() => { for (const s of up) s.value = 1; m.visible = true; m.hat = m.scarf = 1; m.detail = .1; Paint.trial(portrait); for (let i = 0; i < 4 && ms > 12; i++) ms = Math.min(ms, Paint.trial(portrait)); for (const s of up) s.value = s.target; });
      // 顺便量出画一帧要多久，多量几次，等手机的显卡提起速来。慢的一开始就用小一号的画布，免得半路再换；很快的以后也不用换，真掉帧多半是省电模式在限速。
      if (ms > 17) { thrift = ms > 30 ? .64 : .8; measure(); } else if (ms && ms < 9) fixed = true;
      Magic.warm(L);
    }
    addEventListener('pointermove', track, { passive: true }); root.addEventListener('pointerdown', tap);
    document.addEventListener('pointerleave', () => { pointer.over = false; title.bulge.target = 0; });
    calm.addEventListener?.('change', measure);
    Bunny.onland(() => { const m = Bunny.me; puff(m.x, m.y, 7, [5, 12]); if (Math.abs(m.x - L.bunny.x) > 30 * m.unit) { prints.push({ x: m.x, y: m.y, u: m.unit, age: 0 }); if (prints.length > 12) prints.shift(); } });
    // 冷得呵出一口白气。
    Bunny.onbreath(() => { const [x, y] = Bunny.screen(46, 96), u = Bunny.me.unit; for (let i = 0; i < 4; i++) bits.push({ name: 'dot', x: x + random(-3, 3) * u, y: y + random(-1, 2) * u, vx: -random(16, 34) * u, vy: -random(12, 22) * u, r: 0, vr: 0, s: random(17, 27) * u, age: -i * .10, life: random(1.1, 1.7), g: -6, d: 1.1, p: random(6.3), soft: .42, behind: false }); });
  }
  return {
    L, gifts, title, mail, bits, layers, each, rise, aura, gleam, start, run, measure, draw, portrait, shake, dropSnow, ripple, spray, puff, twinkle, giftFrame, inside, treeAt, onresize, flash,
    lookAura(x, y, s) { auraAt = [x, y, s]; },
    set steady(v) { steady = v; }, set hurry(v) { hurry = v; }, get beat() { return beat; }, get mode() { return mode; }, set mode(v) { mode = v; }, get time() { return time; }, set playful(v) { playful = v; }, get playful() { return playful; }, set quiet(v) { quiet = v; }, get quiet() { return quiet; }
  };
})();

/* card.js 用到的开关：信打开时，雪夜安静下来。 */
const Night = { quiet(on) { Scene.quiet = on; } };
