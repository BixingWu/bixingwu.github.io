"""List research outputs or return one verified artifact on a POSIX research server."""

import json
import os
import re
import stat
import sys
from contextlib import contextmanager


MAX_FILE_BYTES = 64 * 1024 * 1024
MAX_ENTRIES = 100000
MAX_FILES = 10000
MAX_DEPTH = 64
MAX_REQUEST_BYTES = 32 * 1024
EXTENSIONS = set((
    ".csv .tsv .json .jsonl .ndjson .parquet .yaml .yml .toml .ini .log .txt "
    ".md .rst .tex .bib .html .htm .ipynb .pdf .pptx .xlsx "
    ".png .jpeg .jpg .webp .svg .gif .mp4 .webm .mov"
).split())
SKIP_DIRECTORIES = {
    "__pycache__", "cache", "caches", "hf_cache", "node_modules", "venv", "virtualenv",
    "conda", "miniconda3", "anaconda3", "site-packages", "weights", "model_weights",
    "models", "checkpoint", "checkpoints", "ckpt", "ckpts",
}
PRIVATE_NAME = re.compile(
    r"(?:^|[_.-])(?:credentials?|secrets?|passwords?|passwd|api[_.-]?keys?|"
    r"access[_.-]?tokens?|refresh[_.-]?tokens?|private[_.-]?keys?|"
    r"service[_.-]?accounts?|id_(?:rsa|dsa|ed25519|ecdsa))(?=$|[_.-])",
    re.IGNORECASE,
)
DIRECTORY_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW


def private_name(name):
    stem = name.casefold().split(".", 1)[0]
    return (name.startswith(".") or not name.isprintable() or PRIVATE_NAME.search(name)
            or stem in {"auth", "token", "tokens", "netrc", "kubeconfig"})


def skipped_directory(name):
    lower = name.casefold()
    return (private_name(name) or lower in SKIP_DIRECTORIES
            or lower.startswith(("checkpoint-", "checkpoint_")))


def candidate(name):
    return not private_name(name) and os.path.splitext(name)[1].lower() in EXTENSIONS


@contextmanager
def directory(components, parent=None):
    """Pin each visited directory by descriptor and never traverse a symlink."""
    fd = os.open("/", DIRECTORY_FLAGS) if parent is None else os.dup(parent)
    try:
        for name in components:
            child = os.open(name, DIRECTORY_FLAGS, dir_fd=fd)
            os.close(fd)
            fd = child
        yield fd
    finally:
        os.close(fd)


def scan(root_fd):
    files = []
    entries = 0

    def walk(fd, parents):
        nonlocal entries
        with os.scandir(fd) as children:
            for child in children:
                entries += 1
                if entries > MAX_ENTRIES:
                    raise ValueError("scan entry limit exceeded; choose a narrower results directory")
                if private_name(child.name):
                    continue
                info = child.stat(follow_symlinks=False)
                if stat.S_ISDIR(info.st_mode) and not skipped_directory(child.name):
                    if len(parents) >= MAX_DEPTH:
                        raise ValueError("directory depth limit exceeded; choose a narrower root")
                    with directory([child.name], fd) as subdir:
                        walk(subdir, parents + [child.name])
                elif stat.S_ISREG(info.st_mode) and candidate(child.name):
                    if len(files) >= MAX_FILES:
                        raise ValueError("candidate file limit exceeded; choose a narrower results directory")
                    files.append({"path": "/".join(parents + [child.name]),
                                  "size": info.st_size, "mtime_ns": info.st_mtime_ns})

    walk(root_fd, [])
    return {"files": sorted(files, key=lambda item: item["path"])}


def signature(info):
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


def read_artifact(root_fd, request):
    path = request.get("path")
    if not isinstance(path, str):
        raise ValueError("path must name a candidate from the scan")
    parts = path.split("/")
    if (any(not name or name in {".", ".."} for name in parts)
            or any(skipped_directory(name) for name in parts[:-1])
            or not candidate(parts[-1]) or len(parts) - 1 > MAX_DEPTH):
        raise ValueError("path is outside the research artifact selection")
    size, mtime = request.get("size"), request.get("mtime_ns")
    if type(size) is not int or type(mtime) is not int or not 0 <= size <= MAX_FILE_BYTES:
        raise ValueError("provide the scanned mtime_ns and a size up to 64 MiB")
    with directory(parts[:-1], root_fd) as parent:
        name = parts[-1]
        info = os.stat(name, dir_fd=parent, follow_symlinks=False)
        if not stat.S_ISREG(info.st_mode) or (info.st_size, info.st_mtime_ns) != (size, mtime):
            raise ValueError("file type, size or timestamp changed; scan again")
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=parent)
        with os.fdopen(fd, "rb") as source:
            if signature(os.fstat(fd)) != signature(info):
                raise ValueError("file changed before reading; scan again")
            data = source.read(size + 1)
            if len(data) != size or signature(os.fstat(fd)) != signature(info):
                raise ValueError("file changed during reading; scan again")
        with directory(parts[:-1], root_fd) as current:
            if signature(os.stat(name, dir_fd=current, follow_symlinks=False)) != signature(info):
                raise ValueError("file path changed during reading; scan again")
    return data


def main():
    raw = sys.stdin.buffer.read(MAX_REQUEST_BYTES + 1)
    if len(raw) > MAX_REQUEST_BYTES:
        raise ValueError("request exceeds 32 KiB")
    request = json.loads(raw)
    if not isinstance(request, dict):
        raise ValueError("request must be a JSON object")
    root = request.get("root")
    if not isinstance(root, str) or not root.startswith("/"):
        raise ValueError("root must be an absolute project directory")
    parts = [name for name in root.split("/") if name]
    if not parts or any(private_name(name) for name in parts):
        raise ValueError("choose a project directory without hidden or private path components")
    with directory(parts) as fd:
        if request.get("action") == "scan":
            data = (json.dumps(scan(fd), separators=(",", ":")) + "\n").encode("ascii")
        elif request.get("action") == "read":
            data = read_artifact(fd, request)
        else:
            raise ValueError("action must be scan or read")
        with directory(parts) as current:
            if not os.path.samestat(os.fstat(fd), os.fstat(current)):
                raise ValueError("project directory changed during the operation; scan again")
    sys.stdout.buffer.write(data)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, RecursionError) as exc:
        sys.exit("Research file reader: " + str(exc))
