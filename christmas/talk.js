/* 小兔的语言框：绒布小枕头从嘴边弹出来，话一个字一个字往外蹦，说完就留在那里等人去点。 */
const Talk = (() => {
  const { Spring, clamp, random, calm } = Motion, { L } = Scene, { me } = Bunny;
  const $ = id => document.getElementById(id), box = $('talk'), words = box.querySelector('.words'), heard = $('heard');
  // 两种剪法：手机上是个圆枕头，悬在头顶，尾巴朝下；电脑上是个长枕头，靠在旁边，尾巴朝右。
  // room、high 是文字能占的宽和枕头的高，font 是字号，都对应底图的原尺寸。
  const CUT = { down: { room: 106, high: 104, font: 17 }, side: { room: 208, high: 100, font: 19 } };
  const size = new Spring(0, 210, 11), swing = new Spring(0, 90, 5), squash = new Spring(0, 230, 9);
  let on = false, line = '', text = '', tall = false, reach = 0, age = 0, typed = 0, hold = 0, beat = 0, pose = '';

  /* 尾巴尖的位置：头顶（戴了帽子就到帽尖），或者脸颊旁边。跟着小兔一起蹦。 */
  function tip() {
    const u = me.unit;
    return tall ? [Math.max(me.x + (me.hat ? 2 : -3) * u, 8 + reach), me.y - (me.hop + (me.hat ? 200 : 149)) * u] : [me.x - 70 * u, me.y - (me.hop * .8 + 98) * u];
  }
  /* 先按原大小量一量：短短一句就用小一点的枕头，字的大小不变；名字太长才把字缩小。 */
  function fit(el, k, cut, rows, least = .56) {
    const words = el.querySelector('.words'); el.style.fontSize = cut.font + 'px'; words.style.fontSize = '1em';
    const wide = words.offsetWidth, f = clamp(Math.max((wide + 6) / cut.room, (rows * 1.55 * cut.font + 24) / cut.high), least, 1);
    el.style.fontSize = (cut.font * k * f).toFixed(2) + 'px'; words.style.fontSize = Math.min(1 / f, cut.room / wide).toFixed(3) + 'em'; return f;
  }
  function place() {
    if (box.hidden) return;
    if (tall !== L.tall) lay();
    const cut = tall ? CUT.down : CUT.side, k = tall ? clamp(L.T / 425, .74, 1.3) : clamp(Math.min(L.T / 560, (me.x - 70 * me.unit - 10) / 282), .74, 1.35);
    reach = 81 * k * fit(box, k, cut, text.split('\n').length); pose = '';
  }
  /* 把话拆成一个个字。*星号*里的字用玫瑰色；竖线只在圆枕头里换行。 */
  function lay() {
    tall = L.tall; box.className = 'talk ' + (tall ? 'down' : 'side'); const said = line.replaceAll('|', tall ? '\n' : '');
    text = said.replaceAll('*', ''); words.textContent = ''; typed = 0; words.classList.toggle('system', !covers(text));
    said.split('*').forEach((part, i) => {
      for (const c of part) {
        if (c === '\n') { words.append(c); typed += .10; continue; }
        const s = document.createElement('span'); s.textContent = c; if (i % 2) s.className = 'key'; s.style.animationDelay = Math.round(typed * 1000 + 90) + 'ms'; words.append(s); typed += /[，～！？…]/.test(c) ? .13 : .062;
      }
    });
  }
  /* 说一句话。stay 是说完后停留几秒，0 表示一直留着。 */
  function say(what, stay = 0) {
    line = what; box.hidden = false; lay(); place(); heard.textContent = text.replaceAll('\n', '');
    if (on) { size.value = Math.min(size.value, .86); size.kick(3); } else { size.value = 0; size.kick(4); swing.value = tall ? -1.6 : 1.6; }
    on = true; size.target = 1; squash.kick(-2.4); age = beat = 0; hold = stay;
  }
  function hush() { if (!on) return; on = false; size.target = 0; heard.textContent = ''; }
  function step(dt) {
    if (box.hidden) return;
    size.step(dt); swing.step(dt); squash.step(dt); age += dt;
    if (!on && size.value < .04) { box.hidden = true; size.set(0); return; }
    if (on) {
      // 说话时身子一点一点的，耳朵跟着抖。
      if (age < typed && age > beat) { beat = age + .15; Bunny.kick.squash.kick(random(.8, 1.5)); Bunny.kick.earFlare.kick(random(1.5, 4)); }
      if (hold && age > typed + hold) hush();
    }
    const [x, y] = tip(), s = clamp(size.value, 0, 1.3), q = clamp(squash.value, -.22, .26), dot = Math.min(devicePixelRatio || 1, 3);
    const next = `translate(${Math.round(x * dot) / dot}px,${Math.round(y * dot) / dot}px) rotate(${(swing.value * .09).toFixed(3)}rad) scale(${(s * (1 + q * .6)).toFixed(3)},${(s * (1 - q)).toFixed(3)})`;
    if (next !== pose) box.style.transform = pose = next;
  }

  /* ---------- 圆体里有没有这些字 ---------- */
  const have = new Set(NoelGlyphs.own), extra = new Set(NoelGlyphs.more), WIDE = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/;
  let more = null;
  /* 常用字放在第二个文件里，用到了才下载。下载不了或者有生僻字，那一句就整句用系统字体，免得一行里混着两种字形。 */
  function covers(line) { return ![...line].some(c => WIDE.test(c) && !have.has(c)); }
  function fetchFor(line) {
    if (![...line].some(c => WIDE.test(c) && !have.has(c) && extra.has(c))) return Promise.resolve();
    return more ||= new FontFace('NoelRoundMore', 'url(assets/round-more.woff2)', { weight: '100 900' }).load().then(f => { document.fonts.add(f); for (const c of extra) have.add(c); }).catch(() => {});
  }
  return { CUT, say, hush, step, place, fit, covers, fetchFor, nudge() { if (on) { squash.kick(2.2); swing.kick(random() < .5 ? 5 : -5); } }, get on() { return on; }, get text() { return on ? text.replaceAll('\n', '') : ''; }, get typing() { return on && age < typed; }, calm };
})();
