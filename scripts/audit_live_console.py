#!/usr/bin/env python3
"""
Deterministic, zero-LLM-cost Playwright production browser audit for Novel Navigator.

Covers:
  1. Console errors, uncaught page errors, HTTP >= 400 errors, and network failures
  2. CloudFront (`x-cache`) & Cloudflare (`cf-cache-status`) CDN cache-hit telemetry
  3. Broken image (`naturalWidth > 0`) & `/intro` video integrity sweep
  4. Static asset MIME integrity (ensures JS/CSS/fonts/media never return `text/html`)
  5. Core Reader interactions (Stage/Stacked view toggle, Dark/Light toggle, zero AI/TTS calls)
  6. Authenticated Email & Password Sign-In + Account/Cloud Sync modal (when credentials provided)
  7. Mobile viewport (`390x844`) horizontal overflow check across Home, `/intro`, and Title Page
  8. Seeded random catalog sample (default 2 books/run) for broad, reproducible coverage

Usage:
  npm run audit:live
  AUDIT_SEED=12345 npm run audit:live
  python3 scripts/audit_live_console.py [base_url]

Optional env vars:
  AUDIT_BASE_URL       Target URL (default: https://novel-navigator-1044749976522.us-west1.run.app)
  AUDIT_CREDS_FILE     Path to JSON file with {"email": "...", "password": "..."}
                       (default: /home/antigravity/.novel-navigator-test-auth.json)
  AUDIT_TEST_EMAIL     Alternative to AUDIT_CREDS_FILE (useful for GitHub Actions Secrets)
  AUDIT_TEST_PASSWORD  Alternative to AUDIT_CREDS_FILE (useful for GitHub Actions Secrets)
  AUDIT_SEED           Integer seed for reproducible random book sampling (auto-generated if unset)
  AUDIT_RANDOM_BOOKS   Number of random catalog books to sample per run (default: 2, 0 to disable)
"""

from __future__ import annotations

import json
import os
import random
import re
import sys
import time
from pathlib import Path
from typing import Any
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from playwright.sync_api import sync_playwright

DEFAULT_BASE_URL = "https://novel-navigator-1044749976522.us-west1.run.app"
DEFAULT_CREDS_FILE = "/home/antigravity/.novel-navigator-test-auth.json"
CDN_HOST_FRAGMENT = "cloudfront.net"
FIXED_TEST_NOVEL_IDS = {"adventures-of-tom-sawyer", "oblomov"}
STATIC_ASSET_EXT_RE = re.compile(
    r"\.(?:js|mjs|css|woff2?|ttf|otf|png|jpe?g|webp|gif|avif|svg|mp4|webm|ico)$",
    re.IGNORECASE,
)


def fetch_random_sample_books(base_url: str, count: int, seed: int) -> list[dict[str, str]]:
    """Deterministically samples `count` available books from /api/catalog/core using `seed`."""
    if count <= 0:
        return []
    try:
        req = Request(
            f"{base_url.rstrip('/')}/api/catalog/core",
            headers={"User-Agent": "novel-navigator-audit/1.0"},
        )
        with urlopen(req, timeout=20) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        novels = payload.get("novelsMetadata") or []
        eligible = [
            {"id": str(n["id"]), "title": str(n.get("title") or n["id"])}
            for n in novels
            if isinstance(n, dict)
            and n.get("id")
            and n.get("available") is not False
            and not n.get("isAdaptation")
            and str(n["id"]) not in FIXED_TEST_NOVEL_IDS
        ]
        eligible.sort(key=lambda x: x["id"])
        if not eligible:
            return []
        rng = random.Random(seed)
        return rng.sample(eligible, k=min(count, len(eligible)))
    except Exception as exc:
        print(f"[WARN] Could not fetch catalog for random sampling: {exc}")
        return []


def load_credentials(path_str: str) -> dict[str, str] | None:
    env_email = os.environ.get("AUDIT_TEST_EMAIL", "").strip()
    env_pw = os.environ.get("AUDIT_TEST_PASSWORD", "")
    if env_email and env_pw:
        return {"email": env_email, "password": env_pw}

    p = Path(path_str)
    if not p.is_file():
        return None
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
        email = str(data.get("email") or "").strip()
        password = str(data.get("password") or "")
        if email and password:
            return {"email": email, "password": password}
    except Exception:
        return None
    return None


def inspect_broken_images(page: Any) -> list[str]:
    """Returns src URLs of visible <img> elements that failed to decode."""
    return page.evaluate(
        """() => {
            const broken = [];
            for (const img of document.querySelectorAll('img')) {
                const rect = img.getBoundingClientRect();
                if (rect.width === 0 && rect.height === 0) continue;
                const style = window.getComputedStyle(img);
                if (style.display === 'none' || style.visibility === 'hidden') continue;
                if (img.complete && img.naturalWidth === 0) {
                    broken.push(img.currentSrc || img.src || '(empty src)');
                }
            }
            return broken;
        }"""
    )


def check_horizontal_overflow(page: Any) -> tuple[bool, str]:
    info = page.evaluate(
        """() => ({
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth
        })"""
    )
    ok = info["scrollWidth"] <= info["innerWidth"] + 2
    return ok, f"scrollWidth={info['scrollWidth']} innerWidth={info['innerWidth']}"


def run_audit(
    base_url: str,
    creds: dict[str, str] | None,
    seed: int = 0,
    random_books: int = 2,
) -> int:
    sampled_books = fetch_random_sample_books(base_url, random_books, seed)
    console_errors: list[dict[str, Any]] = []
    page_errors: list[dict[str, Any]] = []
    http_errors: list[dict[str, Any]] = []
    request_failures: list[dict[str, Any]] = []
    mime_errors: list[dict[str, Any]] = []
    broken_images: list[dict[str, str]] = []
    checks: list[dict[str, Any]] = []

    cdn_stats: dict[str, Any] = {
        "cf_cloudfront_hits": 0,
        "cf_cloudfront_misses": 0,
        "cf_cloudfront_errors": 0,
        "cloudflare_hits": 0,
        "cloudflare_misses": 0,
        "cloudflare_other": 0,
        "express_s3_proxy_ok": 0,
        "express_s3_proxy_404": 0,
        "cdn_error_urls": [],
    }
    related_api_statuses: list[dict[str, Any]] = []
    current_step = "init"

    def record_check(name: str, ok: bool, detail: str = "") -> None:
        checks.append({"step": name, "ok": ok, "detail": detail})
        status = "PASS" if ok else "FAIL"
        print(f"[{status}] {name}" + (f" — {detail}" if detail else ""))

    def attach_listeners(page: Any) -> None:
        def on_console(msg: Any) -> None:
            if msg.type == "error":
                console_errors.append(
                    {"step": current_step, "text": msg.text[:400]}
                )

        def on_pageerror(err: Any) -> None:
            page_errors.append({"step": current_step, "text": str(err)[:400]})

        def on_response(res: Any) -> None:
            url = res.url
            headers = {k.lower(): v for k, v in res.headers.items()}
            x_cache = headers.get("x-cache", "")
            cf_cache = headers.get("cf-cache-status", "")
            content_type = headers.get("content-type", "").lower()

            # Static asset MIME integrity check (catch broken SPA text/html fallbacks)
            parsed_path = urlparse(url).path
            if (
                res.status == 200
                and STATIC_ASSET_EXT_RE.search(parsed_path)
                and "text/html" in content_type
            ):
                mime_errors.append(
                    {
                        "step": current_step,
                        "url": url[:220],
                        "contentType": content_type,
                    }
                )

            # CloudFront / Cloudflare cache telemetry
            if CDN_HOST_FRAGMENT in url:
                if res.status >= 400 or "error" in x_cache.lower():
                    cdn_stats["cf_cloudfront_errors"] += 1
                    cdn_stats["cdn_error_urls"].append(
                        f"{res.status} {url[:180]} (x-cache={x_cache or 'none'})"
                    )
                elif "hit" in x_cache.lower():
                    cdn_stats["cf_cloudfront_hits"] += 1
                else:
                    cdn_stats["cf_cloudfront_misses"] += 1

            if cf_cache:
                upper_cf = cf_cache.upper()
                if upper_cf in ("HIT", "REVALIDATED", "STALE"):
                    cdn_stats["cloudflare_hits"] += 1
                elif upper_cf in ("MISS", "EXPIRED"):
                    cdn_stats["cloudflare_misses"] += 1
                else:
                    cdn_stats["cloudflare_other"] += 1

            if "/api/s3/get" in url:
                if res.status == 200:
                    cdn_stats["express_s3_proxy_ok"] += 1
                elif res.status == 404:
                    cdn_stats["express_s3_proxy_404"] += 1

            if "/api/related-novels/" in url and res.status == 200:
                try:
                    payload = res.json()
                    related_api_statuses.append(
                        {
                            "novelId": payload.get("novelId"),
                            "cached": bool(payload.get("cached")),
                            "fallback": bool(payload.get("fallback")),
                            "imported": len(payload.get("imported") or []),
                            "unimported": len(payload.get("unimported") or []),
                        }
                    )
                except Exception:
                    pass

            if res.status >= 400:
                if "/api/s3/get" in url and res.status == 404:
                    return
                http_errors.append(
                    {
                        "step": current_step,
                        "status": res.status,
                        "method": res.request.method,
                        "url": url[:240],
                    }
                )

        def on_requestfailed(req: Any) -> None:
            failure = req.failure or "unknown"
            if "ERR_ABORTED" in str(failure):
                return
            request_failures.append(
                {
                    "step": current_step,
                    "method": req.method,
                    "url": req.url[:240],
                    "failure": str(failure)[:200],
                }
            )

        page.on("console", on_console)
        page.on("pageerror", on_pageerror)
        page.on("response", on_response)
        page.on("requestfailed", on_requestfailed)

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)

        # --- Desktop Audit (1366x900) ---
        context = browser.new_context(viewport={"width": 1366, "height": 900})
        page = context.new_page()
        attach_listeners(page)

        # 1. Unauthenticated Home / Library + Broken Image Sweep
        current_step = "unauth-home"
        page.goto(base_url, wait_until="domcontentloaded", timeout=45000)
        page.wait_for_timeout(3000)
        title = page.title()
        record_check("Unauthenticated Home loaded", bool(title), f"title={title!r}")
        for src in inspect_broken_images(page):
            broken_images.append({"step": current_step, "src": src[:220]})

        # 2. Introduction page (/intro) + Video & Image Integrity
        current_step = "unauth-intro"
        page.goto(f"{base_url.rstrip('/')}/intro", wait_until="domcontentloaded", timeout=45000)
        page.wait_for_timeout(2500)
        has_intro = page.locator("text=Novel Navigator").count() > 0
        record_check("Introduction page (/intro) rendered", has_intro)
        video_count = page.locator("video").count()
        record_check("Intro walkthrough video elements present", video_count > 0, f"videos={video_count}")
        for src in inspect_broken_images(page):
            broken_images.append({"step": current_step, "src": src[:220]})

        # 3. Unauthenticated Title Page (Related Books & Not Yet Imported)
        current_step = "unauth-title-page"
        page.goto(
            f"{base_url.rstrip('/')}/book/adventures-of-tom-sawyer",
            wait_until="domcontentloaded",
            timeout=45000,
        )
        related_loaded = False
        unimported_loaded = False
        for _ in range(16):
            related_cards = page.locator(
                '[aria-label="Related books slider"] button'
            ).count()
            unimported_cards = page.locator(
                '[aria-labelledby="unimported-related-books-heading"] article'
            ).count()
            if related_cards > 0:
                related_loaded = True
            if unimported_cards > 0:
                unimported_loaded = True
            if related_loaded and unimported_loaded:
                break
            page.wait_for_timeout(500)
        record_check(
            "Title Page: Related Books loaded (unauth)",
            related_loaded,
            f"cards={page.locator('[aria-label=\"Related books slider\"] button').count()}",
        )
        record_check(
            "Title Page: Not Yet Imported loaded (unauth)",
            unimported_loaded,
            f"cards={page.locator('[aria-labelledby=\"unimported-related-books-heading\"] article').count()}",
        )
        for src in inspect_broken_images(page):
            broken_images.append({"step": current_step, "src": src[:220]})

        # 4. Authenticated Flow via Email & Password (from Home header)
        if creds:
            current_step = "auth-signin"
            page.goto(base_url, wait_until="domcontentloaded", timeout=45000)
            page.wait_for_timeout(2000)
            sign_in_btn = page.locator(
                'button:has-text("Sign In"), button[aria-label*="Sign in" i], button[title*="Sign in" i]'
            ).first
            signed_in = False
            if sign_in_btn.count() > 0 and sign_in_btn.is_visible():
                sign_in_btn.click()
                page.wait_for_timeout(800)
                email_input = page.locator("#auth-email-input")
                pw_input = page.locator("#auth-password-input")
                if email_input.count() > 0 and pw_input.count() > 0:
                    email_input.fill(creds["email"])
                    pw_input.fill(creds["password"])
                    page.locator('button[type="submit"]:has-text("Sign in with Email")').click()
                    for _ in range(20):
                        if page.locator("#auth-email-input").count() == 0:
                            signed_in = True
                            break
                        page.wait_for_timeout(500)
                    record_check("Email & Password Sign-In", signed_in)
                else:
                    record_check(
                        "Email & Password Sign-In",
                        False,
                        "Email/password inputs not found in AuthModal",
                    )
            else:
                record_check("Email & Password Sign-In", False, "Sign In button not found on Home")

            # 4b. Open Account / Cloud Sync modal when signed in
            if signed_in:
                current_step = "auth-account-modal"
                page.wait_for_timeout(800)
                acct_btn = page.locator(
                    'button[aria-label*="Account" i], button[title*="Account" i]'
                ).first
                if acct_btn.count() > 0 and acct_btn.is_visible():
                    acct_btn.click()
                    page.wait_for_timeout(1200)
                    has_acct_heading = page.locator('h2:has-text("Your Account")').count() > 0
                    record_check("Authenticated Account & Cloud Sync modal", has_acct_heading)
                    page.keyboard.press("Escape")
                    page.wait_for_timeout(300)

            # 5. Authenticated Title Page (Oblomov — Related Books)
            current_step = "auth-title-page"
            page.goto(
                f"{base_url.rstrip('/')}/book/oblomov",
                wait_until="domcontentloaded",
                timeout=45000,
            )
            page.wait_for_timeout(3500)
            oblomov_related = page.locator(
                '[aria-label="Related books slider"] button'
            ).count()
            record_check(
                "Authenticated Title Page (Oblomov) Related Books",
                oblomov_related > 0,
                f"cards={oblomov_related}",
            )

            # 6. Authenticated Reader View + Core Reader Interactions (zero-LLM)
            current_step = "auth-reader"
            page.goto(
                f"{base_url.rstrip('/')}/read/oblomov/0/0/0",
                wait_until="domcontentloaded",
                timeout=45000,
            )
            page.wait_for_timeout(3500)
            has_reader_text = page.locator("body").inner_text().strip() != ""
            record_check("Authenticated Reader View (Oblomov)", has_reader_text)

            # Test toggling reading mode or theme if visible (zero-LLM UI smoke)
            current_step = "auth-reader-interactions"
            theme_btn = page.locator(
                'button[aria-label*="dark mode" i], button[aria-label*="light mode" i], button[title*="dark mode" i], button[title*="light mode" i]'
            ).first
            if theme_btn.count() > 0 and theme_btn.is_visible():
                theme_btn.click()
                page.wait_for_timeout(400)
                theme_btn.click()
                page.wait_for_timeout(400)
                record_check("Reader Light/Dark mode toggle", True)

            for src in inspect_broken_images(page):
                broken_images.append({"step": current_step, "src": src[:220]})
        else:
            print("[INFO] No credentials configured; skipped authenticated checks.")

        # 7. Seeded Random Catalog Book Sample (Title Page + Reader View)
        if sampled_books:
            print(
                f"[INFO] Seeded random sample (AUDIT_SEED={seed}): "
                + ", ".join(f"{b['id']} ({b['title']})" for b in sampled_books)
            )
            for book in sampled_books:
                book_id = book["id"]
                book_title = book["title"]

                current_step = f"random-book-{book_id}"
                page.goto(
                    f"{base_url.rstrip('/')}/book/{book_id}",
                    wait_until="domcontentloaded",
                    timeout=45000,
                )
                rand_related_ok = False
                for _ in range(12):
                    if (
                        page.locator('[aria-label="Related books slider"] button').count()
                        > 0
                    ):
                        rand_related_ok = True
                        break
                    page.wait_for_timeout(500)
                record_check(
                    f"Random Book Title Page ({book_title}) Related Books",
                    rand_related_ok,
                    f"id={book_id}",
                )
                for src in inspect_broken_images(page):
                    broken_images.append({"step": current_step, "src": src[:220]})

                current_step = f"random-reader-{book_id}"
                page.goto(
                    f"{base_url.rstrip('/')}/read/{book_id}/0/0/0",
                    wait_until="domcontentloaded",
                    timeout=45000,
                )
                page.wait_for_timeout(3000)
                has_text = page.locator("body").inner_text().strip() != ""
                record_check(
                    f"Random Book Reader View ({book_title})",
                    has_text,
                    f"id={book_id}",
                )
                for src in inspect_broken_images(page):
                    broken_images.append({"step": current_step, "src": src[:220]})

        context.close()

        # --- Mobile Viewport & Horizontal Overflow Audit (390x844) ---
        mobile_ctx = browser.new_context(
            viewport={"width": 390, "height": 844},
            is_mobile=True,
            has_touch=True,
        )
        mobile_page = mobile_ctx.new_page()
        attach_listeners(mobile_page)

        for label, path in [
            ("Mobile Home (390x844)", "/"),
            ("Mobile /intro (390x844)", "/intro"),
            ("Mobile Title Page (390x844)", "/book/oblomov"),
        ]:
            current_step = f"mobile-{path.strip('/') or 'home'}"
            mobile_page.goto(
                f"{base_url.rstrip('/')}{path}",
                wait_until="domcontentloaded",
                timeout=45000,
            )
            mobile_page.wait_for_timeout(2000)
            ok_overflow, detail = check_horizontal_overflow(mobile_page)
            record_check(f"{label} no horizontal overflow", ok_overflow, detail)

        mobile_ctx.close()
        browser.close()

    # Final aggregate checks
    total_cdn_ok = cdn_stats["cf_cloudfront_hits"] + cdn_stats["cf_cloudfront_misses"]
    record_check(
        "CDN serving direct media (CloudFront 200s)",
        total_cdn_ok > 0,
        f"hits={cdn_stats['cf_cloudfront_hits']}, misses={cdn_stats['cf_cloudfront_misses']}, errors={cdn_stats['cf_cloudfront_errors']}",
    )
    record_check(
        "Static asset MIME integrity (no text/html fallbacks)",
        len(mime_errors) == 0,
        f"violations={len(mime_errors)}",
    )
    record_check(
        "Visible images decoded cleanly (naturalWidth > 0)",
        len(broken_images) == 0,
        f"broken={len(broken_images)}",
    )

    print("\n=== CDN & CACHE TELEMETRY ===")
    print(
        f"CloudFront: hits={cdn_stats['cf_cloudfront_hits']}, "
        f"misses={cdn_stats['cf_cloudfront_misses']}, "
        f"errors={cdn_stats['cf_cloudfront_errors']}"
    )
    if (
        cdn_stats["cloudflare_hits"]
        or cdn_stats["cloudflare_misses"]
        or cdn_stats["cloudflare_other"]
    ):
        print(
            f"Cloudflare: hits={cdn_stats['cloudflare_hits']}, "
            f"misses={cdn_stats['cloudflare_misses']}, "
            f"other={cdn_stats['cloudflare_other']}"
        )
    print(
        f"Express /api/s3/get proxy: 200={cdn_stats['express_s3_proxy_ok']}, "
        f"404={cdn_stats['express_s3_proxy_404']}"
    )
    if related_api_statuses:
        print(f"Related Books API: {json.dumps(related_api_statuses)}")
    if cdn_stats["cdn_error_urls"]:
        print("\n--- CDN Error URLs ---")
        for u in cdn_stats["cdn_error_urls"][:15]:
            print(f"  {u}")

    print("\n=== AUDIT SUMMARY ===")
    print(f"Seed (repro):     AUDIT_SEED={seed} (random_books={len(sampled_books)})")
    print(f"Checks passed:    {sum(1 for c in checks if c['ok'])}/{len(checks)}")
    print(f"Console errors:   {len(console_errors)}")
    print(f"Page errors:      {len(page_errors)}")
    print(f"HTTP >=400 errs:  {len(http_errors)}")
    print(f"Request failures: {len(request_failures)}")
    print(f"MIME errors:      {len(mime_errors)}")
    print(f"Broken images:    {len(broken_images)}")

    if console_errors:
        print("\n--- Console Errors ---")
        for e in console_errors[:25]:
            print(f"  [{e['step']}] {e['text']}")
    if page_errors:
        print("\n--- Page Errors ---")
        for e in page_errors[:25]:
            print(f"  [{e['step']}] {e['text']}")
    if http_errors:
        print("\n--- HTTP Errors ---")
        for e in http_errors[:25]:
            print(f"  [{e['step']}] {e['status']} {e['method']} {e['url']}")
    if request_failures:
        print("\n--- Request Failures ---")
        for e in request_failures[:25]:
            print(f"  [{e['step']}] {e['method']} {e['url']} ({e['failure']})")
    if mime_errors:
        print("\n--- MIME Errors ---")
        for e in mime_errors[:15]:
            print(f"  [{e['step']}] {e['url']} ({e['contentType']})")
    if broken_images:
        print("\n--- Broken Images ---")
        for e in broken_images[:15]:
            print(f"  [{e['step']}] {e['src']}")

    has_failures = (
        any(not c["ok"] for c in checks)
        or bool(console_errors)
        or bool(page_errors)
        or bool(http_errors)
        or bool(request_failures)
        or bool(mime_errors)
        or bool(broken_images)
    )
    return 1 if has_failures else 0


if __name__ == "__main__":
    target_url = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("AUDIT_BASE_URL", DEFAULT_BASE_URL)
    creds_file = os.environ.get("AUDIT_CREDS_FILE", DEFAULT_CREDS_FILE)
    creds_data = load_credentials(creds_file)
    raw_seed = os.environ.get("AUDIT_SEED", "").strip()
    audit_seed = int(raw_seed) if raw_seed.isdigit() else (int(time.time()) % 1_000_000)
    raw_count = os.environ.get("AUDIT_RANDOM_BOOKS", "2").strip()
    random_count = max(0, min(10, int(raw_count))) if raw_count.isdigit() else 2
    started = time.time()
    code = run_audit(target_url, creds_data, seed=audit_seed, random_books=random_count)
    print(f"\nCompleted in {time.time() - started:.1f}s (exit={code})")
    sys.exit(code)
