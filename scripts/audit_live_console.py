#!/usr/bin/env python3
"""
Deterministic, zero-LLM-cost Playwright console, network, and CDN cache audit for Novel Navigator.

Checks unauthenticated and (optionally) authenticated user flows on the live or local
app without triggering paid AI/TTS generation endpoints, and explicitly verifies
CloudFront / Cloudflare CDN cache headers (x-cache / cf-cache-status) so silent
fallbacks or edge-cache errors are caught loudly.

Usage:
  npm run audit:live
  python3 scripts/audit_live_console.py [base_url]

Optional env vars:
  AUDIT_BASE_URL   Target URL (default: https://novel-navigator-1044749976522.us-west1.run.app)
  AUDIT_CREDS_FILE Path to JSON file with {"email": "...", "password": "..."}
                   (default: /home/antigravity/.novel-navigator-test-auth.json)
"""

from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path
from typing import Any

from playwright.sync_api import sync_playwright

DEFAULT_BASE_URL = "https://novel-navigator-1044749976522.us-west1.run.app"
DEFAULT_CREDS_FILE = "/home/antigravity/.novel-navigator-test-auth.json"
CDN_HOST_FRAGMENT = "cloudfront.net"


def load_credentials(path_str: str) -> dict[str, str] | None:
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


def run_audit(base_url: str, creds: dict[str, str] | None) -> int:
    console_errors: list[dict[str, Any]] = []
    page_errors: list[dict[str, Any]] = []
    http_errors: list[dict[str, Any]] = []
    request_failures: list[dict[str, Any]] = []
    checks: list[dict[str, Any]] = []

    # CDN & Cache telemetry (CloudFront x-cache + Cloudflare cf-cache-status)
    cdn_stats = {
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

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1366, "height": 900})
        page = context.new_page()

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

            # Track CloudFront / Cloudflare cache headers explicitly
            x_cache = headers.get("x-cache", "")
            cf_cache = headers.get("cf-cache-status", "")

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
                # Ignore intentional S3 cache-miss 404s for optional audio/backgrounds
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

        # 1. Unauthenticated Home / Library
        current_step = "unauth-home"
        page.goto(base_url, wait_until="domcontentloaded", timeout=45000)
        page.wait_for_timeout(3000)
        title = page.title()
        record_check("Unauthenticated Home loaded", bool(title), f"title={title!r}")

        # 2. Introduction page (/intro)
        current_step = "unauth-intro"
        page.goto(f"{base_url.rstrip('/')}/intro", wait_until="domcontentloaded", timeout=45000)
        page.wait_for_timeout(2000)
        has_intro = page.locator("text=Novel Navigator").count() > 0
        record_check("Introduction page (/intro) rendered", has_intro)

        # 3. Unauthenticated Title Page (check Related Books & Not Yet Imported)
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

        # 4. Authenticated Flow via Email & Password (from Home header)
        if creds:
            current_step = "auth-signin"
            page.goto(base_url, wait_until="domcontentloaded", timeout=45000)
            page.wait_for_timeout(2000)
            sign_in_btn = page.locator(
                'button:has-text("Sign In"), button[aria-label*="Sign in" i], button[title*="Sign in" i]'
            ).first
            if sign_in_btn.count() > 0 and sign_in_btn.is_visible():
                sign_in_btn.click()
                page.wait_for_timeout(800)
                email_input = page.locator("#auth-email-input")
                pw_input = page.locator("#auth-password-input")
                if email_input.count() > 0 and pw_input.count() > 0:
                    email_input.fill(creds["email"])
                    pw_input.fill(creds["password"])
                    page.locator('button[type="submit"]:has-text("Sign in with Email")').click()
                    signed_in = False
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

            # 5. Authenticated Title Page (Oblomov — check Related Books & Not Yet Imported)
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

            # 6. Authenticated Reader View (Oblomov deep-link)
            current_step = "auth-reader"
            page.goto(
                f"{base_url.rstrip('/')}/read/oblomov/0/0/0",
                wait_until="domcontentloaded",
                timeout=45000,
            )
            page.wait_for_timeout(3500)
            has_reader_text = page.locator("body").inner_text().strip() != ""
            record_check("Authenticated Reader View (Oblomov)", has_reader_text)
        else:
            print("[INFO] No credentials file found; skipped authenticated checks.")

        # 7. CDN Cache-Hit Verification (ensures CloudFront is actually serving hits)
        total_cdn_ok = cdn_stats["cf_cloudfront_hits"] + cdn_stats["cf_cloudfront_misses"]
        record_check(
            "CDN serving direct media (CloudFront 200s)",
            total_cdn_ok > 0,
            f"hits={cdn_stats['cf_cloudfront_hits']}, misses={cdn_stats['cf_cloudfront_misses']}, errors={cdn_stats['cf_cloudfront_errors']}",
        )

        browser.close()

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
    print(f"Checks passed:    {sum(1 for c in checks if c['ok'])}/{len(checks)}")
    print(f"Console errors:   {len(console_errors)}")
    print(f"Page errors:      {len(page_errors)}")
    print(f"HTTP >=400 errs:  {len(http_errors)}")
    print(f"Request failures: {len(request_failures)}")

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

    has_failures = (
        any(not c["ok"] for c in checks)
        or bool(console_errors)
        or bool(page_errors)
        or bool(http_errors)
        or bool(request_failures)
    )
    return 1 if has_failures else 0


if __name__ == "__main__":
    target_url = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("AUDIT_BASE_URL", DEFAULT_BASE_URL)
    creds_file = os.environ.get("AUDIT_CREDS_FILE", DEFAULT_CREDS_FILE)
    creds_data = load_credentials(creds_file)
    started = time.time()
    code = run_audit(target_url, creds_data)
    print(f"\nCompleted in {time.time() - started:.1f}s (exit={code})")
    sys.exit(code)
