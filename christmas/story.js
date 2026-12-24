/* 故事线：小兔走来，拆开两份礼物，递上信封；信封打开时，整个雪夜散成绒球，再拼成一只大大的小兔。 */
(() => {
  const { tween, wait, bounce, ease, out, lerp, clamp, random, calm } = Motion;
  const $ = id => document.getElementById(id);
  const { gifts, mail, title, L } = Scene, { me } = Bunny;
  const world = $('world'), again = $('again'), deliver = $('deliver'), letter = $('letter'), paper = letter.querySelector('.paper'), ink = letter.querySelector('.ink');
  const names = ['hat', 'scarf'], outfit = { hat: false, scarf: false };
  const finished = () => outfit.hat && outfit.scarf;
  let busy = true, ready = false, chapter = 0, phase = 'scene', rest = 0, silent = 0, read = false;

  /* ---------- 加载 ---------- */
  const script = src => new Promise((done, fail) => { const s = document.createElement('script'); s.src = src; s.onload = done; s.onerror = fail; document.head.append(s); });
  // 语言框和信纸的图先取回来，第一次露面时不会空一下。
  const early = ['talk-down', 'talk-side', 'bow', 'paper', 'paw', 'star'].map(name => { const img = new Image(), url = /url\(["']?(.+?)["']?\)/.exec(getComputedStyle(document.body).getPropertyValue('--art-' + name)); if (url) img.src = url[1]; return img; });
  async function images() {
    const bunny = $('frames'), kit = $('kit');
    // 直接双击打开网页时，浏览器不许画布读取本地图片，换成内嵌的同一套素材。
    if (location.protocol === 'file:' && !kit.src.startsWith('data:')) { await script('assets/offline.js'); bunny.src = NoelOffline.bunny; kit.src = NoelOffline.world; new FontFace('NoelRound', 'url(' + NoelOffline.font + ')', { weight: '100 900' }).load().then(f => document.fonts.add(f)).catch(() => {}); }
    const loaded = img => new Promise((ok, no) => { if (img.complete && img.naturalWidth) return ok(); img.onload = ok; img.onerror = no; });
    await Promise.all([bunny, kit].map(img => loaded(img).then(() => img.decode?.()).catch(error => { if (!img.naturalWidth) throw error; })));
    return { bunny, world: kit };
  }

  /* ---------- 状态 ---------- */
  function sync() {
    const done = finished();
    for (const name of names) { $(name).hidden = outfit[name] || gifts[name].gone; $(name).disabled = busy; }
    again.hidden = !done; again.disabled = busy; deliver.hidden = !(done && mail.on); deliver.disabled = busy;
    $('bunny').setAttribute('aria-label', done ? '接过小兔的祝福' : '摸摸小兔');
    Scene.playful = !busy;
  }
  function lock(on) { busy = on; Scene.steady = !on; sync(); }

  async function intro() {
    const { x, y } = L.bunny;
    if (calm.matches) {
      Scene.rise.set(1); title.show.set(1); for (const n of names) gifts[n].size.set(1);
      Bunny.place(x, y, L.u); return lock(false);
    }
    me.visible = false;
    Scene.rise.target = 1; Scene.rise.kick(1.2);
    await wait(240); title.show.target = 1;
    await wait(180); Scene.flash.set(1.1); Scene.flash.target = 0;
    const from = L.tall ? -70 * L.u : Math.max(-70 * L.u, x - L.T * 1.15), far = (x - from) / L.u;
    const arrive = Bunny.walk(from, x, clamp(far * 5.2, 1100, 2100), clamp(Math.round(far / 62), 3, 7), L.tall ? 13 : 17);
    await wait(260); drop(gifts.hat); await wait(210); drop(gifts.scarf);
    await arrive; me.x = L.bunny.x;
    lock(false); greet(); Motion.chore(Magic.sow());
  }
  function drop(g) { g.gone = g.open = false; for (const k of ['up', 'turn', 'glow', 'hover', 'squash']) g[k].set(0); g.size.set(calm.matches ? 1 : 0); g.size.target = 1; g.size.kick(2); g.swing.kick(random(4, 7) * (g.tilt < 0 ? 1 : -1)); }

  /* ---------- 小兔说的话 ---------- */
  // 带括号的是旁白。*星号*里的字是玫瑰色，竖线只在手机上换行。
  const PETS = { shy: '（有点|害羞）', cheer: '（开心到|跳起来）', wave: '你好|呀～', smile: '（还想|再摸摸）', wake: '（才没有|睡着）' };
  /* 走到跟前先挥手打个招呼，知道名字就喊名字。 */
  async function greet() {
    const id = chapter, name = $('salutation').textContent; Talk.say(name === '圣诞快乐' || name.length > 8 ? '嗨～' : `嗨，|${name}～`);
    if (await Bunny.wave() && id === chapter && !Scene.quiet) ask();
  }
  /* 两只前爪合在一起拜托。说到“礼物”的时候，树上的礼盒跟着晃一晃。 */
  function ask() {
    const id = chapter, { squash, lean } = Bunny.kick; Talk.say('帮我点一下|*礼物*好吗？\n有*信*给你～'); rest = 0;
    Bunny.act([['63', 520, () => squash.kick(1.4)], ['62', 760, () => lean.kick(-.8)], ['63', 380, () => lean.kick(.6)]]);
    wait(460).then(() => { if (id === chapter) names.filter(n => !outfit[n]).forEach((n, i) => beckon(gifts[n], i)); });
  }
  const give = () => { Talk.say('这封*信*给你\n点开看看～'); rest = 0; };

  /* ---------- 拆礼物 ---------- */
  const center = g => Scene.inside(Scene.giftFrame(g), .5, .55);
  function drawItem(name, it) {
    const u = L.u * it.size;
    if (u <= 0.01) return;
    Paint.sprite('dot', it.x, it.y, 190 * u, 150 * u, { alpha: .42 * it.glow, add: 1, tint: [1, .82, .62] });
    if (name === 'hat') return Paint.sprite('hat', it.x, it.y, 122 * u, 88 * u, { rot: it.rot, sy: 1 - it.squash, sx: 1 + it.squash * .6 });
    const c = Math.cos(it.rot), s = Math.sin(it.rot), dx = 27.5 * u, dy = 1 * u;
    Paint.sprite('band', it.x, it.y, 112 * u, 37.25 * u, { rot: it.rot });
    Paint.sprite('knot', it.x + c * dx - s * dy, it.y + s * dx + c * dy, 46.5 * u, 44.5 * u, { rot: it.rot + .36 + Math.sin(Scene.time * 7) * .16, ax: .245, ay: .225 });
  }
  const bez = (a, b, c, d, t) => { const u = 1 - t; return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d; };
  async function unwrap(name) {
    const g = gifts[name], hat = name === 'hat';
    $(name).hidden = true; g.hover.target = 0;
    if (calm.matches) { g.gone = true; hat ? Bunny.wearHat() : Bunny.wearScarf(); outfit[name] = true; return; }
    const spot = center(g); Bunny.look(spot[0], spot[1], 2);
    // 先憋住，再“啵”地弹开。
    g.squash.target = .24; g.swing.kick(4); await wait(210);
    g.squash.target = 0; g.squash.kick(-6.5); g.open = true; g.glow.target = 1; g.up.target = .60; g.up.kick(4.5); g.turn.target = hat ? .42 : -.42; g.turn.kick(hat ? 4 : -4);
    Scene.shake(.32); Bunny.warmUp(.26); Bunny.kick.earFlare.kick(12); Bunny.kick.squash.kick(-2);
    const hole = Scene.inside(Scene.giftFrame(g), .5, g.baseY + .04);
    Scene.spray({ x: hole[0], y: hole[1], n: 28, speed: 460, spread: 2.1, size: [10, 23], life: [1.1, 2.1], gravity: 380, drag: 1.5, kinds: hat ? ['rosy', 'pom', 'star', 'rosy', 'pom', 'flake', 'spark'] : ['icy', 'pom', 'flake', 'pom', 'star', 'flake', 'spark'], behind: true });
    const it = { x: hole[0], y: hole[1], size: 0, rot: hat ? -.2 : .1, squash: 0, glow: 0 }, layer = () => drawItem(name, it);
    Scene.layers.push(layer);
    const lift = 58 * L.s;
    await tween(560, (e, t) => { it.y = hole[1] - lift * out(t); it.size = .82 * bounce(t); it.glow = t; it.squash = -.18 * Math.sin(t * Math.PI); it.rot = (hat ? -.2 : .1) + Math.sin(t * 9) * .12 * (1 - t); Bunny.look(it.x, it.y, .5); });
    const sx = it.x, sy = it.y, r0 = it.rot; let trail = 0;
    await tween(hat ? 820 : 760, (e, t) => {
      const [gx, gy] = hat ? Bunny.screen(105.5, 30) : Bunny.screen(96.5, 131), k = ease(t) * .55 + t * .45, u = L.u;
      it.x = hat ? bez(sx, sx - 26 * u, gx + 6 * u, gx, k) : bez(sx, sx - 10 * u, gx + 110 * u, gx, k);
      it.y = hat ? bez(sy, Math.min(sy, gy) - 92 * u, gy - 118 * u, gy, k) : bez(sy, sy - 74 * u, gy - 46 * u, gy, k);
      it.size = lerp(.82, 1, out(t)) + Math.sin(t * Math.PI) * .16; it.rot = lerp(r0, hat ? .063 : 0, out(t)) + Math.sin(t * Math.PI * 2) * (hat ? -.20 : .24) * (1 - t); it.glow = 1 - t;
      if (t < .82) Bunny.look(it.x, it.y, .35);
      if ((trail += 1) % 3 === 0 && t < .9) Scene.spray({ x: it.x, y: it.y + 14 * u, n: 1, speed: 22, spread: 6.3, kinds: ['spark', 'pom', 'star'], size: [6, 13], life: [.5, .95], gravity: 60 });
    });
    Scene.layers.splice(Scene.layers.indexOf(layer), 1);
    Bunny.calmDown(); hat ? Bunny.wearHat() : Bunny.wearScarf(); outfit[name] = true; Bunny.warmUp(0);
    const at = hat ? Bunny.screen(100, 58) : Bunny.screen(100, 132); Scene.twinkle(at[0], at[1] - 10 * L.u, 3);
    Scene.spray({ x: at[0], y: at[1], n: 22, speed: 330, spread: 6.3, kinds: hat ? ['pom', 'rosy', 'spark'] : ['pom', 'flake', 'rosy'], size: [8, 17], life: [.6, 1.2], gravity: 90, drag: 3, behind: true });
    // 空盒子轻轻一缩，化成几团雪。
    g.glow.target = 0; g.size.target = 0; g.size.kick(2.5);
    Bunny.act([['84', 520, () => Bunny.kick.lean.kick(hat ? .6 : -.6)]]);
    await wait(230); Scene.puff(spot[0], spot[1], 10, [7, 16]); g.gone = true; g.size.set(0);
    await wait(260);
  }
  async function begin(first) {
    if (busy || finished() || !ready) return;
    const id = ++chapter, keyboard = $(first).matches(':focus-visible');
    lock(true); Talk.hush();
    for (const name of [first, first === 'hat' ? 'scarf' : 'hat']) { if (!outfit[name]) await unwrap(name); if (id !== chapter) return; }
    const [x, y] = Bunny.screen(96, 40); Scene.twinkle(x, y, 7); Scene.flash.set(1.2); Scene.flash.target = 0; title.show.value && Scene.ripple(L.title.x - L.title.w * .5, .9);
    if (!calm.matches) { Talk.say('好暖和|呀～', .5); await Bunny.cheer(2); }
    if (id !== chapter) return;
    present(); lock(false); give();
    if (keyboard && !document.querySelector('dialog[open]')) deliver.focus({ preventScroll: true });
  }
  /* 小兔从身后抽出信封，双手递上来。 */
  function present() {
    Object.assign(mail, { on: true, held: true, open: 0, paws: 1, rot: 0 }); me.holding = true; mail.glow.set(0); mail.size.set(calm.matches ? 1 : .15); mail.size.target = 1; mail.size.kick(3); mail.swing.kick(5); Bunny.kick.squash.kick(3);
    const [x, y] = Bunny.screen(96, 150); Scene.spray({ x, y, n: 12, speed: 150, spread: 3.4, kinds: ['rosy', 'star', 'spark'], size: [8, 17], life: [.7, 1.3], gravity: 120 }); read = false;
  }
  function rewind() {
    if (!ready) return;
    if (phase !== 'scene') { again.waiting = true; return; }
    again.waiting = false; ++chapter; Talk.hush(); const [x, y] = Bunny.screen(100, 50);
    if (outfit.hat || outfit.scarf) Scene.puff(x, y, 18, [7, 16]);
    outfit.hat = outfit.scarf = false; Bunny.undress(); mail.on = me.holding = false; Scene.layers.length = 0; Bunny.warmUp(0);
    const id = chapter; Scene.measure(); drop(gifts.hat); lock(true); Bunny.wave();
    wait(170).then(() => { if (id === chapter) drop(gifts.scarf); }); wait(560).then(() => { if (id === chapter) lock(false); });
  }

  /* ---------- 信 ---------- */
  const side = () => innerHeight < 500 && innerWidth > innerHeight * 1.25;
  /* 信纸放在小兔胸前；横屏手机太矮，就并排放。 */
  function arrange() {
    const w = innerWidth, h = innerHeight, s = side(); letter.classList.toggle('side', s);
    paper.style.top = '0px'; const ph = paper.offsetHeight, safe = parseFloat(getComputedStyle(world).getPropertyValue('--safe-top')) || 0;
    if (s) { paper.style.top = Math.max(14, (h - ph) / 2) + 'px'; const u = Math.min(1.75, (h - 26 - safe) / 206); return { x: paper.offsetLeft * .5 + 4, y: h - 14, u }; }
    const most = Math.min(clamp(h / 400, 1.7, 2.45), w * .78 / 150), room = clamp(h - ph - 58 - safe, 120, 162 * most), y = Math.max(safe + 14 + room, (h - ph - room) / 2 + room - 6); paper.style.top = Math.round(y) + 'px';
    const u = room / 162; return { x: w / 2, y: y + 37 * u, u };
  }
  function settle(p) { Bunny.place(p.x, p.y, p.u); me.detail = clamp((p.u * L.scale - 1.4) * .16, 0, .30); }
  const viewOf = () => ({ w: L.w, h: L.h, scale: L.scale });
  const reach = p => [p.x - 100 * p.u, p.y - 206 * p.u, 200 * p.u, 212 * p.u];

  /* 逐字浮现。标点跟着前一个字走，一小句尽量不拆开，换行多半落在逗号后面。play 时正文第二行先藏着，等小兔把话说完再写。返回正文开始和全部写完的时刻。 */
  function write(play) {
    let at = 0, first = 0;
    for (const id of ['salutation', 'message', 'signature']) {
      const el = $(id), text = el.textContent; el.classList.toggle('system', !Talk.covers(text));
      const phrases = text.match(/[^，。！？、；：…～\n]+[，。！？、；：…～”’）》]*|[，。！？、；：…～]+|\n+/gu) || [];
      const gap = Math.min(46, 1500 / Math.max(1, text.length)), pause = Math.min(130, 700 / Math.max(1, phrases.length));
      el.textContent = ''; if (id === 'message') first = at; let into = el;
      for (const phrase of phrases) {
        if (phrase[0] === '\n') { el.append(phrase); if (play) { into = document.createElement('span'); into.className = 'later'; el.append(into); at = 0; } continue; }
        const group = document.createElement('span'); group.className = phrase.length > 14 ? 'run' : 'phrase';
        for (const part of phrase.match(/[\u2e80-\u9fff\uf900-\ufaff][，。！？、；：…—～”’）》]*|\s+|[^\s\u2e80-\u9fff\uf900-\ufaff]+/gu) || []) {
          if (/^\s+$/.test(part)) { group.append(part); continue; }
          const letter = document.createElement('span'); letter.textContent = part; letter.style.animationDelay = Math.round(at) + 'ms'; at += gap; group.append(letter);
        }
        into.append(group); at += pause;
      }
      if (play && id === 'message') at += 200;
    }
    return { first, end: at };
  }
  /* 等粒子准备好。平时早就好了；快进或者手机慢时，信封多亮一会儿。 */
  let morph = null;
  async function prepared() {
    const id = chapter, mine = morph; Scene.hurry = true; if (!mine.done) await mine.ready; Scene.hurry = false; return id === chapter;
  }
  /* 读信的时候就把雪夜拍好，收信时一点就散。 */
  function farewell() {
    morph?.cancel(); const p = { x: me.x, y: me.y, u: me.unit }; morph = Magic.prepare({ shape: 'scatter', view: viewOf(), center: [p.x, p.y - 90 * p.u], box: reach(p) }).to(() => Bunny.aside(() => { home(); Bunny.shape(); Scene.portrait(); }));
  }
  function home() {
    const back = letter.back || { hat: 0, scarf: 0, mail: false };
    me.detail = 0; me.hat = back.hat; me.scarf = back.scarf; me.visible = true; Bunny.place(L.bunny.x, L.bunny.y, L.u); Object.assign(mail, { on: back.mail, held: true, open: 0, rot: 0 }); mail.glow.set(0); mail.squash.set(0); mail.size.set(1);
  }
  async function openLetter() {
    const id = ++chapter, own = mail.on; phase = 'opening'; lock(true); Talk.hush(); Scene.quiet = true; world.classList.add('reading'); letter.dataset.phase = 'magic';
    const back = { hat: me.hat, scarf: me.scarf, mail: own };
    letter.back = back;
    if (Magic.on) { Magic.finish(); }
    if (calm.matches) { me.hat = me.scarf = 1; Scene.mode = 'letter'; settle(arrange()); Scene.aura.set(.7); return reveal(id); }
    // 趁信封还没飞起来，先把大兔的样子准备好。
    let place = arrange(); const grow = () => { settle(place); me.visible = true; me.hat = me.scarf = 1; };
    const summon = () => Magic.prepare({ shape: 'gather', view: viewOf(), center: [L.w / 2, L.h * .47], box: reach(place) }).to(() => Bunny.aside(() => { grow(); Bunny.shape(); Bunny.draw(); }));
    morph?.cancel(); morph = summon();
    let cx = L.w / 2, cy = L.h * .47; const wide = Math.min(L.w * .70, L.h * .62, 440), x0 = own ? mail.x : cx, y0 = own ? mail.y : cy, w0 = own ? mail.w : wide;
    Object.assign(mail, { on: true, held: false, x: x0, y: y0, w: w0, rot: 0, open: 0 }); if (!own) { mail.size.set(.1); mail.size.target = 1; } mail.hover.target = 0;
    Bunny.look(cx, cy, 2); Bunny.kick.earFlare.kick(10); Scene.lookAura(cx, cy, Math.min(L.w, L.h) * .8);
    await tween(640, (e, t) => { const k = bounce(t); cx = L.w / 2; cy = L.h * .47; mail.x = lerp(x0, cx, ease(t)); mail.y = lerp(y0, cy, ease(t)) - Math.sin(t * Math.PI) * 46 * L.s; mail.w = lerp(w0, wide, clamp(k, 0, 1.12)); mail.rot = Math.sin(t * Math.PI * 2) * -.16 * (1 - t); });
    if (id !== chapter) return;
    // 信封停稳了，再拍下雪夜：信封按打开后的样子拍，炸开时正好接上。
    const opened = () => { const keep = { ...mail }, [g, q] = [mail.glow.value, mail.squash.value]; Object.assign(mail, { x: L.w / 2, y: L.h * .47, w: wide, rot: 0, open: 1 }); mail.glow.value = 1; mail.squash.value = 0; Scene.portrait(); Object.assign(mail, keep); mail.glow.value = g; mail.squash.value = q; };
    morph.from(opened);
    // 蓄力：越晃越快，袋口透出光。
    await tween(440, (e, t) => { mail.rot = Math.sin(t * t * 23) * .055 * t; mail.squash.target = .10 * t; mail.glow.target = t * .5; });
    if (id !== chapter) return;
    mail.squash.target = 0; mail.squash.kick(-4); mail.glow.target = 1.1; mail.rot = 0;
    Scene.spray({ x: cx, y: cy - wide * .1, n: 16, speed: 260, spread: 2.6, kinds: ['star', 'spark', 'pom', 'rosy'], size: [10, 20], gravity: 160 });
    await tween(380, e => { mail.open = e; }, out);
    if (id !== chapter) return;
    await wait(70);
    if (id !== chapter) return;
    place = arrange(); mail.x = cx = L.w / 2; mail.y = cy = L.h * .47; Scene.lookAura(cx, cy, Math.min(L.w, L.h) * .8); Scene.aura.target = 1;
    if (!morph.fits(viewOf(), reach(place))) { morph.cancel(); morph = summon().from(opened); } // 途中转过屏，重新准备
    if (!await prepared()) return;
    const finishAt = morph.start(Scene.portrait);
    grow(); Bunny.still(); me.frozen = true; Scene.mode = 'magic'; Scene.gleam.target = 1; glimmer(id, cx, cy);
    const arrived = await finishAt;
    if (!arrived) return; // 半路关上了，交给 closeLetter。
    me.frozen = false; Scene.mode = 'letter'; Scene.gleam.target = 0;
    if (id !== chapter) return;
    settle(place = arrange()); // 途中转过屏也站得准
    Bunny.kick.squash.kick(6); Bunny.kick.earFlare.kick(18); Bunny.kick.tip.kick(14); Bunny.kick.tail.kick(14); Bunny.act([['84', 700], ['00', 200]]);
    const [bx, by] = Bunny.screen(96, 90), u = place.u; Scene.spray({ x: bx, y: by, n: 40, speed: 720, spread: 6.3, kinds: ['pom', 'rosy', 'pom', 'spark', 'star', 'flake'], size: [10, 23], life: [1, 2], gravity: 90, drag: 2.6, behind: true });
    await wait(430); if (id !== chapter) return;
    reveal(id);
  }
  /* 绒星闪两下：背后的光亮一亮，五个角蹦出小星星，安卓手机会跟着轻轻震两下。 */
  async function glimmer(id, x, y) {
    for (const ms of [Magic.BLINK * 1000 + 40, 270]) {
      await wait(ms); if (id !== chapter || !Magic.on) return;
      const r = Magic.radius(viewOf()); Scene.aura.kick(2.6); try { navigator.vibrate?.(14); } catch { /* 不支持就算了 */ }
      for (let i = 0; i < 5; i++) { const a = (i * .4 - .5) * Math.PI; Scene.spray({ x: x + Math.cos(a) * r, y: y + (Math.sin(a) + .07) * r, n: 3, angle: a, spread: 1.1, speed: 250, kinds: ['spark', 'star', 'pom'], size: [8, 17], life: [.5, .95], gravity: 30, drag: 2.6 }); }
    }
  }
  function reveal(id) {
    const play = $('message').hasAttribute('data-play') && !calm.matches;
    phase = 'reading'; read = true; Motion.rate = 1; letter.classList.remove('hurry'); const { first, end } = write(play); ink.scrollTop = 0; letter.dataset.phase = 'read'; Scene.aura.target = .62; Bunny.kick.squash.kick(2.4);
    if (!calm.matches) wait(1000).then(() => { if (id === chapter) farewell(); });
    if (play) wait(first + 260).then(() => chatter(id)); else if (!calm.matches) wait(end + 150).then(() => pleased(id, 1));
    setTimeout(() => { if (id === chapter && letter.open && document.activeElement !== letter.querySelector('.close')) letter.querySelector('.close').focus({ preventScroll: true }); }, 60);
  }
  /* “说了很多祝你圣诞快乐的话”：小气泡从嘴边一个接一个冒出来，挤得到处都是。 */
  const WISHES = ['圣诞快乐！', '今天快乐', '明天也快乐', '吃饭快乐', '睡觉快乐', '收礼物快乐', '堆雪人快乐', '放假快乐', '起床也快乐', '天天快乐', '超级快乐', '圣诞快乐～'];
  // 尾巴尖相对小兔脸的位置，单位是小兔身上的 1 格，左右轮流冒。
  const SPOTS = [[-56, 30], [57, 22], [-64, 2, 30], [64, -8, 34], [-54, -27], [58, -38, 6], [-62, 18, 62], [62, 8, 70], [-46, -56, 26], [50, -68, 30], [-34, -86, 4], [38, -98, 8]]; // 第三项是宽屏上再往外挪多少
  function bubble(host, wish, left) {
    const chat = document.createElement('div'), pillow = document.createElement('div'), words = document.createElement('span');
    chat.className = 'chat'; pillow.className = 'talk side' + (left ? '' : ' flip'); words.className = 'words'; words.textContent = wish; pillow.append(words); chat.append(pillow); host.append(chat); return [chat, pillow];
  }
  async function chatter(id) {
    if (id !== chapter) return;
    const host = letter.querySelector('.chatter'), edge = letter.classList.contains('side') ? paper.offsetLeft : innerWidth, roomy = innerWidth > 700 && !letter.classList.contains('side'), k = roomy ? clamp(me.unit * .48, .84, 1.12) : clamp(me.unit * .36, .66, .8), [x0, y0] = Bunny.screen(96, 92); host.textContent = '';
    const look = [['83', 230], ['00', 170], ['84', 260], ['00', 150], ['83', 210], ['00', 170], ['84', 240], ['00', 160], ['83', 260], ['00', 120]]; Bunny.act(look);
    for (const [i, wish] of WISHES.entries()) {
      const left = i % 2 === 0, [sx, dy, out = 0] = SPOTS[i], dx = sx + (roomy ? (left ? -out : out) : 0), [chat, pillow] = bubble(host, wish, left);
      const f = Talk.fit(pillow, k * random(.9, 1.1), Talk.CUT.side, 1, .5), wide = 280 * k * f + 6, x = left ? Math.max(wide, x0 + dx * me.unit) : Math.min(edge - wide, x0 + dx * me.unit), y = Math.max(34, y0 + dy * me.unit);
      chat.style.cssText = `--x:${Math.round(x)}px;--y:${Math.round(y)}px;--fx:${Math.round((x0 - x) * .45)}px;--fy:${Math.round((y0 - y) * .45)}px;--r:${random(-7, 7).toFixed(1)}deg`;
      Bunny.kick.squash.kick(random(.9, 1.7)); Bunny.kick.earFlare.kick(random(2, 6)); Bunny.kick.lean.kick(left ? -.35 : .35); Bunny.kick.tip.kick(left ? 1.2 : -1.2);
      await wait(150); if (id !== chapter) return;
      if (i === WISHES.length - 3) wait(300).then(() => pleased(id, 2));
    }
    await wait(1900); if (id === chapter) host.textContent = '';
  }
  /* 心满意足地眯眼笑，蹦一蹦。 */
  async function pleased(id, hops) {
    if (id !== chapter) return;
    ink.querySelector('.later')?.classList.remove('later');
    const { squash, earFlare, tip, tail } = Bunny.kick; Bunny.act([['84', 520 + hops * 420]]); Scene.aura.kick(1.6);
    for (const x of [30, 162]) { const [sx, sy] = Bunny.screen(x, 66); Scene.twinkle(sx, sy, 3 + hops * 2); }
    const [bx, by] = Bunny.screen(96, 90); if (hops > 1) Scene.spray({ x: bx, y: by, n: 26, speed: 520, spread: 6.3, kinds: ['pom', 'rosy', 'star', 'spark', 'flake'], size: [9, 20], life: [.9, 1.7], gravity: 90, drag: 2.8, behind: true });
    for (let i = 0; i < hops; i++) { squash.kick(-2); await Motion.tween(290, t => { me.hop = Math.sin(t * Math.PI) * (i ? 5 : 8); }); me.hop = 0; if (id !== chapter) return; squash.kick(3); earFlare.kick(9); tip.kick(-4); tail.kick(4); await wait(110); if (id !== chapter) return; }
  }
  // 用键盘打开的信，收起后把焦点还给信封。
  let byKey = false;
  deliver.addEventListener('click', () => { byKey = deliver.matches(':focus-visible'); }, true);
  async function closeLetter() {
    const id = ++chapter, was = phase, back = letter.back || { hat: 0, scarf: 0, mail: false }; phase = 'closing'; Motion.rate = 1; lock(true); Scene.aura.target = Scene.gleam.target = 0;
    if (calm.matches) { Scene.mode = 'scene'; home(); Bunny.still(); }
    else if (Magic.on) { Magic.rewind(); await new Promise(r => { const t = setInterval(() => { if (!Magic.on) { clearInterval(t); r(); } }, 16); }); me.frozen = false; Scene.mode = 'scene'; await putBack(back); }
    else if (was === 'reading' || Scene.mode === 'letter') {
      // 信纸卷起来的那一小会儿，小兔定住不动，粒子就趁这时准备好。
      me.frozen = true; const p = [me.x - 100 * me.unit, me.y - 206 * me.unit, 200 * me.unit, 212 * me.unit];
      if (!morph || morph.big || morph.off || !morph.fits(viewOf(), p)) farewell();
      morph.from(Bunny.draw); if (!await prepared()) { me.frozen = false; return; }
      const done = morph.start(); home(); Bunny.still(); Scene.mode = 'magic'; await done; me.frozen = false; Scene.mode = 'scene';
    } else await putBack(back);
    if (id !== chapter) return;
    phase = 'scene'; Scene.quiet = !!document.querySelector('dialog[open]'); world.classList.remove('reading'); delete letter.dataset.phase; Scene.measure(); lock(false); rest = 0;
    if (!calm.matches) { Scene.flash.set(1.2); Scene.flash.target = 0; Scene.shake(.35); Scene.dropSnow(4); mail.size.kick(1.5); me.holding ? Bunny.smile(1100) : Bunny.wave(); }
    if (me.holding && !Scene.quiet) Talk.say('圣诞快乐|呀～', 3.4);
    if (again.waiting) return rewind();
    if (back.mail && byKey && !document.querySelector('dialog[open]')) deliver.focus({ preventScroll: true });
  }
  /* 还没散开就关上：信封合好，飞回小兔手里。 */
  async function putBack(back) {
    if (!back.mail) { mail.size.target = 0; await wait(260); home(); return; }
    const x = mail.x, y = mail.y, w = mail.w, o = mail.open, [gx, gy] = Bunny.screen(96, 163); mail.glow.target = 0;
    await tween(520, (e, t) => { const k = ease(t); mail.open = o * (1 - Math.min(1, t * 2)); mail.x = lerp(x, gx, k); mail.y = lerp(y, gy, k); mail.w = lerp(w, 84 * L.u, k); mail.rot *= .9; }); home();
  }

  new MutationObserver(() => { if (!ready) return; if (letter.open && phase !== 'opening' && phase !== 'reading') openLetter(); else if (!letter.open && (phase === 'opening' || phase === 'reading')) closeLetter(); }).observe(letter, { attributes: true, attributeFilter: ['open'] });
  // 动画途中轻点一下可以加快；读信时点小兔，小兔会回应。
  letter.addEventListener('pointerdown', e => {
    if (phase === 'opening') { Motion.rate = 2.6; return; }
    if (phase !== 'reading') return;
    if (e.target.closest('.paper')) { letter.classList.add('hurry'); ink.querySelector('.later')?.classList.remove('later'); return; } // 等不及就一下子全写完
    const [x, y] = Bunny.screen(96, 75), u = me.unit;
    if (Math.abs(e.clientX - x) < 70 * u && Math.abs(e.clientY - y) < 90 * u) { Scene.twinkle(e.clientX, e.clientY, 5); Bunny.kick.squash.kick(4); Bunny.kick.earFlare.kick(12); Bunny.act([['84', 760, () => Bunny.kick.lean.kick(random(-1, 1))]]); }
    else Scene.puff(e.clientX, e.clientY, 7, [6, 13]);
  });
  Scene.onresize.push(() => { if (Scene.mode === 'letter') { settle(arrange()); if (phase === 'reading') farewell(); } });

  /* ---------- 交互 ---------- */
  $('bunny').onclick = e => {
    if (busy || !ready) return;
    if (finished()) return deliver.click();
    const [x, y] = Bunny.screen(96, 48); Scene.twinkle(e.clientX || x, (e.clientY || y) - 6, 5); Talk.say(PETS[Bunny.pet()], 1.5);
  };
  // 点语言框也算数：该拆礼物就拆礼物，该看信就打开信。
  $('talk').onclick = () => { if (busy || !ready) return; if (finished()) return deliver.click(); const next = names.find(n => !outfit[n] && !gifts[n].gone); if (next) begin(next); };
  // 指尖碰到就有回应：耳朵一抖，按下去软一下。
  $('bunny').onpointerenter = () => { if (!busy) { Bunny.kick.earFlare.kick(7); Bunny.kick.tip.kick(3); } };
  $('bunny').onpointerdown = () => { if (!busy) Bunny.kick.squash.kick(2.6); };
  again.onclick = () => { if (!busy) rewind(); };
  for (const name of names) {
    const el = $(name), g = gifts[name]; el.onclick = () => begin(name);
    const on = v => () => { if (busy) v = 0; g.hover.target = v; if (v) g.swing.kick(2.4); };
    el.onpointerenter = on(1); el.onpointerleave = on(0); el.onfocus = () => { if (el.matches(':focus-visible')) g.hover.target = 1; }; el.onblur = on(0); el.onpointerdown = () => { if (!busy) g.squash.kick(4); };
  }
  for (const id of ['deliver', 'bunny']) { const el = $(id); el.addEventListener('pointerenter', () => { if (mail.on && !busy) { mail.hover.target = 1; mail.swing.kick(2); } }); el.addEventListener('pointerleave', () => { mail.hover.target = 0; }); }
  deliver.addEventListener('focus', () => { if (deliver.matches(':focus-visible')) mail.hover.target = 1; }); deliver.addEventListener('blur', () => { mail.hover.target = 0; });

  /* 没人动的时候，礼盒或信封轻轻蹦一下，提示可以点。 */
  let nextHint = 2.2, which = 0;
  function beckon(g, i) { const [x, y] = center(g); g.squash.kick(4.2); g.swing.kick(i % 2 ? 6 : -6); Scene.spray({ x, y: y - L.gift * .5, n: 3, speed: 70, spread: 2, kinds: ['spark', 'pom', 'star'], size: [7, 13], life: [.7, 1.2], gravity: 40 }); }
  Scene.each.push(Talk.step, dt => {
    if (busy || Scene.quiet || phase !== 'scene') { rest = silent = 0; return; }
    // 语言框空了一会儿，就把该说的话再说一遍。
    if (Talk.on || me.busy || me.sleepy) silent = 0; else if ((silent += dt) > .8) { silent = 0; if (!finished()) ask(); else if (!read) give(); }
    if (calm.matches || (rest += dt) < nextHint) return;
    rest = 0; nextHint = random(2.8, 4.2); Talk.nudge();
    if (mail.on) { mail.squash.kick(3.2); mail.swing.kick(random() < .5 ? 5 : -5); const [x, y] = Bunny.screen(96, 140); Scene.twinkle(x + random(-24, 24) * L.u, y, 2); return; }
    const left = names.filter(n => !gifts[n].gone && !outfit[n]); if (left.length) beckon(gifts[left[++which % left.length]], which);
  });
  Scene.onresize.push(Talk.place);

  // 收件人的名字和祝福里要是有圆体第二个文件里的字，先取回来备着。
  const letters = () => Talk.fetchFor(['salutation', 'message', 'signature'].map(id => $(id).textContent).join(''));
  letters(); addEventListener('hashchange', letters); addEventListener('hashchange', rewind);

  /* 等图片下载的时候，信纸和小气泡躲在夜空后面先画几帧。图片、字形和浏览器自己的画法都备好了，真正打开信时就不会顿。 */
  async function rehearse() {
    if (calm.matches) return;
    const nap = ms => new Promise(done => setTimeout(done, ms)), host = letter.querySelector('.chatter');
    await Promise.race([Promise.all([document.fonts.load('600 1rem NoelRound', '圣'), ...early.map(img => img.decode())]).catch(() => {}), nap(1500)]);
    letter.inert = true; document.body.classList.add('rehearse'); letter.dataset.phase = 'read'; letter.setAttribute('open', ''); write(false); arrange();
    for (const left of [true, false]) { const [chat, pillow] = bubble(host, WISHES[0], left); Talk.fit(pillow, 1, Talk.CUT.side, 1, .5); chat.style.cssText = `--x:${innerWidth * .6}px;--y:${innerHeight * .4}px;--fx:0px;--fy:0px;--r:4deg`; }
    await Promise.race([(async () => { for (let i = 0; i < 12; i++) await new Promise(requestAnimationFrame); })(), nap(900)]);
    letter.removeAttribute('open'); delete letter.dataset.phase; host.textContent = ''; document.body.classList.remove('rehearse'); letter.inert = false;
  }

  lock(true);
  Promise.all([images(), rehearse()]).then(async ([art]) => {
    Scene.start(art); ready = true; Scene.run(); document.body.classList.add('ready');
    await intro();
  }).catch(error => {
    console.error(error); document.body.classList.add('ready', 'plain'); phase = 'still';
    deliver.hidden = false; deliver.disabled = false; letter.dataset.phase = 'read';
  });
})();
