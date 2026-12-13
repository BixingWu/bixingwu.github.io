// Run with node --test tools/meeting/test_slides_editor.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const api = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../../assets/slides-editor.js"), "utf8"), api);

const source = [
  "---", "title: Session", "---", "slot: 12", "", "# Opening", "", "Note:", "Private cue", "---",
  "slot: 3", "kicker: Paper", "source: [paper](https://example.org/paper)", "title: Short title", "",
  "## A question", "", "![figure](figs/a.png)", "", "The **evidence**.", "", "Notes:", "Private cue", ""
].join("\r\n");
const pages = [
  { slot: "3", links: ["https://example.org/paper"], images: 1, items: [{kind:"kicker:"}, {kind:"##"}, {kind:"text"}] },
  { slot: "12", links: [], images: 0, items: [{kind:"#"}] }
];
const revised = api.reviseReading(source, pages, 0, ["Paper", "A new question", "The **evidence**."]);

test("stable slots isolate the selected field, preserving CRLF, figures, settings and notes", () => {
  assert.equal(revised, source.replace("## A question", "## A new question"));
  assert.equal(api.reviseReading(source, pages, 1, ["封面"]), source.replace("# Opening", "# 封面"));
});

test("colored phrases survive saving, live rendering and reopening without changing the notes", async () => {
  const line = "The [cue]{.blue} led to a [miss]{.red}. **Why?**";
  const result = api.reviseReading(source, pages, 0, ["Paper", "A question", line]);
  const handle = file();
  await api.saveReadingFile(handle, source, result);
  assert.equal(handle.text, source.replace("The **evidence**.", line));
  const saved = api.readingFields(handle.text, pages).rows[0][2].value;
  const runs = structuredClone(api.readingRuns(saved));
  assert.deepEqual(runs, ["The ", { text: "cue", style: "blue" }, " led to a ",
    { text: "miss", style: "red" }, ". ", { text: "Why?", style: "bold" }]);
  assert.equal(runs.map(run => typeof run === "string" ? run : api.markReading(run.text, run.style)).join(""), line);
  for (const value of ["[x]{.green}", "[x]{.blue} [ref](url)", "[x]{.red}<br>", "[**x**]{.red}", "**[x]{.red}**"]) {
    assert.throws(() => api.reviseReading(source, pages, 0, ["Paper", "Title", value]), /one line/);
  }
});

test("selection formatting switches styles without nesting or swallowing spaces", () => {
  const field = {
    value: "A clue here", selectionStart: 1, selectionEnd: 7, focus() {},
    setRangeText(value, start, end) {
      this.value = this.value.slice(0, start) + value + this.value.slice(end);
      this.selectionStart = start;
      this.selectionEnd = start + value.length;
    }
  };
  assert.ok(api.formatReadingSelection(field, "blue"));
  assert.equal(field.value, "A [clue]{.blue} here");
  for (const [style, result] of [["red", "[clue]{.red}"], ["bold", "**clue**"], ["plain", "clue"]]) {
    assert.ok(api.formatReadingSelection(field, style));
    assert.equal(field.value, "A " + result + " here");
  }
  field.selectionStart = field.selectionEnd = 4;
  assert.equal(api.formatReadingSelection(field, "red"), false);
  field.value = "A [clue]{.red} here";
  assert.ok(api.formatReadingSelection(field, "blue"));
  assert.equal(field.value, "A [clue]{.blue} here");
  field.selectionStart = 0;
  assert.equal(api.formatReadingSelection(field, "blue"), false);
});

test("unrelated decks, changed layouts and structural edits are refused", () => {
  for (const text of [source.replace("slot: 3", "slot: 12"), source.replace("example.org", "example.com"),
      source.replace("![figure]", "Figure"), source.replace("## A", "# A")]) {
    assert.throws(() => api.readingFields(text, pages), /match/);
  }
  for (const changed of ["", "Notes:", "---", "line\n---\nslot: 9", "+++", "![a](a.png)"]) {
    assert.throws(() => api.reviseReading(source, pages, 0, ["Paper", "Title", changed]), /one line/);
  }
});

function file() {
  return {
    text: source, requestPermission: async () => "granted",
    async getFile() { return new Blob([this.text]); },
    async createWritable({ mode }) {
      assert.equal(mode, "exclusive");
      return {
        write: async data => { this.pending = data; this.externalChange?.(); },
        close: async () => { this.text = this.pending; this.afterClose?.(); },
        abort: async () => { this.pending = null; }
      };
    }
  };
}

test("save verifies bytes after closing and reports a failed readback", async () => {
  const handle = file();
  await api.saveReadingFile(handle, source, revised);
  assert.equal(handle.text, revised);
  handle.afterClose = () => { handle.text = "different"; };
  await assert.rejects(api.saveReadingFile(handle, revised, source), /verify/);
});

test("permission refusal and concurrent changes cannot silently overwrite the source", async () => {
  const handle = file();
  await assert.rejects(api.saveReadingFile(handle, revised, source), /changed elsewhere/);
  handle.externalChange = () => { handle.text = "newer version"; };
  await assert.rejects(api.saveReadingFile(handle, source, revised), /changed elsewhere/);
  assert.equal(handle.text, "newer version");
  assert.equal(handle.pending, null);
  handle.requestPermission = async () => "denied";
  await assert.rejects(api.saveReadingFile(handle, handle.text, source), /Allow writing/);
  assert.equal(handle.text, "newer version");
});
