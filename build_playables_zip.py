#!/usr/bin/env python3
"""Build and validate a YouTube Playables-ready ZIP bundle for bird-sort-puzzle."""

import os
import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OUT_DIR = ROOT / "dist"
OUT_ZIP = OUT_DIR / "bird-sort-playables.zip"

EXCLUDE_FILES = {
    ".nojekyll",
    "build_playables_zip.py",
    "docs-theme-check.png",
    "assets-birds-side-preview.png",
    "sw.js",  # Service Worker disabled in YouTube Playables mode
}
EXCLUDE_DIRS = {".git", "dist", "__pycache__", "node_modules"}
SAFE_NAME_RE = re.compile(r"^[A-Za-z0-9._-]+$")

MAX_INITIAL_BYTES = 30 * 1024 * 1024
REC_INITIAL_BYTES = 15 * 1024 * 1024
MAX_SINGLE_BYTES = 30 * 1024 * 1024
REC_SINGLE_BYTES = 512 * 1024
MAX_FILES = 8000


def should_include(path: Path) -> bool:
    rel = path.relative_to(ROOT)
    parts = rel.parts
    if any(p in EXCLUDE_DIRS or p.startswith(".") for p in parts):
        return False
    if rel.name in EXCLUDE_FILES or rel.suffix == ".md":
        return False
    return path.is_file()


def main() -> int:
    files = sorted(p for p in ROOT.rglob("*") if should_include(p))
    if not files:
        print("ERROR: no files found to package", file=sys.stderr)
        return 1

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    if OUT_ZIP.exists():
        OUT_ZIP.unlink()

    total_bytes = 0
    max_file = ("", 0)
    bad_names = []
    large_warnings = []

    with zipfile.ZipFile(OUT_ZIP, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for p in files:
            arcname = p.relative_to(ROOT).as_posix()
            if not SAFE_NAME_RE.match(arcname):
                bad_names.append(arcname)
            sz = p.stat().st_size
            total_bytes += sz
            if sz > max_file[1]:
                max_file = (arcname, sz)
            if sz > REC_SINGLE_BYTES:
                large_warnings.append((arcname, sz))
            zf.write(p, arcname=arcname)

    zip_bytes = OUT_ZIP.stat().st_size
    index_text = (ROOT / "index.html").read_text(encoding="utf-8")
    has_sdk = "https://www.youtube.com/game_api/v1" in index_text
    sdk_pos = index_text.find("https://www.youtube.com/game_api/v1")
    game_pos = index_text.find("js-game.js")

    print(f"ZIP created: {OUT_ZIP}")
    print(f"Files: {len(files)} / {MAX_FILES}")
    print(f"Uncompressed size: {total_bytes / 1024 / 1024:.2f} MiB (compressed ZIP: {zip_bytes / 1024 / 1024:.2f} MiB)")
    print(f"Largest file: {max_file[0]} ({max_file[1] / 1024:.1f} KiB)")
    print(f"SDK script before game code: {'OK' if (has_sdk and 0 <= sdk_pos < game_pos) else 'FAIL'}")

    errors = []
    if not (ROOT / "index.html").exists():
        errors.append("Missing index.html at root")
    if len(files) > MAX_FILES:
        errors.append(f"File count {len(files)} exceeds {MAX_FILES}")
    if total_bytes >= MAX_INITIAL_BYTES:
        errors.append(f"Total size {total_bytes} exceeds 30 MiB hard cap")
    if max_file[1] >= MAX_SINGLE_BYTES:
        errors.append(f"Largest file {max_file[0]} exceeds 30 MiB hard cap")
    if bad_names:
        errors.append(f"Unsafe filenames: {bad_names[:10]}")
    if not (has_sdk and 0 <= sdk_pos < game_pos):
        errors.append("YouTube Playables SDK script missing or loaded after game code")

    if total_bytes >= REC_INITIAL_BYTES:
        print("WARN: total size exceeds 15 MiB recommended initial bundle")
    for name, sz in large_warnings:
        print(f"WARN: {name} is {sz / 1024:.1f} KiB (> 512 KiB recommended)")

    if errors:
        for e in errors:
            print(f"ERROR: {e}", file=sys.stderr)
        return 1

    print("VALIDATION: PASS (YouTube Playables bundle requirements satisfied)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
