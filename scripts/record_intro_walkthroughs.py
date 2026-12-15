#!/usr/bin/env python3
"""
Record interactive app walkthrough videos for the Novel Navigator Introduction Page
using Playwright + ffmpeg.

Starts against a running local dev/preview server (default http://localhost:3000),
intercepts catalog/book API endpoints with rich Bible (Genesis, Psalms, Job,
Ecclesiastes) and classic literature (Hamlet, Pride and Prejudice, The Iliad,
Crime and Punishment, War and Peace, Frankenstein, The Divine Comedy) fixtures
so the REAL React application renders and animates authentically without needing
live S3/Firestore credentials, and outputs web-optimized H.264 MP4 clips into
`static-media/videos/intro/`.

Usage:
  python3 scripts/record_intro_walkthroughs.py --base-url http://localhost:3000
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

from playwright.sync_api import Page, Route, sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = REPO_ROOT / "static-media" / "videos" / "intro"

VIEWPORT = {"width": 1280, "height": 720}


def build_demo_catalog() -> dict[str, Any]:
    novels = [
        {
            "id": "genesis",
            "title": "Genesis",
            "author": "Traditional (King James Version)",
            "translatedBy": "King James Version",
            "year": "1611",
            "description": "The first book of the Bible, chronicling the Creation of the world, the Garden of Eden, Noah's Ark, and the journeys of the Patriarchs.",
            "coverImage": "/images/intro/genesis-book-menu.jpg",
            "accentColor": "#c9964a",
            "goodreadsRating": 4.42,
            "abridgedEstimate": "1 hour",
            "unabridgedEstimate": "3 hours",
            "originalPageLength": 152,
            "genre": ["Religious", "Epic"],
            "mood": ["reverent", "sweeping"],
            "allowedVersions": ["unabridged", "abridged"],
            "originalLanguage": "Biblical Hebrew",
            "originalLanguageCode": "he",
            "hasOriginalLanguageText": True,
            "sourceType": "public-domain",
            "available": True,
        },
        {
            "id": "book-of-psalms",
            "title": "The Book of Psalms",
            "author": "King David & Asaph",
            "translatedBy": "King James Version",
            "year": "1611",
            "description": "Sacred songs, laments, and hymns of praise and solace—from 'The Lord is my shepherd' to soaring songs of ascent.",
            "coverImage": "/images/covers/book-of-psalms.jpg",
            "accentColor": "#b88746",
            "goodreadsRating": 4.58,
            "abridgedEstimate": "1.5 hours",
            "unabridgedEstimate": "4 hours",
            "originalPageLength": 188,
            "genre": ["Religious", "Poetry"],
            "mood": ["contemplative", "lyrical"],
            "allowedVersions": ["unabridged", "abridged"],
            "originalLanguage": "Biblical Hebrew",
            "originalLanguageCode": "he",
            "hasOriginalLanguageText": True,
            "sourceType": "public-domain",
            "available": True,
        },
        {
            "id": "hamlet",
            "title": "Hamlet",
            "author": "William Shakespeare",
            "year": "1603",
            "description": "On the freezing battlements of Elsinore, Prince Hamlet confronts his father's ghost and the treacherous usurper upon Denmark's throne.",
            "coverImage": "/images/covers/macbeth.jpg",
            "accentColor": "#7c5cbf",
            "goodreadsRating": 4.03,
            "abridgedEstimate": "1.5 hours",
            "unabridgedEstimate": "3.5 hours",
            "originalPageLength": 144,
            "genre": ["Drama", "Tragedy"],
            "mood": ["brooding", "dramatic"],
            "allowedVersions": ["unabridged", "abridged"],
            "hasModernEnglish": True,
            "sourceType": "public-domain",
            "available": True,
        },
        {
            "id": "pride-prejudice",
            "title": "Pride and Prejudice",
            "author": "Jane Austen",
            "year": "1813",
            "description": "Elizabeth Bennet and Mr. Darcy navigate Regency ballrooms, sharp family wit, and the quiet dismantling of first impressions.",
            "coverImage": "/images/intro/pride-prejudice-stage.jpg",
            "accentColor": "#9d6b53",
            "goodreadsRating": 4.29,
            "abridgedEstimate": "4 hours",
            "unabridgedEstimate": "10 hours",
            "originalPageLength": 368,
            "genre": ["Fiction", "Romance"],
            "mood": ["witty", "warm"],
            "allowedVersions": ["unabridged", "abridged"],
            "sourceType": "public-domain",
            "available": True,
        },
        {
            "id": "job",
            "title": "The Book of Job",
            "author": "Wisdom Literature (KJV)",
            "year": "1611",
            "description": "A dramatic poetic dialogue on suffering, justice, and the voice from the whirlwind.",
            "coverImage": "/images/covers/job.jpg",
            "accentColor": "#8c6239",
            "goodreadsRating": 4.35,
            "unabridgedEstimate": "2 hours",
            "originalPageLength": 96,
            "genre": ["Religious", "Philosophy"],
            "allowedVersions": ["unabridged"],
            "sourceType": "public-domain",
            "available": True,
        },
        {
            "id": "ecclesiastes",
            "title": "Ecclesiastes",
            "author": "Qoheleth (KJV)",
            "year": "1611",
            "description": "A timeless meditation on time, labor, and meaning under the sun.",
            "coverImage": "/images/covers/ecclesiastes.jpg",
            "accentColor": "#a87c4f",
            "goodreadsRating": 4.49,
            "unabridgedEstimate": "45 mins",
            "originalPageLength": 42,
            "genre": ["Religious", "Philosophy"],
            "allowedVersions": ["unabridged"],
            "sourceType": "public-domain",
            "available": True,
        },
        {
            "id": "the-iliad",
            "title": "The Iliad",
            "author": "Homer",
            "year": "800 BCE",
            "description": "The wrath of Achilles and the final weeks of the siege of Troy.",
            "coverImage": "/images/covers/the-iliad.jpg",
            "accentColor": "#b85c38",
            "goodreadsRating": 3.91,
            "unabridgedEstimate": "12 hours",
            "originalPageLength": 480,
            "genre": ["Epic", "Poetry"],
            "allowedVersions": ["unabridged", "abridged"],
            "sourceType": "public-domain",
            "available": True,
        },
        {
            "id": "crime-punishment",
            "title": "Crime and Punishment",
            "author": "Fyodor Dostoevsky",
            "year": "1866",
            "description": "Raskolnikov's psychological descent and search for redemption in St. Petersburg.",
            "coverImage": "/images/covers/crime-punishment.jpg",
            "accentColor": "#6b4423",
            "goodreadsRating": 4.28,
            "unabridgedEstimate": "16 hours",
            "originalPageLength": 576,
            "genre": ["Fiction", "Philosophy"],
            "allowedVersions": ["unabridged", "abridged"],
            "sourceType": "public-domain",
            "available": True,
        },
        {
            "id": "war-and-peace",
            "title": "War and Peace",
            "author": "Leo Tolstoy",
            "year": "1869",
            "description": "Five aristocratic families swept across salons and battlefields during the Napoleonic era.",
            "coverImage": "/images/covers/war-and-peace.jpg",
            "accentColor": "#7a4b2a",
            "goodreadsRating": 4.16,
            "unabridgedEstimate": "32 hours",
            "originalPageLength": 1225,
            "genre": ["Fiction", "Historical"],
            "allowedVersions": ["unabridged", "abridged"],
            "sourceType": "public-domain",
            "available": True,
        },
        {
            "id": "frankenstein",
            "title": "Frankenstein",
            "author": "Mary Shelley",
            "year": "1818",
            "description": "Victor Frankenstein's ambition gives life to a creature searching for belonging across frozen wastes.",
            "coverImage": "/images/covers/frankenstein.jpg",
            "accentColor": "#4a6b6e",
            "goodreadsRating": 3.88,
            "unabridgedEstimate": "6 hours",
            "originalPageLength": 240,
            "genre": ["Fiction", "Gothic"],
            "allowedVersions": ["unabridged", "abridged"],
            "sourceType": "public-domain",
            "available": True,
        },
        {
            "id": "divine-comedy",
            "title": "The Divine Comedy",
            "author": "Dante Alighieri",
            "year": "1320",
            "description": "Guided by Virgil and Beatrice, Dante journeys through Inferno, Purgatorio, and Paradiso.",
            "coverImage": "/images/covers/divine-comedy.jpg",
            "accentColor": "#9b3b2c",
            "goodreadsRating": 4.09,
            "unabridgedEstimate": "14 hours",
            "originalPageLength": 512,
            "genre": ["Epic", "Poetry"],
            "allowedVersions": ["unabridged", "abridged"],
            "sourceType": "public-domain",
            "available": True,
        },
        {
            "id": "the-tempest",
            "title": "The Tempest",
            "author": "William Shakespeare",
            "year": "1611",
            "description": "Prospero conjures a storm on his enchanted island to reckon with betrayal and forgiveness.",
            "coverImage": "/images/covers/the-tempest.jpg",
            "accentColor": "#3e697a",
            "goodreadsRating": 3.82,
            "unabridgedEstimate": "2.5 hours",
            "originalPageLength": 108,
            "genre": ["Drama", "Fantasy"],
            "allowedVersions": ["unabridged"],
            "hasModernEnglish": True,
            "sourceType": "public-domain",
            "available": True,
        },
    ]

    page_counts = {
        n["id"]: {
            "abridgedPages": max(20, int(n.get("originalPageLength", 120) * 0.45)),
            "unabridgedPages": n.get("originalPageLength", 120),
            "abridgedDialogueCount": 120,
            "unabridgedDialogueCount": 320,
        }
        for n in novels
    }
    overviews = {n["id"]: n["description"] for n in novels}
    scores = {n["id"]: 99 - i * 3 for i, n in enumerate(novels)}

    return {
        "version": "demo-intro-v1",
        "novelsMetadata": novels,
        "novelPageCounts": page_counts,
        "novelShortOverviews": overviews,
        "greatestBooksScores": scores,
        "greatestAuthorsScores": {
            "William Shakespeare": 100,
            "Homer": 98,
            "Jane Austen": 96,
            "Fyodor Dostoevsky": 95,
            "Leo Tolstoy": 94,
            "Dante Alighieri": 93,
            "Mary Shelley": 90,
        },
    }


def build_demo_books() -> dict[str, dict[str, Any]]:
    genesis = {
        "characters": {
            "narrator": {
                "id": "narrator",
                "name": "Narrator",
                "color": "#d8a978",
                "description": "The solemn, poetic voice chronicling the Creation and early history of humanity.",
                "personality": "Measured, luminous, and timeless.",
                "significance": "Guides the reader through the opening verses of scripture.",
                "isMain": True,
                "voiceName": "Archivist (Deep Baritone)",
            },
            "voice_of_god": {
                "id": "voice_of_god",
                "name": "The Voice of Creation",
                "color": "#f5c978",
                "description": "The divine voice speaking light, firmament, and life into existence.",
                "personality": "Resonant, serene, and sovereign.",
                "significance": "Establishes the cadence of the six days of Creation.",
                "isMain": True,
                "voiceName": "Sovereign (Resonant)",
            },
        },
        "chapters": [
            {
                "id": 1,
                "title": "The Dawn of Creation and the Garden of Eden",
                "mood": "reverent",
                "scenes": [
                    {
                        "id": "gen-1-1",
                        "title": "Let There Be Light",
                        "background": "/images/intro/genesis-visual-light.jpg",
                        "backgroundDescription": "First golden rays breaking across primordial waters",
                        "dialogue": [
                            {
                                "text": "In the beginning God created the heaven and the earth.",
                                "originalLanguageText": "בְּרֵאשִׁית בָּרָא אֱלֹהִים אֵת הַשָּׁמַיִם וְאֵת הָאָרֶץ׃",
                                "emotion": "reverent",
                            },
                            {
                                "text": "And the earth was without form, and void; and darkness was upon the face of the deep. And the Spirit of God moved upon the face of the waters.",
                                "originalLanguageText": "וְהָאָרֶץ הָיְתָה תֹהוּ וָבֹהוּ וְחֹשֶׁךְ עַל־פְּנֵי תְהוֹם",
                                "emotion": "mysterious",
                            },
                            {
                                "characterId": "voice_of_god",
                                "text": "Let there be light.",
                                "originalLanguageText": "יְהִי אוֹר",
                                "emotion": "majestic",
                            },
                            {
                                "text": "And there was light. And God saw the light, that it was good: and God divided the light from the darkness.",
                                "originalLanguageText": "וַיְהִי־אוֹר׃ וַיַּרְא אֱלֹהִים אֶת־הָאוֹר כִּי־טוֹב",
                                "emotion": "radiant",
                            },
                        ],
                    },
                    {
                        "id": "gen-1-2",
                        "title": "The Garden Eastward in Eden",
                        "background": "/images/intro/genesis-visual-eden.jpg",
                        "backgroundDescription": "Lush valley rivers flowing beneath morning sunlight in Eden",
                        "dialogue": [
                            {
                                "text": "And the LORD God planted a garden eastward in Eden; and there he put the man whom he had formed.",
                                "originalLanguageText": "וַיִּטַּע יְהוָה אֱלֹהִים גַּן־בְּעֵדֶן מִקֶּדֶם",
                                "emotion": "peaceful",
                            },
                            {
                                "text": "And out of the ground made the LORD God to grow every tree that is pleasant to the sight, and good for food; the tree of life also in the midst of the garden.",
                                "emotion": "lush",
                            },
                            {
                                "text": "And a river went out of Eden to water the garden; and from thence it was parted, and became into four heads.",
                                "emotion": "flowing",
                            },
                            {
                                "text": "And the fourth river is Euphrates.",
                                "emotion": "calm",
                            },
                        ],
                    },
                ],
            }
        ],
    }

    hamlet = {
        "characters": {
            "marcellus": {
                "id": "marcellus",
                "name": "Marcellus",
                "color": "#a78bfa",
                "description": "An officer of the watch at Elsinore Castle who first witnesses the Ghost.",
                "personality": "Steadfast, observant, and loyal to Horatio and Hamlet.",
                "relationships": "Guards Elsinore alongside Bernardo; confides in Horatio.",
                "isMain": True,
                "voiceName": "Watchman (Crisp British)",
            },
            "horatio": {
                "id": "horatio",
                "name": "Horatio",
                "color": "#60a5fa",
                "description": "Hamlet's scholar friend from Wittenberg—skeptical, calm, and fiercely devoted.",
                "personality": "Rational, steady, and compassionate.",
                "relationships": "Closest confidant of Prince Hamlet.",
                "isMain": True,
                "voiceName": "Scholar (Warm Tenor)",
            },
            "hamlet": {
                "id": "hamlet",
                "name": "Prince Hamlet",
                "color": "#f59e0b",
                "description": "The melancholic Prince of Denmark, torn between grief, philosophy, and vengeance.",
                "personality": "Brilliant, introspective, and haunted.",
                "relationships": "Son of the late King Hamlet; nephew to Claudius.",
                "isMain": True,
                "voiceName": "Prince (Expressive)",
            },
        },
        "chapters": [
            {
                "id": 1,
                "title": "Apparition on the Freezing Battlements",
                "mood": "brooding",
                "scenes": [
                    {
                        "id": "ham-1-1",
                        "title": "Horatio's Skepticism Meets the Ghost",
                        "background": "/images/intro/hamlet-stage.jpg",
                        "dialogue": [
                            {
                                "characterId": "marcellus",
                                "text": "O, farewell, honest soldier: Who hath relieved you?",
                                "modernText": "Oh, goodbye, honest soldier: who relieved you?",
                                "emotion": "tense",
                            },
                            {
                                "characterId": "horatio",
                                "text": "Tush, tush, 'twill not appear.",
                                "modernText": "Nonsense, it won't appear tonight.",
                                "emotion": "skeptical",
                            },
                            {
                                "characterId": "marcellus",
                                "text": "Peace, break thee off; look, where it comes again!",
                                "modernText": "Quiet, stop talking—look, here it comes again!",
                                "emotion": "alarmed",
                            },
                            {
                                "characterId": "hamlet",
                                "text": "There are more things in heaven and earth, Horatio, than are dreamt of in your philosophy.",
                                "modernText": "There are far more mysteries in heaven and earth, Horatio, than your philosophy can ever imagine.",
                                "emotion": "contemplative",
                            },
                        ],
                    }
                ],
            }
        ],
    }

    pride = {
        "characters": {
            "elizabeth": {
                "id": "elizabeth",
                "name": "Elizabeth Bennet",
                "color": "#e5989b",
                "description": "The quick-witted second Bennet daughter, prized for her independence and sharp observation.",
                "personality": "Lively, perceptive, and spirited.",
                "relationships": "Sister to Jane Bennet; intellectual sparring partner of Mr. Darcy.",
                "isMain": True,
                "voiceName": "Elizabeth (Bright RP)",
            },
            "darcy": {
                "id": "darcy",
                "name": "Fitzwilliam Darcy",
                "color": "#6d9dc5",
                "description": "Master of Pemberley—reserved and proud in public, yet deeply loyal and principled.",
                "personality": "Guarded, exacting, and quietly honorable.",
                "relationships": "Close friend of Charles Bingley; drawn to Elizabeth Bennet.",
                "isMain": True,
                "voiceName": "Darcy (Composed Baritone)",
            },
        },
        "chapters": [
            {
                "id": 1,
                "title": "The Assembly at Meryton",
                "mood": "witty",
                "scenes": [
                    {
                        "id": "pp-1-1",
                        "title": "A Truth Universally Acknowledged",
                        "background": "/images/intro/pride-prejudice-stage.jpg",
                        "dialogue": [
                            {
                                "text": "It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.",
                                "emotion": "ironic",
                            },
                            {
                                "characterId": "darcy",
                                "text": "She is tolerable, but not handsome enough to tempt me; I am in no humour at present to give consequence to young ladies who are slighted by other men.",
                                "emotion": "aloof",
                            },
                            {
                                "characterId": "elizabeth",
                                "text": "I could easily forgive his pride, if he had not mortified mine.",
                                "emotion": "witty",
                            },
                        ],
                    }
                ],
            }
        ],
    }

    return {
        "genesis": genesis,
        "hamlet": hamlet,
        "pride-prejudice": pride,
    }


def install_demo_routes(page: Page, catalog: dict[str, Any], books: dict[str, dict[str, Any]]) -> None:
    def handle_api(route: Route) -> None:
        url = route.request.url
        if "/api/catalog/core" in url:
            route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps(catalog),
            )
            return
        if "/api/catalog/themes" in url:
            route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps(
                    {
                        "version": "demo-v1",
                        "novelThemes": {
                            "genesis": {
                                "default": "/images/intro/genesis-visual-light.jpg",
                                "eden": "/images/intro/genesis-visual-eden.jpg",
                            },
                            "hamlet": {
                                "default": "/images/intro/hamlet-stage.jpg",
                            },
                            "pride-prejudice": {
                                "default": "/images/intro/pride-prejudice-stage.jpg",
                            },
                        },
                    }
                ),
            )
            return
        if "/api/catalog/auxiliary" in url:
            route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps({"version": "demo-v1"}),
            )
            return
        if "/api/novels/" in url and "/data-bundle" in url:
            for book_id, payload in books.items():
                if f"/api/novels/{book_id}/data-bundle" in url:
                    route.fulfill(
                        status=200,
                        content_type="application/json",
                        body=json.dumps(payload),
                    )
                    return
            route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps(books["genesis"]),
            )
            return
        if "/api/inside-flap/" in url:
            route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps(
                    {
                        "premise": "Experience the complete, unabridged classic with atmospheric visual stages, full-cast voice narration, and interactive literary study tools.",
                    }
                ),
            )
            return
        if "/api/search" in url:
            route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps({"results": []}),
            )
            return
        route.continue_()

    page.route("**/api/**", handle_api)


def transcode_to_mp4(
    webm_path: Path,
    mp4_path: Path,
    poster_path: Path | None = None,
    trim_start_sec: float = 0.0,
) -> None:
    mp4_path.parent.mkdir(parents=True, exist_ok=True)
    cmd = ["ffmpeg", "-y"]
    if trim_start_sec > 0.1:
        cmd.extend(["-ss", f"{trim_start_sec:.2f}"])
    cmd.extend(
        [
            "-i",
            str(webm_path),
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "25",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            "-an",
            str(mp4_path),
        ]
    )
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if poster_path is not None:
        poster_cmd = [
            "ffmpeg",
            "-y",
            "-ss",
            "00:00:01.0",
            "-i",
            str(mp4_path),
            "-vframes",
            "1",
            "-q:v",
            "3",
            str(poster_path),
        ]
        subprocess.run(poster_cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def wait_for_app_ready(page: Page, selector: str, timeout_ms: int = 20000) -> None:
    page.wait_for_selector(selector, state="visible", timeout=timeout_ms)
    page.evaluate(
        """() => {
            if (window.__dismissColdSplash) window.__dismissColdSplash();
            const splash = document.getElementById('cold-splash');
            if (splash) splash.remove();
        }"""
    )
    page.wait_for_timeout(450)


def record_clip(
    browser: Any,
    name: str,
    base_url: str,
    catalog: dict[str, Any],
    books: dict[str, dict[str, Any]],
    action_fn: Any,
) -> Path:
    with tempfile.TemporaryDirectory() as tmpdir:
        context = browser.new_context(
            viewport=VIEWPORT,
            record_video_dir=tmpdir,
            record_video_size=VIEWPORT,
            color_scheme="dark",
        )
        t_start = time.monotonic()
        page = context.new_page()
        page.add_init_script(
            """
            localStorage.setItem('themePreference', 'dark');
            localStorage.setItem('novelNavigatorIntroSeen', '1');
            """
        )
        install_demo_routes(page, catalog, books)
        trim_sec = 0.0
        try:
            trim_sec = float(action_fn(page, base_url, t_start) or 0.0)
        finally:
            video = page.video
            context.close()
        webm_path = Path(video.path())
        mp4_path = OUT_DIR / f"{name}.mp4"
        poster_path = OUT_DIR / f"{name}-poster.jpg"
        transcode_to_mp4(webm_path, mp4_path, poster_path, trim_start_sec=trim_sec)
        size_kb = mp4_path.stat().st_size / 1024
        print(f"Recorded {mp4_path.name} ({size_kb:.1f} KB, trimmed {trim_sec:.1f}s)")
        return mp4_path


def clip_library_discovery(page: Page, base_url: str, t_start: float) -> float:
    page.goto(f"{base_url}/", wait_until="domcontentloaded")
    wait_for_app_ready(page, "text=Available Novels")
    trim_sec = max(0.0, time.monotonic() - t_start)
    page.wait_for_timeout(2400)

    # Smoothly scroll down to showcase Bible & Classic Literature covers
    page.mouse.wheel(0, 260)
    page.wait_for_timeout(1600)

    # Switch to Covers view
    covers_btn = page.get_by_role("button", name="Covers")
    if covers_btn.count() > 0:
        covers_btn.first.click()
        page.wait_for_timeout(2200)

    # Scroll back up and open Universal Library Search
    page.mouse.wheel(0, -300)
    page.wait_for_timeout(800)
    search_input = page.locator("input[placeholder*='Search'], button:has-text('Search books')")
    if search_input.count() > 0:
        search_input.first.click()
        page.wait_for_timeout(900)
        modal_input = page.locator("input[type='search'], input[type='text']").last
        if modal_input.is_visible():
            modal_input.type("Genesis", delay=85)
            page.wait_for_timeout(2000)
        page.keyboard.press("Escape")
        page.wait_for_timeout(600)

    # Open Genesis Title Page
    page.goto(f"{base_url}/book/genesis", wait_until="domcontentloaded")
    wait_for_app_ready(page, "text=Genesis")
    page.wait_for_timeout(3000)
    return trim_sec


def clip_genesis_visual_stage(page: Page, base_url: str, t_start: float) -> float:
    # Scene 2 skips the auto-injected chapter title card and opens directly on "Let There Be Light"
    page.goto(
        f"{base_url}/read/genesis/1/2/1?mode=visual&version=unabridged",
        wait_until="domcontentloaded",
    )
    wait_for_app_ready(page, "button:has-text('Next')")
    trim_sec = max(0.0, time.monotonic() - t_start)
    page.wait_for_timeout(2600)

    # Step through Genesis Chapter 1 verses into Scene 3: The Garden Eastward in Eden
    next_btn = page.get_by_role("button", name="Next")
    for _ in range(4):
        if next_btn.count() > 0 and next_btn.first.is_visible():
            next_btn.first.click()
        else:
            page.keyboard.press("ArrowRight")
        page.wait_for_timeout(2200)

    # Switch to Stacked View (Book View)
    stacked_btn = page.locator("button:has-text('Stacked View'), button:has-text('Book View')")
    if stacked_btn.count() > 0 and stacked_btn.first.is_visible():
        stacked_btn.first.click()
        page.wait_for_timeout(2600)
        page.mouse.wheel(0, 220)
        page.wait_for_timeout(1800)
    return trim_sec


def clip_hamlet_modern_english(page: Page, base_url: str, t_start: float) -> float:
    page.goto(
        f"{base_url}/read/hamlet/1/2/1?mode=visual&version=unabridged",
        wait_until="domcontentloaded",
    )
    wait_for_app_ready(page, "button:has-text('Next')")
    trim_sec = max(0.0, time.monotonic() - t_start)
    page.wait_for_timeout(2200)

    # Toggle Modern English sidebar if available
    modern_btn = page.locator("button:has-text('Modern'), button[title*='Modern']")
    if modern_btn.count() > 0 and modern_btn.first.is_visible():
        modern_btn.first.click()
        page.wait_for_timeout(2200)

    # Advance through Hamlet lines
    next_btn = page.get_by_role("button", name="Next")
    for _ in range(2):
        if next_btn.count() > 0 and next_btn.first.is_visible():
            next_btn.first.click()
        else:
            page.keyboard.press("ArrowRight")
        page.wait_for_timeout(2200)

    # Open Language selector to showcase 15 supported languages
    lang_btn = page.locator("button:has-text('EN'), button[aria-label*='Language']")
    if lang_btn.count() > 0 and lang_btn.first.is_visible():
        lang_btn.first.click()
        page.wait_for_timeout(2600)
        page.keyboard.press("Escape")
        page.wait_for_timeout(800)
    return trim_sec


def clip_study_and_offline(page: Page, base_url: str, t_start: float) -> float:
    page.goto(
        f"{base_url}/read/pride-prejudice/1/2/1?mode=visual&version=unabridged",
        wait_until="domcontentloaded",
    )
    wait_for_app_ready(page, "button:has-text('Next')")
    trim_sec = max(0.0, time.monotonic() - t_start)
    page.wait_for_timeout(2200)

    # Open Settings modal to show typography, reading speed, and themes
    settings_btn = page.locator("button[aria-label*='Settings'], button[title*='Settings']")
    if settings_btn.count() > 0 and settings_btn.first.is_visible():
        settings_btn.first.click()
        page.wait_for_timeout(2200)
        page.mouse.wheel(0, 260)
        page.wait_for_timeout(1600)
        page.keyboard.press("Escape")
        page.wait_for_timeout(800)

    # Open Companion modal
    companion_btn = page.locator("button:has-text('Companion'), button[title*='Companion']")
    if companion_btn.count() > 0 and companion_btn.first.is_visible():
        companion_btn.first.click()
        page.wait_for_timeout(2200)
        page.keyboard.press("Escape")
        page.wait_for_timeout(700)

    # Return to Landing Page and open Offline Library modal
    page.goto(f"{base_url}/", wait_until="domcontentloaded")
    wait_for_app_ready(page, "text=Available Novels")
    page.wait_for_timeout(900)
    offline_btn = page.locator("button[aria-label*='Offline'], button[title*='Offline']")
    if offline_btn.count() > 0 and offline_btn.first.is_visible():
        offline_btn.first.click()
        page.wait_for_timeout(2600)
    return trim_sec


def main() -> int:
    parser = argparse.ArgumentParser(description="Record Novel Navigator intro walkthrough videos")
    parser.add_argument("--base-url", default="http://localhost:3000")
    args = parser.parse_args()

    if not shutil.which("ffmpeg"):
        print("Error: ffmpeg is required to transcode recordings to MP4.", file=sys.stderr)
        return 1

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    catalog = build_demo_catalog()
    books = build_demo_books()

    with sync_playwright() as p:
        executable = shutil.which("google-chrome") or shutil.which("chromium")
        browser = p.chromium.launch(
            headless=True,
            executable_path=executable if executable else None,
            args=["--no-sandbox", "--disable-gpu"],
        )
        try:
            # Warm up Vite module compilation before recording
            warm_ctx = browser.new_context(viewport=VIEWPORT, color_scheme="dark")
            warm_page = warm_ctx.new_page()
            install_demo_routes(warm_page, catalog, books)
            warm_page.goto(f"{args.base_url}/", wait_until="domcontentloaded")
            try:
                wait_for_app_ready(warm_page, "text=Available Novels", timeout_ms=25000)
            except Exception:
                pass
            warm_ctx.close()

            record_clip(browser, "library-discovery", args.base_url, catalog, books, clip_library_discovery)
            record_clip(browser, "genesis-visual-stage", args.base_url, catalog, books, clip_genesis_visual_stage)
            record_clip(browser, "hamlet-modern-english", args.base_url, catalog, books, clip_hamlet_modern_english)
            record_clip(browser, "study-and-offline", args.base_url, catalog, books, clip_study_and_offline)
        finally:
            browser.close()

    print(f"All walkthrough videos saved to {OUT_DIR}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
