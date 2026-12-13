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
