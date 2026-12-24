/* 小兔。表情和姿势全部来自原版动作图，这里只负责换帧、软弹的身体、耳朵和衣物的惯性。 */
const Bunny = (() => {
  const { Spring, tween, wait, clamp, lerp, random, pick, calm } = Motion;
  const FEET = 187, MID = 96;
  const squash = new Spring(0, 230, 11), lean = new Spring(0, 120, 9), tilt = new Spring(0, 120, 9);
  const earSway = new Spring(0, 95, 6.5), earFlare = new Spring(0, 120, 6.5), tip = new Spring(0, 62, 4.6), tail = new Spring(0, 80, 5.4);
  const hatLift = new Spring(0, 210, 11), hatTall = new Spring(1, 260, 10), wrap = new Spring(1, 190, 11), bow = new Spring(1, 210, 10), warm = new Spring(0, 30, 11);
  const springs = [squash, lean, tilt, earSway, earFlare, tip, tail, hatLift, hatTall, wrap, bow, warm];
  const me = {
    x: 0, y: 0, unit: 1, hop: 0, from: '00', to: '00', fromFlip: false, toFlip: false, mix: 1, hat: 0, scarf: 0,
    white: 0, detail: 0, holding: false, busy: false, sleepy: false, frozen: false, visible: true, matrix: [1, 0, 0, 1, 0, 0], ear: [0, 0, 0], glow: [1, .8, .52, 0]
  };
  let fade = .085, turn = 0, breath = 0, blinkAt = 2.2, fidgetAt = 5, quietFor = 0, lastX = 0, speedX = 0, lastHop = 0;
  let gaze = null, heading = { step: -1, flip: false }, headingAt = 0;

  /* 换姿势：ms 毫秒里从现在的样子变过去，中间的形状由 paint.js 的 morph() 对齐。 */
  function pose(id, flip = false, ms = 72) {
    if (me.to === id && me.toFlip === flip) return;
    if (me.mix >= .5) { me.from = me.to; me.fromFlip = me.toFlip; }
    me.to = id; me.toFlip = flip; me.mix = calm.matches ? 1 : 0; fade = ms / 1000;
  }
  /* 连续动作：[动作帧, 停留毫秒, 顺手做的事]。新的动作会接替旧的。 */
  async function act(steps, rest = true) {
    const id = ++turn;
    me.busy = true; me.sleepy = false; quietFor = 0; heading.step = -1;
    for (const [frame, ms, also] of steps) {
      if (frame) pose(frame, false, Math.min(84, ms * .7));
      if (also) also();
      await wait(ms);
      if (id !== turn) return false;
    }
    if (rest) pose('00');
    me.busy = false; blinkAt = random(1.4, 3);
    return true;
  }
  const nod = v => () => { squash.kick(v); };
  const sway = v => () => { lean.kick(v); earSway.kick(v * 9); tip.kick(-v * 2.2); tail.kick(-v * 3); };

  const wave = () => act([['31', 150, () => { squash.kick(1.3); sway(-.5)(); }], ['32', 210, sway(.8)], ['31', 150, sway(-.7)], ['32', 210, sway(.8)], ['31', 150, sway(-.7)], ['32', 420, sway(.5)]]);
  const smile = (ms = 900) => act([['84', ms, () => { squash.kick(1.5); sway(.5)(); }]]);
  const shy = () => act([['63', 200, nod(1.5)], ['62', 560, sway(-1)], ['61', 130, sway(.7)], ['62', 420, sway(-.5)], ['63', 240, nod(.8)], ['84', 520, nod(1)]]);
  /* 还没穿戴上时会冷得抖一抖，呵口白气。 */
  let breathed = () => {};
  const shiver = () => act([['63', 160, () => squash.kick(-1.2)], [null, 620, () => { let n = 0; tween(600, t => { tilt.set(Math.sin(t * 62) * .017 * Math.sin(t * Math.PI)); if (!n && t > .25) { n = 1; breathed(); } }).then(() => tilt.set(0)); earFlare.kick(5); }], ['63', 260], ['00', 90, nod(1)]]);
  const blink = twice => { if (me.busy) return; act(twice ? [['03', 105], ['00', 110], ['03', 105]] : [['03', 125]]); };

  /* 蹦一下：蹲、起跳拉长、落地压扁，耳朵、帽尖和围巾跟着甩。 */
  let landed = () => {};
  async function leap(height = 26, ms = 420, up = '42', down = '41', keep) {
    pose(down, false, 80); squash.target = .13;
    await wait(105);
    if (keep && !keep()) { squash.target = 0; return; }
    squash.target = 0; squash.kick(-3.4); pose(up, false, 84); earFlare.kick(-5); tip.kick(3.2); tail.kick(-3);
    if (!calm.matches) await tween(ms, t => { me.hop = Math.sin(t * Math.PI) * height; });
    me.hop = 0; squash.kick(3.6); earFlare.kick(9); hatLift.kick(46); tip.kick(-4.2); tail.kick(4.5); pose(down, false, 56);
    landed();
  }
  async function cheer(times = 2) {
    const id = ++turn; me.busy = true; me.sleepy = false; heading.step = -1;
    for (let i = 0; i < times; i++) { await leap(i ? 20 : 30, i ? 360 : 430, '42', '41', () => id === turn); if (id !== turn) return; await wait(70); if (id !== turn) return; }
    pose('84'); await wait(620);
    if (id === turn) { me.busy = false; pose('00'); }
  }
  /* 从远处一蹦一蹦走过来。 */
  async function walk(x0, x1, ms, hops, height = 15) {
    const id = ++turn, flip = x1 < x0; me.busy = true; me.visible = true; me.x = x0;
    let step = -1, beat = -1;
    await tween(ms, t => {
      if (id !== turn) return;
      me.x = lerp(x0, x1, t < .8 ? t * 1.06 : .848 + .152 * Motion.out((t - .8) / .2));
      const phase = t * hops, b = Math.floor(phase), f = phase - b;
      me.hop = Math.sin(Math.min(1, f / .8) * Math.PI) * height;
      if (b !== beat && t < 1) { if (beat >= 0) landed(); beat = b; squash.kick(2.5); earFlare.kick(5); }
      const n = Math.floor(phase * 4) % 8;
      if (n !== step) { step = n; pose('1' + n, flip, Math.min(90, ms / hops / 4 * .9)); }
    });
    if (id !== turn) return;
    me.hop = 0; me.x = x1; landed(); squash.kick(3.4); earFlare.kick(8); pose('00'); me.busy = false;
  }

  /* 看向某处：先微微转头，再一格一格转过去。 */
  function look(x, y, seconds = 1.6) { gaze = { x, y, left: seconds }; quietFor = 0; }
  function aim(dt) {
    headingAt -= dt;
    if (gaze && (gaze.left -= dt) <= 0) gaze = null;
    if (headingAt > 0) return;
    let want = -1, flip = heading.flip;
    if (gaze) {
      const [hx, hy] = screen(MID, 78), dx = gaze.x - hx, dy = gaze.y - hy, u = me.unit;
      if (Math.abs(dx) > 62 * u || dy < -92 * u) {
        const a = Math.atan2(-dy, Math.abs(dx)) * 180 / Math.PI;
        want = clamp(Math.round((90 - a) / 22.5), 0, 6); flip = dx < 0;
        if (want === 0) flip = heading.flip;
        if (a < -52) want = -1;
      }
    }
    if (want === heading.step && (want < 0 || flip === heading.flip)) return;
    headingAt = .07;
    if (want < 0 || (heading.step >= 0 && flip !== heading.flip)) {
      if (heading.step >= 0) { pose(heading.flip ? '80' : '81', false, 66); heading.step = -1; headingAt = .07; if (want < 0) back = true; return; }
      if (back) { back = false; pose('00'); }
      return;
    }
    if (heading.step < 0) {
      if (!back) { back = true; heading.flip = flip; pose(flip ? '80' : '81', false, 66); lean.kick(flip ? -.35 : .35); tip.kick(flip ? .9 : -.9); headingAt = .085; return; }
      heading.step = want > 3 ? Math.min(want, 5) : Math.max(want, 2); heading.flip = flip; earSway.kick(flip ? 6 : -6);
    } else heading.step += Math.sign(want - heading.step);
    pose('9' + heading.step, heading.flip, 66);
  }
  let back = false;

  function screen(px, py) { const m = me.matrix; return [m[0] * px + m[2] * py + m[4], m[1] * px + m[3] * py + m[5]]; }
  function shape() {
    const b = Math.sin(breath) * (me.sleepy ? .017 : .0105), s = clamp(squash.value, -.17, .19), u = me.unit;
    const sx = u * (1 + s * .72 - b * .35), sy = u * (1 - s + b), k = lean.value * .5, c = Math.cos(tilt.value), n = Math.sin(tilt.value);
    // 以脚底为支点：缩放、倾斜、旋转，再放到画面上。
    const a = c * sx, d = n * sx, e = -k * c * sy - n * sy, f = -k * n * sy + c * sy, X = me.x, Y = me.y - me.hop * u;
    me.matrix = [a, d, e, f, X - a * MID - e * FEET, Y - d * MID - f * FEET];
    me.ear = [earSway.value * .55, clamp(earFlare.value * 1.1 + me.hop * .10, -7, 9), clamp(-earFlare.value * .35, -3, 3)];
    me.hatBend = clamp(tip.value * .16, -.42, .42); me.knotSwing = clamp(tail.value * .15, -.6, .6);
    me.hatLift = Math.max(-1, hatLift.value); me.hatTall = clamp(hatTall.value, .5, 1.25); me.hatWide = 1 + (1 - me.hatTall) * .5;
    me.wrap = clamp(wrap.value, .02, 1.2); me.knot = clamp(bow.value, 0, 1.4); me.glow[3] = clamp(warm.value, 0, .6);
  }
  /* playful：0 不自己动，1 只眨眼，2 还会东张西望、打瞌睡。 */
  function update(dt, playful) {
    if (me.frozen) return;
    breath += dt * (me.sleepy ? 1.35 : 2.15);
    speedX = lerp(speedX, (me.x - lastX) / Math.max(dt, .001) / me.unit, .25); lastX = me.x;
    const vy = (me.hop - lastHop) / Math.max(dt, .001); lastHop = me.hop;
    earFlare.target = clamp(-vy * .018, -3, 6); earSway.target = clamp(-speedX * .012, -5, 5); tip.target = clamp(-speedX * .006 - vy * .004, -2, 2); tail.target = clamp(-speedX * .006, -2, 2);
    for (const s of springs) s.step(dt);
    me.mix = Math.min(1, me.mix + dt / fade);
    if (!me.busy && !calm.matches) {
      aim(dt); quietFor += dt; blinkAt -= dt; fidgetAt -= dt;
      const free = playful && !gaze && heading.step < 0 && !back;
      if (me.sleepy) { if (gaze) wake(); }
      else if (free && playful > 1 && quietFor > 26 && !me.holding) doze();
      else if (free && blinkAt < 0) { blinkAt = random(2.2, 5); blink(Math.random() < .25); }
      else if (free && playful > 1 && fidgetAt < 0) { fidgetAt = random(4.5, 9); if (!me.hat && !me.scarf && Math.random() < .5) shiver(); else pick(fidgets)(); }
    }
    shape();
  }
  const fidgets = [
    () => { earFlare.kick(8); wait(190).then(() => earFlare.kick(7)); },
    () => { earSway.kick(random() < .5 ? 22 : -22); tip.kick(2); },
    () => { squash.kick(1.6); tail.kick(3); },
    () => act([['83', 700, sway(.4)], ['84', 620, sway(-.4)]]),
    () => act([['82', 900, sway(-.5)]]),
    () => act([['81', 520], ['00', 160], ['80', 520]])
  ];
  /* 没人理时打个瞌睡，一碰就醒。 */
  async function doze() {
    const id = ++turn; me.busy = true; heading.step = -1;
    for (const [f, ms] of [['51', 900], ['55', 620], ['51', 700], ['55', 800], ['54', 620]]) { pose(f, false, 120); await wait(ms); if (id !== turn) return; }
    pose('55', false, 120); me.sleepy = true; me.busy = false;
  }
  function wake() {
    if (!me.sleepy) return false;
    me.sleepy = false; quietFor = 0; act([['41', 130, () => { squash.kick(-3); earFlare.kick(14); }], ['00', 260], ['84', 520, sway(.5)]]);
    return true;
  }
  /* 摸摸小兔，每次反应都不同。 */
  let last = -1;
  function pet() {
    if (wake()) return 'wake';
    let n; do n = Math.floor(random(4)); while (n === last); last = n;
    squash.kick(3.4); earFlare.kick(8);
    [() => shy(), () => cheer(1), () => wave(), () => smile(1000)][n]();
    return ['shy', 'cheer', 'wave', 'smile'][n];
  }

  function wearHat() { me.hat = 1; hatTall.set(.72); hatTall.target = 1; hatLift.set(7); hatLift.target = 0; tip.kick(12); squash.kick(4.6); earFlare.kick(12); }
  function wearScarf() { me.scarf = 1; wrap.set(.84); wrap.target = 1; wrap.kick(2.4); bow.set(.6); bow.target = 1; bow.kick(3); tail.kick(12); squash.kick(3); earFlare.kick(6); }
  function undress() { me.hat = 0; me.scarf = 0; }
  function warmUp(v, r = 1, g = .8, b = .52) { warm.target = v; me.glow[0] = r; me.glow[1] = g; me.glow[2] = b; }
  /* 回到标准姿势，给粒子拼图用。 */
  function rest() {
    for (const s of springs) s.set(s === hatTall || s === wrap || s === bow ? 1 : 0);
    me.from = me.to = '00'; me.fromFlip = me.toFlip = false; me.mix = 1; me.hop = 0; me.busy = false; me.sleepy = false; breath = 0; gaze = null; heading.step = -1; back = false; quietFor = 0; lastX = me.x; speedX = 0; shape();
  }
  function still() { ++turn; rest(); }
  /* 悄悄换成标准姿势做点事（比如给大兔子拍张照），再原样换回来，画面上的小兔毫无察觉。 */
  function aside(fn) {
    const keep = { ...me, glow: [...me.glow] }, held = springs.map(s => [s.value, s.target, s.speed]), more = [breath, gaze, lastX, speedX, lastHop, quietFor, back, { ...heading }];
    rest(); fn(); Object.assign(me, keep); springs.forEach((s, i) => { [s.value, s.target, s.speed] = held[i]; });
    [breath, gaze, lastX, speedX, lastHop, quietFor, back] = more; Object.assign(heading, more[7]);
  }
  function place(x, y, unit) { me.x = lastX = x; me.y = y; me.unit = unit; shape(); }
  function draw() { if (me.visible) Paint.bunny(me); }

  return {
    me, pose, act, wave, smile, shy, cheer, leap, walk, look, pet, wake, wearHat, wearScarf, undress, warmUp, still, aside, place, update, draw, screen, shape,
    kick: { squash, lean, tilt, earSway, earFlare, tip, tail }, calmDown() { gaze = null; }, onland(fn) { landed = fn; }, onbreath(fn) { breathed = fn; }, shiver, FEET, MID
  };
})();
