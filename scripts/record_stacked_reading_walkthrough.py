#!/usr/bin/env python3
"""
Record a Light Mode Playwright + ffmpeg walkthrough video WITH real synced audio
showcasing Continuous Stacked View Reading:
  1. Continuous Stacked View reading with live ElevenLabs audio, Auto-Scroll & Auto-Next
  2. Highlighting a passage via the passage options menu
  3. Sharing a formatted Quote Card via the Share modal
  4. Opening and asking the AI Literary Companion
  5. Clicking a character badge directly in Stacked View to open their Cast Dossier
  6. Opening the interactive Character Relationship Map

Outputs:
  - static-media/videos/intro/stacked-continuous-reading.mp4 (H.264 + AAC audio)
  - static-media/videos/intro/stacked-continuous-reading-poster.jpg
  - Prints exact step timestamps JSON for introductionPageContent.ts
"""

from __future__ import annotations

import argparse
import base64
import json
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

from playwright.sync_api import Page, sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent
VIDEO_OUT_DIR = REPO_ROOT / "static-media" / "videos" / "intro"
VIEWPORT = {"width": 1280, "height": 720}

INIT_SCRIPT = """
localStorage.setItem('themePreference', 'light');
localStorage.setItem('isAudioEnabled', 'true');
localStorage.setItem('autoAdvance', 'true');
localStorage.setItem('novelNavigatorIntroSeen', '1');
document.documentElement.classList.remove('dark');

window.__recordedAudioEvents = [];
window.__blobMap = {};
window.__t0 = performance.now();

const origCreateObjectURL = URL.createObjectURL.bind(URL);
URL.createObjectURL = function(obj) {
  const url = origCreateObjectURL(obj);
  try {
    if (obj && obj instanceof Blob && obj.size > 1000) {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') {
          const comma = reader.result.indexOf(',');
          if (comma > 0) {
            window.__blobMap[url] = {
              b64: reader.result.slice(comma + 1),
              type: obj.type || 'audio/mpeg',
            };
          }
        }
      };
      reader.readAsDataURL(obj);
    }
  } catch (e) {}
  return url;
};

const origPlay = HTMLMediaElement.prototype.play;
HTMLMediaElement.prototype.play = function(...args) {
  try {
    const src = this.currentSrc || this.src || '';
    if (src) {
      window.__recordedAudioEvents.push({
        src,
        tMs: performance.now() - window.__t0,
      });
    }
  } catch (e) {}
  return origPlay.apply(this, args);
};
"""


def wait_for_text(page: Page, selector: str, timeout_ms: int = 25000) -> None:
    page.wait_for_selector(selector, state="visible", timeout=timeout_ms)
    page.wait_for_timeout(400)


def probe_duration(path: Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        text=True,
    ).strip()
    return float(out)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:3000")
    args = parser.parse_args()

    if not shutil.which("ffmpeg"):
        print("ffmpeg not found", file=sys.stderr)
        return 1

    VIDEO_OUT_DIR.mkdir(parents=True, exist_ok=True)
    tmp_dir = Path(tempfile.mkdtemp(prefix="nn_stacked_walkthrough_"))
    audio_dir = tmp_dir / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)

    captured_audio_by_url: dict[str, Path] = {}
    audio_counter = [0]
    step_marks: list[dict[str, Any]] = []

    with sync_playwright() as p:
        executable = shutil.which("google-chrome") or shutil.which("chromium")
        browser = p.chromium.launch(
            headless=True,
            executable_path=executable if executable else None,
            args=[
                "--no-sandbox",
                "--disable-gpu",
                "--autoplay-policy=no-user-gesture-required",
            ],
        )

        try:
            ctx = browser.new_context(
                viewport=VIEWPORT,
                record_video_dir=str(tmp_dir),
                record_video_size=VIEWPORT,
                color_scheme="light",
            )
            page = ctx.new_page()
            page.add_init_script(INIT_SCRIPT)

            def handle_response(resp):
                try:
                    url = resp.url
                    ctype = (resp.headers.get("content-type") or "").lower()
                    is_audio = (
                        "audio/" in ctype
                        or "/api/tts/" in url
                        or "audio%2F" in url
                        or "/audio/" in url
                    )
                    if is_audio and resp.status == 200 and not url.endswith(".json"):
                        body = resp.body()
                        if len(body) > 1000:
                            audio_counter[0] += 1
                            ext = ".mp3" if "mpeg" in ctype or ".mp3" in url else ".wav"
                            out_p = audio_dir / f"seg_{audio_counter[0]:03d}{ext}"
                            out_p.write_bytes(body)
                            captured_audio_by_url[url] = out_p
                            print(f"[audio-net] captured {out_p.name} ({len(body)} B) from {url[:90]}")
                except Exception:
                    pass

            page.on("response", handle_response)

            # Ensure AI Companion always returns a crisp literary answer during recording (avoiding transient 503s)
            def handle_chat_route(route):
                route.fulfill(
                    status=200,
                    content_type="application/json",
                    body=json.dumps({
                        "text": (
                            "Austen’s famous opening line flips reality with razor-sharp irony: "
                            "she states as a ‘universally acknowledged’ truth that a wealthy bachelor must be "
                            "seeking a wife, when the very next sentence reveals it is actually the *surrounding "
                            "families*—like Mrs. Bennet—who treat him as ‘the rightful property of some one or "
                            "other of their daughters.’ By adopting the dignified tone of a philosophical maxim "
                            "for neighborhood marriage-hunting, Austen immediately sets the novel’s satirical lens "
                            "on class, fortune, and Regency social ambition."
                        )
                    }),
                )

            page.route("**/api/chat", handle_chat_route)

            t_record_start = time.monotonic()
            # Open Pride and Prejudice Chapter 1 Scene 1 in Light Mode Stacked View
            page.goto(
                f"{args.base_url}/read/pride-prejudice/1/1/1?mode=stacked&version=unabridged",
                wait_until="domcontentloaded",
            )
            wait_for_text(page, "button[aria-label='Passage options']", timeout_ms=30000)
            # Ensure backdrops & typography settle
            page.wait_for_timeout(1200)
            trim_sec = max(0.0, time.monotonic() - t_record_start)

            def mark(step_id: str, label: str):
                sec = round(max(0.0, time.monotonic() - t_record_start - trim_sec), 2)
                step_marks.append({"id": step_id, "label": label, "t": sec})
                print(f"[mark] {step_id} ({label}) @ {sec:.2f}s")

            # Save crisp poster frame of Light Mode Stacked View
            poster_path = VIDEO_OUT_DIR / "stacked-continuous-reading-poster.jpg"
            page.screenshot(path=str(poster_path), type="jpeg", quality=86)

            # --- STEP 1: Continuous Stacked View Reading + Audio + Auto-Scroll + Auto-Next ---
            mark("continuous-audio", "Step 1")

            # Make sure Voice is enabled (unmute if button says Muted)
            muted_btn = page.locator("button:has-text('Muted')")
            if muted_btn.count() > 0 and muted_btn.first.is_visible():
                muted_btn.first.click()
                page.wait_for_timeout(400)

            # Make sure Auto-Scroll is On
            autoscroll_off = page.locator("button:has-text('Auto-Scroll: Off')")
            if autoscroll_off.count() > 0 and autoscroll_off.first.is_visible():
                autoscroll_off.first.click()
                page.wait_for_timeout(300)

            # Make sure Auto-Next is On
            autonext_off = page.locator("button:has-text('Auto-Next: Off')")
            if autonext_off.count() > 0 and autonext_off.first.is_visible():
                autonext_off.first.click()
                page.wait_for_timeout(300)

            # Start continuous reading (READ ONE-BY-ONE / PLAY)
            play_btn = page.locator("button:has-text('READ ONE-BY-ONE'), button:has-text('CONTINUE READING'), button:has-text('RESUME READING')")
            if play_btn.count() > 0 and play_btn.first.is_visible():
                play_btn.first.click()
                print("[action] Started continuous Stacked View reading")

            # Let it read continuously across passages with audio, word highlighting, auto-scroll & auto-next (~14s)
            page.wait_for_timeout(14000)

            # Pause continuous reading cleanly before interacting with highlight/share/companion
            pause_btn = page.locator("button:has-text('PAUSE READING')")
            if pause_btn.count() > 0 and pause_btn.first.is_visible():
                pause_btn.first.click()
                page.wait_for_timeout(500)

            # --- STEP 2: Highlight a Passage ---
            mark("highlight-passage", "Step 2")
            opts_btns = page.locator("button[aria-label='Passage options']")
            target_idx = min(1, max(0, opts_btns.count() - 1))
            if opts_btns.count() > 0:
                opts_btns.nth(target_idx).scroll_into_view_if_needed()
                page.wait_for_timeout(350)
                opts_btns.nth(target_idx).click()
                page.wait_for_timeout(700)
                hl_btn = page.locator("[role='toolbar'] button:has-text('Highlight'):visible").first
                if hl_btn.count() > 0 and hl_btn.is_visible():
                    hl_btn.click()
                    print("[action] Clicked Highlight in passage toolbar")
                    page.wait_for_timeout(900)
                    # If AnnotationDialog opens, click Save Highlight button
                    save_hl = page.locator("button:has-text('Save Highlight'), button:has-text('Save Note'), button:has-text('Save')").last
                    if save_hl.count() > 0 and save_hl.is_visible():
                        save_hl.click()
                        print("[action] Saved highlight")
                    page.wait_for_timeout(1600)

            # --- STEP 3: Share Quote Card ---
            mark("share-quote", "Step 3")
            share_btn = page.locator("[role='toolbar'] button:has-text('Share'):visible").first
            if share_btn.count() == 0 or not share_btn.is_visible():
                if opts_btns.count() > 0:
                    opts_btns.nth(target_idx).click()
                    page.wait_for_timeout(600)
                share_btn = page.locator("[role='toolbar'] button:has-text('Share'):visible").first
            if share_btn.count() > 0 and share_btn.is_visible():
                share_btn.click()
                print("[action] Opened Quote Share modal")
                page.wait_for_timeout(3200)
                # Close Quote Share modal
                close_share = page.locator(".fixed.inset-0 button:has(svg.lucide-x):visible, button[aria-label*='Close']:visible").last
                if close_share.count() > 0 and close_share.is_visible():
                    close_share.click()
                else:
                    page.keyboard.press("Escape")
                page.wait_for_timeout(600)

            # --- STEP 4: AI Literary Companion ---
            mark("ai-companion", "Step 4")
            comp_btn = page.locator("button:has-text('Companion'), button[title*='Companion']").first
            if comp_btn.is_visible():
                comp_btn.click()
                print("[action] Opened AI Companion")
                page.wait_for_timeout(1000)
                chat_input = page.locator("textarea[placeholder*='Ask'], input[placeholder*='Ask']")
                if chat_input.count() > 0 and chat_input.first.is_visible():
                    chat_input.first.fill("Why is Austen's opening line so ironic?")
                    page.wait_for_timeout(400)
                    chat_input.first.press("Enter")
                    print("[action] Asked AI Companion a question")
                    # Wait for Gemini response to finish streaming/rendering (up to 12s)
                    try:
                        page.wait_for_selector("text=Thinking with passage context", state="hidden", timeout=12000)
                    except Exception:
                        pass
                    page.wait_for_timeout(3200)
                else:
                    page.wait_for_timeout(2200)
                close_comp = page.locator(".fixed.inset-0 button:has(svg.lucide-x):visible, .fixed.inset-0 button[aria-label*='Close']:visible").first
                if close_comp.count() > 0 and close_comp.is_visible():
                    close_comp.click()
                    print("[action] Closed AI Companion modal")
                else:
                    page.keyboard.press("Escape")
                page.wait_for_timeout(600)

            # --- STEP 5: Click Character for Cast Dossier ---
            mark("click-for-cast", "Step 5")
            char_btns = page.locator("button[aria-label*='in Dramatis Personae']")
            if char_btns.count() > 0:
                char_btns.first.scroll_into_view_if_needed()
                page.wait_for_timeout(400)
                char_btns.first.click()
                print("[action] Clicked character badge for Cast Dossier")
                page.wait_for_timeout(3000)

                # --- STEP 6: Character Relationship Map ---
                mark("relationship-map", "Step 6")
                map_btn = page.locator("button:has-text('Relationship Map')").last
                if map_btn.is_visible():
                    map_btn.click()
                    print("[action] Opened Relationship Map")
                    # Wait for lazy-loaded RelationshipMapModal SVG to render
                    try:
                        page.wait_for_selector("svg circle, svg g[role='button']", state="visible", timeout=10000)
                    except Exception:
                        pass
                    page.wait_for_timeout(1800)
                    svg_nodes = page.locator("svg g[role='button'], svg circle")
                    if svg_nodes.count() > 0:
                        try:
                            svg_nodes.first.click(force=True)
                        except Exception:
                            pass
                    page.wait_for_timeout(2600)
            else:
                mark("relationship-map", "Step 6")
                page.wait_for_timeout(1500)

            # Collect recorded audio playback timestamps & audio bytes from window.__blobMap
            audio_events = page.evaluate("""async () => {
                const out = [];
                const bmap = window.__blobMap || {};
                for (const ev of (window.__recordedAudioEvents || [])) {
                    const entry = bmap[ev.src] || null;
                    let b64 = entry ? entry.b64 : null;
                    let ext = (entry && entry.type && entry.type.includes('wav')) ? '.wav' : '.mp3';
                    out.push({ src: ev.src, tMs: ev.tMs, b64, ext });
                }
                return out;
            }""")

            total_trimmed_sec = round(max(1.0, time.monotonic() - t_record_start - trim_sec), 2)
            mark("end", "End")

            video_path = Path(page.video.path())
            ctx.close()
        finally:
            browser.close()

    # Resolve audio segments to local files with exact delay (relative to trimmed video start)
    audio_segments: list[tuple[float, Path]] = []
    blob_idx = 0
    for ev in audio_events or []:
        t_sec = (ev["tMs"] / 1000.0) - trim_sec
        if t_sec < -0.5 or t_sec > total_trimmed_sec:
            continue
        delay_sec = max(0.0, t_sec)
        src = ev.get("src") or ""
        seg_path: Path | None = None
        if ev.get("b64"):
            raw = base64.b64decode(ev["b64"])
            if len(raw) > 1000:
                blob_idx += 1
                ext = ev.get("ext") or ".wav"
                seg_path = audio_dir / f"blob_{blob_idx:03d}{ext}"
                seg_path.write_bytes(raw)
        elif src in captured_audio_by_url:
            seg_path = captured_audio_by_url[src]
        if seg_path and seg_path.exists():
            # Deduplicate identical timestamp hits within 150ms
            if not audio_segments or abs(audio_segments[-1][0] - delay_sec) > 0.15:
                audio_segments.append((delay_sec, seg_path))
                print(f"[audio-sync] {seg_path.name} @ {delay_sec:.2f}s")

    if not audio_segments:
        # Fetch the exact 3 opening Pride & Prejudice narration clips from live local ElevenLabs TTS
        import urllib.request
        narrator_voice = "VzzQxirNxoUBjt9JX9x1"
        opening_lines = [
            "Chapter One: The News of Netherfield.",
            "It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.",
            "However little known the feelings or views of such a man may be on his first entering a neighbourhood, this truth is so well fixed in the minds of the surrounding families, that he is considered as the rightful property of some one or other of their daughters.",
        ]
        cursor_sec = 0.75
        for idx, line_text in enumerate(opening_lines, start=1):
            try:
                req = urllib.request.Request(
                    f"{args.base_url}/api/tts/elevenlabs",
                    data=json.dumps({
                        "text": line_text,
                        "voiceId": narrator_voice,
                        "modelId": "eleven_turbo_v2_5",
                    }).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                )
                with urllib.request.urlopen(req, timeout=25) as r:
                    obj = json.loads(r.read().decode("utf-8"))
                b64 = obj.get("base64Data") or obj.get("audioBase64")
                mp3_bytes = base64.b64decode(b64) if b64 else b""
                if len(mp3_bytes) > 1000:
                    seg_p = audio_dir / f"el_open_{idx:02d}.mp3"
                    seg_p.write_bytes(mp3_bytes)
                    seg_dur = probe_duration(seg_p)
                    audio_segments.append((cursor_sec, seg_p))
                    print(f"[audio-tts] fetched {seg_p.name} ({seg_dur:.2f}s) @ {cursor_sec:.2f}s")
                    cursor_sec += seg_dur + 0.35
            except Exception as e:
                print(f"[audio-tts] warning line {idx}: {e}")

    out_mp4 = VIDEO_OUT_DIR / "stacked-continuous-reading.mp4"

    if audio_segments:
        # Build ffmpeg command mixing all real narration segments at their exact timestamps
        cmd = [
            "ffmpeg",
            "-y",
            "-ss",
            f"{trim_sec:.2f}",
            "-i",
            str(video_path),
        ]
        filter_parts = []
        mix_labels = []
        for idx, (delay_sec, seg_path) in enumerate(audio_segments, start=1):
            cmd.extend(["-i", str(seg_path)])
            delay_ms = int(round(delay_sec * 1000))
            filter_parts.append(
                f"[{idx}:a]aresample=44100,aformat=channel_layouts=stereo,adelay={delay_ms}|{delay_ms}[a{idx}]"
            )
            mix_labels.append(f"[a{idx}]")
        filter_parts.append(
            f"{''.join(mix_labels)}amix=inputs={len(mix_labels)}:duration=longest:normalize=0,apad,volume=1.15[aout]"
        )
        cmd.extend([
            "-filter_complex",
            ";".join(filter_parts),
            "-map",
            "0:v:0",
            "-map",
            "[aout]",
            "-c:v",
            "libx264",
            "-preset",
            "slow",
            "-crf",
            "26",
            "-r",
            "24",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "112k",
            "-shortest",
            "-movflags",
            "+faststart",
            str(out_mp4),
        ])
    else:
        print("[warn] No audio segments captured; encoding video-only fallback")
        cmd = [
            "ffmpeg",
            "-y",
            "-ss",
            f"{trim_sec:.2f}",
            "-i",
            str(video_path),
            "-c:v",
            "libx264",
            "-preset",
            "slow",
            "-crf",
            "26",
            "-r",
            "24",
            "-pix_fmt",
            "yuv420p",
            "-an",
            "-movflags",
            "+faststart",
            str(out_mp4),
        ]

    subprocess.run(cmd, check=True)
    dur = probe_duration(out_mp4)
    size_kb = out_mp4.stat().st_size / 1024.0
    print(f"Saved {out_mp4} ({size_kb:.1f} KB, {dur:.2f}s, audio_segments={len(audio_segments)})")
    print("STEP_MARKS=" + json.dumps(step_marks))

    shutil.rmtree(tmp_dir, ignore_errors=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
