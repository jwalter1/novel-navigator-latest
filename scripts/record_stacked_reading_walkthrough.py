#!/usr/bin/env python3
"""
Record a crisp Light Mode headless Playwright walkthrough video (NO browser chrome,
NO audio) with pixel-accurate SVG pointer and floating thought-bubble explainers
showcasing Continuous Stacked View Reading:
  1. Continuous Stacked View reading (Auto-Scroll & Auto-Next)
  2. Highlighting a passage via the passage options menu
  3. Sharing a formatted Quote Card via the Share modal
  4. Opening and asking the AI Literary Companion
  5. Clicking a character badge inline to open their Cast Dossier
  6. Opening the interactive Character Relationship Map

Outputs:
  - static-media/videos/intro/stacked-continuous-reading.mp4 (H.264, silent, 1280x720)
  - static-media/videos/intro/stacked-continuous-reading-poster.jpg
  - Prints exact step timestamps JSON for src/data/introductionPageContent.ts
"""

from __future__ import annotations

import argparse
import json
import shutil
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

def make_init_script(theme: str, lang: str = "en") -> str:
    class_op = "add" if theme == "dark" else "remove"
    translate_block = (
        "localStorage.setItem('novelNavigator.translateBookText', 'true');\n"
        "localStorage.setItem('novelNavigator.bilingualTranslation', 'true');"
        if lang != "en"
        else ""
    )
    return f"""
localStorage.setItem('themePreference', '{theme}');
localStorage.setItem('novelNavigator.language', '{lang}');
{translate_block}
localStorage.setItem('isAudioEnabled', 'false');
localStorage.setItem('autoAdvance', 'true');
localStorage.setItem('novelNavigatorIntroSeen', '1');
localStorage.setItem('novel_navigator_guest_tour_dismissed_v1', '1');
try {{
  if (document.documentElement) {{
    document.documentElement.classList.{class_op}('dark');
  }}
}} catch (e) {{}}
"""

THOUGHT_COPY: dict[str, dict[str, tuple[str, str]]] = {
    "en": {
        "step1": ("Step 1 · Stacked View", "Read continuously in Stacked View — passages flow smoothly with Auto-Scroll & Auto-Next."),
        "step2": ("Step 2 · Highlight", "Open Passage Options and tap Highlight to save favorite lines in warm gold."),
        "step3": ("Step 3 · Share Quote Card", "Turn any passage into a formatted literary quote card ready to copy or share."),
        "step4": ("Step 4 · AI Companion", "Ask about irony, themes, or historical context — grounded in this exact passage."),
        "step5": ("Step 5 · Cast Dossier", "Tap any character portrait inline to open their Dramatis Personae profile."),
        "step6": ("Step 6 · Relationship Map", "Switch directly into the interactive map to trace every family and social tie."),
    },
    "es": {
        "step1": ("Paso 1 · Vista apilada", "Lee sin interrupciones en Vista apilada — los pasajes fluyen con Desplazamiento y Siguiente automáticos."),
        "step2": ("Paso 2 · Subrayar", "Abre las opciones del pasaje y pulsa Subrayar para guardar tus líneas favoritas en dorado."),
        "step3": ("Paso 3 · Tarjeta de cita", "Convierte cualquier pasaje en una tarjeta literaria lista para copiar o compartir."),
        "step4": ("Paso 4 · Compañero IA", "Pregunta sobre ironía, temas o contexto histórico según este pasaje exacto."),
        "step5": ("Paso 5 · Ficha del personaje", "Toca cualquier retrato en el texto para abrir su perfil en Dramatis Personae."),
        "step6": ("Paso 6 · Mapa de relaciones", "Pasa directamente al mapa interactivo para seguir cada vínculo familiar y social."),
    },
}

COMPANION_QUESTION: dict[str, str] = {
    "en": "Why is Austen's opening line so ironic?",
    "es": "¿Por qué es tan irónica la primera frase de Austen?",
}

COMPANION_REPLY: dict[str, str] = {
    "en": (
        "Austen’s famous opening line flips reality with razor-sharp irony: "
        "she states as a ‘universally acknowledged’ truth that a wealthy bachelor must be "
        "seeking a wife, when the very next sentence reveals it is actually the *surrounding "
        "families*—like Mrs. Bennet—who treat him as ‘the rightful property of some one or "
        "other of their daughters.’ By adopting the dignified tone of a philosophical maxim "
        "for neighborhood marriage-hunting, Austen immediately sets the novel’s satirical lens "
        "on class, fortune, and Regency social ambition."
    ),
    "es": (
        "La célebre frase inicial de Austen invierte la realidad con aguda ironía: "
        "presenta como una verdad ‘universalmente reconocida’ que un soltero rico busca "
        "esposa, cuando en realidad son las *familias vecinas* —como la señora Bennet— quienes "
        "lo consideran ‘propiedad legítima de alguna de sus hijas’. Al usar el tono solemne de "
        "una máxima filosófica para retratar la búsqueda de matrimonio, Austen establece desde "
        "el inicio su mirada satírica sobre la clase social, la fortuna y las ambiciones de la Regencia."
    ),
}

OVERLAY_INJECT_JS = """() => {
  if (document.getElementById('nn-demo-cursor')) return;
  const style = document.createElement('style');
  style.id = 'nn-demo-overlay-style';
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
      filter: drop-shadow(0 2px 5px rgba(0, 0, 0, 0.42));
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
      border: 2.5px solid #8a4f1d;
      background: rgba(216, 169, 120, 0.34);
      z-index: 2147483646;
      pointer-events: none;
      transform: scale(0.35);
      opacity: 0.95;
      transition: transform 380ms ease-out, opacity 380ms ease-out;
    }
    #nn-demo-thought {
      position: fixed;
      z-index: 2147483645;
      pointer-events: none;
      max-width: 340px;
      padding: 13px 18px 14px 18px;
      border-radius: 26px;
      background: linear-gradient(180deg, rgba(252, 248, 239, 0.97) 0%, rgba(242, 231, 211, 0.97) 100%);
      border: 2px solid #9a6534;
      box-shadow: 0 14px 32px rgba(28, 20, 12, 0.26), inset 0 1px 0 rgba(255, 255, 255, 0.85);
      color: #1c150e;
      font-family: Georgia, 'Cormorant Garamond', serif;
      opacity: 0;
      transform: translateY(8px) scale(0.96);
      transition: opacity 280ms ease, transform 280ms cubic-bezier(0.22, 1, 0.36, 1), left 320ms ease, top 320ms ease;
    }
    #nn-demo-thought[data-visible="true"] {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
    #nn-demo-thought .nn-thought-kicker {
      font-family: system-ui, -apple-system, sans-serif;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: #8a4f1d;
      margin-bottom: 3px;
    }
    #nn-demo-thought .nn-thought-text {
      font-size: 14.5px;
      line-height: 1.38;
      font-weight: 600;
      color: #21160c;
    }
    html.dark #nn-demo-thought {
      background: linear-gradient(180deg, rgba(28, 22, 18, 0.97) 0%, rgba(20, 16, 13, 0.97) 100%);
      border-color: #d8a978;
      box-shadow: 0 14px 32px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.08);
      color: #f4eee4;
    }
    html.dark #nn-demo-thought .nn-thought-kicker {
      color: #d8a978;
    }
    html.dark #nn-demo-thought .nn-thought-text {
      color: #f4eee4;
    }
    #nn-demo-thought .nn-thought-dots {
      position: absolute;
      display: flex;
      flex-direction: column;
      gap: 4px;
      pointer-events: none;
    }
    #nn-demo-thought[data-tail="bottom-left"] .nn-thought-dots {
      left: 28px;
      bottom: -22px;
      align-items: flex-start;
    }
    #nn-demo-thought[data-tail="bottom-right"] .nn-thought-dots {
      right: 28px;
      bottom: -22px;
      align-items: flex-end;
    }
    #nn-demo-thought[data-tail="top-left"] .nn-thought-dots {
      left: 28px;
      top: -22px;
      flex-direction: column-reverse;
      align-items: flex-start;
    }
    #nn-demo-thought[data-tail="top-right"] .nn-thought-dots {
      right: 28px;
      top: -22px;
      flex-direction: column-reverse;
      align-items: flex-end;
    }
    #nn-demo-thought .nn-dot-lg {
      width: 11px;
      height: 11px;
      border-radius: 9999px;
      background: #f5ecdc;
      border: 2px solid #9a6534;
      box-shadow: 0 2px 6px rgba(28, 20, 12, 0.2);
    }
    #nn-demo-thought .nn-dot-sm {
      width: 6.5px;
      height: 6.5px;
      margin: 0 3px;
      border-radius: 9999px;
      background: #f5ecdc;
      border: 1.8px solid #9a6534;
      box-shadow: 0 2px 4px rgba(28, 20, 12, 0.18);
    }
  `;
  document.head.appendChild(style);

  const bubble = document.createElement('div');
  bubble.id = 'nn-demo-thought';
  bubble.setAttribute('data-visible', 'false');
  bubble.setAttribute('data-tail', 'bottom-left');
  bubble.innerHTML = `
    <div class="nn-thought-kicker"></div>
    <div class="nn-thought-text"></div>
    <div class="nn-thought-dots">
      <span class="nn-dot-lg"></span>
      <span class="nn-dot-sm"></span>
    </div>
  `;
  document.body.appendChild(bubble);

  const cursor = document.createElement('div');
  cursor.id = 'nn-demo-cursor';
  // Pointer tip is anchored at exact (0, 0) of the SVG viewBox
  cursor.innerHTML = `
    <svg width="28" height="28" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M1.5 1.5L1.5 22.2L6.8 17.3L10.7 25.6L14.2 24.0L10.3 15.8L17.4 15.8L1.5 1.5Z"
            fill="#1c1714" stroke="#faf6ee" stroke-width="2" stroke-linejoin="round"/>
    </svg>
  `;
  document.body.appendChild(cursor);
}"""


def show_thought(
    page: Page,
    kicker: str,
    text: str,
    left: int,
    top: int,
    tail: str = "bottom-left",
) -> None:
    page.evaluate(
        """([kicker, text, left, top, tail]) => {
            const b = document.getElementById('nn-demo-thought');
            if (!b) return;
            b.querySelector('.nn-thought-kicker').textContent = kicker;
            b.querySelector('.nn-thought-text').textContent = text;
            b.style.left = `${left}px`;
            b.style.top = `${top}px`;
            b.setAttribute('data-tail', tail);
            b.setAttribute('data-visible', 'true');
        }""",
        [kicker, text, left, top, tail],
    )


def move_cursor_to(page: Page, x: float, y: float, duration_ms: int = 360) -> None:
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
    """Glides the visible SVG pointer directly to the element's exact bounding-box center, ripples, and clicks."""
    try:
        if locator.count() == 0:
            return False
        locator.scroll_into_view_if_needed(timeout=4000)
        page.wait_for_timeout(150)
        box = locator.bounding_box(timeout=4000)
        if not box or box["width"] <= 0 or box["height"] <= 0:
            return False
        cx = box["x"] + box["width"] / 2.0
        cy = box["y"] + box["height"] / 2.0
        move_cursor_to(page, cx, cy, duration_ms=360)
        show_click_ripple(page, cx, cy)
        page.wait_for_timeout(110)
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


def resolve_video_out_dir(theme: str, lang: str = "en") -> Path:
    base = VIDEO_OUT_DIR if lang == "en" else VIDEO_OUT_DIR / lang
    return base / "dark" if theme == "dark" else base


def record_stacked_for_theme(base_url: str, theme: str, lang: str = "en") -> None:
    out_dir = resolve_video_out_dir(theme, lang)
    out_dir.mkdir(parents=True, exist_ok=True)
    tmp_dir = Path(tempfile.mkdtemp(prefix=f"nn_stacked_{lang}_{theme}_"))
    out_mp4 = out_dir / "stacked-continuous-reading.mp4"
    poster_path = out_dir / "stacked-continuous-reading-poster.jpg"
    step_marks: list[dict[str, Any]] = []
    copy = THOUGHT_COPY.get(lang, THOUGHT_COPY["en"])
    locale = "es-ES" if lang == "es" else "en-US"

    with sync_playwright() as p:
        executable = shutil.which("google-chrome") or shutil.which("chromium")
        browser = p.chromium.launch(
            headless=True,
            executable_path=executable if executable else None,
            args=["--no-sandbox", "--disable-gpu"],
        )

        try:
            ctx = browser.new_context(
                viewport=VIEWPORT,
                device_scale_factor=1,
                record_video_dir=str(tmp_dir),
                record_video_size=VIEWPORT,
                color_scheme=theme,
                locale=locale,
            )
            t_video_start = time.time()
            page = ctx.new_page()
            page.add_init_script(make_init_script(theme, lang))

            # Deterministic AI Companion reply so Step 4 is instant and never hits a 503
            def handle_chat_route(route):
                route.fulfill(
                    status=200,
                    content_type="application/json",
                    body=json.dumps({
                        "text": COMPANION_REPLY.get(lang, COMPANION_REPLY["en"])
                    }),
                )

            page.route("**/api/chat", handle_chat_route)

            # Open Pride and Prejudice Chapter 1 Scene 1 in Stacked View
            page.goto(
                f"{base_url.rstrip('/')}/read/pride-prejudice/1/1/1?mode=stacked&version=unabridged",
                wait_until="domcontentloaded",
                timeout=45000,
            )
            page.wait_for_selector("button[aria-label='Passage options']", state="visible", timeout=35000)
            page.evaluate(
                """(isDark) => {
                    if (isDark) {
                      document.documentElement.classList.add('dark');
                    } else {
                      document.documentElement.classList.remove('dark');
                    }
                    if (window.__dismissColdSplash) window.__dismissColdSplash();
                    const splash = document.getElementById('nn-cold-splash') || document.getElementById('cold-splash');
                    if (splash) splash.remove();
                }""",
                theme == "dark",
            )
            page.wait_for_timeout(1500)

            page.evaluate(OVERLAY_INJECT_JS)
            page.wait_for_timeout(200)

            t_trim_start = time.time()

            def mark(step_id: str, label: str) -> None:
                sec = round(max(0.0, time.time() - t_trim_start), 2)
                step_marks.append({"id": step_id, "label": label, "t": sec})
                print(f"[mark] {step_id} ({label}) @ {sec:.2f}s")

            # --- STEP 1: Continuous Stacked View Reading ---
            mark("continuous-audio", "Step 1")
            show_thought(
                page,
                copy["step1"][0],
                copy["step1"][1],
                left=890,
                top=120,
                tail="bottom-left",
            )
            page.wait_for_timeout(1600 if lang != "en" else 900)
            # Save crisp poster frame showing the clean Stacked View + thought bubble
            page.screenshot(path=str(poster_path), type="jpeg", quality=88)

            # Smoothly scroll down through a couple of passages to demonstrate continuous reading
            for scroll_y in (180, 380, 120):
                page.evaluate(
                    """(y) => {
                        const scroller = document.querySelector('[data-stacked-scroller], main, .overflow-y-auto') || window;
                        if (scroller === window) {
                          window.scrollTo({ top: y, behavior: 'smooth' });
                        } else {
                          scroller.scrollTo({ top: y, behavior: 'smooth' });
                        }
                    }""",
                    scroll_y,
                )
                page.wait_for_timeout(1350)

            # --- STEP 2: Highlight a Passage ---
            mark("highlight-passage", "Step 2")
            show_thought(
                page,
                copy["step2"][0],
                copy["step2"][1],
                left=890,
                top=130,
                tail="bottom-left",
            )
            opts_btns = page.locator("button[aria-label='Passage options'], button[aria-label*='Opciones del pasaje']")
            target_idx = min(1, max(0, opts_btns.count() - 1))
            if opts_btns.count() > 0:
                smooth_click(page, opts_btns.nth(target_idx), pause_after_ms=650)
                hl_btn = page.locator(
                    "[role='toolbar'] button:has-text('Highlight'):visible, "
                    "[role='toolbar'] button:has-text('Subrayar'):visible, "
                    "[role='toolbar'] button:has-text('Resaltar'):visible"
                ).first
                if hl_btn.count() > 0 and hl_btn.is_visible():
                    smooth_click(page, hl_btn, pause_after_ms=700)
                    print("[action] Clicked Highlight")
                    save_hl = page.locator(
                        "button:has-text('Save Highlight'):visible, "
                        "button:has-text('Save Note'):visible, "
                        "button:has-text('Save'):visible, "
                        "button:has-text('Guardar'):visible"
                    ).last
                    if save_hl.count() > 0 and save_hl.is_visible():
                        smooth_click(page, save_hl, pause_after_ms=1100)
                        print("[action] Saved highlight")
                    else:
                        page.wait_for_timeout(1100)

            # --- STEP 3: Share Quote Card ---
            mark("share-quote", "Step 3")
            show_thought(
                page,
                copy["step3"][0],
                copy["step3"][1],
                left=36,
                top=120,
                tail="bottom-right",
            )
            share_btn = page.locator(
                "[role='toolbar'] button:has-text('Share'):visible, "
                "[role='toolbar'] button:has-text('Compartir'):visible"
            ).first
            if share_btn.count() == 0 or not share_btn.is_visible():
                if opts_btns.count() > 0:
                    smooth_click(page, opts_btns.nth(target_idx), pause_after_ms=500)
                share_btn = page.locator(
                    "[role='toolbar'] button:has-text('Share'):visible, "
                    "[role='toolbar'] button:has-text('Compartir'):visible"
                ).first
            if share_btn.count() > 0 and share_btn.is_visible():
                smooth_click(page, share_btn, pause_after_ms=2600)
                print("[action] Opened Quote Share modal")
                close_share = page.locator(
                    ".fixed.inset-0 button:has(svg.lucide-x):visible, "
                    "button[aria-label*='Close']:visible, "
                    "button[aria-label*='Cerrar']:visible"
                ).last
                if close_share.count() > 0 and close_share.is_visible():
                    smooth_click(page, close_share, pause_after_ms=450)
                else:
                    page.keyboard.press("Escape")
                    page.wait_for_timeout(450)

            # --- STEP 4: AI Literary Companion ---
            mark("ai-companion", "Step 4")
            show_thought(
                page,
                copy["step4"][0],
                copy["step4"][1],
                left=36,
                top=120,
                tail="bottom-right",
            )
            comp_btn = page.locator(
                "button:has-text('Companion'):visible, "
                "button:has-text('Compañero'):visible, "
                "button[title*='Companion']:visible, "
                "button[title*='Compañero']:visible"
            ).first
            if comp_btn.count() > 0 and comp_btn.is_visible():
                smooth_click(page, comp_btn, pause_after_ms=700)
                print("[action] Opened AI Companion")
                chat_input = page.locator(
                    "textarea[placeholder*='Ask']:visible, input[placeholder*='Ask']:visible, "
                    "textarea[placeholder*='Pregunta']:visible, input[placeholder*='Pregunta']:visible"
                ).first
                if chat_input.count() > 0 and chat_input.is_visible():
                    smooth_click(page, chat_input, pause_after_ms=250)
                    chat_input.fill(COMPANION_QUESTION.get(lang, COMPANION_QUESTION["en"]))
                    page.wait_for_timeout(350)
                    chat_input.press("Enter")
                    print("[action] Asked AI Companion")
                    try:
                        page.wait_for_selector("text=Thinking with passage context", state="hidden", timeout=8000)
                    except Exception:
                        pass
                    page.wait_for_timeout(2800)
                else:
                    page.wait_for_timeout(1800)
                close_comp = page.locator(
                    ".fixed.inset-0 button:has(svg.lucide-x):visible, "
                    ".fixed.inset-0 button[aria-label*='Close']:visible, "
                    ".fixed.inset-0 button[aria-label*='Cerrar']:visible"
                ).first
                if close_comp.count() > 0 and close_comp.is_visible():
                    smooth_click(page, close_comp, pause_after_ms=450)
                else:
                    page.keyboard.press("Escape")
                    page.wait_for_timeout(450)

            # --- STEP 5: Click Character for Cast Dossier ---
            mark("click-for-cast", "Step 5")
            show_thought(
                page,
                copy["step5"][0],
                copy["step5"][1],
                left=890,
                top=130,
                tail="bottom-left",
            )
            char_btns = page.locator("button[aria-label*='in Dramatis Personae']:visible, button[aria-label*='Dramatis Personae']:visible")
            if char_btns.count() > 0:
                smooth_click(page, char_btns.first, pause_after_ms=2600)
                print("[action] Opened Cast Dossier")

                # --- STEP 6: Character Relationship Map ---
                mark("relationship-map", "Step 6")
                show_thought(
                    page,
                    copy["step6"][0],
                    copy["step6"][1],
                    left=36,
                    top=110,
                    tail="bottom-right",
                )
                map_btn = page.locator(
                    "button:has-text('Relationship Map'):visible, "
                    "button:has-text('Mapa de relaciones'):visible"
                ).last
                if map_btn.count() > 0 and map_btn.is_visible():
                    smooth_click(page, map_btn, pause_after_ms=1400)
                    print("[action] Opened Relationship Map")
                    try:
                        page.wait_for_selector("svg circle, svg g[role='button']", state="visible", timeout=8000)
                    except Exception:
                        pass
                    page.wait_for_timeout(2400)
            else:
                mark("relationship-map", "Step 6")
                page.wait_for_timeout(1500)

            mark("end", "End")
            page.wait_for_timeout(400)

            video_path = Path(page.video.path())
            ctx.close()
        finally:
            browser.close()

    trim_sec = max(0.0, t_trim_start - t_video_start)
    # Place -ss AFTER -i for frame-accurate trimming, strip audio (-an), clean 30fps H.264
    encode_cmd = [
        "ffmpeg",
        "-y",
        "-i", str(video_path),
        "-ss", f"{trim_sec:.3f}",
        "-an",
        "-c:v", "libx264",
        "-preset", "slow",
        "-crf", "24",
        "-r", "30",
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        str(out_mp4),
    ]
    subprocess.check_call(encode_cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    final_dur = probe_duration(out_mp4)
    size_kb = out_mp4.stat().st_size / 1024.0
    print(f"[done] Wrote [{theme}] {out_mp4} ({final_dur:.2f}s, {size_kb:.1f} KB, silent, zero browser chrome)")
    print(f"TIMESTAMPS_JSON[{theme}]=" + json.dumps({"duration": round(final_dur, 2), "steps": step_marks}))

    shutil.rmtree(tmp_dir, ignore_errors=True)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Record Light and/or Dark Mode Continuous Stacked Reading walkthrough video"
    )
    parser.add_argument("--base-url", default=DEFAULT_BASE_URL)
    parser.add_argument(
        "--theme",
        choices=["light", "dark", "both"],
        default="both",
        help="Theme(s) to record (default: both)",
    )
    parser.add_argument(
        "--lang",
        default="en",
        help="UI/content language code to record (default: en)",
    )
    args = parser.parse_args()

    if not shutil.which("ffmpeg"):
        print("ffmpeg not found", file=sys.stderr)
        return 1

    themes = ["light", "dark"] if args.theme == "both" else [args.theme]
    for theme in themes:
        record_stacked_for_theme(args.base_url, theme, lang=args.lang)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
