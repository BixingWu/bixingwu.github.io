"""Bind a private research project, list changed artifacts, and collect selected evidence over SSH."""

import argparse
from datetime import datetime, timezone
import errno
import fnmatch
import hashlib
import json
from pathlib import Path
import re
import shlex
import subprocess
import sys
from tempfile import NamedTemporaryFile, TemporaryDirectory

sys.dont_write_bytecode = True
from build_deck import private_destination
import remote_reader


PROFILE_NAME = "server-source.json"
READER = Path(__file__).with_name("remote_reader.py")


def timestamp():
    return datetime.now(timezone.utc).isoformat(timespec="microseconds")


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, data):
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def profile_path(project):
    return private_destination(project.resolve() / PROFILE_NAME)


def validate_profile(profile):
    host, root = profile["host"], profile["root"]
    if not isinstance(host, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", host):
        raise ValueError("Use an SSH host alias from your local SSH configuration.")
    if not isinstance(root, str) or not root.startswith("/") or not root.strip("/"):
        raise ValueError("Choose an absolute research results directory on the server.")
    parts = [p for p in root.split("/") if p]
    if any(remote_reader.private_name(p) for p in parts):
        raise ValueError("Choose a results directory without hidden or private components.")
    return {"host": host, "root": "/" + "/".join(parts)}


def bind(args):
    config = validate_profile({"host": args.host, "root": args.root})
    dest = profile_path(args.project)
    dest.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    if not dest.exists() or read_json(dest) != config:
        with NamedTemporaryFile(dir=dest.parent, prefix=".binding-", delete=False) as f:
            staged = Path(f.name)
        try:
            write_json(staged, config)
            staged.replace(dest)
        finally:
            staged.unlink(missing_ok=True)
    print(f"Bound project at {dest}. No connection was made.")


def request(profile, action, output=subprocess.PIPE, **fields):
    # The only remote command is this fixed reader. All user values travel in JSON on stdin.
    cmd = ["ssh", "-T", "-x", "-o", "BatchMode=yes", "-o", "ForwardAgent=no",
           "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=12", "--", profile["host"],
           "python3 -c " + shlex.quote(READER.read_text(encoding="utf-8"))]
    body = json.dumps({"root": profile["root"], "action": action, **fields}).encode("utf-8")
    result = subprocess.run(cmd, input=body, stdout=output, stderr=subprocess.PIPE, timeout=180)
    if result.returncode:
        reason = result.stderr.decode("utf-8", "replace").strip()[-1800:]
        raise ValueError(f"SSH {action} failed for {profile['host']}: {reason or result.returncode}")
    return result.stdout


def index_files(items):
    index = {}
    for item in items:
        path = item["path"]
        parts = path.split("/") if isinstance(path, str) else []
        if (not parts or any(not p or p in {".", ".."} for p in parts)
                or any(remote_reader.skipped_directory(p) for p in parts[:-1])
                or not remote_reader.candidate(parts[-1]) or path in index
                or type(item["size"]) is not int or item["size"] < 0
                or type(item["mtime_ns"]) is not int):
            raise ValueError("Invalid or ambiguous file entry in the research inventory.")
        index[path] = {"path": path, "size": item["size"], "mtime_ns": item["mtime_ns"]}
    return index


def inventory(profile):
    return index_files(json.loads(request(profile, "scan"))["files"])


def prior_inventory(location, profile):
    location = location.resolve()
    if (location / "sources.json").is_file():
        packs = [location]
    else:
        packs = [p for p in (location / "evidence").glob("*")
                 if re.fullmatch(r"[0-9a-f]{24}", p.name) and (p / "sources.json").is_file()]
    if not packs:
        raise ValueError(f"No captured evidence at {location}. Run a full scan or choose a previous session.")
    latest = max(packs, key=lambda p: read_json(p / "sources.json")["captured_at"])
    captured = read_json(latest / "sources.json")
    if any(captured.get(k) != v for k, v in profile.items()):
        raise ValueError("The previous inventory belongs to a different host or results directory.")
    return index_files(read_json(latest / "inventory.json")["files"])


def scan(args, profile):
    previous = prior_inventory(args.since, profile) if args.since else {}
    current = inventory(profile)
    entries = []
    for path in current.keys() | previous.keys():
        if path in previous and path not in current:
            status, item = "REMOVED", previous[path]
        elif path not in previous:
            status, item = ("NEW" if args.since else "FILE"), current[path]
        elif current[path] != previous[path]:
            status, item = "UPDATED", current[path]
        else:
            continue
        if fnmatch.fnmatchcase(path, args.match):
            entries.append((status, item))
    entries.sort(key=lambda row: (-row[1]["mtime_ns"], row[1]["path"]))
    print(f"{len(current)} candidates in scope. {len(entries)} matching rows.")
    if args.since:
        counts = {key: 0 for key in ("NEW", "UPDATED", "REMOVED")}
        for status, _ in entries:
            counts[status] += 1
        print(" · ".join(f"{name} {count}" for name, count in counts.items()))
    for status, item in entries[args.offset:args.offset + args.limit]:
        date = datetime.fromtimestamp(item["mtime_ns"] / 1e9, timezone.utc).strftime("%Y-%m-%d %H:%MZ")
        print(f"{status:<7} {date} {item['size']:>10} B  {item['path']}")
    stop = args.offset + args.limit
    if stop < len(entries):
        print(f"{len(entries) - stop} more rows. Continue with --offset {stop}.")


def file_hash(path):
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def collect(args, profile):
    session = args.session.resolve()
    if not (session / "meeting.json").is_file():
        raise ValueError("Choose an existing private session with meeting.json. Start it with build_deck.py new.")
    dest = private_destination(session / "evidence")
    if dest.is_symlink():
        raise ValueError("Choose a local evidence directory inside the session.")
    original = inventory(profile)
    paths = sorted(set(args.paths))
    for path in paths:
        if path not in original:
            raise ValueError(f"Selected path is absent from the current research inventory: {path!r}")
        if original[path]["size"] > remote_reader.MAX_FILE_BYTES:
            raise ValueError(f"Selected artifact exceeds the per-file limit of 64 MiB: {path!r}")
    dest.mkdir(mode=0o700, exist_ok=True)
    observed = timestamp()
    with TemporaryDirectory(dir=dest, prefix=".collect-") as scratch:
        staged = Path(scratch) / "pack"
        staged.mkdir(mode=0o700)
        chosen = []
        for path in paths:
            item = original[path]
            target = staged / "files" / path
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("xb") as output:
                request(profile, "read", output, **item)
            if target.stat().st_size != item["size"]:
                raise ValueError(f"Incomplete transfer: {path!r}")
            chosen.append({**item, "sha256": file_hash(target)})
        latest = inventory(profile)
        if any(latest.get(path) != original[path] for path in paths):
            raise ValueError("Selected inputs changed while collecting. Scan again before composing the report.")
        frozen = {**profile, "files": chosen}
        identity = hashlib.sha256(json.dumps(frozen, sort_keys=True, ensure_ascii=True).encode()).hexdigest()[:24]
        pack = dest / identity
        write_json(staged / "sources.json", {**frozen, "captured_at": observed})
        write_json(staged / "inventory.json", {"files": list(original.values())})
        try:
            staged.rename(pack)
            status = "Captured"
        except OSError as exc:
            if exc.errno not in {errno.EEXIST, errno.ENOTEMPTY} or not pack.is_dir():
                raise
            saved = read_json(pack / "sources.json")
            if (any(saved.get(k) != v for k, v in frozen.items())
                    or any(file_hash(pack / "files" / item["path"]) != item["sha256"] for item in chosen)):
                raise ValueError("The existing private pack has been locally modified. Its files were preserved.")
            status = "Reused"
    print(f"{status} {len(paths)} selected file(s). Provenance: {pack / 'sources.json'}")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    sub = cli.add_subparsers(dest="command", required=True)
    cfg = sub.add_parser("bind", help="Save a private project's SSH alias and results root locally")
    cfg.add_argument("project", type=Path)
    cfg.add_argument("--host", required=True)
    cfg.add_argument("--root", required=True)
    listing = sub.add_parser("scan", help="List research file metadata, optionally changed since a previous session")
    listing.add_argument("project", type=Path)
    listing.add_argument("--since", type=Path, help="Previous private session or individual evidence pack")
    listing.add_argument("--match", default="*", help="Filter the root-relative path with a glob")
    listing.add_argument("--limit", type=int, default=24)
    listing.add_argument("--offset", type=int, default=0)
    grab = sub.add_parser("collect", help="Capture selected root-relative files into an existing private session")
    grab.add_argument("project", type=Path)
    grab.add_argument("session", type=Path)
    grab.add_argument("paths", nargs="+", help="Exact paths from scan, quoted individually")
    args = cli.parse_args()
    try:
        if args.command == "bind":
            bind(args)
            return
        config = profile_path(args.project)
        if not config.is_file():
            raise ValueError(f"No server binding at {config}. Use bind with this project's SSH alias and root.")
        profile = validate_profile(read_json(config))
        if args.command == "scan":
            if args.limit < 1 or args.offset < 0:
                raise ValueError("Use a positive --limit and a nonnegative --offset.")
            scan(args, profile)
        else:
            collect(args, profile)
    except (OSError, KeyError, TypeError, ValueError, subprocess.TimeoutExpired) as exc:
        cli.exit(1, f"{cli.prog}: {exc}\n")


if __name__ == "__main__":
    main()
