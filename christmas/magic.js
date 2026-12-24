/* 粒子魔法：把一幅画面拆成小绒球，聚成一颗一闪一闪的绒星，再拼成另一幅画面。 */
const Magic = (() => {
  const { clamp, chore } = Motion;
  const BLINK = 1.88; // 星星闪第一下的时刻，第二下在 .27 秒后
  const MOST = 56000;
  let run = null, held = null, cap = 0, nimble = false;

  const snap = (size, scale) => Math.max(1, Math.round(size * scale)) / scale;
  function sizes(view, box, big) {
    const most = cap || (Paint.gl ? MOST : 16000);
    const wide = snap(Math.max(2.2, Math.sqrt(view.w * view.h * .52 / most)), view.scale), small = snap(Math.max(1.7, Math.sqrt(box[2] * box[3] * .5 / Math.min(most, 24000))), view.scale);
    return big ? [wide, small] : [small, wide];
  }
  /* 绒星从中心到尖角的大小。 */
  const radius = view => Math.min(view.w * .84, view.h * .72) * .5;

  /* 开场前悄悄试画：显卡先把粒子的着色器备好，再按它的真实速度决定绒球的数量。 */
  function warm(view) {
    if (!Paint.gl || cap) return;
    const d = new Float32Array(MOST * 14), g = sizes(view, [0, 0, 1, 1], true)[0]; let s = 7; const r = () => (s = s * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < d.length; i += 14) { d[i] = d[i + 2] = r() * view.w; d[i + 1] = d[i + 3] = r() * view.h; d[i + 4] = r(); d[i + 5] = r(); d[i + 6] = (i / 14 + .5) / MOST; d[i + 7] = r(); d.fill(.8, i + 8, i + 14); }
    Paint.loadMagic(d);
    const o = { t: 1.5, center: [view.w / 2, view.h / 2], fit: [view.h, view.h], body: [view.w / 2, 90], grain: [g, g], pace: [.40, 1.42, 2.36, .74], form: [radius(view), 1, BLINK, .98] }, once = () => Paint.trial(() => Paint.magic(o));
    once(); const ms = Math.min(once(), once()); cap = Math.round(clamp(MOST * 9 / Math.max(1, ms), 14000, MOST)); nimble = ms < 4;
  }

  /* 收集画面上有内容的小格，按颜色排好队。颜色相近的会配成一对，粉信封多半会变成粉帽子。
     loose：拍下以后画面还会轻轻动，边缘多留一圈小格，炸开时不会少一条边。 */
  function* cells(plan, key, shot, cols, rows, size, box, loose) {
    yield 1; yield 1; for (let i = 0; i < 40 && !plan.off && !shot.ready(); i++) yield 1;
    if (plan.off) return shot.drop();
    shot.settle(); yield 1; const { px, flip } = shot.read(); yield;
    const x0 = box ? clamp(Math.ceil(box[0] / size - .5), 0, cols) : 0, x1 = box ? clamp(Math.floor((box[0] + box[2]) / size - .5) + 1, x0, cols) : cols, y0 = box ? clamp(Math.ceil(box[1] / size - .5), 0, rows) : 0, y1 = box ? clamp(Math.floor((box[1] + box[3]) / size - .5) + 1, y0, rows) : rows, wide = x1 - x0;
    const src = new Int32Array(wide * (y1 - y0)), keys = new Uint16Array(src.length), start = new Uint32Array(514); let n = 0;
    const solid = (x, y) => { if (x < 0 || y < 0 || x >= cols || y >= rows) return -1; const p = ((flip ? rows - 1 - y : y) * cols + x) * 4; return px[p + 3] < 20 ? -1 : p; };
    const scan = y => {
      for (let x = x0, i = (y - y0) * wide; x < x1; x++, i++) {
        let p = solid(x, y); if (p < 0 && loose) p = Math.max(solid(x - 1, y), solid(x + 1, y), solid(x, y - 1), solid(x, y + 1));
        src[i] = p; if (p < 0) continue;
        const k = flip ? 1 / px[p + 3] : 1 / 255, q = Math.min(511, Math.max(0, ((px[p] - px[p + 1]) * 3 + px[p] - px[p + 2]) * k + 4 + Math.random() * .22) * 60) | 0;
        keys[i] = q; start[q + 1]++; n++;
      }
    };
    for (let y = y0; y < y1; y++) { scan(y); if ((y & 7) === 7) { yield; if (plan.off) return; } }
    for (let k = 1; k < 514; k++) start[k] += start[k - 1];
    const list = new Float32Array(n * 5);
    const fill = y => {
      for (let x = x0, i = (y - y0) * wide; x < x1; x++, i++) {
        const p = src[i]; if (p < 0) continue;
        const at = start[keys[i]]++ * 5, k = flip ? 1 / px[p + 3] : 1 / 255;
        list[at] = (x + .5) * size; list[at + 1] = (y + .5) * size; list[at + 2] = Math.min(1, px[p] * k); list[at + 3] = Math.min(1, px[p + 1] * k); list[at + 4] = Math.min(1, px[p + 2] * k);
      }
    };
    for (let y = y0; y < y1; y++) { fill(y); if ((y & 7) === 7) { yield; if (plan.off) return; } }
    plan[key] = { n, list };
  }

  /* 六十四颗一小批，批内按高低排队。星星的下半截对着小兔的脚，绒星就会从底下化开。 */
  const BATCH = 64, high = new Float32Array(BATCH), who = new Uint32Array(BATCH);
  function sort(n) {
    for (let i = 1; i < n; i++) { const v = high[i], w = who[i]; let j = i - 1; while (j >= 0 && high[j] < v) { high[j + 1] = high[j]; who[j + 1] = who[j]; j--; } high[j + 1] = v; who[j + 1] = w; }
  }
  /* 星星上的位置用均匀的间隔再加一点抖动，绒球铺得匀，不会这里一堆、那里一个洞。算一次，以后一直用。 */
  let seeds = new Float32Array(0), sown = 0;
  function* sow(n = Paint.gl ? 60000 : 20000) {
    if (sown >= n) return;
    if (seeds.length < n * 2) { const more = new Float32Array(n * 2); more.set(seeds.subarray(0, sown * 2)); seeds = more; }
    const u = new Float32Array(BATCH), v = new Float32Array(BATCH), batch = (at, m) => {
      for (let i = 0; i < m; i++) { const k = at + i; u[i] = (k * .7548776662 + Math.random() * .02) % 1; v[i] = (k * .5698402910 + Math.random() * .05) % 1; high[i] = Paint.STAR[u[i] * 360 | 0][1] * (.74 + .26 * v[i] ** .4); who[i] = i; }
      sort(m); for (let i = 0; i < m; i++) { seeds[(at + i) * 2] = u[who[i]]; seeds[(at + i) * 2 + 1] = v[who[i]]; }
    };
    for (let c = 0; sown < n; c++) { const m = Math.min(BATCH, n - sown); batch(sown, m); sown += m; if ((c & 15) === 15) yield; }
  }

  function pastel(from, i, to, o, k) {
    const w = k * clamp(1.25 - (from[i] * .3 + from[i + 1] * .59 + from[i + 2] * .11) * 1.7);
    for (let q = 0; q < 3; q++) to[o + q] = from[i + q] + ([.74, .86, 1][q] - from[i + q]) * w;
  }
  /* 把两幅画面的绒球一一配对，装成显卡要的样子。 */
  function* pair(plan) {
    if (plan.off) return; yield* sow();
    const { A, B, big, view, box, center, grain } = plan; if (plan.off || !A || !B) return;
    if (!A.n || !B.n) { plan.done = true; return; }
    // 先打乱，再按画的先后给出前后位置：近处的绒球总是压住远处的。
    const n = Math.max(A.n, B.n), order = new Uint32Array(n), data = new Float32Array(n * 14); yield* sow(n);
    const mix = (i, end) => { for (; i < end; i++) { const j = Math.floor(Math.random() * (i + 1)); order[i] = order[j]; order[j] = i; } };
    for (let i = 0; i < n; i += 4096) { mix(i, Math.min(n, i + 4096)); yield; }
    const line = at => { const m = Math.min(BATCH, n - at); for (let i = 0; i < m; i++) { who[i] = order[at + i]; high[i] = B.list[Math.floor(who[i] * B.n / n) * 5 + 1]; } sort(m); for (let i = 0; i < m; i++) order[at + i] = who[i]; };
    if (big) for (let at = 0, c = 0; at < n; at += BATCH, c++) { line(at); if ((c & 15) === 15) yield; }
    if (plan.off) return; let top = Infinity, low = -Infinity;
    const load = (k, end) => {
      for (let o = k * 14; k < end; k++, o += 14) {
        const i = order[k], j = Math.floor(i * B.n / n), a = Math.floor(i * A.n / n) * 5, b = j * 5, extra = i && Math.floor((i - 1) * B.n / n) === j ? 2 : 0, y = B.list[b + 1];
        data[o] = A.list[a]; data[o + 1] = A.list[a + 1]; data[o + 2] = B.list[b]; data[o + 3] = y;
        // 颜色已经排过队，前后七等分就是七股颜色相近的丝带。
        data[o + 4] = seeds[k * 2]; data[o + 5] = seeds[k * 2 + 1]; data[o + 6] = (k + .5) / n; data[o + 7] = (Math.min(6, Math.floor((i / n + (Math.random() - .5) * .05) * 7 + 1e-6) & 7) + Math.random() * .999) / 7;
        // 树影和树干这些深色飞起来会显脏，提亮成柔和的粉彩。落位后显示的仍是原来的画面。
        pastel(A.list, a + 2, data, o + 8, .74); pastel(B.list, b + 2, data, o + 11, big ? .2 : .74);
        data[o + 11] += extra;
        if (y < top) top = y; if (y > low) low = y;
      }
    };
    for (let k = 0; k < n; k += 1024) { load(k, Math.min(n, k + 1024)); yield; }
    if (plan.off) return;
    // pace：散开的先后、每颗飞多久、什么时候开始落位、落位的先后；form 最后一项是落位要多久。
    const pace = big ? [.40, 1.42, 2.36, .74] : [.10, .66, .50, .40], land = big ? .98 : .66;
    plan.total = pace[2] + pace[3] + .2 + land; plan.count = n;
    plan.opts = { center, fit: [low, Math.max(1, low - top)], body: [box[0] + box[2] / 2, box[2] * .40], grain, pace, form: [big ? radius(view) : Math.min(view.w * .44, view.h * .42), big ? 1 : 0, big ? BLINK : 99, land] };
    yield 1; Paint.loadMagic(data); Paint.brief(plan.opts); plan.done = true;
  }

  /* 准备一次变身。shape 为 gather 时先聚成星星再拼成小兔，scatter 时直接散回雪夜；center 是星星的位置，box 是大兔所在的范围。
     依次调用 to、from 拍下终点和起点，后面的计算都摊到之后的每一帧里做，ready 兑现后就能 start。 */
  function prepare({ shape, view, box, center }) {
    const big = shape === 'gather', [ga, gb] = sizes(view, box, big), grid = g => [Math.ceil(view.w / g), Math.ceil(view.h / g)], era = Paint.era;
    const same = (v, b) => era === Paint.era && [v.w, v.h, v.scale, ...b].every((x, i) => Math.abs(x - [view.w, view.h, view.scale, ...box][i]) < .6);
    const plan = {
      big, view, box, center, grain: [ga, gb], done: false, off: false, ready: null, fits: same,
      to(draw) { const [c, r] = grid(gb); chore(cells(plan, 'B', Paint.shoot(draw, 1, c, r), c, r, gb, big ? box : null, false)); return plan; },
      // 起点拍得早（信封还没打开完）时，原尺寸的那张等到炸开的一刻再拍。
      from(draw) { const [c, r] = grid(ga); chore(cells(plan, 'A', Paint.shoot(draw, big ? -1 : 0, c, r), c, r, ga, big ? null : box, big)); plan.ready = chore(pair(plan)); return plan; },
      start(draw) {
        if (big) Paint.shoot(draw, 0, 0, 0);
        if (!plan.opts) return Promise.resolve(true);
        return new Promise(resolve => { run = { t: 0, total: plan.total, resolve, opts: plan.opts, count: plan.count }; });
      },
      cancel() { plan.off = true; }
    };
    return plan;
  }
  function update(dt) {
    if (!run) return;
    run.t += run.back ? -dt * 2.6 : dt;
    if (run.t >= run.total || run.t < 0) { const r = held = run; run = null; r.t = clamp(r.t, 0, r.total); r.resolve(!r.back); }
  }
  /* 半路关掉时倒着放回去。 */
  function rewind() { if (run) run.back = true; }
  function finish() { if (run) { run.back = false; run.t = run.total; update(0); } }
  /* 走完以后多留一帧，等下一幕接上，中间不会闪一下空白。 */
  function draw() { const r = run || held; if (r) Paint.magic({ ...r.opts, t: r.t }); }
  return { BLINK, radius, warm, sow, prepare, update, draw, finish, rewind, get nimble() { return nimble; }, get cap() { return cap; }, set cap(v) { cap = v; }, get count() { return (run || held || {}).count || 0; }, get on() { return !!run; }, get t() { return run ? run.t : 0; }, get progress() { return run ? clamp(run.t / run.total) : 1; } };
})();
