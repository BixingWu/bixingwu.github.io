/* 全站共用的节奏。所有东西都用同一种软弹簧，动起来像同一团绒毛做的。 */
const Motion = (() => {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => t * t * (3 - 2 * t);
  const out = t => 1 - (1 - t) ** 3;
  // 冲过头一点再回来，是全站统一的“软弹”手感。
  const bounce = t => { const u = t - 1; return 1 + 2.3 * u * u * u + 1.3 * u * u; };
  const random = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
  const pick = list => list[Math.floor(Math.random() * list.length)];

  class Spring {
    constructor(value = 0, stiffness = 170, damping = 12) {
      this.value = this.target = value;
      this.speed = 0;
      this.k = stiffness;
      this.c = damping;
    }
    kick(speed) { if (!calm.matches) this.speed += speed; return this; }
    set(value) { this.value = this.target = value; this.speed = 0; return this; }
    step(dt) {
      if (calm.matches) { this.value = this.target; this.speed = 0; return this.value; }
      for (let left = dt; left > 0; left -= 1 / 120) {
        const h = Math.min(left, 1 / 120);
        this.speed += ((this.target - this.value) * this.k - this.speed * this.c) * h;
        this.value += this.speed * h;
      }
      return this.value;
    }
  }

  // 补间跟着主循环走：页面切到后台会一起暂停，快进时会一起加速。
  const jobs = new Set();
  let rate = 1;
  function tween(ms, draw = () => {}, curve = t => t) {
    if (calm.matches || ms <= 0) { draw(curve(1), 1); return Promise.resolve(); }
    return new Promise(resolve => jobs.add({ age: 0, ms: ms / 1000, draw, curve, resolve }));
  }
  const wait = ms => tween(ms);
  function tick(dt) {
    for (const job of jobs) {
      job.age += dt;
      const t = Math.min(1, job.age / job.ms);
      job.draw(job.curve(t), t);
      if (t === 1) { jobs.delete(job); job.resolve(); }
    }
  }
  /* 重活写成生成器，每 yield 一次就是一小段，yield 1 表示这一帧先歇着。每帧只做几毫秒，动画不会因此停顿。 */
  const chores = [];
  const chore = job => new Promise(resolve => chores.push({ job, resolve }));
  function work(ms) {
    const end = performance.now() + ms;
    while (chores.length) { const c = chores[0], r = c.job.next(); if (r.done) { chores.shift(); c.resolve(r.value); } else if (r.value === 1) return; if (performance.now() >= end) return; }
  }
  return {
    calm, clamp, lerp, ease, out, bounce, random, pick, Spring, tween, wait, tick, chore, work,
    get rate() { return rate; }, set rate(v) { rate = v; }
  };
})();
