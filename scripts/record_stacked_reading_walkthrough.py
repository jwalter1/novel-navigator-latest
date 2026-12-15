#!/usr/bin/env python3
"""
Record a broadcast-quality, frame-accurate Light Mode walkthrough video WITH real-time
synchronized ElevenLabs audio showcasing Continuous Stacked View Reading:
  1. Continuous Stacked View reading with live ElevenLabs audio, word-by-word highlights,
     Auto-Scroll & Auto-Next
  2. Highlighting a passage via the passage options menu
  3. Sharing a formatted Quote Card via the Share modal
  4. Opening and asking the AI Literary Companion
  5. Clicking a character badge directly in Stacked View to open their Cast Dossier
  6. Opening the interactive Character Relationship Map

Uses Xvfb (1280x720 kiosk Chromium) + PulseAudio null sink + simultaneous
`ffmpeg -f x11grab -f pulse` capture so audio and immersive word highlights stay
100% hardware-clock synchronized with zero choppiness or keyframe drift, plus a
pixel-accurate SVG pointer that glides directly to each button's bounding-box center.

Outputs:
  - static-media/videos/intro/stacked-continuous-reading.mp4 (H.264 + AAC audio)
  - static-media/videos/intro/stacked-continuous-reading-poster.jpg
  - Prints exact step timestamps JSON for src/data/introductionPageContent.ts
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

from playwright.sync_api import Locator, Page, sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent
VIDEO_OUT_DIR = REPO_ROOT / "static-media" / "videos" / "intro"
VIEWPORT = {"width": 1280, "height": 720}
DEFAULT_BASE_URL = "https://novel-navigator-1044749976522.us-west1.run.app"

INIT_SCRIPT = """
localStorage.setItem('themePreference', 'light');
localStorage.setItem('isAudioEnabled', 'false');
localStorage.setItem('autoAdvance', 'true');
localStorage.setItem('novelNavigatorIntroSeen', '1');
try {
  if (document.documentElement) {
    document.documentElement.classList.remove('dark');
  }
} catch (e) {}
"""

CURSOR_INJECT_JS = """() => {
  if (document.getElementById('nn-demo-cursor')) return;
  const style = document.createElement('style');
  style.id = 'nn-demo-cursor-style';
  style.textContent = `
    #nn-demo-cursor {
      position: fixed;
      left: 0;
      top: 0;
      width: 28px;
      height: 28px;
      z-index: 2147483647;
      pointer-events: none;
      transform: translate3d(640px, 360px, 0);
      transition: transform 380ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease;
      filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.42));
      will-change: transform;
    }
    .nn-demo-ripple {
      position: fixed;
      left: 0;
      top: 0;
      width: 34px;
      height: 34px;
      margin-left: -17px;
      margin-top: -17px;
      border-radius: 9999px;
      border: 2.5px solid #9a5a1a;
      background: rgba(216, 169, 120, 0.32);
      z-index: 2147483646;
      pointer-events: none;
      transform: scale(0.35);
      opacity: 0.95;
      transition: transform 380ms ease-out, opacity 380ms ease-out;
    }
  `;
  document.head.appendChild(style);

  const el = document.createElement('div');
  el.id = 'nn-demo-cursor';
  // Pointer tip is anchored at exact (0, 0) of the SVG viewBox
  el.innerHTML = `
    <svg width="28" height="28" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M1.5 1.5L1.5 22.2L6.8 17.3L10.7 25.6L14.2 24.0L10.3 15.8L17.4 15.8L1.5 1.5Z"
            fill="#1c1714" stroke="#faf6ee" stroke-width="2" stroke-linejoin="round"/>
    </svg>
  `;
  document.body.appendChild(el);
}"""


def move_cursor_to(page: Page, x: float, y: float, duration_ms: int = 380) -> None:
    page.evaluate(
        """([x, y, dur]) => {
            const el = document.getElementById('nn-demo-cursor');
            if (!el) return;
            el.style.transition = `transform ${dur}ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease`;
            el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
        }""",
        [x, y, duration_ms],
    )
    page.wait_for_timeout(duration_ms + 40)


def show_click_ripple(page: Page, x: float, y: float) -> None:
    page.evaluate(
        """([x, y]) => {
            const r = document.createElement('div');
            r.className = 'nn-demo-ripple';
            r.style.left = `${Math.round(x)}px`;
            r.style.top = `${Math.round(y)}px`;
            document.body.appendChild(r);
            requestAnimationFrame(() => {
              r.style.transform = 'scale(1.55)';
              r.style.opacity = '0';
            });
            setTimeout(() => r.remove(), 420);
        }""",
        [x, y],
    )


def smooth_click(page: Page, locator: Locator, pause_after_ms: int = 450, force: bool = False) -> bool:
    """Glides the visible SVG pointer directly to the element's exact center, ripples, and clicks."""
    try:
        if locator.count() == 0:
            return False
        locator.scroll_into_view_if_needed(timeout=5000)
        page.wait_for_timeout(160)
        box = locator.bounding_box(timeout=5000)
        if not box or box["width"] <= 0 or box["height"] <= 0:
            return False
        cx = box["x"] + box["width"] / 2.0
        cy = box["y"] + box["height"] / 2.0
        move_cursor_to(page, cx, cy, duration_ms=360)
        show_click_ripple(page, cx, cy)
        page.wait_for_timeout(120)
        locator.click(force=force)
        if pause_after_ms > 0:
            page.wait_for_timeout(pause_after_ms)
        return True
    except Exception as exc:
        print(f"[warn] smooth_click failed: {exc}")
        return False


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


def setup_pulse_null_sink() -> tuple[str, subprocess.Popen[Any] | None]:
    """Ensures a PulseAudio daemon with a dedicated virtual null sink is running."""
    sink_name = "nn_demo_sink"
    pa_proc = None
    # Start a user pulseaudio daemon if not already running
    check = subprocess.run(["pactl", "info"], capture_output=True, text=True)
    if check.returncode != 0:
        pa_proc = subprocess.Popen(
            [
                "pulseaudio",
                "--daemonize=no",
                "--exit-idle-time=-1",
                "--disallow-exit",
                "--load=module-native-protocol-unix",
                "--load=module-null-sink sink_name=nn_demo_sink sink_properties=device.description=NNDemoSink",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        for _ in range(30):
            if subprocess.run(["pactl", "info"], capture_output=True).returncode == 0:
                break
            time.sleep(0.2)

    sinks = subprocess.check_output(["pactl", "list", "short", "sinks"], text=True)
    if sink_name not in sinks:
        subprocess.check_call(
            [
                "pactl",
                "load-module",
                "module-null-sink",
                f"sink_name={sink_name}",
                "sink_properties=device.description=NNDemoSink",
            ],
            stdout=subprocess.DEVNULL,
        )
    subprocess.check_call(["pactl", "set-default-sink", sink_name])
    return f"{sink_name}.monitor", pa_proc


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default=DEFAULT_BASE_URL)
    args = parser.parse_args()

    display = os.environ.get("DISPLAY")
    if not display:
        print("DISPLAY is not set; run this script under xvfb-run -s '-screen 0 1280x720x24'", file=sys.stderr)
        return 1

    if not shutil.which("ffmpeg") or not shutil.which("pactl"):
        print("ffmpeg and pactl (pulseaudio) are required", file=sys.stderr)
        return 1

    VIDEO_OUT_DIR.mkdir(parents=True, exist_ok=True)
    tmp_dir = Path(tempfile.mkdtemp(prefix="nn_stacked_realtime_"))
    raw_mkv = tmp_dir / "capture.mkv"
    out_mp4 = VIDEO_OUT_DIR / "stacked-continuous-reading.mp4"
    poster_path = VIDEO_OUT_DIR / "stacked-continuous-reading-poster.jpg"

    monitor_source, pa_proc = setup_pulse_null_sink()
    print(f"[audio] PulseAudio virtual sink ready: {monitor_source}")

    step_marks: list[dict[str, Any]] = []
    ffmpeg_proc: subprocess.Popen[Any] | None = None

    try:
        with sync_playwright() as p:
            executable = shutil.which("google-chrome") or shutil.which("chromium")
            browser = p.chromium.launch(
                headless=False,
                executable_path=executable if executable else None,
                args=[
                    "--no-sandbox",
                    "--kiosk",
                    "--start-fullscreen",
                    "--window-position=0,0",
                    f"--window-size={VIEWPORT['width']},{VIEWPORT['height']}",
                    "--autoplay-policy=no-user-gesture-required",
                    "--disable-infobars",
                    "--noerrdialogs",
                    "--disable-session-crashed-bubble",
                    "--hide-scrollbars",
                    "--force-device-scale-factor=1",
                ],
            )

            try:
                ctx = browser.new_context(
                    viewport=VIEWPORT,
                    device_scale_factor=1,
                    color_scheme="light",
                )
                page = ctx.new_page()
                page.add_init_script(INIT_SCRIPT)

                # Deterministic AI Companion reply so Step 4 never hits a transient 503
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

                # Load Pride and Prejudice Chapter 1 Scene 1 in Light Mode Stacked View
                page.goto(
                    f"{args.base_url.rstrip('/')}/read/pride-prejudice/1/1/1?mode=stacked&version=unabridged",
                    wait_until="domcontentloaded",
                    timeout=45000,
                )
                page.wait_for_selector("button[aria-label='Passage options']", state="visible", timeout=35000)
                page.wait_for_timeout(1800)

                # Inject pixel-accurate SVG pointer
                page.evaluate(CURSOR_INJECT_JS)
                page.wait_for_timeout(200)

                # Capture crisp poster frame before starting capture
                page.screenshot(path=str(poster_path), type="jpeg", quality=88)

                # Start simultaneous real-time X11 + PulseAudio capture at locked 30fps
                ffmpeg_cmd = [
                    "ffmpeg",
                    "-y",
                    "-thread_queue_size", "512",
                    "-f", "x11grab",
                    "-framerate", "30",
                    "-video_size", f"{VIEWPORT['width']}x{VIEWPORT['height']}",
                    "-draw_mouse", "0",
                    "-i", f"{display}+0,0",
                    "-thread_queue_size", "512",
                    "-f", "pulse",
                    "-ac", "2",
                    "-ar", "48000",
                    "-i", monitor_source,
                    "-c:v", "libx264",
                    "-preset", "ultrafast",
                    "-crf", "16",
                    "-pix_fmt", "yuv420p",
                    "-c:a", "pcm_s16le",
                    str(raw_mkv),
                ]
                ffmpeg_proc = subprocess.Popen(
                    ffmpeg_cmd,
                    stdin=subprocess.PIPE,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
                t_capture_start = time.time()
                page.wait_for_timeout(450)

                def mark(step_id: str, label: str) -> None:
                    sec = round(max(0.0, time.time() - t_capture_start), 2)
                    step_marks.append({"id": step_id, "label": label, "t": sec})
                    print(f"[mark] {step_id} ({label}) @ {sec:.2f}s")

                # --- STEP 1: Continuous Stacked View Reading + Audio + Auto-Scroll + Auto-Next ---
                mark("continuous-audio", "Step 1")

                muted_btn = page.locator("button:has-text('Muted'):visible").first
                if muted_btn.count() > 0:
                    smooth_click(page, muted_btn, pause_after_ms=350)
                    print("[action] Unmuted Voice narration")

                autoscroll_off = page.locator("button:has-text('Auto-Scroll: Off'):visible").first
                if autoscroll_off.count() > 0:
                    smooth_click(page, autoscroll_off, pause_after_ms=250)

                autonext_off = page.locator("button:has-text('Auto-Next: Off'):visible").first
                if autonext_off.count() > 0:
                    smooth_click(page, autonext_off, pause_after_ms=250)

                play_btn = page.locator(
                    "button:has-text('READ ONE-BY-ONE'):visible, "
                    "button:has-text('CONTINUE READING'):visible, "
                    "button:has-text('RESUME READING'):visible"
                ).first
                if play_btn.count() > 0:
                    smooth_click(page, play_btn, pause_after_ms=200)
                    print("[action] Started continuous Stacked View reading")

                # Park cursor neatly near the margin while reading plays
                move_cursor_to(page, 1140, 260, duration_ms=420)

                # Let real ElevenLabs narration + word-by-word highlighting + Auto-Scroll run smoothly (~15s)
                page.wait_for_timeout(15000)

                # Pause reading cleanly before highlighting/sharing
                pause_btn = page.locator("button:has-text('PAUSE READING'):visible").first
                if pause_btn.count() > 0:
                    smooth_click(page, pause_btn, pause_after_ms=500)

                # --- STEP 2: Highlight a Passage ---
                mark("highlight-passage", "Step 2")
                opts_btns = page.locator("button[aria-label='Passage options']")
                target_idx = min(1, max(0, opts_btns.count() - 1))
                if opts_btns.count() > 0:
                    smooth_click(page, opts_btns.nth(target_idx), pause_after_ms=550)
                    hl_btn = page.locator("[role='toolbar'] button:has-text('Highlight'):visible").first
                    if hl_btn.count() > 0 and hl_btn.is_visible():
                        smooth_click(page, hl_btn, pause_after_ms=700)
                        print("[action] Clicked Highlight in passage toolbar")
                        save_hl = page.locator(
                            "button:has-text('Save Highlight'):visible, "
                            "button:has-text('Save Note'):visible, "
                            "button:has-text('Save'):visible"
                        ).last
                        if save_hl.count() > 0 and save_hl.is_visible():
                            smooth_click(page, save_hl, pause_after_ms=1200)
                            print("[action] Saved highlight")
                        else:
                            page.wait_for_timeout(1200)

                # --- STEP 3: Share Quote Card ---
                mark("share-quote", "Step 3")
                share_btn = page.locator("[role='toolbar'] button:has-text('Share'):visible").first
                if share_btn.count() == 0 or not share_btn.is_visible():
                    if opts_btns.count() > 0:
                        smooth_click(page, opts_btns.nth(target_idx), pause_after_ms=450)
                    share_btn = page.locator("[role='toolbar'] button:has-text('Share'):visible").first
                if share_btn.count() > 0 and share_btn.is_visible():
                    smooth_click(page, share_btn, pause_after_ms=2800)
                    print("[action] Opened Quote Share modal")
                    close_share = page.locator(
                        ".fixed.inset-0 button:has(svg.lucide-x):visible, "
                        "button[aria-label*='Close']:visible"
                    ).last
                    if close_share.count() > 0 and close_share.is_visible():
                        smooth_click(page, close_share, pause_after_ms=450)
                    else:
                        page.keyboard.press("Escape")
                        page.wait_for_timeout(450)

                # --- STEP 4: AI Literary Companion ---
                mark("ai-companion", "Step 4")
                comp_btn = page.locator("button:has-text('Companion'):visible, button[title*='Companion']:visible").first
                if comp_btn.count() > 0 and comp_btn.is_visible():
                    smooth_click(page, comp_btn, pause_after_ms=700)
                    print("[action] Opened AI Companion")
                    chat_input = page.locator("textarea[placeholder*='Ask']:visible, input[placeholder*='Ask']:visible").first
                    if chat_input.count() > 0 and chat_input.is_visible():
                        smooth_click(page, chat_input, pause_after_ms=250)
                        chat_input.fill("Why is Austen's opening line so ironic?")
                        page.wait_for_timeout(350)
                        chat_input.press("Enter")
                        print("[action] Asked AI Companion a question")
                        try:
                            page.wait_for_selector("text=Thinking with passage context", state="hidden", timeout=10000)
                        except Exception:
                            pass
                        page.wait_for_timeout(3000)
                    else:
                        page.wait_for_timeout(2000)
                    close_comp = page.locator(
                        ".fixed.inset-0 button:has(svg.lucide-x):visible, "
                        ".fixed.inset-0 button[aria-label*='Close']:visible"
                    ).first
                    if close_comp.count() > 0 and close_comp.is_visible():
                        smooth_click(page, close_comp, pause_after_ms=450)
                        print("[action] Closed AI Companion modal")
                    else:
                        page.keyboard.press("Escape")
                        page.wait_for_timeout(450)

                # --- STEP 5: Click Character for Cast Dossier ---
                mark("click-for-cast", "Step 5")
                char_btns = page.locator("button[aria-label*='in Dramatis Personae']:visible")
                if char_btns.count() > 0:
                    smooth_click(page, char_btns.first, pause_after_ms=2800)
                    print("[action] Clicked character badge for Cast Dossier")

                    # --- STEP 6: Character Relationship Map ---
                    mark("relationship-map", "Step 6")
                    map_btn = page.locator("button:has-text('Relationship Map'):visible").last
                    if map_btn.count() > 0 and map_btn.is_visible():
                        smooth_click(page, map_btn, pause_after_ms=1200)
                        print("[action] Opened Relationship Map")
                        try:
                            page.wait_for_selector("svg circle, svg g[role='button']", state="visible", timeout=10000)
                        except Exception:
                            pass
                        page.wait_for_timeout(1200)
                        svg_nodes = page.locator("svg g[role='button'], svg circle")
                        if svg_nodes.count() > 0:
                            smooth_click(page, svg_nodes.first, pause_after_ms=2200, force=True)
                        else:
                            page.wait_for_timeout(2000)
                else:
                    mark("relationship-map", "Step 6")
                    page.wait_for_timeout(1500)

                mark("end", "End")
                page.wait_for_timeout(400)

                # Gracefully stop ffmpeg so MKV container flushes cleanly
                if ffmpeg_proc and ffmpeg_proc.poll() is None:
                    try:
                        if ffmpeg_proc.stdin:
                            ffmpeg_proc.stdin.write(b"q\n")
                            ffmpeg_proc.stdin.flush()
                        ffmpeg_proc.wait(timeout=10)
                    except Exception:
                        ffmpeg_proc.send_signal(signal.SIGINT)
                        ffmpeg_proc.wait(timeout=10)
                ctx.close()
            finally:
                browser.close()
    finally:
        if ffmpeg_proc and ffmpeg_proc.poll() is None:
            ffmpeg_proc.terminate()
        if pa_proc and pa_proc.poll() is None:
            pa_proc.terminate()

    if not raw_mkv.exists() or raw_mkv.stat().st_size < 10_000:
        print("[error] Capture MKV missing or empty!", file=sys.stderr)
        shutil.rmtree(tmp_dir, ignore_errors=True)
        return 1

    # Encode clean web-optimized MP4 (CFR 30fps H.264 + 128k AAC stereo + loudness normalized)
    encode_cmd = [
        "ffmpeg",
        "-y",
        "-i", str(raw_mkv),
        "-c:v", "libx264",
        "-preset", "slow",
        "-crf", "24",
        "-r", "30",
        "-pix_fmt", "yuv420p",
        "-c:a", "aac",
        "-b:a", "128k",
        "-ar", "48000",
        "-ac", "2",
        "-af", "dynaudnorm=f=150:g=15:p=0.92",
        "-movflags", "+faststart",
        str(out_mp4),
    ]
    subprocess.check_call(encode_cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    final_dur = probe_duration(out_mp4)
    size_kb = out_mp4.stat().st_size / 1024.0
    print(f"[done] Wrote {out_mp4} ({final_dur:.2f}s, {size_kb:.1f} KB)")
    print("TIMESTAMPS_JSON=" + json.dumps({"duration": round(final_dur, 2), "steps": step_marks}))

    shutil.rmtree(tmp_dir, ignore_errors=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
