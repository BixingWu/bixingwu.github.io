"""Private Markdown for the presenter. Nothing here enters the rendered deck."""

from hashlib import sha256
import json
from pathlib import Path
import re


FILE = "Thoughts.md"
REVIEW = Path("reading/ideas.json")
ANCHOR = re.compile(r"^### [^\r\n]*?<!-- slot:(\d+) -->[ \t]*\r?$", re.M)
CONFLICT = f"{FILE} changed elsewhere. Copy your edits, then reopen Ideas."


def heading(slide):
    name = slide["title"].replace("<!--", "").replace("-->", "")
    return f'### {name} <!-- slot:{slide["slot"]} -->'


def create(folder, slides, papers=()):
    path = folder / FILE
    if path.exists():
        return
    reading = "\n".join(f"- {paper}" for paper in papers)
    sections = [heading(slide) for slide in slides if slide["slot"]]
    with path.open("x", encoding="utf-8") as handle:
        handle.write(f"""# Thoughts

Write a few lines or paste a link to your notes. This file stays private.

## 1. What have I read?

{reading}

## 2. What matters most?


## 3. What should we discuss?


## Slide revisions (optional)

Write under a slide heading or press I in the preview. Then ask the assistant to apply your changes.
Press E to edit the slide directly.

""")
        handle.write("\n\n\n".join(sections) + "\n")


def read(folder):
    path = folder / FILE
    if path.is_symlink():
        raise ValueError(f"{FILE} must be a local file in this session.")
    return path.read_bytes().decode("utf-8")


def sections(text):
    """Return exact body spans, keyed by permanent note slot, never by slide position."""
    headers = list(ANCHOR.finditer(text))
    result = {"talk": (0, headers[0].start() if headers else len(text))}
    for i, match in enumerate(headers):
        slot = str(int(match[1]))
        if slot in result:
            raise ValueError(f"Duplicate slot:{slot} in {FILE}. Check the slide headings.")
        result[slot] = (match.end(), headers[i + 1].start() if i + 1 < len(headers) else len(text))
    return result


def digest(text):
    return sha256(text.encode("utf-8")).hexdigest()


def edit(folder, slide, request):
    """Save one private direction, preserving the questions and every other section."""
    source = read(folder)
    revision = digest(source)
    span = sections(source).get(str(slide["slot"]))
    current = source[slice(*span)].strip() if span else ""
    if "text" not in request:
        return {"text": current, "revision": revision}
    if request.get("revision") != revision:
        raise ValueError(CONFLICT)
    text = request["text"]
    if not isinstance(text, str) or ANCHOR.search(text):
        raise ValueError("Enter ideas for this slide only. Omit slide markers.")
    newline = "\r\n" if "\r\n" in source else "\n"
    text = re.sub(r"\r\n?|\n", newline, text.strip())
    if text != current:
        if span:
            start, end = span
            # The match already includes the CR in a CRLF header.
            body = "\n" + newline + text + newline * (3 if end < len(source) else 1)
            updated = source[:start] + body + source[end:]
        else:
            updated = source + newline * 2 + heading(slide) + newline * 2 + text + newline
        if read(folder) != source:
            raise ValueError(CONFLICT)
        (folder / FILE).write_bytes(updated.encode("utf-8"))
    return {"saved": True}


def review(folder, slides, record=False):
    """List changed instructions for the assistant. Record only after an accepted rendering pass."""
    source = read(folder)
    entries = {key: source[start:end].strip() for key, (start, end) in sections(source).items()}
    pages = {str(page["slot"]): page for page in slides if page["slot"]}
    path = folder / REVIEW
    old = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    current = {key: digest(text) for key, text in entries.items() if text}
    pending = []
    for key in dict.fromkeys([*current, *old]):
        if current.get(key) == old.get(key):
            continue
        label = "整场想法"
        if key != "talk":
            page = pages.get(key)
            label = f'第 {page["number"]} 页 · {page["title"]}' if page else f"找不到原页 slot:{key}，请核对"
        pending.append(f'{label}\n{entries.get(key) or "原要求已清空，保留现稿待核对。"}')
    if record:
        path.parent.mkdir(exist_ok=True)
        path.write_text(json.dumps(current, indent=2) + "\n", encoding="utf-8")
    return pending
