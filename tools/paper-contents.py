"""Create contents.json or read a bounded excerpt of a reviewed HTML article."""

import argparse
import json
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
from tempfile import NamedTemporaryFile


class PaperHeadings(HTMLParser):
    """Capture h2 text and the section anchors that the reader can actually open."""

    def __init__(self):
        super().__init__()
        self.containers = []
        self.ids = Counter()
        self.heading = None
        self.text = []
        self.contents = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        anchor = attrs.get("id", "")
        classes = set((attrs.get("class") or "").split())
        if anchor:
            self.ids[anchor] += 1
        if tag in {"section", "div"}:
            section = tag == "section" or bool(classes & {"ltx_section", "ltx_abstract", "ltx_bibliography", "ltx_appendix"})
            self.containers.append((tag, section, anchor, "ltx_appendix" in classes))
        if tag == "h2":
            if self.heading is not None:
                raise ValueError(f"line {self.getpos()[0]}: unclosed h2 before this heading")
            section = next((entry for entry in reversed(self.containers) if entry[1]), None)
            self.heading = (anchor or (section[2] if section else ""), self.getpos()[0],
                            "ltx_title_appendix" in classes or bool(section and section[3]))
            self.text = []
        elif tag == "br" and self.heading is not None:
            self.text.append(" ")

    def handle_data(self, data):
        if self.heading is not None:
            self.text.append(data)

    def handle_endtag(self, tag):
        if tag == "h2" and self.heading is not None:
            anchor, line, appendix = self.heading
            title = " ".join("".join(self.text).split())
            if not anchor or any(char.isspace() for char in anchor):
                raise ValueError(f"line {line}: give h2 {title!r} or its containing section a stable id")
            if not title:
                raise ValueError(f"line {line}: heading #{anchor} has no readable title")
            entry = {"id": anchor, "title": title}
            if appendix:
                entry["appendix"] = True
            self.contents.append(entry)
            self.heading = None
        if tag in {"section", "div"}:
            for index in range(len(self.containers) - 1, -1, -1):
                if self.containers[index][0] == tag:
                    del self.containers[index:]
                    break

    def result(self):
        if self.heading is not None:
            raise ValueError(f"line {self.heading[1]}: unclosed h2")
        if not self.contents:
            raise ValueError("no h2 headings found; supply params.contents for a custom outline")
        seen = set()
        for entry in self.contents:
            anchor = entry["id"]
            if anchor in seen or self.ids[anchor] != 1:
                raise ValueError(f"ambiguous heading #{anchor}; give every contents link a unique HTML id")
            seen.add(anchor)
        return self.contents


class AnchorExcerpt(HTMLParser):
    """Read the visible content of one element without printing the HTML export."""

    void = frozenset("area base br col embed hr img input link meta param source track wbr".split())
    blocks = frozenset("p div section h1 h2 h3 h4 h5 h6 figcaption caption tr li br".split())
    limit = 1600

    def __init__(self, anchor):
        super().__init__()
        self.anchor = anchor
        self.start = self.end = None
        self.stack = []
        self.parts = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if attrs.get("id") == self.anchor:
            if self.start is not None:
                raise ValueError(f"ambiguous anchor #{self.anchor}")
            self.start = self.getpos()
        elif not self.stack:
            return

        hidden = bool(self.stack and self.stack[-1][1])
        if not hidden:
            if tag in self.blocks:
                self.parts.append("\n")
            if tag in {"th", "td"}:
                self.parts.append(" | ")
                for attr in ("colspan", "rowspan"):
                    if attrs.get(attr, "1") != "1":
                        self.parts.append(f"[{attr}={attrs[attr]}] ")
            if tag == "a" and "data-figure-zoom" in attrs:
                href = (attrs.get("href") or "").strip()
                if href and not href.lower().startswith("data:"):
                    self.parts.append(f"[Original: {href}] ")
            if tag == "img":
                self.parts.append(f"[Image: {attrs.get('alt') or 'no alt text'}] ")
            if tag == "math" and attrs.get("alttext"):
                self.parts.append(f"${attrs['alttext']}$")
                hidden = True
        if tag not in self.void:
            self.stack.append((tag, hidden or tag in {"svg", "style", "script", "annotation"}))

    def handle_data(self, data):
        if self.stack and not self.stack[-1][1]:
            self.parts.append(data.replace("\n", " "))

    def handle_endtag(self, tag):
        if self.stack and self.stack[-1][0] == tag:
            _, hidden = self.stack.pop()
            if not hidden and tag in self.blocks:
                self.parts.append("\n")
            if not self.stack:
                self.end = self.getpos()

    def show(self, body, offset):
        if self.start is None:
            raise ValueError(f"anchor #{self.anchor} not found")
        if self.stack:
            raise ValueError(f"unclosed element in #{self.anchor}")
        lines = (" ".join(line.split()) for line in "".join(self.parts).split("\n"))
        excerpt = "\n".join(line for line in lines if line)
        if not 0 <= offset <= len(excerpt):
            raise ValueError(f"--offset must be between 0 and {len(excerpt)}")
        stop = min(len(excerpt), offset + self.limit)
        line, col = self.start
        end = f" · closing tag at {self.end[0]}:{self.end[1] + 1}" if self.end else ""
        print(f"{body}:{line}:{col + 1} · #{self.anchor}{end}")
        print(f"Text [{offset}:{stop}] of {len(excerpt)} characters")
        print(excerpt[offset:stop])
        if stop < len(excerpt):
            print(f"Remaining: {len(excerpt) - stop} characters · continue with --offset {stop}")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("body", type=Path, help="assets/papers/<slug>/body.html")
    cli.add_argument("--context", metavar="ID", help="read just this anchor; never write contents.json")
    cli.add_argument("--offset", type=int, help="resume the excerpt at this character offset")
    args = cli.parse_args()
    if args.context is not None and not args.context.removeprefix("#"):
        cli.error("--context requires a nonempty anchor")
    if args.offset is not None and args.context is None:
        cli.error("--offset requires --context ID")
    target = args.body.with_name("contents.json")
    try:
        parser = AnchorExcerpt(args.context.removeprefix("#")) if args.context else PaperHeadings()
        parser.feed(args.body.read_text(encoding="utf-8"))
        parser.close()
        if args.context:
            parser.show(args.body, args.offset or 0)
            return
        contents = parser.result()
        output = json.dumps(contents, ensure_ascii=False, indent=2) + "\n"
        if not target.exists() or target.read_text(encoding="utf-8") != output:
            with NamedTemporaryFile(mode="w", encoding="utf-8", dir=target.parent, delete=False) as draft:
                draft.write(output)
            Path(draft.name).replace(target)
    except (ValueError, OSError) as exc:
        cli.exit(1, f"{args.body}: {exc}\n")
    print(f"{target}: {len(contents)} headings")


if __name__ == "__main__":
    main()
