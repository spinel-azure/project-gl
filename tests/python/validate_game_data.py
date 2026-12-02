"""Validate local URLs reachable from the game and background viewer."""

from html.parser import HTMLParser
from pathlib import Path
import posixpath
import re
from urllib.parse import unquote, urlsplit


ROOT = Path(__file__).resolve().parents[2]
ENTRY_POINTS = ("index.html", "_battle_background_test.html")
CSS_URL = re.compile(r"""url\(\s*(?:"([^"]*)"|'([^']*)'|([^\s)]+))\s*\)""", re.I)


class PageReferences(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = []

    def handle_starttag(self, tag, attrs):
        for name, value in attrs:
            if value and (name == "src" or (name == "href" and tag in {"a", "link"})):
                self.urls.append(value)


def references(file):
    source = file.read_text(encoding="utf-8-sig")
    if file.suffix == ".html":
        parser = PageReferences()
        parser.feed(source)
        return parser.urls
    # Match CSS URLs outside block comments. Embedded fonts use data URLs.
    source = re.sub(r"/\*.*?\*/", "", source, flags=re.S)
    return [next(value for value in match.groups() if value is not None)
            for match in CSS_URL.finditer(source)]


def local_path(owner, url):
    if url.lower().startswith("data:"):
        return None
    parsed = urlsplit(url)
    if parsed.scheme or parsed.netloc or not parsed.path:
        return None
    path = unquote(parsed.path)
    if path.startswith("/"):
        return posixpath.normpath(path.lstrip("/"))
    return posixpath.normpath(posixpath.join(posixpath.dirname(owner), path))


def checked_file(root, relative):
    """Require exact case, even when the test runs on Windows."""
    if relative == ".." or relative.startswith("../"):
        raise ValueError("Path leaves the project")
    current = root
    for part in relative.split("/"):
        names = {entry.name for entry in current.iterdir()} if current.is_dir() else set()
        if part not in names:
            raise ValueError(f"Missing path or incorrect capitalization: {relative}")
        current /= part
    if not current.is_file() or current.stat().st_size == 0:
        raise ValueError(f"File missing or empty: {relative}")
    return current


def validate(root):
    pending = [(entry, entry) for entry in ENTRY_POINTS]
    visited = set()
    errors = []
    while pending:
        owner, relative = pending.pop()
        if relative in visited:
            continue
        visited.add(relative)
        try:
            file = checked_file(root, relative)
            if file.suffix in {".html", ".css"}:
                for url in references(file):
                    target = local_path(relative, url)
                    if target is not None:
                        pending.append((relative, target))
        except ValueError as error:
            errors.append(f"{owner}: {error}")
    return len(visited), sorted(errors)


if __name__ == "__main__":
    count, failures = validate(ROOT)
    if failures:
        raise SystemExit("\n".join(failures))
    print(f"Validated {count} local files referenced by HTML and CSS.")
