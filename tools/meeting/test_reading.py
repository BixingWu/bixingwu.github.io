"""Regression tests for reading sessions. Run with python3 -B tools/meeting/test_reading.py."""

import json
from pathlib import Path
from types import SimpleNamespace
from tempfile import TemporaryDirectory
import unittest

import reading
import reading_ideas as ideas
import reading_sources as sources


class ReadingTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.folder = self.root / "session"
        self.vault = self.root / "vault"
        for path in ("Library", "web/assets/figures"):
            (self.vault / path).mkdir(parents=True)
        for path in ("figs", "reading"):
            (self.folder / path).mkdir(parents=True)
        self.source = self.folder / "slides.md"

    def card(self, name, key, status):
        note = self.vault / "Library" / f"{name}.md"
        note.write_text(f'---\narxiv: "{key}"\ncitekey: "{name}"\nstatus: {status}\n'
                        f'cover: "web/assets/figures/{name}.png"\n---\nEvidence\n## Notes\nPersonal\n')
        return note

    def test_selection_and_changes_follow_citations(self):
        card = self.card("First", "2604.01234", "meeting")
        self.card("Alias", "2605.01234", "archive")
        self.assertEqual([c["name"] for c in sources.select(self.vault)], ["First"])
        notion = self.root / "selection.md"
        url = "https://arxiv.org/abs/2605.01234"
        notion.write_text(f'# A\n<bookmark source="{url.replace("/abs/", "/pdf/")}v2" />\n## Question\nWhy?\n'
                          'Related: https://arxiv.org/abs/2606.99999\n# B\nhttps://arxiv.org/abs/2604.01234\n')
        cards = sources.select(self.vault, notion)
        self.assertEqual([c["name"] for c in cards], ["Alias", "First"])
        materials = sources.prepare(self.folder, self.vault, cards)
        text = reading.starter("Reading", "Topic", "Author", "Date", [("Paper", c["name"]) for c in cards], materials)
        self.source.write_text(text)
        html, info, _ = reading.render_deck(text, self.folder)
        self.assertEqual(len(info), 4)
        self.assertEqual(info[-1]["title"], "Discussion")
        self.assertIn('data-note-page="3"', html)
        for private in ("Personal", "Why?", str(self.vault)):
            self.assertNotIn(private, text + html + (self.folder / sources.INDEX).read_text())
        citations = ["", url, "", url]
        card.write_text(card.read_text().replace("Personal", "Private").replace("meeting", "done"))
        self.assertEqual(list(sources.changes(self.folder, self.vault, notion, citations)), [])
        notion.write_text(notion.read_text().replace("Why?", "How?"))
        changes = list(sources.changes(self.folder, self.vault, notion, citations))
        self.assertEqual(changes, ["Alias (2605.01234), slides 2, 4: changed notion."])
        notion.write_text(notion.read_text() + "\n# Discussion\nHow do the methods compare?")
        self.assertEqual(len(list(sources.changes(self.folder, self.vault, notion, citations))), 2)
        self.assertEqual(self.source.read_text(), text)

    def test_unmatched_or_ambiguous_selection(self):
        notion = self.root / "selection.md"
        notion.write_text("https://arxiv.org/abs/2604.00001")
        with self.assertRaisesRegex(ValueError, "No matching"):
            sources.select(self.vault, notion)
        for name in ("One", "Two"):
            self.card(name, "2604.00001", "meeting")
        with self.assertRaisesRegex(ValueError, "duplicate"):
            sources.select(self.vault, notion)

    def test_layout_and_private_notes(self):
        text = "layout: bottom\n\n## Title\n![Plot](figs/a.png)\nFirst point\n\nNote:\nPrivate cue"
        classic, _, _ = reading.render_deck(text, self.folder)
        self.assertNotIn("rd-paramecium", classic)
        html, info, _ = reading.render_deck("---\ntheme: paramecium\n---\n" + text, self.folder)
        self.assertIn("rd-paramecium", html)
        self.assertLess(html.index("First point"), html.index("<figure"))
        self.assertNotIn("Private cue", html)
        self.assertEqual(info[0]["notes"], "Private cue")
        with self.assertRaisesRegex(reading.SourceError, "outside"):
            reading.render_deck(text.replace("figs/", "../"), self.folder)

    def test_page_edits_preserve_neighbors_and_reject_stale_sources(self):
        before = b"# Cover\r\n---\r\nslot: 8\r\n## Old\r\n---\r\n## Final"
        self.source.write_bytes(before)
        view = reading.Preview(self.folder, None)
        view.source = before
        request = {"slide": 2, "version": view.version}
        for text in ("", "## New", "slot: 8\n## New\n---\n## Extra"):
            with self.assertRaises(reading.SourceError):
                view.edit(dict(request, text=text))
        view.edit(dict(request, text="slot: 8\n## New"))
        with self.assertRaisesRegex(reading.SourceError, "source changed"):
            view.edit(dict(request, text="slot: 8\n## Concurrent"))
        self.assertEqual(self.source.read_bytes(), before.replace(b"Old", b"New"))

    def test_wide_figure_follows_explanation_only_in_new_theme(self):
        source = "## Why?\n\nThe reason.\n\n![Plot](figs/a.png)\n\nNote:\nPrivate"
        classic, _, _ = reading.render_deck(source, self.folder)
        updated, _, _ = reading.render_deck("---\ntheme: paramecium\n---\n" + source, self.folder)
        self.assertIn("rd-a-top", classic)
        self.assertIn("rd-a-bottom", updated)
        self.assertLess(updated.index("The reason."), updated.index("<figure"))
        cover = "# Talk\n+++\n![Cover](figs/missing.png)"
        _, info, _ = reading.render_deck(cover, self.folder)
        self.assertIn(reading.WAITING, info[0]["warnings"][0]["message"])

    def test_directives_track_stable_slots_and_are_never_projected(self):
        first, last = "slot: 9\n## First", "slot: 4\n## Last"
        self.source.write_text(first + "\n---\n" + last)
        view = reading.Preview(self.folder, None)
        view.source = self.source.read_bytes()
        _, view.info, _ = reading.render_deck(self.source.read_text(), self.folder)
        ideas.create(self.folder, view.info, ["Private reading"])
        path = self.folder / ideas.FILE
        path.write_bytes(path.read_bytes().replace(b"\n", b"\r\n"))
        ideas.review(self.folder, view.info, record=True)
        request = {"slide": 2, "version": view.version}
        edit = view.edit(request, idea=True)
        self.assertEqual(edit["text"], "")
        view.edit({**request, **edit, "text": "只看右图。\n保留数字。"}, idea=True)
        self.assertEqual(self.source.read_bytes(), view.source)
        self.assertIn("只看右图。\r\n保留数字。".encode(), path.read_bytes())
        with self.assertRaisesRegex(ValueError, "changed elsewhere"):
            view.edit(dict(request, **edit), idea=True)
        html, moved, _ = reading.render_deck(last + "\n---\n" + first, self.folder)
        pending = ideas.review(self.folder, moved)
        self.assertEqual(len(pending), 1)
        self.assertIn("第 1 页 · Last", pending[0])
        self.assertNotIn("只看右图", html + reading.notes_file("Reading", moved))
        self.assertNotIn("Private reading", html)
        ideas.review(self.folder, moved, record=True)
        self.assertEqual(ideas.review(self.folder, moved), [])
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            ideas.sections("### Copy <!-- slot:4 -->\n" + ideas.read(self.folder))

    def test_browser_edits_only_visible_content_and_preserves_legacy_notes(self):
        source = "slot: 3\r\n## First\r\n\r\nNote:\r\n私人讲稿\r\n---\r\n## Second\r\n"
        self.source.write_bytes(source.encode())
        view = reading.Preview(self.folder, None)
        view.source = self.source.read_bytes()
        _, view.info, _ = reading.render_deck(source, self.folder)
        self.assertFalse(view.info[1]["warnings"])
        self.assertNotIn("notes", view.state()["slides"][0])
        request = {"slide": 1, "version": view.version}
        self.assertEqual(view.edit(request)["text"], "slot: 3\n## First")
        with self.assertRaisesRegex(reading.SourceError, "slide content only"):
            view.edit(dict(request, text="slot: 3\n## Edited\nNotes:\nHidden"))
        view.edit(dict(request, text="slot: 3\n## Edited"))
        self.assertEqual(self.source.read_bytes(), source.replace("First", "Edited").encode())

    def test_private_notes_can_be_cleared_without_overwriting_an_unrelated_file(self):
        notes = self.folder / reading.NOTES
        notes.write_text("Personal")
        self.source.write_text("## Page")
        reading.convert(self.folder)
        self.assertEqual(notes.read_text(), "Personal")
        self.source.write_text("## Page\n\nNote:\nPrivate cue")
        reading.convert(self.folder)
        self.assertIn("Private cue", notes.read_text())
        self.source.write_text("## Page")
        reading.convert(self.folder)
        self.assertNotIn("Private cue", notes.read_text())

    def test_scoped_export_protects_other_slides_and_their_notes(self):
        manifest = {"title": "Talk", "slides": [reading.FRAGMENT], "output": "report.html"}
        (self.folder / "meeting.json").write_text(json.dumps(manifest))
        source = "slot: 1\n# Cover\nNote:\nPrivate opening\n---\nslot: 8\n## Claim\nNote:\nPrivate cue"
        self.source.write_text(source)
        args = SimpleNamespace(directory=self.folder, strict=True, no_previews=True, only_slide=[])
        reading.command_build(args)
        output = self.folder / "report.html"
        original = output.read_bytes()
        args.only_slide = [2]
        self.source.write_text(source.replace("Private opening", "Unrelated change"))
        with self.assertRaisesRegex(ValueError, "notes"):
            reading.command_build(args)
        self.source.write_text(source.replace("# Cover", "# Wrong page"))
        with self.assertRaisesRegex(RuntimeError, "only-slide"):
            reading.command_build(args)
        self.source.write_text(source.replace("## Claim", "## Claim\n\n![Plot](figs/missing.png)"))
        with self.assertRaisesRegex(ValueError, "previous HTML"):
            reading.command_build(args)
        self.assertEqual(output.read_bytes(), original)
        self.source.write_text(source.replace("## Claim", "## Finding"))
        reading.command_build(args)
        self.assertIn("Finding", output.read_text())
        self.assertNotIn("Private cue", output.read_text())


if __name__ == "__main__":
    unittest.main()
