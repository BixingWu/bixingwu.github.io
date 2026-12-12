"""Assemble a standalone meeting deck while retaining the template's navigation and notes."""

import argparse
import base64
from bisect import bisect_right
from concurrent.futures import ThreadPoolExecutor
from functools import partial
import html
from html.parser import HTMLParser
import io
import json
import mimetypes
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import sys
from tempfile import NamedTemporaryFile
from urllib.parse import quote, unquote, urlsplit, urlunsplit


MEDIA_ATTRIBUTES = {
    "img": {"src": ("image/",), "srcset": ("image/",)},
    "image": {"href": ("image/",), "xlink:href": ("image/",)},
    "video": {"src": ("video/",), "poster": ("image/",)},
    "audio": {"src": ("audio/",)},
    "source": {"src": ("audio/", "video/"), "srcset": ("image/",)},
    "track": {"src": ("text/vtt",)},
}
ATTRIBUTE = re.compile(r"""(\s+)([^\s=/<>]+)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)""")
# Quoted media attributes may contain wrapped base64 or literal SVG. Elsewhere
# (e.g. srcset or CSS url()) preserve the surrounding descriptors and paths.
EMBEDDED_DATA = re.compile(
    r"""(\b(?:src|href|poster|data-preview)\s*=\s*)(["'])(data:[^,\s"']*,).*?\2"""
    r"""|(\bdata:(?:[\w.+-]+/[\w.+-]+)?(?:;[^,\s"'()<>]*)?,)([^\s"'()<>]+)""", re.IGNORECASE | re.DOTALL)


def inline_media(value, path, mime, parts, smaller=None):
    data = (smaller or {}).get(path.resolve())
    if data:
        mime = "image/webp"
    payload = base64.b64encode(data or path.read_bytes()).decode("ascii")
    anchor = "#" + parts.fragment if parts.fragment else ""
    return f"data:{mime};base64,{payload}{anchor}"


def png_chunks(data):
    """The chunk types of a PNG file in order; empty when the data is not a PNG."""
    signature = b"\x89PNG\r\n\x1a\n"
    kinds = []
    position = len(signature)
    while data.startswith(signature) and position + 8 <= len(data):
        length, kind = struct.unpack(">I4s", data[position:position + 8])
        kinds.append(kind)
        position += 12 + length
    return kinds


def lossless_webp(path):
    """The PNG as lossless WebP, if that is smaller and decodes to the same pixels and colour profile."""
    from PIL import Image
    data = path.read_bytes()
    chunks = set(png_chunks(data))
    # A browser could show these differently as WebP: 16-bit samples, animation, HDR signalling, or a gamma of
    # the file's own. They stay PNG.
    if (data[12:16] != b"IHDR" or len(data) < 25 or data[24] > 8 or {b"acTL", b"cICP", b"mDCv", b"cLLI"} & chunks
            or ({b"gAMA", b"cHRM"} & chunks and not {b"sRGB", b"iCCP"} & chunks)):
        return None
    try:
        with Image.open(io.BytesIO(data)) as image:
            exif = image.getexif()
            # Orientation and resolution can change how a browser places the picture.
            if exif.get(0x0112, 1) != 1 or {0x011A, 0x011B, 0x0128} & set(exif):
                return None
            profile = image.info.get("icc_profile")
            pixels = image.convert("RGBA").tobytes()
            encoded = io.BytesIO()
            image.save(encoded, "WEBP", lossless=True, quality=100, method=6, exact=True, icc_profile=profile)
        webp = encoded.getvalue()
        with Image.open(io.BytesIO(webp)) as check:
            same = check.info.get("icc_profile") == profile and check.convert("RGBA").tobytes() == pixels
    except Exception:  # A picture the encoder cannot take is embedded as it is.
        return None
    return webp if same and len(webp) < len(data) else None


def webp_versions(parts):
    """Lossless WebP for each PNG the slides embed, by file, where it is smaller and shows the same picture."""
    pngs = {}

    def note(value, path, mime, _):
        if mime == "image/png":
            pngs.setdefault(path.resolve())
        return value

    for part in parts:
        read_fragment(part, note)
    if not pngs:
        return {}
    try:
        from PIL import features
        ready = features.check("webp")
    except ImportError:
        ready = False
    if not ready:
        print("Images: PNG embedded as they are. With Pillow (python3 -m pip install pillow) they are stored as "
              "lossless WebP, about half the size.")
        return {}
    with ThreadPoolExecutor(min(len(pngs), os.cpu_count() or 1)) as pool:
        smaller = {path: webp for path, webp in zip(pngs, pool.map(lossless_webp, pngs)) if webp}
    if not smaller:
        print("Images: PNG embedded as they are; lossless WebP would not be smaller.")
        return {}
    count = str(len(pngs)) if len(smaller) == len(pngs) else f"{len(smaller)} of {len(pngs)}"
    before = sum(path.stat().st_size for path in smaller) / 1e6
    after = sum(map(len, smaller.values())) / 1e6
    print(f"Images: {count} PNG stored as lossless WebP with the same pixels, {before:.2f} MB → {after:.2f} MB.")
    return smaller


def media_url(value, fragment, allowed_types, transform):
    url = value.strip()
    if url.lower().startswith("data:") or url.startswith("#"):
        return value
    parts = urlsplit(url)
    if parts.scheme or parts.netloc or not parts.path:
        raise ValueError(f"{fragment}: use a local media file or data URI for {url!r}")
    path = fragment.parent / unquote(parts.path)
    mime = mimetypes.guess_type(path.name)[0] or ""
    if not mime.startswith(allowed_types):
        raise ValueError(f"{fragment}: unexpected media type for {url!r}")
    if not path.is_file():
        raise ValueError(f"{fragment}: media file does not exist: {url!r}")
    return transform(value, path, mime, parts)


def map_srcset(value, fragment, transform):
    # A srcset URL can itself contain commas, particularly in a data URI.
    candidates = []
    rest = value.strip()
    while rest:
        token = re.match(r"[^\s]+", rest).group()
        rest = rest[len(token):].lstrip()
        url = token.rstrip(",")
        descriptor = ""
        if url == token:
            descriptor, _, rest = rest.partition(",")
            rest = rest.lstrip()
        source = media_url(url, fragment, ("image/",), transform)
        candidates.append((source + " " + descriptor.strip()).rstrip())
    return ", ".join(candidates)


class FragmentMedia(HTMLParser):
    def __init__(self, content, fragment, transform):
        super().__init__()
        self.fragment = fragment
        self.transform = transform
        self.line_starts = [0] + [m.end() for m in re.finditer("\n", content)]
        self.edits = []

    def handle_starttag(self, tag, attrs):
        media_attrs = MEDIA_ATTRIBUTES.get(tag)
        if not media_attrs:
            return
        changes = {}
        for key, value in attrs:
            if key not in media_attrs or value is None:
                continue
            embedded = (map_srcset(value, self.fragment, self.transform) if key == "srcset"
                        else media_url(value, self.fragment, media_attrs[key], self.transform))
            if embedded != value:
                changes[key] = html.escape(embedded, quote=True)
        if changes:
            opening = self.get_starttag_text()

            def replace(match):
                space, name = match.groups()
                if name.lower() not in changes:
                    return match.group()
                return f'{space}{name}="{changes[name.lower()]}"'

            line, column = self.getpos()
            offset = self.line_starts[line - 1] + column
            self.edits.append((offset, offset + len(opening), ATTRIBUTE.sub(replace, opening)))


def read_fragment(path, transform=inline_media):
    content = path.read_text(encoding="utf-8")
    parser = FragmentMedia(content, path, transform)
    parser.feed(content)
    parser.close()
    chunks = []
    offset = 0
    for start, end, tag in parser.edits:
        chunks.extend((content[offset:start], tag))
        offset = end
    chunks.append(content[offset:])
    return "".join(chunks)


def slide_files(paths):
    for path in paths:
        if path.is_dir():
            parts = sorted(p for p in path.glob("*.html") if p.is_file())
            if not parts:
                raise ValueError(f"{path}: no slide fragments (*.html) found")
            yield from parts
        else:
            yield path


class Slides(HTMLParser):
    def __init__(self):
        super().__init__()
        self.openings = []
        self.endings = []
        self.titles = []
        self.shared_rules = []
        self.depth = 0
        self.active_slide = False
        self.heading = None
        self.rule_tag = None

    def handle_starttag(self, tag, attrs):
        if tag == "section":
            if self.depth == 0 and "slide" in (dict(attrs).get("class") or "").split():
                self.openings.append((self.getpos(), self.get_starttag_text(), attrs))
                self.titles.append((dict(attrs).get("data-slide-title") or "").strip())
                self.active_slide = True
            self.depth += 1
        elif self.active_slide and tag in {"h1", "h2"} and not self.titles[-1]:
            self.heading = []
        elif self.active_slide and tag in {"script", "style", "link"}:
            self.shared_rules.append([len(self.openings) - 1, self.get_starttag_text()])
            self.rule_tag = tag if tag != "link" else None

    def handle_data(self, data):
        if self.heading is not None:
            self.heading.append(data)
        if self.rule_tag is not None:
            self.shared_rules[-1][1] += data

    def handle_endtag(self, tag):
        if tag == self.rule_tag:
            self.rule_tag = None
        if tag in {"h1", "h2"} and self.heading is not None:
            self.titles[-1] = " ".join("".join(self.heading).split())
            self.heading = None
        if tag == "section":
            if self.active_slide and self.depth == 1:
                self.endings.append(self.getpos())
                self.active_slide = False
                self.heading = None
            self.depth = max(0, self.depth - 1)


def validate_note_pages(openings):
    owners = {}
    for number, (_, _, attrs) in enumerate(openings, start=1):
        raw = next((value for name, value in attrs if name == "data-note-page"), str(number))
        digits = (raw or "").strip().lstrip("0")
        if not re.fullmatch(r"[0-9]{1,16}", digits) or int(digits) > 2**53 - 1:
            raise ValueError(f"Slide {number}: data-note-page must be a positive safe integer in decimal notation.")
        slot = int(digits)
        if slot in owners:
            raise ValueError(f"Slides {owners[slot]} and {number} share notes slot {slot}. "
                             "Keep the existing slide's slot and assign a new data-note-page to the other slide.")
        owners[slot] = number
    return list(owners)


def print_outline(parts, page=None, offset=0):
    parsed = Slides()
    starts = []
    sources = []
    next_line = 1
    for path in parts:
        source = path.read_text(encoding="utf-8")
        if page is not None:
            sources.append(source)
        starts.append(next_line)
        parsed.feed(source + "\n")
        next_line += source.count("\n") + 1
    parsed.close()
    if not parsed.openings or len(parsed.openings) != len(parsed.endings):
        raise ValueError("The outline needs complete slide sections.")
    slots = validate_note_pages(parsed.openings)

    def location(line):
        index = bisect_right(starts, line) - 1
        return f"{parts[index]}:{line - starts[index] + 1}"

    if page is not None:
        if not 1 <= page <= len(slots):
            raise ValueError(f"Choose a slide from 1 to {len(slots)}.")
        content = "\n".join(sources)
        lines = [0] + [match.end() for match in re.finditer("\n", content)]
        start_line, start_col = parsed.openings[page - 1][0]
        end_line, end_col = parsed.endings[page - 1]
        close = lines[end_line - 1] + end_col
        end = content.index(">", close) + 1
        source = content[lines[start_line - 1] + start_col:end]

        def fold_data(match):
            if match[1]:
                return f"{match[1]}{match[2]}{match[3]}[embedded]{match[2]}"
            # A trailing comma separates candidates in srcset.
            return match[4] + "[embedded]" + match[5][len(match[5].rstrip(",")):]

        source, omitted = EMBEDDED_DATA.subn(fold_data, source)
        if not 0 <= offset < len(source):
            raise ValueError(f"Choose an offset from 0 to {len(source) - 1} in the compact source.")
        stop = min(offset + 4000, len(source))
        if stop < len(source):
            # Prefer complete rows when possible, but also paginate single-line HTML.
            boundary = source.rfind("\n", offset + 2000, stop)
            if boundary >= 0:
                stop = boundary + 1
        title = parsed.titles[page - 1] or "(untitled)"
        last_line = end_line + content.count("\n", close, end)
        print(f"Slide {page}/{len(slots)} · {title}  [notes {slots[page - 1]}]")
        print(f"Source: {location(start_line)} to {location(last_line)}")
        if omitted:
            print(f"Embedded URLs folded: {omitted}. Edit the original file to retain the media.")
        print(f"Source characters [{offset}, {stop}) of {len(source)}")
        print(source[offset:stop])
        if stop < len(source):
            print(f"Continue with --context {page} --offset {stop}")
        return
    for number, (opening, title, slot) in enumerate(zip(parsed.openings, parsed.titles, slots), start=1):
        print(f"{number:>2}. {title or '(untitled)'}  [notes {slot}]  {location(opening[0][0])}")


def review_pages(deck):
    start = "<!-- deck-slides:start -->"
    end = "<!-- deck-slides:end -->"
    if deck.count(start) != 1 or deck.count(end) != 1:
        raise ValueError("Compare against a standalone deck containing one marked slide area.")
    head, rest = deck.split(start)
    content, tail = rest.split(end)
    parsed = Slides()
    parsed.feed(content)
    parsed.close()
    if not parsed.openings or len(parsed.openings) != len(parsed.endings):
        raise ValueError("Comparison requires complete slide sections in the marked slide area.")
    slots = validate_note_pages(parsed.openings)
    lines = [0] + [m.end() for m in re.finditer("\n", content)]
    pages = {}
    shared = [head, tail]
    # A stylesheet or script authored inside one section may affect other pages.
    shared.extend((slots[index], markup) for index, markup in parsed.shared_rules)
    cursor = 0
    previous = None
    for number, (slot, opening, closing, title) in enumerate(
            zip(slots, parsed.openings, parsed.endings, parsed.titles), start=1):
        (line, column), tag, attrs = opening
        offset = lines[line - 1] + column
        gap = content[cursor:offset].strip()
        if gap:
            shared.append((previous, slot, gap))
        # The preview is derived. Notes identity is already represented by the slot.
        attributes = [(k, v) for k, v in attrs if k not in {"data-preview", "data-note-page"}]
        line, column = closing
        close_at = lines[line - 1] + column
        pages[slot] = (number, title or f"Slide {number}", (attributes, content[offset + len(tag):close_at]))
        cursor = content.index(">", close_at) + 1
        previous = slot
    if content[cursor:].strip():
        shared.append((previous, None, content[cursor:].strip()))
    return pages, shared


def compare_decks(baseline, revision, only, keep):
    before, old_shared = review_pages(baseline)
    after, new_shared = review_pages(revision)
    scope = "--only-slide" if only else "--keep-slide"
    if any(n < 1 or n > len(before) for n in (only or keep)):
        raise ValueError(f"{scope} needs a baseline page number from 1 through {len(before)}.")
    changes = []
    edited_or_removed = set()
    moves = []

    def finish_moves():
        if len(moves) >= 3:
            old_start, new_start, _ = moves[0]
            old_end, new_end, _ = moves[-1]
            changes.append(f"Moved slides {old_start}–{old_end} → {new_start}–{new_end} (content unchanged)")
        else:
            changes.extend(f"Moved slide {old} → {new}: {title}" for old, new, title in moves)
        moves.clear()

    if old_shared != new_shared:
        changes.append("Changed shared document markup, styling, or player.")
    for slot, (number, title, fingerprint) in after.items():
        if slot not in before:
            finish_moves()
            changes.append(f"Added slide {number}: {title}")
            continue
        old_number, old_title, old_fingerprint = before[slot]
        if old_number != number and old_fingerprint == fingerprint:
            if moves and old_number != moves[-1][0] + 1:
                finish_moves()
            moves.append((old_number, number, title))
            continue
        finish_moves()
        if old_number != number:
            changes.append(f"Moved slide {old_number} → {number}: {title}")
        if fingerprint != old_fingerprint:
            label = title if old_title == title else f"{old_title} → {title}"
            changes.append(f"Changed slide {number}: {label}")
            edited_or_removed.add(old_number)
    finish_moves()
    for slot, (number, title, _) in before.items():
        if slot not in after:
            changes.append(f"Removed slide {number}: {title}")
            edited_or_removed.add(number)
    print("\n".join(changes) if changes else "No authored slide or shared document changes.", flush=True)
    if only and (list(before) != list(after) or edited_or_removed.difference(only)):
        raise ValueError("Revision exceeds --only-slide scope; the output was not written.")
    if edited_or_removed.intersection(keep) or ((only or keep) and old_shared != new_shared):
        raise ValueError(f"Revision exceeds {scope} scope; the output was not written.")
    return bool(changes)


def assemble(template, slides, title, css="", script="", *, check_note_pages=False):
    start = "<!-- deck-slides:start -->"
    end = "<!-- deck-slides:end -->"
    if template.count(start) != 1 or template.count(end) != 1:
        raise ValueError("Expected one marked slide area in the Web template")
    parsed = Slides()
    parsed.feed(slides)
    if not parsed.openings:
        raise ValueError('The content needs at least one <section class="slide">')
    if check_note_pages:
        validate_note_pages(parsed.openings)
    if re.search(r"</style\s*>", css, re.I) or re.search(r"</script\s*>", script, re.I):
        raise ValueError("Supply plain CSS or JavaScript without closing HTML tags")
    head, rest = template.split(start)
    _, tail = rest.split(end)
    head, updated = re.subn(r"<title>[^<]*</title>", lambda _: "<title>" + html.escape(title) + "</title>", head, count=1)
    if not updated:
        raise ValueError("The Web template needs a document title")
    if css:
        head = head.replace("</head>", "<style>\n" + css + "\n</style>\n</head>", 1)
    if script:
        tail = tail.replace("</body>", "<script>\n" + script + "\n</script>\n</body>", 1)
    return head + start + "\n" + slides.strip() + "\n" + end + tail


def add_previews(page):
    bundled_node = Path.home() / ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node"
    node = str(bundled_node) if bundled_node.is_file() else shutil.which("node")
    if not node:
        raise RuntimeError("Slide previews need Node.js, Playwright and Chrome. Use --no-previews for a title-only sidebar.")
    renderer = Path(__file__).with_name("render_previews.cjs")
    result = subprocess.run([node, str(renderer)], input=page, text=True, stdout=subprocess.PIPE)
    if result.returncode:
        raise RuntimeError("Slide preview rendering failed. Use --no-previews if a title-only sidebar is intended.")
    previews = json.loads(result.stdout)
    head, start, content = page.partition("<!-- deck-slides:start -->")
    content, end, tail = content.partition("<!-- deck-slides:end -->")
    parsed = Slides()
    parsed.feed(content)
    if len(parsed.openings) != len(previews):
        raise ValueError('Each slide section must be a direct child of the slide container.')
    # Replace only the opening tags; preserve the authored markup, CSS and scripts verbatim.
    line_starts = [0] + [match.end() for match in re.finditer("\n", content)]
    parts = [head, start]
    cursor = 0
    for ((line, column), opening, attrs), preview in zip(parsed.openings, previews):
        offset = line_starts[line - 1] + column
        parts.append(content[cursor:offset])
        cursor = offset + len(opening)
        prefix = opening[:-1].rstrip()
        if any(name == "data-preview" for name, _ in attrs):
            prefix = "<section" + "".join(" " + name + (
                '="' + html.escape(value, quote=True) + '"' if value is not None else ""
            ) for name, value in attrs if name != "data-preview")
        parts.append(prefix + ' data-preview="' + preview + '">')
    return "".join(parts) + content[cursor:] + end + tail


def read_project(path):
    try:
        project = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        raise ValueError(f"{path}: invalid JSON on line {error.lineno}: {error.msg}") from error
    if not isinstance(project, dict):
        raise ValueError(f"{path}: expected a JSON object")
    unknown = project.keys() - {"title", "slides", "output", "css", "js"}
    if unknown:
        raise ValueError(f"{path}: unknown field(s): {', '.join(sorted(unknown))}")
    title = project.get("title")
    slides = project.get("slides")
    if not isinstance(title, str) or not title.strip():
        raise ValueError(f"{path}: title must be a nonempty string")
    if not isinstance(slides, list) or not slides:
        raise ValueError(f"{path}: slides must be a nonempty list in presentation order")

    def relative_path(value, field):
        if not isinstance(value, str) or not value.strip() or Path(value).is_absolute():
            raise ValueError(f"{path}: {field} must be a nonempty relative path")
        return path.parent / value

    return {
        "title": title,
        "slides": [relative_path(value, f"slides[{index}]") for index, value in enumerate(slides)],
        "output": relative_path(project.get("output"), "output"),
        **{name: relative_path(project[name], name) for name in ("css", "js") if name in project},
    }


def private_destination(destination):
    destination = destination.parent.resolve() / destination.name
    for parent in destination.parents:
        cname = parent / "CNAME"
        if cname.is_file() and cname.read_bytes().strip().lower() == b"bixingwu.com" and any(
                (parent / config).is_file() for config in ("hugo.toml", "hugo.yaml", "hugo.json",
                                                           "config.toml", "config.yaml", "config.json")):
            raise ValueError(f"Choose a private meeting directory outside the bixingwu.com site at {parent}.")
    return destination


def new_meeting():
    parser = argparse.ArgumentParser(prog=f"{Path(__file__).name} new",
                                     description="Start an independent meeting from new material.")
    parser.add_argument("directory", type=Path, help="Fresh private directory for this session")
    parser.add_argument("--title", required=True, help="Project or session title for the first slide")
    parser.add_argument("--focus", help="Author's direction, kept in the private brief")
    parser.add_argument("--source", action="append", default=[], help="Material path or URL, repeat as needed")
    args = parser.parse_args(sys.argv[2:])
    title = args.title.strip()
    if not title:
        parser.error("--title must contain a project or session title")
    title_html = html.escape(title)
    cover = f"""<section class="slide cover" data-slide-title="{title_html}" data-note-page="1">
  <header>
    <p class="report-kind">Research meeting</p>
    <h1>{title_html}</h1>
    <p class="byline">Bixing Wu</p>
  </header>
</section>
"""
    project = {"title": title, "slides": ["01-cover.html"], "css": "layout.css", "output": "report.html"}
    brief = [f"# {title}"]
    if args.focus:
        brief.append(args.focus.strip())
    try:
        if args.source:
            sources = [s if urlsplit(s).scheme else str(Path(s).expanduser().resolve()) for s in args.source]
            brief.append("## Sources\n\n" + "\n".join(f"- {source}" for source in sources))
        folder = private_destination(args.directory)
        folder.mkdir(mode=0o700, parents=True, exist_ok=False)
        try:
            shutil.copyfile(Path(__file__).with_name("research-layouts.css"), folder / "layout.css")
            (folder / "01-cover.html").write_text(cover, encoding="utf-8")
            (folder / "brief.md").write_text("\n\n".join(brief) + "\n", encoding="utf-8")
            (folder / "meeting.json").write_text(json.dumps(project, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        except BaseException:
            shutil.rmtree(folder)
            raise
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")
    print(f"Editable meeting: {folder / 'meeting.json'}")


def fork_project(project, manifest, destination):
    """Copy only active editable inputs. The new manifest appears after its files."""
    destination = private_destination(destination)
    root = Path(os.path.abspath(manifest)).parent
    files = list(slide_files(project["slides"]))
    output = project["output"].resolve()
    if any(folder.is_dir() and folder.resolve() == output.parent for folder in project["slides"]):
        raise ValueError("The source project's output must be separate from its slide directory.")
    shared = {}
    shared_dir = Path("shared")
    suffix = 1
    while os.path.lexists(root / shared_dir):
        suffix += 1
        shared_dir = Path(f"shared-{suffix}")

    def name_for(source):
        # Keep lexical paths: a fragment loaded through a symlink still resolves its
        # relative media from the symlink's location, like the normal build.
        path = Path(os.path.abspath(source))
        if path.resolve() != source.resolve():
            # Traversing ".." through a directory symlink can reach a different file.
            path = source.resolve()
        if path.is_relative_to(root):
            relative = path.relative_to(root)
            if relative.parts[0] != "meeting.json":
                return relative
        if path not in shared:
            shared[path] = shared_dir / str(len(shared) + 1) / path.name
        return shared[path]

    copied = set()

    def prepare(source):
        if source.resolve() == output or any(p.name == "private-link.txt" for p in (source, source.resolve())):
            raise ValueError(f"Cannot fork a project that declares its output or share-link file as an input: {source}")
        target = destination / name_for(source)
        target.parent.mkdir(parents=True, exist_ok=True)
        return target

    def copy_input(source):
        target = prepare(source)
        if target not in copied:
            shutil.copyfile(source, target)
            copied.add(target)
        return target

    destination.mkdir(mode=0o700, parents=True, exist_ok=False)
    try:
        new_project = {"title": project["title"], "slides": [], "output": project["output"].name}
        for source in files:
            target = prepare(source)

            def copy_media(value, path, mime, parts):
                asset = copy_input(path)
                # Preserve ordinary source-relative spelling, including URL fragments.
                original = Path(unquote(parts.path))
                candidate = target.parent / original
                if not original.is_absolute() and candidate.is_file() and candidate.samefile(asset):
                    return value
                relative = quote(os.path.relpath(asset, target.parent), safe="/")
                return urlunsplit(("", "", relative, parts.query, parts.fragment))

            target.write_text(read_fragment(source, copy_media), encoding="utf-8")
            new_project["slides"].append(str(target.relative_to(destination)))
        for key in ("css", "js"):
            if project.get(key):
                new_project[key] = str(copy_input(project[key]).relative_to(destination))
        new_manifest = destination / "meeting.json"
        output_name = Path(new_project["output"])
        if output_name.suffix.lower() not in {".html", ".htm"}:
            raise ValueError("The source project's output must be an HTML file.")
        # An original output outside the project can share a name with a local
        # source. Keep the editable filename and choose an unused result name.
        number = 1
        while (destination / new_project["output"]).exists():
            new_project["output"] = f"{output_name.stem}-preview-{number}{output_name.suffix}"
            number += 1
        new_manifest.write_text(json.dumps(new_project, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except BaseException:
        shutil.rmtree(destination)
        raise
    print(f"Editable option: {new_manifest}")


def main():
    if sys.argv[1:2] == ["new"]:
        new_meeting()
        return
    parser = argparse.ArgumentParser(description=__doc__, epilog="Start a fresh session with: %(prog)s new DIR --title TITLE")
    parser.add_argument("--project", type=Path, help="Private JSON file with title, ordered slides, output and optional css/js; paths are relative to this file")
    inspection = parser.add_mutually_exclusive_group()
    inspection.add_argument("--outline", action="store_true", help="List slide titles, note slots and source lines without rendering or writing")
    inspection.add_argument("--context", type=int, metavar="N", help="Read one slide's editable markup and source range, folding embedded media URLs")
    parser.add_argument("--offset", type=int, metavar="K", help="Continue --context at character K of the compact source")
    parser.add_argument("--fork", type=Path, metavar="DIR", help="Create an independent editable copy of the active project inputs in a new private directory")
    parser.add_argument("--slides", type=Path, action="append", help="A slide fragment or a folder of *.html fragments sorted by filename; repeat in presentation order")
    parser.add_argument("--title")
    parser.add_argument("--output", type=Path, help="Output HTML (overrides the project's output)")
    parser.add_argument("--css", type=Path)
    parser.add_argument("--js", type=Path)
    parser.add_argument("--no-previews", action="store_true", help="Use slide titles and page numbers without rendering thumbnails")
    parser.add_argument("--lossless-webp", action="store_true",
                        help="Embed PNG images as lossless WebP where that is smaller, after checking every pixel (needs Pillow)")
    review = parser.add_mutually_exclusive_group()
    review.add_argument("--compare", type=Path, help="Report authored changes against a previous standalone HTML before writing")
    review.add_argument("--check-against", type=Path, metavar="HTML",
                        help="Check project sources against an approved HTML, ignoring generated thumbnails; no output is written")
    limits = parser.add_mutually_exclusive_group()
    limits.add_argument("--only-slide", action="append", type=int, default=[], metavar="N",
                        help="With --compare, allow content edits to this baseline page only; repeat to permit other pages")
    limits.add_argument("--keep-slide", action="append", type=int, default=[], metavar="N",
                        help="With --compare, keep this baseline page intact while permitting insertions and reordering; repeat for other pages")
    args = parser.parse_args()
    inspect = args.outline or args.context is not None
    if args.fork and (not args.project or inspect or args.compare or args.check_against or args.output or args.only_slide or args.keep_slide or args.no_previews or args.lossless_webp):
        parser.error("--fork requires --project and a fresh destination, without build or review options")
    if args.check_against and (not args.project or args.output):
        parser.error("--check-against checks --project without writing an output")
    if inspect and (not (args.project or args.slides) or args.compare or args.check_against or args.output or args.only_slide or args.keep_slide):
        parser.error("--outline and --context read --project or --slides without an output or comparison")
    if args.offset is not None and args.context is None:
        parser.error("--offset requires --context")
    if (args.only_slide or args.keep_slide) and not args.compare:
        parser.error("--only-slide and --keep-slide require --compare")
    tools = Path(__file__).resolve().parent.parent
    template = tools / "slides-template.html"
    if not template.is_file():
        template = tools / "assets" / "web-template.html"
    try:
        if args.project:
            if any(value is not None for value in (args.slides, args.title, args.css, args.js)):
                parser.error("--project reads --slides, --title, --css and --js from the JSON file")
            project = read_project(args.project)
            args.title, args.slides = project["title"], project["slides"]
            args.css, args.js = project.get("css"), project.get("js")
            args.output = args.output or project["output"]
            if args.output.suffix.lower() not in {".html", ".htm"}:
                raise ValueError(f"{args.output}: the project output must be an HTML file")
        elif not inspect and (args.title is None or not args.slides or args.output is None):
            parser.error("supply --project, or all of --title, --slides and --output")
        if args.fork:
            fork_project(project, args.project, args.fork)
            return
        parts = list(slide_files(args.slides))
        if inspect:
            print_outline(parts, args.context, args.offset or 0)
            return
        inputs = [template, *parts, args.css, args.js, args.project]
        output_dir = args.output.resolve().parent
        if any(p and p.resolve() == args.output.resolve() for p in inputs) or any(
                p.is_dir() and p.resolve() == output_dir for p in args.slides):
            raise ValueError("Choose an output outside the slide fragment folder and separate from each input file.")
        transform = partial(inline_media, smaller=webp_versions(parts)) if args.lossless_webp else inline_media
        sections = "\n".join(read_fragment(part, transform).strip() for part in parts)
        page = assemble(template.read_text(encoding="utf-8"), sections, args.title,
                        args.css.read_text(encoding="utf-8") if args.css else "",
                        args.js.read_text(encoding="utf-8") if args.js else "",
                        check_note_pages=args.project is not None)
        if args.check_against:
            if compare_decks(args.check_against.read_text(encoding="utf-8"), page, [], []):
                raise ValueError("Project sources differ from the selected HTML.")
            return
        if args.compare:
            compare_decks(args.compare.read_text(encoding="utf-8"), page, args.only_slide, args.keep_slide)
        if not args.no_previews:
            page = add_previews(page)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        pending = None
        try:
            with NamedTemporaryFile(mode="w", encoding="utf-8", dir=args.output.parent, delete=False) as output:
                pending = Path(output.name)
                output.write(page)
            pending.replace(args.output)
        finally:
            if pending is not None:
                pending.unlink(missing_ok=True)
    except (OSError, RuntimeError, ValueError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
