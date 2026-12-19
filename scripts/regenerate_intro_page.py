#!/usr/bin/env python3
"""
Master automation runner for generating, regenerating, and verifying all assets
for the Novel Navigator Introduction Page (`/intro`) in both Light and Dark themes.

What it automates:
  1. Checks prerequisites (`playwright` + Chromium, `ffmpeg`, optional `npx tsx`).
  2. Auto-starts a local dev server (`npm run dev`) if `--base-url` points to
     localhost and isn't already listening, then shuts it down cleanly on exit.
  3. Records Clip 01 (`stacked-continuous-reading`) via
     `scripts/record_stacked_reading_walkthrough.py --theme <theme>`.
  4. Records Clips 02-06 (`library-discovery`, `genesis-visual-stage`,
     `hamlet-modern-english`, `characters-dossier-and-map`, `study-and-offline`)
     plus all 11 Light/Dark screenshots via `scripts/record_intro_walkthroughs.py`.
  5. Optionally regenerates Frank Johnson voiceover narration (`--with-narration`).
  6. Optionally bumps `INTRO_MEDIA_VERSION` in `src/components/IntroductionPage.tsx`
     (`--bump-version`) to bust browser/CDN caches.
  7. Verifies every video, poster, and screenshot referenced by
     `src/data/introductionPageContent.ts` and `src/components/IntroductionPage.tsx`
     exists on disk in both Light and Dark variants.

Examples:
  npm run intro:regenerate
  python3 scripts/regenerate_intro_page.py --theme dark
  python3 scripts/regenerate_intro_page.py --theme both --bump-version
  python3 scripts/regenerate_intro_page.py --only library-discovery --theme dark
  python3 scripts/regenerate_intro_page.py --verify-only
"""

from __future__ import annotations

import argparse
import os
import re
import signal
import shutil
import subprocess
import sys
import time
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen

REPO_ROOT = Path(__file__).resolve().parent.parent
STATIC_MEDIA_DIR = REPO_ROOT / "static-media"
CONTENT_TS = REPO_ROOT / "src" / "data" / "introductionPageContent.ts"
INTRO_PAGE_TSX = REPO_ROOT / "src" / "components" / "IntroductionPage.tsx"
DEFAULT_BASE_URL = "http://localhost:3000"

MEDIA_REF_RE = re.compile(r"['\"](/(?:images|videos)/intro/[^'\"?]+)['\"]")


def is_url_reachable(url: str, timeout: float = 2.0) -> bool:
    try:
        with urlopen(url, timeout=timeout) as resp:
            return 200 <= resp.status < 500
    except (URLError, OSError):
        return False


def wait_for_server(url: str, proc: subprocess.Popen[bytes] | None, timeout_sec: float = 60.0) -> bool:
    deadline = time.monotonic() + timeout_sec
    while time.monotonic() < deadline:
        if proc is not None and proc.poll() is not None:
            return False
        if is_url_reachable(url):
            return True
        time.sleep(0.75)
    return False


def check_prereqs(need_narration: bool = False) -> list[str]:
    missing: list[str] = []
    if not shutil.which("ffmpeg"):
        missing.append("ffmpeg (install via: sudo apt-get install -y ffmpeg)")
    try:
        import playwright  # noqa: F401
    except ImportError:
        missing.append(
            "playwright Python package (install via: python3 -m pip install playwright && python3 -m playwright install chromium)"
        )
    if need_narration and not shutil.which("npx"):
        missing.append("npx / Node.js (required for --with-narration)")
    return missing


def collect_expected_media() -> list[str]:
    """Extracts every theme-dependent `/images/intro/*` and `/videos/intro/*` asset path."""
    refs: set[str] = set()
    for src_file in (CONTENT_TS, INTRO_PAGE_TSX):
        text = src_file.read_text(encoding="utf-8")
        for match in MEDIA_REF_RE.findall(text):
            if match.startswith("/images/intro/backdrops/"):
                continue
            if match.startswith("/images/intro/dark/") or match.startswith("/videos/intro/dark/"):
                continue
            refs.add(match)
    return sorted(refs)


def to_variant_rel(rel_path: str, theme: str, lang: str = "en") -> str:
    prefix = "" if lang == "en" else f"{lang}/"
    theme_prefix = f"{prefix}dark/" if theme == "dark" else prefix
    if not theme_prefix:
        return rel_path
    if rel_path.startswith("/images/intro/"):
        return rel_path.replace("/images/intro/", f"/images/intro/{theme_prefix}", 1)
    if rel_path.startswith("/videos/intro/"):
        return rel_path.replace("/videos/intro/", f"/videos/intro/{theme_prefix}", 1)
    return rel_path


def verify_intro_assets(themes: list[str], lang: str = "en") -> bool:
    expected = collect_expected_media()
    missing: list[str] = []
    total_bytes = 0

    print(f"\n[verify] Checking {len(expected)} intro media assets [{lang}] across themes: {', '.join(themes)}")
    for rel in expected:
        for theme in themes:
            target_rel = to_variant_rel(rel, theme, lang)
            disk_path = STATIC_MEDIA_DIR / target_rel.lstrip("/")
            if not disk_path.is_file() or disk_path.stat().st_size == 0:
                missing.append(f"  MISSING [{lang}/{theme}]: static-media{target_rel}")
            else:
                total_bytes += disk_path.stat().st_size

    if missing:
        print(f"[verify] FAILED — {len(missing)} missing or empty assets:")
        for line in missing:
            print(line)
        return False

    print(
        f"[verify] OK — All {len(expected) * len(themes)} [{lang}] theme-matched assets present "
        f"({total_bytes / (1024 * 1024):.2f} MB total)."
    )
    return True


def bump_intro_media_version() -> str:
    text = INTRO_PAGE_TSX.read_text(encoding="utf-8")
    new_ver = f"theme-{time.strftime('%Y%m%d%H%M')}"
    updated, count = re.subn(
        r"const INTRO_MEDIA_VERSION = '[^']+';",
        f"const INTRO_MEDIA_VERSION = '{new_ver}';",
        text,
        count=1,
    )
    if count != 1:
        raise RuntimeError("Could not locate INTRO_MEDIA_VERSION in IntroductionPage.tsx")
    INTRO_PAGE_TSX.write_text(updated, encoding="utf-8")
    print(f"[version] Bumped INTRO_MEDIA_VERSION -> '{new_ver}' in {INTRO_PAGE_TSX.relative_to(REPO_ROOT)}")
    return new_ver


def run_step(label: str, cmd: list[str]) -> None:
    print(f"\n=== {label} ===")
    print(f"$ {' '.join(cmd)}")
    subprocess.run(cmd, cwd=str(REPO_ROOT), check=True)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Regenerate and verify Novel Navigator /intro videos, screenshots, and optional narration."
    )
    parser.add_argument(
        "--theme",
        choices=["light", "dark", "both"],
        default="both",
        help="Theme(s) to record and verify (default: both)",
    )
    parser.add_argument(
        "--lang",
        default="en",
        help="UI/content language code to record and verify (default: en)",
    )
    parser.add_argument(
        "--base-url",
        default=DEFAULT_BASE_URL,
        help=f"Running app URL to record against (default: {DEFAULT_BASE_URL}; auto-starts local dev server if unreachable)",
    )
    parser.add_argument(
        "--only",
        default="",
        help="Comma-separated clip IDs to record (e.g. stacked-continuous-reading,library-discovery)",
    )
    parser.add_argument(
        "--with-narration",
        action="store_true",
        help="Also regenerate Frank Johnson ElevenLabs narration MP3s via batch_generate_intro_narration.ts",
    )
    parser.add_argument(
        "--bump-version",
        action="store_true",
        help="Bump INTRO_MEDIA_VERSION in IntroductionPage.tsx after recording",
    )
    parser.add_argument(
        "--verify-only",
        action="store_true",
        help="Skip recording and only verify that all Light/Dark intro assets exist on disk",
    )
    args = parser.parse_args()

    themes = ["light", "dark"] if args.theme == "both" else [args.theme]
    lang = args.lang.strip().lower() or "en"

    if args.verify_only:
        return 0 if verify_intro_assets(themes, lang=lang) else 1

    missing = check_prereqs(need_narration=args.with_narration)
    if missing:
        print("Missing prerequisites:", file=sys.stderr)
        for item in missing:
            print(f"  - {item}", file=sys.stderr)
        return 1

    only_set = {s.strip() for s in args.only.split(",") if s.strip()}
    run_stacked = not only_set or "stacked-continuous-reading" in only_set
    other_clips = [c for c in only_set if c != "stacked-continuous-reading"]
    run_walkthroughs = not only_set or bool(other_clips)

    dev_proc: subprocess.Popen[bytes] | None = None
    is_local = args.base_url.startswith("http://localhost") or args.base_url.startswith("http://127.0.0.1")

    try:
        if is_local and not is_url_reachable(args.base_url):
            print(f"[server] {args.base_url} is not reachable; starting `npm run dev` temporarily...")
            dev_proc = subprocess.Popen(
                ["npm", "run", "dev"],
                cwd=str(REPO_ROOT),
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                start_new_session=True,
            )
            if not wait_for_server(args.base_url, dev_proc, timeout_sec=60.0):
                print(f"Error: Timed out waiting for {args.base_url} to start.", file=sys.stderr)
                return 1
            print(f"[server] Local dev server ready at {args.base_url}")

        if run_stacked:
            run_step(
                f"Recording Clip 01: stacked-continuous-reading ({lang}/{args.theme})",
                [
                    sys.executable,
                    str(REPO_ROOT / "scripts" / "record_stacked_reading_walkthrough.py"),
                    "--base-url",
                    args.base_url,
                    "--theme",
                    args.theme,
                    "--lang",
                    lang,
                ],
            )

        if run_walkthroughs:
            cmd = [
                sys.executable,
                str(REPO_ROOT / "scripts" / "record_intro_walkthroughs.py"),
                "--base-url",
                args.base_url,
                "--theme",
                args.theme,
                "--lang",
                lang,
            ]
            if other_clips:
                cmd.extend(["--only", ",".join(other_clips)])
            run_step(f"Recording Clips 02-06 + screenshots ({lang}/{args.theme})", cmd)

        if args.with_narration:
            run_step(
                "Regenerating intro narration audio (Frank Johnson)",
                ["npx", "tsx", str(REPO_ROOT / "scripts" / "batch_generate_intro_narration.ts")],
            )

        if args.bump_version:
            bump_intro_media_version()

        ok = verify_intro_assets(["light", "dark"] if args.theme == "both" else themes, lang=lang)
        return 0 if ok else 1
    finally:
        if dev_proc is not None and dev_proc.poll() is None:
            print("[server] Stopping temporary dev server...")
            try:
                os.killpg(os.getpgid(dev_proc.pid), signal.SIGTERM)
                dev_proc.wait(timeout=8)
            except Exception:
                try:
                    os.killpg(os.getpgid(dev_proc.pid), signal.SIGKILL)
                except Exception:
                    pass


if __name__ == "__main__":
    raise SystemExit(main())
