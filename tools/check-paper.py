"""Check links in one rendered Hugo paper without accessing the network."""

import argparse
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit


def http_origin(parts):
    if parts.scheme in {"http", "https"} and parts.hostname:
        port = parts.port if parts.port is not None else (443 if parts.scheme == "https" else 80)
        return parts.scheme, parts.hostname, port
    return None


class PaperLinks(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.ids = Counter()
        self.named_sections = set()
        self.urls = set()
        self.canonical = ""
        self.feed(path.read_text(encoding="utf-8"))
        self.close()
        if "paper-contents" not in self.ids:
            raise ValueError(f"{path}: expected a rendered paper reader")

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "link" and "canonical" in (attrs.get("rel") or "").lower().split():
            self.canonical = attrs.get("href") or ""
        anchor = attrs.get("id")
        if anchor:
            self.ids[anchor] += 1
            if tag in {"section", "figure", "table", "h1", "h2", "h3", "h4", "h5", "h6"}:
                self.named_sections.add(anchor)
        if tag == "a" and attrs.get("href"):
            self.urls.add(attrs["href"])
        if tag == "img" and attrs.get("src"):
            self.urls.add(attrs["src"])
        if tag in {"img", "source"} and attrs.get("srcset"):
            # A URL can contain commas (notably a data URI). Read it before its descriptor.
            candidates = attrs["srcset"].strip()
            while candidates:
                token = candidates.split(maxsplit=1)[0]
                url = token.rstrip(",")
                if url:
                    self.urls.add(url)
                candidates = candidates[len(token):].lstrip()
                if token == url:
                    _, _, candidates = candidates.partition(",")
                    candidates = candidates.lstrip()

    def local_targets(self, page_url):
        anchors = set()
        files = set()
        origin = http_origin(urlsplit(self.canonical))
        base = urljoin(self.canonical, page_url) if origin else page_url
        for url in self.urls:
            parts = urlsplit(urljoin(base, url))
            if (parts.scheme or parts.netloc) and (origin is None or http_origin(parts) != origin):
                continue
            path = unquote(parts.path)
            if path in {page_url, page_url + "index.html"}:
                if parts.fragment:
                    anchors.add(unquote(parts.fragment))
            else:
                files.add(path)
        return anchors, files


def check(page, previous):
    page = page.resolve()
    if page.name != "index.html" or page.parent.parent.name != "paper":
        raise ValueError("choose the built <output>/paper/<slug>/index.html")
    root = page.parents[2]
    page_url = "/paper/" + page.parent.name + "/"
    reader = PaperLinks(page)
    anchors, files = reader.local_targets(page_url)
    errors = []
    for anchor in sorted(anchors):
        if reader.ids[anchor] != 1:
            errors.append(f"Link #{anchor} resolves to {reader.ids[anchor]} elements")
    for path in sorted(files):
        target = (root / path.lstrip("/")).resolve()
        if target.is_relative_to(root) and target.is_dir():
            target = target / "index.html"
        if not target.is_relative_to(root) or not target.is_file():
            errors.append(f"Missing local link or image: {path}")
    if previous:
        old = PaperLinks(previous)
        old_links, _ = old.local_targets(page_url)
        for anchor in sorted((old_links | old.named_sections) - anchors):
            if old.ids[anchor] == 1 and reader.ids[anchor] != 1:
                errors.append(f"Previously addressable #{anchor} resolves to {reader.ids[anchor]} elements")
    if errors:
        raise ValueError("\n".join(errors))
    print(f"{page.parent.name}: {len(anchors)} fragment targets and {len(files)} local paths checked")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("page", type=Path, help="built paper/<slug>/index.html")
    parser.add_argument("--previous", type=Path, help="last accepted rendered page, to check existing anchors")
    args = parser.parse_args()
    try:
        check(args.page, args.previous)
    except (ValueError, OSError) as exc:
        parser.exit(1, f"{args.page}: {exc}\n")


if __name__ == "__main__":
    main()
