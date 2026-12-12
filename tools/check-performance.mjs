// Compare the same Hugo output before/after a change without publishing or contacting a live site.
// node tools/check-performance.mjs BUILD_DIRECTORY [ABSOLUTE_PATH_TO_PLAYWRIGHT]
import { createRequire } from "node:module";
import { readdirSync, realpathSync, statSync } from "node:fs";
import { join, sep } from "node:path";

const [, , directory, playwright = "playwright"] = process.argv;
if (!directory || directory === "--help") {
  console.log("Usage: node tools/check-performance.mjs BUILD_DIRECTORY [ABSOLUTE_PATH_TO_PLAYWRIGHT]");
  process.exit(directory ? 0 : 1);
}
const root = realpathSync(directory);
const { chromium } = createRequire(import.meta.url)(playwright);
const origin = "http://127.0.0.1";
const screens = [
  { width: 1440, height: 1000, dpr: 1 },
  { width: 390, height: 844, dpr: 3 }
];

function pages(path = "/") {
  const result = [];
  for (const entry of readdirSync(join(root, path), { withFileTypes: true })) {
    if (entry.isDirectory()) result.push(...pages(path + entry.name + "/"));
    else if (entry.isFile() && entry.name === "index.html") result.push(path);
  }
  return result;
}

async function measure(browser, path, { width, height, dpr }) {
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: dpr, offline: true
  });
  const page = await context.newPage();
  const errors = new Set();
  let bytes = 0;
  let requests = 0;
  // Only serve files from this local build. An untouched access page must never request a payload.
  await context.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const resource = decodeURIComponent(url.pathname);
    if (request.method() !== "GET" || url.origin !== origin || /\.bin$/i.test(resource)) {
      errors.add("Unexpected external or encrypted request");
      return route.abort();
    }
    try {
      const file = realpathSync(join(root, resource, resource.endsWith("/") ? "index.html" : ""));
      if (!file.startsWith(root + sep) || /\.bin$/i.test(file)) throw Error();
      const size = statSync(file).size;
      await route.fulfill({ path: file });
      bytes += size;
      requests++;
    } catch {
      errors.add("Unavailable local asset " + resource);
      await route.abort().catch(() => {});
    }
  });
  page.on("pageerror", error => errors.add(error.message));
  page.on("console", message => {
    if (message.type() === "error") errors.add(message.text());
  });
  await page.addInitScript(() => {
    if (window !== window.top) return;
    window.loadStats = { lcp: 0, cls: 0, longTasks: 0 };
    for (const type of ["largest-contentful-paint", "layout-shift", "longtask"]) {
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          if (type === "largest-contentful-paint") window.loadStats.lcp = Math.round(entry.startTime);
          if (type === "layout-shift" && !entry.hadRecentInput) window.loadStats.cls += entry.value;
          if (type === "longtask") window.loadStats.longTasks++;
        }
      }).observe({ type, buffered: true });
    }
  });
  const session = await context.newCDPSession(page);
  await session.send("Performance.enable");
  async function layouts() {
    const { metrics } = await session.send("Performance.getMetrics");
    return metrics.find(metric => metric.name === "LayoutCount").value;
  }
  try {
    await page.goto(origin + path);
    await page.evaluate(() => document.fonts.ready);
    // Fixed sampling window after fonts settle, independent of subsequent scrolling.
    await page.waitForTimeout(1050);
    const { lcp, cls, longTasks, overflow } = await page.evaluate(() => ({
      ...window.loadStats, overflow: document.documentElement.scrollWidth - innerWidth
    }));
    if (overflow > 1) errors.add("Horizontal overflow");
    const row = { path, width, KiB: Math.round(bytes / 1024), requests,
      layouts: await layouts(), lcpMs: lcp, cls: +cls.toFixed(4), longTasks };
    if (path === "/") {
      await page.locator("nav a").last().hover({ timeout: 3000 });
      await page.waitForTimeout(600);
      row.hoverLayouts = await layouts() - row.layouts;
      // Check the final anchor position independently of the hover measurement and scroll duration.
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.locator('nav a[href="#publications"]').click({ timeout: 3000 });
      await page.waitForFunction(() => {
        const bar = document.querySelector(".site-bar");
        return bar.getBoundingClientRect().top === 0 &&
          bar.querySelector("nav [aria-current]")?.hash === "#publications";
      }, null, { timeout: 3000 });
      const figure = page.locator(".figure-link").first();
      await figure.click({ timeout: 3000 });
      await page.locator("#figure-zoom").click({ timeout: 3000 });
      const enlarged = await page.locator("#figure-stage").evaluate(stage =>
        stage.scrollWidth > stage.clientWidth && stage.closest("dialog").scrollWidth <= innerWidth);
      if (!enlarged) errors.add("Figure does not zoom within the dialog");
      await page.keyboard.press("Escape");
      await page.locator("#figure-dialog").waitFor({ state: "hidden", timeout: 3000 });
      if (!await figure.evaluate(link => link === document.activeElement)) errors.add("Lost figure focus");
      await page.locator("#experience").scrollIntoViewIfNeeded();
      await page.waitForFunction(() => {
        const marks = document.querySelectorAll(".school-mark:has(img), .school-mark[data-logo]");
        return [...marks].every(mark => mark.querySelector("img")?.naturalWidth > 0);
      }, null, { timeout: 4000 });
    }
    if (errors.size) throw Error([...errors].join(", "));
    return row;
  } catch (error) {
    throw Error(path + " at " + width + "px: " + error.message, { cause: error });
  } finally {
    await context.close();
  }
}

const paths = pages().sort();
if (!paths.includes("/")) throw Error("Expected a Hugo build with index.html");
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const results = [];
  for (const path of paths) {
    for (const screen of screens) results.push(await measure(browser, path, screen));
  }
  console.table(results);
} finally {
  await browser.close();
}
