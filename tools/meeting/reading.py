#!/usr/bin/env python3
"""Paper-reading decks written in one Markdown file.

  reading.py new DIR --title TITLE [--paper "Stage=Paper"]...   start a session
  reading.py new DIR --title TITLE --folio VAULT [--notion MD]  start from paper cards or a reading list
  reading.py thoughts DIR                                       see the presenter's new questions and local edits
  reading.py changes DIR --folio VAULT [--notion MD]             locate changed sources without rewriting the deck
  reading.py watch DIR                                           preview in the browser; reloads when a file is saved
  reading.py check DIR                                           list slides that carry too much text or lack a figure
  reading.py build DIR                                           write report.html, with thumbnails
  reading.py refresh DIR                                         update layout.css and motion.js from the template

DIR is the private session folder. Its slides.md is the deck; reading/ holds one note per paper, written while
reading. reading-agent.md tells an assistant how to turn those notes into slides.
"""

import argparse
from datetime import date
from hashlib import sha256
import html
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import secrets
import shutil
import struct
import subprocess
import sys
import threading
import time
from urllib.parse import quote
import webbrowser

import reading_ideas

HERE = Path(__file__).resolve().parent
SHARED_CSS = ("research-layouts.css", "reading-layouts.css")
MOTION = "reading-motion.js"
WATCH = "reading-watch.js"
MARKER = "/* ==== This meeting ===="
SOURCE = "slides.md"
BUILD_DIR = ".build"
READING = "reading"
NOTE_TEMPLATE = "reading-note.md"
FRAGMENT = BUILD_DIR + "/slides.html"
PREVIEW = BUILD_DIR + "/preview.html"
NOTES = "notes.md"
DECK_KEYS = ("title", "footer", "stages", "steps", "theme")
SLIDE_KEYS = ("layout", "stage", "kicker", "source", "title", "split", "hero-split", "steps", "class", "slot", "band")
# How a slide places its figures. "auto" picks from the shape of the figures; the others force one arrangement.
ARRANGEMENTS = ("auto", "top", "side", "row", "stack", "bottom")
# What one slide may carry before "check" and the preview say so. A group meeting reads the figure, not the text.
# "stretch": a picture may be drawn this much wider than its own pixels before it looks soft.
BUDGET = {"words": 75, "text-only": 110, "bullet": 26, "bullets": 4, "headline": 76, "stretch": 1.3}
SPAN_CLASSES = {"red": "em-red", "blue": "em-blue", "muted": "rd-muted", "small": "rd-small", "big": "rd-big"}
RASTER = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif"}
# A figure named in slides.md before its file exists is laid out as a wide paper figure.
TO_COME = 2.2
EDITORS = {"vscode": "vscode://file/{path}:{line}", "cursor": "cursor://file/{path}:{line}",
           "zed": "zed://file/{path}:{line}", "sublime": "subl://open?url=file://{path}&line={line}"}


class SourceError(ValueError):
    """A problem in slides.md that the author can fix, with the line it is on."""

    def __init__(self, line, message):
        super().__init__(message)
        self.line = line
        self.message = message


# ---------------------------------------------------------------------------
# Inline text

INLINE = re.compile(r"""
    \\(?P<escaped>[\\`*\[\]{}()<>|#+!^~_-])
  | `(?P<code>[^`]+)`
  | \*\*(?P<strong>[^\s*](?:.*?[^\s])?)\*\*
  | \*(?P<em>[^\s*](?:[^*]*?[^\s*])?)\*
  | \[(?P<span>[^\]]+)\]\{\.(?P<cls>[a-z-]+)\}
  | \[(?P<text>[^\]]+)\]\((?P<url>[^)\s]+)\)
  | (?P<br><br\s*/?>)
""", re.VERBOSE)


def inline(text, line):
    """Markdown inline text to HTML: **bold**, *accent*, `code`, [text]{.red}, [text](url), <br>."""
    parts = []
    cursor = 0
    for match in INLINE.finditer(text):
        parts.append(html.escape(text[cursor:match.start()], quote=False))
        cursor = match.end()
        if match["escaped"] is not None:
            parts.append(html.escape(match["escaped"], quote=False))
        elif match["code"] is not None:
            parts.append("<code>" + html.escape(match["code"], quote=False) + "</code>")
        elif match["strong"] is not None:
            parts.append("<strong>" + inline(match["strong"], line) + "</strong>")
        elif match["em"] is not None:
            parts.append('<em class="em-blue">' + inline(match["em"], line) + "</em>")
        elif match["span"] is not None:
            name = SPAN_CLASSES.get(match["cls"])
            if not name:
                raise SourceError(line, f'Unknown style ".{match["cls"]}". Use one of: '
                                  + ", ".join("." + key for key in SPAN_CLASSES) + ".")
            parts.append(f'<span class="{name}">' + inline(match["span"], line) + "</span>")
        elif match["text"] is not None:
            url = match["url"]
            if not re.match(r"(https?://|mailto:|#)", url):
                raise SourceError(line, f'Link "{url}": write a full https:// address.')
            target = ' target="_blank" rel="noopener noreferrer"' if url.startswith(("http://", "https://")) else ""
            parts.append(f'<a href="{html.escape(url, quote=True)}"{target}>' + inline(match["text"], line) + "</a>")
        else:
            parts.append("<br>")
    parts.append(html.escape(text[cursor:], quote=False))
    # "28.6 → 43.9%" stays on one line.
    return re.sub(r"(?<=[\d%)]) → (?=[\d(])", "\u00a0→\u00a0", "".join(parts))


def plain(text):
    """The same text without markup, for titles and labels."""
    text = re.sub(r"\[([^\]]+)\]\{\.[a-z-]+\}", r"\1", text)
    text = re.sub(r"\[([^\]]+)\]\([^)\s]+\)", r"\1", text)
    text = re.sub(r"<br\s*/?>", " ", text)
    text = re.sub(r"\*\*|(?<!\\)[*`]", "", text)
    text = re.sub(r"\\([\\`*\[\]{}()<>|#+!^~_-])", r"\1", text)
    return " ".join(text.split())


# ---------------------------------------------------------------------------
# Reading slides.md

def split_source(text):
    """Front matter and slides. Each slide is (first line number, lines)."""
    lines = text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    settings = {}
    start = 0
    if lines and lines[0].strip() == "---":
        end = next((i for i in range(1, len(lines)) if lines[i].strip() == "---"), None)
        if end is None:
            raise SourceError(1, 'The settings at the top start with "---" and need a closing "---" line.')
        for number in range(1, end):
            line = lines[number].strip()
            if not line or line.startswith("#"):
                continue
            key, colon, value = line.partition(":")
            key = key.strip().lower()
            if not colon or key not in DECK_KEYS:
                raise SourceError(number + 1, f'Unknown deck setting "{line}". Known settings: ' + ", ".join(DECK_KEYS) + ".")
            settings[key] = (value.strip(), number + 1)
        start = end + 1
    slides = []
    first = start
    for number in range(start, len(lines) + 1):
        if number == len(lines) or lines[number].strip() == "---":
            chunk = lines[first:number]
            if any(line.strip() for line in chunk):
                slides.append((first + 1, chunk))
            first = number + 1
    if not slides:
        raise SourceError(start + 1, 'No slides yet. Write a slide, and separate slides with a line holding only "---".')
    return settings, slides


HEADER = re.compile(r"([a-z][a-z-]*)\s*:(?:\s+(.*))?$")
FIGURE = re.compile(r"""!\[([^\]]*)\]\(\s*([^)"]+?)(?:\s+"([^"]*)")?\s*\)\s*(?:\{([^}]*)\})?\s*$""")
ATTRIBUTE = re.compile(r"""\.([\w-]+)|([\w-]+)=(?:"([^"]*)"|(\S+))""")
TAKE = re.compile(r"(?:=>|⇒)\s+(.*)$")
ORDERED = re.compile(r"(\d+)[.)]\s+(.*)$")
BULLET = re.compile(r"[-*]\s+(.*)$")
ATTRS = re.compile(r"\{([^}]*)\}\s*$")
TABLE_RULE = re.compile(r"\s*:?-{1,}:?\s*$")


def cells_of(row):
    row = row.strip()
    if row.startswith("|"):
        row = row[1:]
    if row.endswith("|") and not row.endswith("\\|"):
        row = row[:-1]
    return [cell.strip().replace("\\|", "|") for cell in re.split(r"(?<!\\)\|", row)]


def starts_block(line):
    text = line.strip()
    return (not text or text in {"+++", "==="} or text.startswith(("#", "|", ">", "^ ", "<!--", "![")) or ORDERED.match(text)
            or BULLET.match(text) or TAKE.match(text) or text.lower() in {"note:", "notes:"}
            or (ATTRS.match(text) and text.startswith("{")))


def figure_attributes(text, line):
    """The {…} after a figure: .class names, box="x y w h" outlines and tag="x y words" remarks, in percent of the figure."""
    classes, boxes, tags = [], [], []
    for match in ATTRIBUTE.finditer(text or ""):
        if match[1]:
            classes.append(match[1])
            continue
        key, value = match[2], match[3] if match[3] is not None else match[4]
        numbers = value.split()
        try:
            if key == "box":
                box = [float(part) for part in numbers]
                if len(box) != 4 or min(box) < 0 or box[0] + box[2] > 100.5 or box[1] + box[3] > 100.5:
                    raise ValueError
                boxes.append(box)
            elif key == "tag":
                x, y = float(numbers[0]), float(numbers[1])
                words = " ".join(numbers[2:])
                if not words or not (0 <= x <= 100 and 0 <= y <= 100):
                    raise ValueError
                tags.append((x, y, words))
            else:
                raise SourceError(line, f'A figure takes .class, box="x y w h" and tag="x y words", not "{key}".')
        except (ValueError, IndexError):
            raise SourceError(line, f'{key}="{value}": box is "left top width height" and tag is "left top words", '
                              "with the numbers in percent of the figure (0 to 100).") from None
    return classes, boxes, tags


def parse_slide(first, lines):
    """One slide: its settings, an optional full-width hero band, its columns of blocks and its speaker notes."""
    slide = {"line": first, "keys": {}, "hero": [], "columns": [[]], "notes": "", "headline": None, "title": None}
    index = 0
    while index < len(lines) and not lines[index].strip():
        index += 1
    # Settings come first, one "key: value" per line. Keys are lowercase, so "Problem: …" stays normal text.
    while index < len(lines):
        text = lines[index].strip()
        match = HEADER.match(text)
        if not match or text in {"note:", "notes:"}:
            break
        key = match[1]
        if key not in SLIDE_KEYS:
            raise SourceError(first + index, f'"{key}:" is not a slide setting. Known settings: ' + ", ".join(SLIDE_KEYS)
                              + ". Normal text that starts this way needs a capital letter.")
        slide["keys"][key] = ((match[2] or "").strip(), first + index)
        index += 1
    pending = None

    def add(block):
        nonlocal pending
        if pending is not None:
            if block["kind"] != "table":
                raise SourceError(pending[1], "A {…} line belongs directly above a table.")
            block["classes"] = pending[0]
            pending = None
        slide["columns"][-1].append(block)

    while index < len(lines):
        raw = lines[index]
        text = raw.strip()
        number = first + index
        if not text:
            index += 1
        elif text.lower() in {"note:", "notes:"}:
            slide["notes_start"] = index
            slide["notes"] = "\n".join(lines[index + 1:]).strip()
            break
        elif text == "===":
            if slide["hero"]:
                raise SourceError(number, 'Use at most one "===" line per slide.')
            slide["hero"] = [col for col in slide["columns"] if col]
            slide["columns"] = [[]]
            index += 1
        elif text == "+++":
            if len(slide["columns"]) == 3:
                raise SourceError(number, "A slide has at most three columns.")
            slide["columns"].append([])
            index += 1
        elif text.startswith("<!--"):
            while index < len(lines) and "-->" not in lines[index]:
                index += 1
            if index == len(lines):
                raise SourceError(number, 'This comment needs a closing "-->".')
            index += 1
        elif text.startswith("#"):
            marks, _, title = text.partition(" ")
            title = title.strip()
            if set(marks) != {"#"} or len(marks) > 3 or not title:
                raise SourceError(number, 'Headings are "# Cover title", "## Slide headline" or "### Block label".')
            if len(marks) == 3:
                add({"kind": "label", "line": number, "text": title})
            else:
                if slide["headline"] is not None:
                    raise SourceError(number, "A slide has one headline. Use ### for labels inside the slide.")
                slide["headline"] = (title, number, len(marks))
                if len(marks) == 1:
                    add({"kind": "title", "line": number, "text": title})
            index += 1
        elif FIGURE.match(text):
            match = FIGURE.match(text)
            classes, boxes, tags = figure_attributes(match[4], number)
            add({"kind": "figure", "line": number, "alt": match[1].strip(), "path": match[2].strip(),
                 "caption": (match[3] or "").strip(), "classes": classes, "boxes": boxes, "tags": tags})
            index += 1
        elif text.startswith("{") and ATTRS.match(text):
            if pending is not None:
                raise SourceError(number, "Two {…} lines in a row. Keep one, directly above its table.")
            pending = ([word[1:] for word in ATTRS.match(text)[1].split() if word.startswith(".")], number)
            index += 1
        elif text.startswith("|"):
            rows = []
            while index < len(lines) and lines[index].strip().startswith("|"):
                rows.append(cells_of(lines[index]))
                index += 1
            if len(rows) < 2 or not all(TABLE_RULE.match(cell) for cell in rows[1]):
                raise SourceError(number, 'A table needs a header row and a rule row under it, e.g. "|---|---:|".')
            width = len(rows[0])
            for offset, row in enumerate(rows):
                if len(row) != width:
                    raise SourceError(number + offset, f"This table row has {len(row)} cells; the header has {width}.")
            add({"kind": "table", "line": number, "head": rows[0], "rule": rows[1], "rows": rows[2:], "classes": []})
        elif text.startswith(">"):
            quote_lines = []
            while index < len(lines) and lines[index].strip().startswith(">"):
                quote_lines.append(lines[index].strip()[1:].strip())
                index += 1
            add({"kind": "callout", "line": number, "text": " ".join(part for part in quote_lines if part)})
        elif ORDERED.match(text) or BULLET.match(text):
            ordered = bool(ORDERED.match(text))
            marker = ORDERED if ordered else BULLET
            items = []
            while index < len(lines):
                current = lines[index].strip()
                match = marker.match(current)
                if match:
                    items.append([match[2] if ordered else match[1], first + index])
                elif not current:
                    following = next((line.strip() for line in lines[index + 1:] if line.strip()), "")
                    if not marker.match(following):
                        break
                elif lines[index][:1] in " \t" or not starts_block(lines[index]):
                    items[-1][0] += " " + current
                else:
                    break
                index += 1
            add({"kind": "ol" if ordered else "ul", "line": number, "items": items})
        elif text.startswith("<"):
            block = []
            while index < len(lines) and lines[index].strip():
                block.append(lines[index])
                index += 1
            add({"kind": "html", "line": number, "text": "\n".join(block)})
        else:
            note = text.startswith("^ ")
            take = TAKE.match(text)
            block = [take[1] if take else text[2:] if note else text]
            index += 1
            while index < len(lines) and not starts_block(lines[index]) and not lines[index].strip().startswith("<"):
                block.append(lines[index].strip())
                index += 1
            add({"kind": "take" if take else "note" if note else "p", "line": number, "text": " ".join(block), "lines": block})
    if pending is not None:
        raise SourceError(pending[1], "A {…} line belongs directly above a table.")
    return slide


# ---------------------------------------------------------------------------
# Writing HTML

SIGNED = re.compile(r"([+\-−–])\s?(\d[\d.,]*)\s*(%|pp|pts?|dB|×)?$")
NUMBER = re.compile(r"[<>≈~]?\s?[+\-−–]?\d[\d.,]*\s*(%|pp|pts?|dB|×|x|k|M|MB|GB|s|ms|fps|FPS)?$")


def mark(line, dev):
    return f' data-l="{line}"' if dev else ""


def render_table(block, dev):
    head, rows = block["head"], block["rows"]
    align = []
    for position, rule in enumerate(block["rule"]):
        rule = rule.strip()
        left, right = rule.startswith(":"), rule.endswith(":")
        align.append("c" if left and right else "r" if right else "l" if left or position == 0 else "")
    bold = [bool(re.fullmatch(r"\*\*(.+)\*\*", row[0])) for row in rows if any(row[1:]) or len(row) == 1]
    # A bold first cell singles out a row. When every row has one, the column simply names the rows.
    lead = len(bold) > 1 and all(bold)
    classes = " ".join(["rd-table"] + (["lead"] if lead else []) + block["classes"])
    out = [f'<div class="evidence-scroll rd-scroll" role="region" tabindex="0" aria-label="Table"{mark(block["line"], dev)}>',
           f'<table class="{classes}">']

    def cell(tag, text, position, line, scope=""):
        names = [align[position]] if align[position] else []
        signed = SIGNED.match(text)
        if signed and tag == "td":
            names.append("neg" if signed[1] in "-−–" else "pos")
            text = ("−" if signed[1] in "-−–" else "+") + signed[2] + (signed[3] or "")
        elif tag == "td" and NUMBER.match(text):
            names.append("num")
        attribute = f' class="{" ".join(names)}"' if names else ""
        return f"<{tag}{attribute}{scope}>{inline(text, line)}</{tag}>"

    if any(head):
        out.append("<thead><tr>" + "".join(cell("th", text, position, block["line"], ' scope="col"')
                                             for position, text in enumerate(head)) + "</tr></thead>")
    out.append("<tbody>")
    for offset, row in enumerate(rows):
        line = block["line"] + 2 + offset
        if row[0] and not any(row[1:]) and len(row) > 1:
            out.append(f'<tr class="group"><th colspan="{len(row)}" scope="colgroup">{inline(row[0], line)}</th></tr>')
            continue
        strong = re.fullmatch(r"\*\*(.+)\*\*", row[0])
        opening = '<tr class="hi">' if strong and not lead else "<tr>"
        first_cell = strong[1] if strong else row[0]
        out.append(opening + cell("th", first_cell, 0, line, ' scope="row"')
                   + "".join(cell("td", text, position, line) for position, text in enumerate(row) if position) + "</tr>")
    out.append("</tbody></table></div>")
    return "\n".join(out)


def unique_ids(svg, prefix):
    """Two inlined drawings may reuse an id such as "arrow". Keep each drawing's references to itself."""
    ids = set(re.findall(r'\bid="([^"]+)"', svg))
    if not ids:
        return svg
    svg = re.sub(r'\bid="([^"]+)"', lambda m: f'id="{prefix}{m[1]}"', svg)
    svg = re.sub(r"url\(#([^)]+)\)", lambda m: f"url(#{prefix}{m[1]})" if m[1] in ids else m[0], svg)
    return re.sub(r'\b((?:xlink:)?href)="#([^"]+)"', lambda m: f'{m[1]}="#{prefix}{m[2]}"' if m[2] in ids else m[0], svg)


def image_size(path):
    """Width and height of an image file: pixels, or the viewBox of an SVG. None when the file does not say."""
    try:
        if path.suffix.lower() == ".svg":
            box = re.search(r'viewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)', path.read_text(encoding="utf-8")[:4000])
            return (float(box[1]), float(box[2])) if box else None
        with path.open("rb") as handle:
            head = handle.read(32)
            if head[:8] == b"\x89PNG\r\n\x1a\n":
                return struct.unpack(">II", head[16:24])
            if head[:6] in (b"GIF87a", b"GIF89a"):
                return struct.unpack("<HH", head[6:10])
            if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
                if head[12:16] == b"VP8X":
                    return int.from_bytes(head[24:27], "little") + 1, int.from_bytes(head[27:30], "little") + 1
                if head[12:16] == b"VP8L":
                    bits = int.from_bytes(head[21:25], "little")
                    return (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
                if head[12:16] == b"VP8 ":
                    width, height = struct.unpack("<HH", head[26:30])
                    return width & 0x3FFF, height & 0x3FFF
            if head[:2] == b"\xff\xd8":
                handle.seek(2)
                while True:
                    byte = handle.read(1)
                    while byte and byte != b"\xff":
                        byte = handle.read(1)
                    while byte == b"\xff":
                        byte = handle.read(1)
                    if not byte:
                        return None
                    kind = byte[0]
                    if 0xC0 <= kind <= 0xCF and kind not in (0xC4, 0xC8, 0xCC):
                        _, _, height, width = struct.unpack(">HBHH", handle.read(7))
                        return width, height
                    if kind in (0xD8, 0xD9) or 0xD0 <= kind <= 0xD7:
                        continue
                    handle.seek(struct.unpack(">H", handle.read(2))[0] - 2, 1)
    except (OSError, ValueError, struct.error, TypeError):
        return None
    return None


def figure_path(block, folder):
    """The file of a figure, or None while it is still to come: named in slides.md, not saved yet."""
    target = block["path"]
    line = block["line"]
    if re.match(r"[a-z]+:", target, re.I) or target.startswith("/"):
        raise SourceError(line, f'Figure "{target}": use a file inside this folder, e.g. figs/name.png.')
    path = folder / target
    if folder.resolve() not in path.resolve().parents:
        raise SourceError(line, f'Figure "{target}" is outside the session. Keep images in figs/.')
    if path.suffix.lower() != ".svg" and path.suffix.lower() not in RASTER:
        raise SourceError(line, f"{target}: figures are .svg or an image ({', '.join(sorted(RASTER))}).")
    return path if path.is_file() else None


def figure_ratio(block, folder):
    """Width over height. A figure whose size cannot be read counts as 16:10."""
    if "ratio" not in block:
        path = figure_path(block, folder)
        size = image_size(path) if path else None
        block["size"] = size
        block["ratio"] = size[0] / size[1] if size and size[0] > 0 and size[1] > 0 else (1.6 if path else TO_COME)
    return block["ratio"]


def render_figure(block, folder, count, dev):
    target = block["path"]
    line = block["line"]
    path = figure_path(block, folder)
    ratio = figure_ratio(block, folder)
    classes = " ".join(["rd-fig"] + block["classes"] + ([] if path else ["rd-wait"]))
    label = html.escape(block["alt"], quote=True)
    if path is None:
        # The slide is written first and the screenshot comes later: hold its place and say which file is expected.
        hint = "<small>Paste a screenshot on this slide, or save the file under this name.</small>" if dev else ""
        picture = (f'<div class="rd-blank" role="img" aria-label="{label}"><b>{html.escape(target)}</b>'
                   f'<span>{html.escape(block["alt"])}</span>{hint}</div>')
    elif path.suffix.lower() == ".svg":
        svg = path.read_text(encoding="utf-8")
        svg = re.sub(r"<\?xml.*?\?>|<!DOCTYPE.*?>|<!--.*?-->", "", svg, flags=re.S).strip()
        opening = re.match(r"<svg\b[^>]*>", svg)
        if not opening:
            raise SourceError(line, f"{target} does not start with an <svg> element.")
        tag = opening[0]
        if "viewBox" not in tag:
            raise SourceError(line, f'{target}: the <svg> element needs a viewBox, e.g. viewBox="0 0 440 280".')
        tag = re.sub(r'\s(?:width|height|role|aria-label)="[^"]*"', "", tag)
        tag = tag[:-1] + (f' role="img" aria-label="{label}">' if label else ' aria-hidden="true">')
        picture = unique_ids(tag + svg[opening.end():], f"f{count}-")
    else:
        source = quote("../" + target)
        size = block.get("size")
        pixels = f' width="{size[0]}" height="{size[1]}"' if size else ""
        picture = f'<img src="{html.escape(source, quote=True)}" alt="{label}"{pixels} decoding="async">'
    # Outlines and remarks sit on the figure itself, in percent of its width and height.
    marks = "".join(f'<i class="rd-box" style="left:{x:g}%;top:{y:g}%;width:{w:g}%;height:{h:g}%"></i>'
                    for x, y, w, h in block.get("boxes", []))
    marks += "".join(f'<b class="rd-tag" style="left:{x:g}%;top:{y:g}%">{inline(words, line)}</b>'
                     for x, y, words in block.get("tags", []))
    if path is None:
        # Outlines belong to the picture. They wait in slides.md until it is there.
        marks = ""
    caption = f'<figcaption>{inline(block["caption"], line)}</figcaption>' if block.get("caption") else ""
    return (f'<figure class="{classes}" style="--ar: {ratio:.4f}"{mark(line, dev)}>'
            f'<div class="rd-pane"><div class="rd-shot">{picture}{marks}</div></div>{caption}</figure>')


def render_callout(block, dev, extra=""):
    line = block["line"]
    lead = re.match(r"\*\*(.+?)\*\*\s*", block["text"])
    name = f"<b>{inline(lead[1], line)}</b>" if lead else ""
    body = block["text"][lead.end():] if lead else block["text"]
    return f'<aside class="rd-call{extra}"{mark(line, dev)}>{name}<p>{inline(body, line)}</p></aside>'


def render_blocks(blocks, state, dev):
    """Blocks of one column, grouped into sections. A label or a callout starts a section."""
    sections = []
    current = None
    for block in blocks:
        kind = block["kind"]
        if kind in {"label", "callout"} or current is None:
            current = {"parts": [], "grow": False, "callout": kind == "callout"}
            sections.append(current)
        line = block["line"]
        if kind == "label":
            name, dot, rest = block["text"].partition(" · ")
            extra = f' <span>{inline(rest, line)}</span>' if dot else ""
            current["parts"].append(f'<h3 class="rd-label"{mark(line, dev)}><b>{inline(name, line)}</b>{extra}</h3>')
        elif kind == "callout":
            current["parts"].append(render_callout(block, dev))
            current = None
        elif kind == "p":
            current["parts"].append(f'<p{mark(line, dev)}>{inline(block["text"], line)}</p>')
        elif kind == "note":
            current["parts"].append(f'<p class="rd-fine"{mark(line, dev)}>{inline(block["text"], line)}</p>')
        elif kind == "take":
            current["parts"].append(f'<p class="rd-take"{mark(line, dev)}>{inline(block["text"], line)}</p>')
        elif kind in {"ol", "ul"}:
            items = "".join(f"<li{mark(number, dev)}>{inline(text, number)}</li>" for text, number in block["items"])
            current["parts"].append(f'<{kind} class="rd-list">{items}</{kind}>')
        elif kind == "table":
            current["parts"].append(render_table(block, dev))
        elif kind == "figure":
            state["figures"] += 1
            current["parts"].append(render_figure(block, state["folder"], state["figures"], dev))
            if not ({"strip", "fit"} & set(block["classes"])):
                current["grow"] = True
        elif kind == "html":
            current["parts"].append(block["text"])
    out = []
    for section in sections:
        names = "rd-sec" + (" rd-grow" if section["grow"] else "") + (" rd-end" if section["callout"] else "")
        step = ""
        if state["steps"]:
            if state["seen"]:
                state["step"] += 1
                step = f' data-step="{state["step"]}"'
            state["seen"] = True
        out.append(f'<div class="{names}"{step}>\n' + "\n".join(section["parts"]) + "\n</div>")
    return "\n".join(out)


def arrange(slide, mode, folder, follow_order=False):
    """Place the figures of a slide written without "===" and "+++".

    Figures lead and text follows. A wide figure runs across the top; a squarer one stands on the left with the
    text beside it; two figures share a row at one height, unless the first is a long strip. Returns the name of
    the arrangement, the shares of the figure row and the shares of the columns below it."""
    blocks = slide["columns"][0]
    figures = [block for block in blocks if block["kind"] == "figure" and not ({"fit", "strip"} & set(block["classes"]))]
    text = [block for block in blocks if not any(block is figure for figure in figures)]
    if not figures or not text:
        return None, None, None
    ratios = [figure_ratio(block, folder) for block in figures]
    if mode == "auto" and follow_order and len(figures) == 1 and ratios[0] >= 2 and figures[0] is blocks[-1]:
        mode = "bottom"
    if mode == "bottom":
        # The explanation comes first in both the visual and the reading order.
        slide["columns"] = [text + figures]
        return mode, None, None
    if mode == "auto":
        if len(figures) == 1:
            mode = "top" if ratios[0] >= 2 else "side"
        else:
            mode = "stack" if len(figures) == 2 and ratios[0] >= 3 and sum(ratios) >= 5.2 else "row"
    if mode == "stack" and len(figures) != 2:
        raise SourceError(slide["keys"]["layout"][1], "layout: stack takes exactly two figures: a wide one on top, "
                          "and a second one beside the text.")
    if mode == "side":
        # Several figures in the side column stand on each other, so their heights add up.
        ratio = 1 / sum(1 / value for value in ratios)
        share = min(64, max(40, round(ratio * 45)))
        slide["columns"] = [figures, text]
        return mode, None, [share, 100 - share]
    if mode == "stack":
        figures[1]["classes"].append("fit")
        share = min(55, max(30, round(ratios[1] * 17.8)))
        slide["hero"] = [[figures[0]]]
        slide["columns"] = [[figures[1]], text]
        return mode, None, [share, 100 - share]
    slide["hero"] = [[block] for block in figures]
    slide["columns"] = [text]
    return ("row" if len(figures) > 1 else "top"), ([round(value * 100) for value in ratios] if len(figures) > 1 else None), None


def spread(columns, shares, tall):
    """Note on each figure roughly how large it is drawn: its share of the slide's width, and of the height at most."""
    parts = shares if shares and len(shares) == len(columns) else [1] * len(columns)
    for column, part in zip(columns, parts):
        for block in column:
            if block["kind"] == "figure":
                block["drawn"] = (.94 * part / sum(parts), tall)


CJK = re.compile("[\u3400-\u9fff\uf900-\ufaff]")
WAITING = "is still to come"


def count_words(text):
    """Words on the slide. Two Chinese characters count as one word."""
    text = plain(text)
    return len(CJK.sub(" ", text).split()) + (len(CJK.findall(text)) + 1) // 2


def lint(slide, layout, folder):
    """What makes a slide hard to read from the back of the room. Each entry is (line, message)."""
    found = []
    blocks = [block for column in slide["hero"] + slide["columns"] for block in column]
    if layout == "cover":
        return [(b["line"], f'{b["path"]} {WAITING}; supply the cover figure or omit it')
                for b in blocks if b["kind"] == "figure" and figure_path(b, folder) is None]
    total = 0
    points = 0
    if slide["headline"]:
        text, line, _ = slide["headline"]
        total += count_words(text)
        if len(plain(text)) > BUDGET["headline"]:
            found.append((line, f'the headline has {len(plain(text))} characters; keep it on one line (up to {BUDGET["headline"]})'))
    for block in blocks:
        kind = block["kind"]
        if kind in {"ul", "ol"}:
            for text, line in block["items"]:
                size = count_words(text)
                total += size
                points += 1
                if size > BUDGET["bullet"]:
                    found.append((line, f'{size} words in one point. Keep it to {BUDGET["bullet"]} or fewer.'))
        elif kind in {"p", "take", "callout", "note", "label"}:
            size = count_words(block["text"])
            total += size
            points += kind == "take"
            if kind in {"take", "callout"} and size > BUDGET["bullet"]:
                found.append((block["line"], f'{size} words in the takeaway; one line reads best ({BUDGET["bullet"]} words or fewer)'))
        elif kind == "table":
            total += sum(count_words(cell) for row in [block["head"]] + block["rows"] for cell in row)
        elif kind == "figure":
            total += count_words(block.get("caption", ""))
            path = figure_path(block, folder)
            if path is None:
                found.append((block["line"], f'{block["path"]} {WAITING}; paste a screenshot on this slide in the preview, '
                              "or save the file under this name"))
                continue
            size = block.get("size") or image_size(path)
            if size and min(size) > 0 and block["path"].lower().endswith(tuple(RASTER)):
                # On a 1920 × 1080 projector the picture is as wide as its column, unless its height runs out first.
                wide, tall = block.get("drawn", (.94, .6))
                drawn = min(wide * 1920, tall * 1080 * size[0] / size[1])
                if size[0] * BUDGET["stretch"] < drawn:
                    found.append((block["line"], f'{block["path"]} is {size[0]} px wide and is drawn about {round(drawn, -1):.0f} px '
                                  "wide on a 1080p projector; capture it larger (zoom the PDF first)"))
    if points > BUDGET["bullets"]:
        found.append((slide["line"], f'{points} points on one slide; {BUDGET["bullets"]} is the most a listener keeps'))
    pictured = any(block["kind"] == "figure" for block in blocks)
    if total > BUDGET["words" if pictured else "text-only"]:
        found.append((slide["line"], f'{total} words on this slide (budget {BUDGET["words"]}); the figure should do the talking'
                      if pictured else f'{total} words on this slide (budget {BUDGET["text-only"]} without a figure)'))
    section = slide["keys"].get("kicker", ("",))[0].partition("·")[0].strip().lower()
    if "source" in slide["keys"] and not pictured and section not in {"discussion", "summary"}:
        found.append((slide["line"], "a paper slide without a figure; add the figure that carries the point"))
    return sorted(found)


def switch(value, line, default, name="steps"):
    if value is None:
        return default
    if value.lower() in {"on", "yes", "true"}:
        return True
    if value.lower() in {"off", "no", "false"}:
        return False
    raise SourceError(line, f'{name} is "on" or "off", not "{value}".')


def render_deck(text, folder, dev=False):
    """slides.md to slide sections. Returns the HTML and what the preview needs to know about each slide."""
    settings, chunks = split_source(text)
    theme, theme_line = settings.get("theme", ("classic", 0))
    if theme not in {"classic", "paramecium"}:
        raise SourceError(theme_line, "theme is classic or paramecium.")
    deck_title = settings.get("title", ("", 0))[0]
    footer = settings.get("footer", (deck_title, 0))[0]
    stages = [name.strip() for name in settings.get("stages", ("", 0))[0].split(",") if name.strip()]
    deck_steps = switch(*settings["steps"], False) if "steps" in settings else False
    slides = [parse_slide(first, lines) for first, lines in chunks]
    taken = {}
    for slide in slides:
        if "slot" in slide["keys"]:
            value, line = slide["keys"]["slot"]
            if not value.isdigit() or int(value) < 1:
                raise SourceError(line, "slot is a positive whole number.")
            if int(value) in taken:
                raise SourceError(line, f"slot {value} is already used by the slide on line {taken[int(value)]}.")
            taken[int(value)] = slide["line"]
    free = (number for number in range(1, len(slides) + len(taken) + 2) if number not in taken)
    state = {"folder": folder, "figures": 0}
    out, info = [], []
    for number, slide in enumerate(slides, start=1):
        keys = {name: value for name, (value, _) in slide["keys"].items()}
        where = {name: line for name, (_, line) in slide["keys"].items()}
        chosen = keys.get("layout", "")
        if chosen and chosen not in ("cover", "page") + ARRANGEMENTS:
            raise SourceError(where["layout"], f'layout is one of: cover, page, {", ".join(ARRANGEMENTS)}; not "{chosen}".')
        layout = chosen if chosen in {"cover", "page"} else "cover" if slide["headline"] and slide["headline"][2] == 1 else "page"
        arrangement = chosen if chosen in ARRANGEMENTS else "auto"
        if layout == "page" and slide["headline"] and slide["headline"][2] == 1:
            raise SourceError(slide["headline"][1], 'Only the cover uses "# Title". Other slides use "## Headline".')
        headline = slide["headline"][0] if slide["headline"] else ""
        headline_line = slide["headline"][1] if slide["headline"] else slide["line"]
        title = keys.get("title") or plain(keys.get("kicker", "")) or plain(headline) or f"Slide {number}"
        if layout == "cover":
            title = keys.get("title") or plain(headline) or deck_title or "Cover"
        slot = int(keys["slot"]) if "slot" in keys else next(free)
        state.update(steps=switch(keys.get("steps"), where.get("steps"), deck_steps), seen=False, step=0)
        classes = ["slide", "rd"] + (["cover", "rd-cover"] if layout == "cover" else []) + keys.get("class", "").split()
        if theme == "paramecium":
            classes.append("rd-paramecium")
        attributes = [f'class="{html.escape(" ".join(classes), quote=True)}"', f'data-slide-title="{html.escape(title, quote=True)}"',
                      f'data-note-page="{slot}"']
        if dev:
            attributes.append(f'data-l="{slide["line"]}"')
        stage = keys.get("stage", "")
        if stage:
            lowered = [name.lower() for name in stages]
            if stage.lower() not in lowered:
                raise SourceError(where["stage"], f'stage "{stage}" is not in the list at the top of the file'
                                  + (f' ({", ".join(stages)}).' if stages else '. Add "stages: A, B, C" there.'))
        parts = ["<section " + " ".join(attributes) + ">"]
        if layout == "cover":
            lead, after = [], []
            seen_title = False
            for block in slide["columns"][0]:
                if block["kind"] == "title":
                    seen_title = True
                elif block["kind"] != "p":
                    raise SourceError(block["line"], "On the cover, the left side holds a line above the title, the title, "
                                      'and lines under it. Put tables and lists after a "+++" line.')
                else:
                    (after if seen_title else lead).append(block)
            parts.append("<header>")
            parts += [f'<p class="report-kind"{mark(b["line"], dev)}>{inline(b["text"], b["line"])}</p>' for b in lead]
            if headline:
                parts.append(f'<h1{mark(headline_line, dev)}>{inline(headline, headline_line)}</h1>')
            if after:
                parts.append('<p class="byline">' + "".join(
                    f'<span{mark(b["line"] + offset, dev)}>{inline(text, b["line"] + offset)}</span>'
                    for b in after for offset, text in enumerate(b["lines"])) + "</p>")
            parts.append("</header>")
            if len(slide["columns"]) > 2:
                raise SourceError(slide["line"], 'The cover has one "+++" at most.')
            if len(slide["columns"]) == 2:
                parts.append('<div class="rd-col rd-agenda">\n' + render_blocks(slide["columns"][1], state, dev) + "\n</div>")
        else:
            parts.append('<header class="slide-heading">')
            top = []
            if keys.get("kicker"):
                top.append(f'<p class="rd-kicker"{mark(where["kicker"], dev)}>{inline(keys["kicker"], where["kicker"])}</p>')
            elif stage and theme == "paramecium":
                top.append(f'<p class="rd-kicker"{mark(where["stage"], dev)}>{html.escape(stage)}</p>')
            if stage and theme != "paramecium":
                position = [name.lower() for name in stages].index(stage.lower())
                items = "".join(f'<li aria-current="step">{html.escape(name)}</li>' if index == position
                                else f"<li>{html.escape(name)}</li>" for index, name in enumerate(stages))
                top.append(f'<ol class="rd-stages" aria-label="Part {position + 1} of {len(stages)}: '
                           f'{html.escape(stages[position], quote=True)}">{items}</ol>')
            if top:
                parts.append('<div class="rd-top">' + "".join(top) + "</div>")
            if headline:
                parts.append(f'<h2{mark(headline_line, dev)}>{inline(headline, headline_line)}</h2>')
            parts.append("</header>")
            placed = hero_shares = column_shares = None
            hero_numbers = column_numbers = None
            if not slide["hero"] and len(slide["columns"]) == 1:
                placed, hero_shares, column_shares = arrange(slide, arrangement, folder, theme == "paramecium")
            elif arrangement != "auto":
                raise SourceError(where["layout"], f'layout: {arrangement} places the figures for you, so the slide '
                                  'takes no "===" or "+++" line. Remove them, or remove this setting.')
            columns = [column for column in slide["columns"] if column]
            hero_cols = [col for col in slide["hero"] if col]
            if placed:
                parts[0] = parts[0].replace('class="slide rd', f'class="slide rd rd-a-{placed}', 1)
            if hero_cols and hero_shares is None and len(hero_cols) > 1 and all(
                    len(col) == 1 and col[0]["kind"] == "figure" for col in hero_cols):
                # Figures side by side get widths in proportion to their shapes, so they come out at one height.
                hero_shares = [round(figure_ratio(col[0], folder) * 100) for col in hero_cols]
            if hero_cols:
                parts[0] = parts[0].replace('class="slide rd', 'class="slide rd rd-heroed', 1)
                hstyle = ""
                if hero_shares and "hero-split" not in keys:
                    hstyle = ' style="--hsplit: ' + " ".join(f"minmax(0, {share}fr)" for share in hero_shares) + '"'
                if "hero-split" in keys:
                    hshares = re.fullmatch(r"\s*(\d+(?:\s*/\s*\d+){1,2})\s*", keys["hero-split"])
                    if not hshares or len(hshares[1].split("/")) != len(hero_cols):
                        raise SourceError(where["hero-split"], f'hero-split gives one share per hero column. '
                                          f"This hero has {len(hero_cols)} column(s).")
                    hstyle = ' style="--hsplit: ' + " ".join(f"minmax(0, {s.strip()}fr)" for s in hshares[1].split("/")) + '"'
                    hero_numbers = [int(share) for share in hshares[1].split("/")]
                else:
                    hero_numbers = hero_shares
                parts.append(f'<div class="rd-hero rd-hcols-{len(hero_cols)}"{hstyle}>')
                for hcol in hero_cols:
                    parts.append('<div class="rd-hcol">\n' + render_blocks(hcol, state, dev) + "\n</div>")
                parts.append("</div>")
            # A callout that ends a multi-column slide without a top hero runs across the whole slide unless band: off.
            band = None
            use_band = switch(keys.get("band"), where.get("band"), True, "band") if "band" in keys else True
            if use_band and not slide["hero"] and len(columns) > 1 and columns[-1][-1]["kind"] == "callout":
                band = columns[-1].pop()
                columns = [column for column in columns if column]
                parts[0] = parts[0].replace('class="slide rd', 'class="slide rd rd-banded', 1)
            style = ""
            if "split" in keys:
                shares = re.fullmatch(r"\s*(\d+(?:\s*/\s*\d+){1,2})\s*", keys["split"])
                if not shares or len(shares[1].split("/")) != len(columns):
                    raise SourceError(where["split"], f'split gives one share per column, e.g. "55/45". '
                                      f"This slide has {len(columns)} column(s).")
                style = ' style="--split: ' + " ".join(f"minmax(0, {share.strip()}fr)" for share in shares[1].split("/")) + '"'
                column_numbers = [int(share) for share in shares[1].split("/")]
            elif column_shares and len(column_shares) == len(columns):
                style = ' style="--split: ' + " ".join(f"minmax(0, {share}fr)" for share in column_shares) + '"'
                column_numbers = column_shares
            spread(hero_cols, hero_numbers, .6 if columns else .8)
            spread(columns, column_numbers, .42 if hero_cols else .78)
            parts.append(f'<div class="rd-body rd-cols-{len(columns)}"{style}>')
            for column in columns:
                parts.append('<div class="rd-col">\n' + render_blocks(column, state, dev) + "\n</div>")
            parts.append("</div>")
            if band:
                step = ""
                if state["steps"] and state["seen"]:
                    state["step"] += 1
                    step = f' data-step="{state["step"]}"'
                parts.append(render_callout(band, dev, " rd-band").replace("<aside ", f"<aside{step} ", 1))
            source = keys.get("source", "")
            source_html = f'<span class="rd-src"{mark(where.get("source", 0), dev)}>{inline(source, where["source"])}</span>' \
                if source else '<span class="rd-src"></span>'
            parts.append(f'<footer class="rd-foot"><span class="rd-deck">{html.escape(footer)}</span>'
                         f'{source_html}<span class="rd-page">{number}</span></footer>')
        parts.append("</section>")
        out.append("\n".join(parts))
        info.append({"number": number, "slot": slot if "slot" in keys else None,
                     "line": slide["line"], "title": title, "notes": slide["notes"],
                     "warnings": [{"line": line, "message": message} for line, message in lint(slide, layout, folder)]})
    banner = f"<!-- Generated from {SOURCE} by tools/meeting/reading.py. Edit {SOURCE}, not this file. -->\n"
    return banner + "\n".join(out) + "\n", info, deck_title


def notes_file(title, info):
    parts = [f"# 讲稿 · {title}" if title else "# 讲稿",
             f"由 `{SOURCE}` 生成。要改讲稿，改 `{SOURCE}` 里每页 `Note:` 下面的文字。"]
    for slide in info:
        if slide["notes"]:
            parts.append(f'## {slide["number"]} · {slide["title"]}\n\n{slide["notes"]}')
    return "\n\n".join(parts) + "\n"


def write_if_changed(path, content):
    if not path.is_file() or path.read_text(encoding="utf-8") != content:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")


def convert(folder, dev=False):
    """Read slides.md, write the slide fragment and the notes file. Returns per-slide details."""
    source = folder / SOURCE
    if not source.is_file():
        raise SourceError(0, f"{source} does not exist. Start a session with: reading.py new DIR --title TITLE")
    fragment, info, title = render_deck(source.read_text(encoding="utf-8"), folder, dev)
    write_if_changed(folder / FRAGMENT, fragment)
    notes = folder / NOTES
    if any(slide["notes"] for slide in info) or (
            notes.is_file() and f"由 `{SOURCE}` 生成。" in notes.read_text(encoding="utf-8")[:500]):
        write_if_changed(notes, notes_file(title, info))
    manifest = folder / "meeting.json"
    if manifest.is_file():
        project = json.loads(manifest.read_text(encoding="utf-8"))
        if title and project.get("title") != title:
            project["title"] = title
            manifest.write_text(json.dumps(project, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return info


def assemble(folder, output=None, previews=True, webp=True, only=()):
    """Hand the fragment to build_deck.py, which adds the player and inlines images. PNG figures go in as lossless
    WebP where that is smaller and every pixel matches; the live preview leaves them as they are, to stay quick."""
    command = [sys.executable, str(HERE / "build_deck.py"), "--project", str(folder / "meeting.json")]
    if output:
        command += ["--output", str(output)]
    if only:
        command += ["--compare", str(output)]
        for number in only:
            command += ["--only-slide", str(number)]
    if not previews:
        command.append("--no-previews")
    if webp:
        command.append("--lossless-webp")
    result = subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    if result.returncode:
        raise RuntimeError((result.stderr or result.stdout).strip() or "build_deck.py failed.")
    return result.stdout.strip()


# ---------------------------------------------------------------------------
# Commands

def shared_css():
    return "\n".join((HERE / name).read_text(encoding="utf-8").rstrip() + "\n" for name in SHARED_CSS)


def own_css():
    return f"""{MARKER}
   Styles that belong only to this deck go below this line.
   "reading.py refresh" rewrites everything above it and keeps everything below. */
"""


def session(path):
    folder = Path(path).expanduser().resolve()
    if not (folder / "meeting.json").is_file():
        raise SourceError(0, f"{folder} has no meeting.json. Give the session folder, or start one with: reading.py new DIR --title TITLE")
    return folder


def report_warnings(info):
    count = 0
    for slide in info:
        for warning in slide["warnings"]:
            count += 1
            print(f'{SOURCE}:{warning["line"]}: slide {slide["number"]} ({slide["title"]}): {warning["message"]}')
    return count


def command_build(args):
    folder = session(args.directory)
    project = json.loads((folder / "meeting.json").read_text(encoding="utf-8"))
    output = folder / project["output"]
    previous = folder / BUILD_DIR / "exported-notes.json"
    info = convert(folder)
    # The exported HTML contains no speaker notes, so compare those separately.
    notes = [sha256(slide["notes"].encode("utf-8")).hexdigest() for slide in info]
    if args.only_slide:
        if not previous.exists() or not output.exists():
            raise ValueError("No previous export with speaker notes to check. Build the original deck first.")
        saved = json.loads(previous.read_text(encoding="utf-8"))
        if len(notes) != len(saved) or any(a != b and n not in args.only_slide
                                          for n, (a, b) in enumerate(zip(notes, saved), 1)):
            raise ValueError("Speaker notes or page count changed outside --only-slide. The previous HTML is unchanged.")
    if args.strict and report_warnings(info):
        raise ValueError("Review the slides above before export. The previous HTML is unchanged.")
    try:
        message = assemble(folder, output=output, previews=not args.no_previews, only=args.only_slide)
    except RuntimeError as error:
        if args.strict or args.only_slide or args.no_previews or "preview" not in str(error).lower():
            raise
        print(str(error).strip().splitlines()[-1] + "\nThumbnails skipped. The deck itself is complete.", file=sys.stderr)
        message = assemble(folder, previews=False)
    if message:
        print(message)
    write_if_changed(previous, json.dumps(notes) + "\n")
    print(f"{len(info)} slides → {output}")
    waiting = [f'  slide {slide["number"]}: {warning["message"].split(" " + WAITING)[0]}'
               for slide in info for warning in slide["warnings"] if WAITING in warning["message"]]
    if waiting:
        print(f"{len(waiting)} figure(s) still to come; the deck shows an empty frame there:\n" + "\n".join(waiting), file=sys.stderr)


def command_check(args):
    folder = session(args.directory)
    info = convert(folder)
    count = report_warnings(info)
    print(f"{len(info)} slides, {count} to look at." if count else f"{len(info)} slides, nothing to fix.")
    if count and args.strict:
        raise SystemExit(1)


def command_refresh(args):
    folder = session(args.directory)
    project = json.loads((folder / "meeting.json").read_text(encoding="utf-8"))
    layout = folder / project.get("css", "layout.css")
    current = layout.read_text(encoding="utf-8") if layout.is_file() else ""
    start = current.find(MARKER)
    own = current[start:] if start >= 0 else own_css() + current
    changed = []
    if shared_css() + "\n" + own != current:
        layout.write_text(shared_css() + "\n" + own, encoding="utf-8")
        changed.append(layout.name)
    motion = folder / project.get("js", "motion.js")
    source = (HERE / MOTION).read_text(encoding="utf-8")
    if not motion.is_file() or motion.read_text(encoding="utf-8") != source:
        motion.write_text(source, encoding="utf-8")
        changed.append(motion.name)
    print("Updated: " + ", ".join(changed) if changed else "Already current.")


def slug(name):
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "paper"


def starter(title, topic, author, day, papers, materials):
    """Start with real names only. Questions and working instructions stay in Thoughts.md."""
    parts = [f"""---
title: {title}
footer: {topic}
theme: paramecium
---
slot: 1

Paper reading

# {title}

{author}
{day}"""]
    for slot, (stage, paper) in enumerate(papers, 2):
        key, figure = materials[paper]
        source = f"\nsource: [arXiv:{key}](https://arxiv.org/abs/{key})" if key else ""
        parts.append(f"""slot: {slot}
kicker: {stage}
title: {paper}{source}

## {paper}

![{paper}]({figure})""")
    parts.append(f"""slot: {len(parts) + 1}
kicker: Discussion
title: Discussion

## Discussion""")
    return "\n\n---\n".join(parts) + "\n"


def command_new(args):
    sys.path.insert(0, str(HERE))
    from build_deck import private_destination

    title = args.title.strip()
    if not title:
        raise SourceError(0, "--title is the title of the talk.")
    if args.notion and not args.folio:
        raise ValueError("--notion requires --folio VAULT to match arXiv links to local cards.")
    if args.folio and args.paper:
        raise ValueError("Choose --paper for a blank draft, or --folio for the Meeting board or a Notion list.")
    cards = []
    if args.folio:
        import reading_sources
        cards = reading_sources.select(args.folio, args.notion)
        if not cards:
            raise ValueError("No meeting cards found. Check the Folio path and the Meeting board.")
    papers = [("Paper", card["name"]) for card in cards]
    blank_papers = args.paper or []
    for value in blank_papers:
        stage, separator, paper = value.partition("=")
        stage, paper = stage.strip(), (paper if separator else stage).strip()
        if not stage or not paper or "," in stage:
            raise SourceError(0, f'--paper "{value}": write it as "Part=Paper", for example "Read=TimeProbe".')
        if paper in (known for _, known in papers):
            raise SourceError(0, f'--paper "{value}": the paper "{paper}" is already listed.')
        papers.append((stage, paper))
    topic = (args.topic or "Research").strip()
    today = date.today()
    day = args.date or f"{today.day} {today.strftime('%B %Y')}"
    folder = private_destination(Path(args.directory).expanduser())
    folder.mkdir(mode=0o700, parents=True, exist_ok=False)
    try:
        (folder / "figs").mkdir()
        (folder / READING).mkdir()
        materials = {}
        if cards:
            materials = reading_sources.prepare(folder, args.folio, cards)
        else:
            note = (HERE / NOTE_TEMPLATE).read_text(encoding="utf-8")
            used = set()
            for stage, paper in papers:
                name = slug(paper)
                while name in used:
                    name += "-2"
                used.add(name)
                (folder / READING / f"{name}.md").write_text(note.replace("{paper}", paper).replace("{stage}", stage), encoding="utf-8")
                materials[paper] = "", f"figs/{name}-fig.png"
        markdown = starter(title, topic, args.author, day, papers, materials)
        (folder / SOURCE).write_text(markdown, encoding="utf-8")
        (folder / "layout.css").write_text(shared_css() + "\n" + own_css(), encoding="utf-8")
        shutil.copyfile(HERE / MOTION, folder / "motion.js")
        project = {"title": title, "slides": [FRAGMENT], "css": "layout.css", "js": "motion.js", "output": "report.html"}
        (folder / "meeting.json").write_text(json.dumps(project, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        (folder / "brief.md").write_text(
            f"# {title}\n\nPaper reading for the group meeting. Private. Not sealed, not published.\n\n"
            "## Numbers, checked against the PDFs\n\n| Slide | Numbers shown | Source (paper, table or figure, page) | Conditions |\n"
            "|---|---|---|---|\n" + "\n".join(f"| {stage} · {paper} | | | |" for stage, paper in papers) + "\n", encoding="utf-8")
        info = convert(folder)
        reading_ideas.create(folder, info, [paper for _, paper in papers])
    except BaseException:
        shutil.rmtree(folder)
        raise
    for card in cards:
        print(f'Library/{card["name"]}.md · papers/text/{card["citekey"]}.txt · '
              f'{card.get("refined") or "unverified"} · {card["cover"] if card["image"] else "missing figure"}')
    print(f"Session: {folder}\nThoughts: {folder / reading_ideas.FILE}\n"
          f"Slides:  {folder / SOURCE}\nPreview: python3 tools/meeting/reading.py watch {args.directory}\n"
          f"An assistant turns the notes into slides by following {HERE / 'reading-agent.md'}")


def command_ideas(args):
    folder = session(args.directory)
    _, info, _ = render_deck((folder / SOURCE).read_text(encoding="utf-8"), folder)
    reading_ideas.create(folder, info)
    pending = reading_ideas.review(folder, info, args.record)
    print(folder / reading_ideas.FILE)
    if args.record:
        print("已记录本轮核对过的想法。")
    else:
        print("\n\n".join(pending) or "暂无新的修改要求。")


def command_changes(args):
    import reading_sources
    folder = session(args.directory)
    _, chunks = split_source((folder / SOURCE).read_text(encoding="utf-8"))
    citations = [parse_slide(first, lines)["keys"].get("source", ("",))[0] for first, lines in chunks]
    changed = list(reading_sources.changes(folder, args.folio, args.notion, citations))
    print("\n".join(changed) or "No source changes since the session started.")


class Preview:
    """The session as the browser sees it: the last good page, the build state and what to watch."""

    def __init__(self, folder, editor):
        self.folder = folder
        self.editor = editor
        # Only the page this server hands out may ask it to write into the session folder.
        self.token = secrets.token_urlsafe(18)
        self.writing = threading.Lock()
        self.version = 0
        self.error = None
        self.info = []
        self.page = ""
        self.source = None
        self.stamp = None
        self.lock = threading.Lock()

    def files(self):
        project = self.folder / "meeting.json"
        found = [self.folder / SOURCE, project, self.folder / "layout.css", self.folder / "motion.js",
                 HERE / WATCH, HERE / "build_deck.py", HERE.parent / "slides-template.html"]
        figures = self.folder / "figs"
        if figures.is_dir():
            found += sorted(path for path in figures.rglob("*") if path.is_file())
        return found

    def fingerprint(self):
        marks = []
        for path in self.files():
            try:
                status = path.stat()
                marks.append((str(path), status.st_mtime_ns, status.st_size))
            except OSError:
                marks.append((str(path), 0, 0))
        return tuple(marks)

    def build(self):
        error = None
        info = None
        page = None
        try:
            source = (self.folder / SOURCE).read_bytes()
            info = convert(self.folder, dev=True)
            assemble(self.folder, output=self.folder / PREVIEW, previews=False, webp=False)
            page = (self.folder / PREVIEW).read_text(encoding="utf-8")
        except SourceError as problem:
            error = {"line": problem.line, "message": problem.message}
        except (OSError, RuntimeError, ValueError) as problem:
            error = {"line": 0, "message": str(problem)}
        with self.lock:
            self.version += 1
            self.error = error
            if page is not None:
                self.info, self.page, self.source = info, page, source
        if error:
            where = f"{SOURCE}:{error['line']}: " if error["line"] else ""
            print(f"  ✗ {where}{error['message']}", flush=True)
        else:
            print(f"  ✓ {time.strftime('%H:%M:%S')}  {len(info)} slides", flush=True)

    def watch(self):
        while True:
            time.sleep(0.35)
            stamp = self.fingerprint()
            if stamp != self.stamp:
                # Let an editor finish writing before reading the file.
                time.sleep(0.08)
                self.stamp = self.fingerprint()
                self.build()

    def state(self):
        with self.lock:
            link = EDITORS.get(self.editor, "")
            return {"version": self.version, "error": self.error, "source": SOURCE,
                    "path": str(self.folder / SOURCE), "editor": link,
                    "ideas": (self.folder / reading_ideas.FILE).is_file(),
                    "slides": [{"line": slide["line"], "slot": slide["slot"], "warnings": slide.get("warnings", [])}
                               for slide in self.info]}

    def document(self):
        with self.lock:
            page = self.page
            config = {"token": self.token, "version": self.version}
        client = (HERE / WATCH).read_text(encoding="utf-8")
        if not page:
            page = ("<!doctype html><meta charset=\"utf-8\"><title>Preview</title>"
                    "<body style=\"font: 16px/1.5 system-ui; margin: 3rem\"><p>Waiting for the first good build…</p></body>")
        # The deck forbids every network request. The preview page alone may talk to this server, to reload
        # itself and to save slide edits. A built report.html keeps the strict policy.
        page = re.sub(r'(<meta http-equiv="Content-Security-Policy" content="[^"]*)(")',
                      lambda match: match[1] + "; connect-src 'self'" + match[2], page, count=1)
        tag = (f"<script>window.readingWatch = {json.dumps(config)};</script>\n"
               "<script>\n" + client.replace("</script", "<\\/script") + "\n</script>\n")
        head, closing, tail = page.rpartition("</body>")
        return head + tag + closing + tail if closing else page + tag


    def source_lines(self):
        return (self.folder / SOURCE).read_text(encoding="utf-8").replace("\r\n", "\n").replace("\r", "\n").split("\n")

    def save(self, lines):
        (self.folder / SOURCE).write_text("\n".join(lines), encoding="utf-8")

    def edit(self, request, idea=False):
        """Read or replace the current slide or its private instruction, against the preview's snapshot."""
        if not isinstance(request, dict) or type(request.get("slide")) is not int:
            raise SourceError(0, "Choose a slide number.")
        path = self.folder / SOURCE
        conflict = "The source changed. Copy your edits, then cancel and reopen this slide."
        with self.writing:
            with self.lock:
                if self.error or request.get("version") != self.version or self.source is None:
                    raise SourceError(0, conflict)
                snapshot = self.source
                info = self.info
            if path.read_bytes() != snapshot:
                raise SourceError(0, conflict)
            number = request["slide"]
            if idea:
                if not 1 <= number <= len(info) or not info[number - 1]["slot"]:
                    raise SourceError(0, "This slide needs a stable slot before you can save ideas.")
                return reading_ideas.edit(self.folder, info[number - 1], request)
            source = snapshot.decode("utf-8")
            _, chunks = split_source(source)
            if not 1 <= number <= len(chunks):
                raise SourceError(0, "Slide not found.")
            first, lines = chunks[number - 1]
            # Keep private legacy notes out of the browser and preserve their bytes on save.
            original = parse_slide(first, lines)
            body = lines[:original.get("notes_start")]
            used = [i for i, line in enumerate(body) if line.strip()]
            if not used:
                raise SourceError(first, "Add slide content in slides.md before editing this page.")
            if "text" not in request:
                return {"text": "\n".join(lines[used[0]:used[-1] + 1])}
            if not isinstance(request["text"], str) or not request["text"].strip():
                raise SourceError(first, "A slide cannot be empty.")
            text = re.sub(r"\r\n?", "\n", request["text"]).strip("\n")
            replacement = text.split("\n")
            if any(line.strip() == "---" for line in replacement):
                raise SourceError(first, 'Edit one slide at a time. Remove the "---" separator.')
            slide = parse_slide(first, replacement)
            if "notes_start" in slide:
                raise SourceError(first, "Edit slide content only. Save private ideas in Thoughts.md.")
            if not (slide["headline"] or any(slide["hero"]) or any(slide["columns"])):
                raise SourceError(first, "Keep some content on the slide.")
            if slide["keys"].get("slot", ("",))[0] != original["keys"].get("slot", ("",))[0]:
                raise SourceError(first, "Keep the original slot so notes stay on the same slide.")
            breaks = list(re.finditer(r"\r\n?|\n", source))
            starts = [0] + [match.end() for match in breaks]
            start = starts[first - 1 + used[0]]
            end = starts[first - 1 + used[-1]] + len(lines[used[-1]])
            updated = source[:start] + text.replace("\n", breaks[0][0] if breaks else "\n") + source[end:]
            render_deck(updated, self.folder, dev=True)
            if path.read_bytes() != snapshot:
                raise SourceError(first, conflict)
            if updated != source:
                path.write_bytes(updated.encode("utf-8"))
            return {"saved": True}

    def paste(self, data, number):
        """A picture pasted or dropped on the preview: keep it in figs/ and show it on that slide."""
        kinds = ((b"\x89PNG\r\n\x1a\n", ".png"), (b"\xff\xd8\xff", ".jpg"), (b"GIF8", ".gif"))
        suffix = next((ending for magic, ending in kinds if data.startswith(magic)), None)
        if suffix is None and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
            suffix = ".webp"
        if suffix is None:
            raise SourceError(0, "Paste a picture: PNG, JPEG, GIF or WebP.")
        with self.writing:
            lines = self.source_lines()
            _, chunks = split_source("\n".join(lines))
            if not 1 <= number <= len(chunks):
                raise SourceError(0, f"There is no slide {number} in {SOURCE} as saved.")
            first, chunk = chunks[number - 1]
            slide = parse_slide(first, chunk)
            keys = {name: value for name, (value, _) in slide["keys"].items()}
            name = keys.get("title") or plain(keys.get("kicker", "")) or (plain(slide["headline"][0]) if slide["headline"] else "")
            # "Read · TimeProbe" names the file after the paper.
            stem = re.sub(r"[^a-z0-9]+", "-", name.split("·")[-1].strip().lower()).strip("-")[:28] or f"slide-{number}"
            blocks = [block for column in slide["hero"] + slide["columns"] for block in column]
            waiting = next((block for block in blocks if block["kind"] == "figure" and figure_path(block, self.folder) is None), None)
            if waiting is not None:
                # The slide already names a figure that has no file: this picture is that figure.
                target = self.folder / waiting["path"]
                if self.folder.resolve() not in target.resolve().parents:
                    raise SourceError(waiting["line"], f'{waiting["path"]} is outside this folder; keep figures under figs/.')
                same = {".jpg", ".jpeg"} if suffix == ".jpg" else {suffix}
                if target.suffix.lower() not in same:
                    # A JPEG pasted for a name ending in .png: keep the name, change the ending, in the file too.
                    renamed = str(Path(waiting["path"]).with_suffix(suffix)).replace("\\", "/")
                    row = lines[waiting["line"] - 1]
                    start = row.index("](") + 2
                    lines[waiting["line"] - 1] = row[:start] + row[start:].replace(waiting["path"], renamed, 1)
                    target = self.folder / renamed
                    self.save(lines)
                    waiting["path"] = renamed
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(data)
                return {"file": waiting["path"], "line": waiting["line"], "filled": True}
            figures = self.folder / "figs"
            figures.mkdir(exist_ok=True)
            count = 1
            while any((figures / f"{stem}-{count}{ending}").exists() for ending in sorted(RASTER)):
                count += 1
            target = figures / f"{stem}-{count}{suffix}"
            target.write_bytes(data)
            after = max((block["line"] for block in blocks if block["kind"] == "figure"), default=None)
            entry = [f"![{name.split('·')[-1].strip() or 'Figure'}: what this figure shows](figs/{target.name})"]
            if after is None:
                # No figure yet: the picture goes right under the headline, or under the settings.
                after = slide["headline"][1] if slide["headline"] else max([line for _, line in slide["keys"].values()], default=first - 1)
                entry = [""] + entry
            if after < len(lines) and lines[after].strip():
                entry = entry + [""]
            elif entry[0]:
                entry = [""] + entry
            lines[after:after] = entry
            self.save(lines)
        return {"file": f"figs/{target.name}", "line": after + 1 + (not entry[0])}

    def outline(self, request):
        """An outline drawn on a figure in the preview, or one clicked away: change that figure's line."""
        with self.writing:
            lines = self.source_lines()
            number = int(request.get("line") or 0)
            match = FIGURE.match(lines[number - 1].strip()) if 1 <= number <= len(lines) else None
            if not match:
                raise SourceError(number, f"Line {number} of {SOURCE} is no longer a figure. Save the file and try again.")
            raw = lines[number - 1].rstrip()
            words = match[4] or ""
            if "box" in request:
                box = [round(float(value), 1) for value in request["box"]]
                if len(box) != 4 or min(box) < 0 or box[0] + box[2] > 100.5 or box[1] + box[3] > 100.5 or box[2] < .5 or box[3] < .5:
                    raise SourceError(number, "That outline does not fit on the figure.")
                words = (words + " " + 'box="' + " ".join(f"{value:g}" for value in box) + '"').strip()
            else:
                found = list(re.finditer(r'\s*\bbox="[^"]*"', words))
                position = int(request.get("remove", -1))
                if not 0 <= position < len(found):
                    raise SourceError(number, "That outline is not in the file any more.")
                words = (words[:found[position].start()] + words[found[position].end():]).strip()
            head = raw[:raw.rindex("{")].rstrip() if match[4] is not None else raw
            lines[number - 1] = head + ("{" + words + "}" if words else "")
            self.save(lines)
        return {"line": number}


def command_watch(args):
    folder = session(args.directory)
    # The player keys device notes by pathname. Keep the legacy URL for existing
    # decks and give each Folio session a stable, private namespace on localhost.
    root = "/"
    if (folder / READING / "sources.json").is_file() or (folder / reading_ideas.FILE).is_file():
        root = "/" + sha256(str(folder).encode()).hexdigest()[:16] + "/"
    preview = Preview(folder, args.editor)
    preview.stamp = preview.fingerprint()
    preview.build()

    class Handler(BaseHTTPRequestHandler):
        def reply(self, body, kind):
            data = body.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", kind + "; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            path = self.path.split("?", 1)[0]
            if path == root:
                self.reply(preview.document(), "text/html")
            elif path == "/":
                self.send_response(302)
                self.send_header("Location", root)
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
            elif path == root + "__state":
                self.reply(json.dumps(preview.state(), ensure_ascii=False), "application/json")
            else:
                self.send_error(404)

        def do_POST(self):
            # Writes come only from the preview page itself: it holds the token, and a browser sends its origin.
            path = self.path.split("?", 1)[0]
            try:
                size = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                size = 0
            if not 0 < size <= 40_000_000:
                self.close_connection = True
                self.send_error(413)
                return
            data = self.rfile.read(size)
            origin = self.headers.get("Origin")
            port = self.server.server_address[1]
            if (not secrets.compare_digest(self.headers.get("X-Reading-Token", ""), preview.token)
                    or (origin and origin not in {f"http://127.0.0.1:{port}", f"http://localhost:{port}"})):
                self.send_error(403)
                return
            try:
                if path == root + "__paste":
                    result = preview.paste(data, int(self.headers.get("X-Slide") or 0))
                elif path == root + "__outline":
                    result = preview.outline(json.loads(data.decode("utf-8")))
                elif path in {root + "__edit", root + "__idea"}:
                    result = preview.edit(json.loads(data.decode("utf-8")), idea=path == root + "__idea")
                else:
                    self.send_error(404)
                    return
            except SourceError as problem:
                result = {"error": problem.message}
            except (OSError, ValueError, TypeError, KeyError) as problem:
                result = {"error": str(problem)}
            self.reply(json.dumps(result, ensure_ascii=False), "application/json")

        def log_message(self, *_):
            pass

    server = None
    for port in range(args.port, args.port + 20):
        try:
            server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
            break
        except OSError:
            continue
    if server is None:
        raise RuntimeError(f"No free port from {args.port} to {args.port + 19}.")
    address = f"http://127.0.0.1:{server.server_address[1]}{root}"
    print(f"Preview: {address}\nEditing: {folder / SOURCE}\nSave the file and the page reloads on the same slide. Ctrl+C stops.", flush=True)
    threading.Thread(target=preview.watch, daemon=True).start()
    if not args.no_open:
        threading.Timer(0.4, lambda: webbrowser.open(address)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped. For the final file with thumbnails: "
              f"python3 tools/meeting/reading.py build {args.directory}")
    finally:
        server.server_close()


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    new = commands.add_parser("new", help="Start a session folder with a slides.md to fill in")
    new.add_argument("directory", help="New private folder, outside the website repository")
    new.add_argument("--title", required=True, help="Title of the talk, shown on the cover")
    new.add_argument("--topic", help='Short field name for the cover and the footer, e.g. "Video memory"')
    new.add_argument("--paper", action="append", help='One part of the talk as "Part=Paper"; repeat in talk order')
    new.add_argument("--folio", type=Path, help="Read the Meeting board from a local Folio vault")
    new.add_argument("--notion", type=Path, help="Use this Notion Markdown file's arXiv links in order instead of the board")
    new.add_argument("--author", default="Bixing Wu")
    new.add_argument("--date", help='Shown under the author, e.g. "7 December 2026". Default: today')
    new.set_defaults(run=command_new)
    ideas = commands.add_parser("thoughts", help="Create Thoughts.md if absent and list new directions")
    ideas.add_argument("directory")
    ideas.add_argument("--record", action="store_true", help="Mark these directions as handled after reviewing the slides")
    ideas.set_defaults(run=command_ideas)
    changes = commands.add_parser("changes", help="List changed sources and currently affected slides, without writing")
    changes.add_argument("directory")
    changes.add_argument("--folio", type=Path, required=True)
    changes.add_argument("--notion", type=Path, help="Updated Notion Markdown if used at creation")
    changes.set_defaults(run=command_changes)
    watch = commands.add_parser("watch", help="Preview in the browser and rebuild on every save")
    watch.add_argument("directory")
    watch.add_argument("--port", type=int, default=8137)
    watch.add_argument("--no-open", action="store_true", help="Do not open the browser")
    watch.add_argument("--editor", choices=sorted(EDITORS), help="Make the line label in the preview open this editor")
    watch.set_defaults(run=command_watch)
    build = commands.add_parser("build", help="Write the final report.html")
    build.add_argument("directory")
    build.add_argument("--no-previews", action="store_true", help="Skip thumbnails (no Node.js or Playwright needed)")
    build.add_argument("--strict", action="store_true", help="Keep the last export if a slide check or thumbnail fails")
    build.add_argument("--only-slide", action="append", type=int, default=[], metavar="N",
                       help="Allow edits only on this page of the last export, including speaker notes (repeatable)")
    build.set_defaults(run=command_build)
    check = commands.add_parser("check", help="List slides with too much text or missing or soft figures")
    check.add_argument("directory")
    check.add_argument("--strict", action="store_true", help="Exit with an error when something is listed")
    check.set_defaults(run=command_check)
    refresh = commands.add_parser("refresh", help="Update the shared part of layout.css and motion.js")
    refresh.add_argument("directory")
    refresh.set_defaults(run=command_refresh)
    args = parser.parse_args()
    try:
        args.run(args)
    except SourceError as error:
        where = f"{SOURCE}:{error.line}: " if error.line else ""
        parser.exit(1, f"{where}{error.message}\n")
    except (OSError, RuntimeError, ValueError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
