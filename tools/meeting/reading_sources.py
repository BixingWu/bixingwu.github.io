"""Read-only Folio selection and Notion Markdown matching for private reading sessions."""

from hashlib import sha256
import json
from pathlib import Path
import re
import shutil

ARXIV = re.compile(r"https?://(?:www\.)?arxiv\.org/(?:abs|pdf)/(\d{4}\.\d{4,5})(?!\d)", re.I)
INDEX = Path("reading/sources.json")


def digest(text):
    return sha256(text.encode("utf-8")).hexdigest()


def notion_sections(path):
    """One heading per paper. Keep only the order, identifiers and fingerprints."""
    text = path.read_text(encoding="utf-8-sig")
    # An exported page may have a single title above the paper headings.
    heading = r"(?m)(?=^# )" if len(re.findall(r"(?m)^# ", text)) > 1 else r"(?m)(?=^## )"
    parts = {}
    shared = []
    for section in re.split(heading, text):
        bookmarks = "\n".join(re.findall(r"<bookmark\b[^>]*>", section, re.I))
        keys = ARXIV.findall(bookmarks) or ARXIV.findall(section)
        if not keys and section.strip():
            shared.append(section.strip())
        for key in dict.fromkeys(keys):
            parts.setdefault(key, []).append(section.strip())
    if not parts:
        raise ValueError("The Notion Markdown has no arxiv.org/abs or arxiv.org/pdf links.")
    # A changed question without a paper link can affect the entire discussion.
    return {key: digest("\n".join(lines + shared)) for key, lines in parts.items()}


def read_card(path, order):
    """Folio uses single-line scalar properties. Stop before the protected personal section."""
    with path.open(encoding="utf-8-sig") as stream:
        if stream.readline().strip() != "---":
            return None
        fields = {}
        content = []
        for line in stream:
            if line.strip() == "---":
                break
            key, _, value = line.partition(":")
            if key in {"arxiv", "citekey", "cover", "refined", "status"}:
                fields[key] = value.strip().strip("\"'")
            if key != "status":
                content.append(line)
        else:
            raise ValueError(f"Unclosed front matter in {path.name}.")
        selected = fields.get("arxiv") in order if order else fields.get("status") == "meeting"
        if not selected:
            return None
        # A board move selects a paper but does not change the evidence on its slide.
        for line in stream:
            if re.fullmatch(r"##\s+Notes\s*", line.strip(), re.I):
                break
            content.append(line)
    fields["card"] = digest("".join(content))
    fields["name"] = path.stem
    return fields


def select(vault, notion=None):
    vault = vault.expanduser().resolve()
    if not (vault / "Library").is_dir():
        raise ValueError("Expected a Folio vault containing Library/.")
    order = notion_sections(notion.expanduser()) if notion else {}
    cards = {}
    for path in sorted((vault / "Library").glob("*.md")):
        if path.is_symlink():
            raise ValueError(f"Expected a local Folio card: {path.name}")
        card = read_card(path, order)
        if not card:
            continue
        key = card.get("arxiv", "")
        if key in cards or not re.fullmatch(r"\d{4}\.\d{4,5}", key):
            raise ValueError(f"{path.name}: missing, invalid or duplicate arXiv ID.")
        if not re.fullmatch(r"[\w .-]+", path.stem) or not re.fullmatch(r"[\w.-]+", card.get("citekey", "")):
            raise ValueError(f"{path.name}: unsupported paper name or citekey.")
        cover = card.get("cover", "")
        if not re.fullmatch(r"web/assets/figures/[\w.-]+\.(?:png|jpe?g|webp)", cover, re.I):
            raise ValueError(f"{path.name}: expected a local paper image under web/assets/figures/.")
        image = vault / cover
        if vault not in image.resolve().parents:
            raise ValueError(f"{path.name}: image outside Folio.")
        card["image"] = sha256(image.read_bytes()).hexdigest() if image.is_file() else ""
        if notion:
            card["notion"] = order[key]
        cards[key] = card
    missing = [key for key in order if key not in cards]
    if missing:
        raise ValueError("No matching Folio card for " + ", ".join(missing))
    return [cards[key] for key in order or cards]


def prepare(folder, vault, cards):
    """Copy candidate figures and return just the public identifiers and relative paths."""
    materials = {}
    for card in cards:
        target = Path("figs") / Path(card["cover"]).name
        if card["image"]:
            shutil.copyfile(vault.expanduser() / card["cover"], folder / target)
        materials[card["name"]] = card["arxiv"], target.as_posix()
    (folder / INDEX).write_text(json.dumps(cards, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return materials


def changes(folder, vault, notion, sources):
    """Locate affected pages by their current citations, even after a reorder or split."""
    if not (folder / INDEX).is_file():
        raise ValueError("This session has no source index. Use changes on a session created with --folio.")
    baseline = json.loads((folder / INDEX).read_text(encoding="utf-8"))
    if bool(notion) != ("notion" in baseline[0]):
        raise ValueError("Use the same selection as at creation (Meeting board or --notion FILE).")
    before = {card["arxiv"]: card for card in baseline}
    after = {card["arxiv"]: card for card in select(vault, notion)}
    if before.keys() == after.keys() and list(before) != list(after):
        yield "Reading order changed."
    for key in dict.fromkeys([*before, *after]):
        if key not in before:
            yield f'{after[key]["name"]} ({key}): added to selection.'
            continue
        pages = ", ".join(str(n) for n, source in enumerate(sources, 1) if key in ARXIV.findall(source))
        label = f'{before[key]["name"]} ({key}), slides {pages or "not cited"}'
        if key not in after:
            yield f"{label}: no longer selected."
            continue
        changed = [field for field in ("card", "notion", "image") if before[key].get(field) != after[key].get(field)]
        if changed:
            yield f"{label}: changed {', '.join(changed)}."
