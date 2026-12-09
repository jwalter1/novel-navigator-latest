#!/usr/bin/env python3
"""Audit books in src/data/thematicBackgrounds.ts missing bespoke thematic backgrounds."""

import glob
import gzip
import json
import os
import re
import sys


import urllib.request


def load_scene_usage(book_id: str) -> dict[str, int]:
    counts: dict[str, int] = {}
    candidates = [
        ("gz", os.path.join("data", "novels", book_id, "abridged.json.gz")),
        ("gz", os.path.join("data", "novels", book_id, "unabridged.json.gz")),
        ("json", os.path.join("data", "novels", book_id, "abridged.json")),
        ("json", os.path.join("data", "novels", book_id, "unabridged.json")),
        ("json", os.path.join("public", "data", "novels", book_id, "abridged.json")),
        ("json", os.path.join("public", "data", "novels", book_id, "unabridged.json")),
    ]
    seen_editions: set[str] = set()
    for mode, path in candidates:
        edition = "abridged" if os.path.basename(path).startswith("abridged.") else "unabridged"
        if edition in seen_editions or not os.path.isfile(path):
            continue
        try:
            if mode == "gz":
                with gzip.open(path, "rt", encoding="utf-8") as f:
                    chapters = json.load(f)
            else:
                with open(path, "r", encoding="utf-8") as f:
                    chapters = json.load(f)
            seen_editions.add(edition)
            if not isinstance(chapters, list):
                continue
            for ch in chapters:
                for sc in ch.get("scenes", []):
                    bg = sc.get("background")
                    if bg:
                        counts[bg] = counts.get(bg, 0) + 1
        except Exception:
            pass

    # Fallback to S3-backed local app server when novel JSON has been offloaded from disk
    if len(seen_editions) < 2:
        base_url = os.environ.get("LOCAL_APP_URL", "http://127.0.0.1:3000").rstrip("/")
        for edition in ("abridged", "unabridged"):
            if edition in seen_editions:
                continue
            try:
                url = f"{base_url}/data/novels/{book_id}/{edition}.json"
                with urllib.request.urlopen(url, timeout=4) as resp:
                    if resp.status != 200:
                        continue
                    chapters = json.loads(resp.read().decode("utf-8"))
                seen_editions.add(edition)
                if not isinstance(chapters, list):
                    continue
                for ch in chapters:
                    for sc in ch.get("scenes", []):
                        bg = sc.get("background")
                        if bg:
                            counts[bg] = counts.get(bg, 0) + 1
            except Exception:
                pass
    return counts


def parse_thematic_backgrounds(ts_path: str) -> list[tuple[str, dict[str, str]]]:
    with open(ts_path, "r", encoding="utf-8") as f:
        text = f.read()

    # Match top-level entries inside NOVEL_THEMES: 'book-id': { ... }
    pattern = re.compile(
        r"^\s*['\"]([^'\"]+)['\"]\s*:\s*\{(.*?)^\s*\},?",
        re.MULTILINE | re.DOTALL,
    )
    entries: list[tuple[str, dict[str, str]]] = []
    for match in pattern.finditer(text):
        book_id = match.group(1)
        body = match.group(2)
        mapping: dict[str, str] = {}
        for line in body.splitlines():
            m = re.match(r"^\s*['\"]?([a-zA-Z0-9_\-]+)['\"]?\s*:\s*['\"]([^'\"]*)['\"]", line)
            if m:
                mapping[m.group(1)] = m.group(2)
        if mapping:
            entries.append((book_id, mapping))
    return entries


def is_bespoke_bg(url: str) -> bool:
    return url.startswith("/images/backgrounds/") or "/backgrounds/" in url or "backgrounds%2F" in url


def main() -> int:
    ts_path = os.path.join("src", "data", "thematicBackgrounds.ts")
    if not os.path.isfile(ts_path):
        print(f"ERROR: {ts_path} not found", file=sys.stderr)
        return 1

    entries = parse_thematic_backgrounds(ts_path)
    partial: list[tuple[str, list[tuple[str, int]], int]] = []
    missing_named: list[tuple[str, list[tuple[str, int]]]] = []
    default_only: list[str] = []
    complete_count = 0

    for book_id, mapping in entries:
        named_keys = [k for k in mapping.keys() if k != "default"]
        if not named_keys:
            if not is_bespoke_bg(mapping.get("default", "")):
                default_only.append(book_id)
            else:
                complete_count += 1
            continue

        missing_keys = [k for k in named_keys if not is_bespoke_bg(mapping[k])]
        done_keys = [k for k in named_keys if is_bespoke_bg(mapping[k])]

        if not missing_keys:
            complete_count += 1
            continue

        usage = load_scene_usage(book_id)
        ranked_missing = sorted(
            [(k, usage.get(k, 0)) for k in missing_keys],
            key=lambda x: (-x[1], x[0]),
        )
        if done_keys:
            partial.append((book_id, ranked_missing, len(done_keys)))
        else:
            missing_named.append((book_id, ranked_missing))

    print(f"Total books in thematicBackgrounds.ts: {len(entries)}")
    print(f"Fully complete books: {complete_count}")
    print(f"Partially complete books: {len(partial)}")
    print(f"Books with named keys still on cover fallback: {len(missing_named)}")
    print(f"Books with default-only fallback: {len(default_only)}")

    if partial:
        print("\n=== PRIORITY 1: PARTIALLY COMPLETED BOOKS ===")
        for book_id, ranked, done in partial:
            keys_str = ", ".join(f"{k}({c})" for k, c in ranked)
            print(f"  {book_id} [{done} done, {len(ranked)} remaining]: {keys_str}")

    if missing_named:
        print("\n=== PRIORITY 2: MOST RECENTLY ADDED BOOKS MISSING NAMED BACKGROUNDS ===")
        for book_id, ranked in reversed(missing_named[-15:]):
            keys_str = ", ".join(f"{k}({c})" for k, c in ranked)
            print(f"  {book_id} [{len(ranked)} keys]: {keys_str}")

    # Flag any orphaned generated images left in src/assets/images/ from interrupted runs
    assets_dir = os.path.join("src", "assets", "images")
    if os.path.isdir(assets_dir):
        orphans = sorted(
            f for f in os.listdir(assets_dir)
            if f.lower().endswith((".jpg", ".jpeg", ".png", ".webp"))
            and not f.startswith("stage_texture_")
        )
        if orphans:
            print("\n=== WARNING: ORPHANED IMAGES IN src/assets/images/ ===")
            for f in orphans:
                print(f"  {os.path.join(assets_dir, f)}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
