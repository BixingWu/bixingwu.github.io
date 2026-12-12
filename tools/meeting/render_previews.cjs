// Render deck thumbnails, or one full-size slide for reviewing an edit.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

function loadChromium() {
  try {
    return require("playwright").chromium;
  } catch {
    const runtime = path.join(path.dirname(process.execPath), "..", "node_modules", "playwright");
    const desktop = path.join(os.homedir(), ".cache", "codex-runtimes", "codex-primary-runtime",
      "dependencies", "node", "node_modules", "playwright");
    return require(fs.existsSync(runtime) ? runtime : desktop).chromium;
  }
}

async function render() {
  const args = process.argv.slice(2);
  const [option, number, source, output] = args;
  const selected = Number(number);
  if (args.length && (args.length !== 4 || option !== "--slide" ||
      !Number.isSafeInteger(selected) || selected < 1 || path.extname(output).toLowerCase() !== ".png")) {
    throw new Error("Usage: render_previews.cjs --slide PAGE deck.html review.png (or pipe HTML on stdin for thumbnails)");
  }
  if (source && path.resolve(source) === path.resolve(output)) throw new Error("Choose a separate PNG output.");
  const html = fs.readFileSync(source || 0, "utf8");
  const chromium = loadChromium();
  let browser;
  try {
    browser = await chromium.launch({channel: "chrome"});
  } catch (chromeError) {
    try {
      browser = await chromium.launch();
    } catch (chromiumError) {
      throw new Error("Could not start a browser for offline slide previews.\n" +
        "Local Chrome: " + chromeError.message + "\nPlaywright Chromium: " + chromiumError.message);
    }
  }
  try {
    const context = await browser.newContext({
      viewport: {width: 1280, height: 720}, deviceScaleFactor: source ? 1 : 0.25,
      offline: true, serviceWorkers: "block", reducedMotion: "reduce", colorScheme: "light",
    });
    await context.route("**/*", route => route.abort());
    const page = await context.newPage();
    // Apply the same inline-only resource boundary as the encrypted viewer.
    const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; base-uri 'none'; form-action 'none'";
    const meta = `<meta http-equiv="Content-Security-Policy" content="${policy}">`;
    await page.setContent(html.replace(/<head>/i, head => head + meta), {waitUntil: "load"});
    await page.evaluate(() => document.querySelector('#toggle-previews[aria-expanded="true"]')?.click());
    await page.addStyleTag({content: `
      #slide-previews, #preview-backdrop, .deck-tools, #meeting-notes { display: none !important; }
      body.presenting #slides { position: fixed; inset: 0; width: 100vw; height: 100vh; overflow: hidden; }
      *, *::before, *::after { animation: none !important; transition: none !important; }
    `});
    const slides = page.locator("#slides > section.slide");
    const count = await slides.count();
    if (!count) throw new Error("No top-level slides found.");
    if (source && selected > count) throw new Error(`Choose a slide from 1 through ${count}.`);
    if (source) await page.locator(`[data-slide-number="${selected}"]`).evaluate(button => button.click());
    const previews = [];
    const first = source ? selected - 1 : 0;
    const last = source ? selected : count;
    for (let i = first; i < last; i++) {
      if (i > first) await page.locator("#next").evaluate(button => button.click());
      const slide = slides.nth(i);
      await slide.waitFor({state: "visible"});
      await slide.evaluate(async section => {
        for (const video of section.querySelectorAll("video")) {
          video.pause();
          if (video.poster) {
            const poster = new Image();
            poster.src = video.poster;
            await poster.decode();
            // Seeking presents a decoded frame. Reset the preview's video to its poster.
            video.controls = false;
            video.autoplay = false;
            video.removeAttribute("src");
            video.querySelectorAll("source").forEach(source => source.remove());
            video.load();
          } else if (video.readyState >= 1) {
            video.currentTime = 0;
          }
        }
        for (const svg of section.querySelectorAll("svg")) {
          svg.pauseAnimations();
          svg.setCurrentTime(0);
        }
        await Promise.all(Array.from(section.querySelectorAll("img"), image => {
          image.loading = "eager";
          return image.decode();
        }));
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(resolve));
      });
      if (source) {
        await page.screenshot({type: "png", path: output});
        return;
      }
      if (await slide.evaluate(section => section.hasAttribute("data-rd-overflow"))) {
        throw new Error(`Slide ${i + 1} overflows at 1280 × 720. Split the findings or move detail to the speaker notes.`);
      }
      const jpeg = await page.screenshot({type: "jpeg", quality: 84});
      previews.push("data:image/jpeg;base64," + jpeg.toString("base64"));
    }
    process.stdout.write(JSON.stringify(previews));
  } finally {
    await browser.close();
  }
}

render().catch(error => {
  console.error("Offline slide renderer:", error.message);
  process.exitCode = 1;
});
