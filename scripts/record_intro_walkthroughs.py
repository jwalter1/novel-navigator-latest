#!/usr/bin/env python3
"""
Record Light Mode interactive app walkthrough videos and crisp screenshots for
the Novel Navigator Introduction Page using Playwright + ffmpeg.

Captures 5 H.264 MP4 walkthrough clips into `static-media/videos/intro/` and
10 Light Mode screenshots into `static-media/images/intro/`:
  1. library-discovery.mp4         — Library, Interactive Flip Covers (hovered!), Universal Search, Genesis Title Page
  2. genesis-visual-stage.mp4      — Genesis Visual Stage & Stacked Reading View (Book View)
  3. hamlet-modern-english.mp4     — Hamlet Visual Stage (Elsinore backdrop), Modern English & 16 Languages (incl. Greek)
  4. characters-dossier-and-map.mp4 — Dramatis Personae Character Dossier & Character Relationship Map
  5. study-and-offline.mp4         — Pride & Prejudice Stage (Pemberley backdrop), Settings, Companion & Offline Library

Usage:
  python3 scripts/record_intro_walkthroughs.py --base-url http://localhost:3000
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

from playwright.sync_api import Page, Route, sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent
VIDEO_OUT_DIR = REPO_ROOT / "static-media" / "videos" / "intro"
IMAGE_OUT_DIR = REPO_ROOT / "static-media" / "images" / "intro"

VIEWPORT = {"width": 1280, "height": 720}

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
localStorage.setItem('novelNavigatorIntroSeen', '1');
localStorage.setItem('novel_navigator_guest_tour_dismissed_v1', '1');
try {{
  if (document.documentElement) {{
    document.documentElement.classList.{class_op}('dark');
  }}
}} catch (e) {{}}
"""


def resolve_out_dir(base: Path, theme: str, lang: str = "en") -> Path:
    lang_base = base if lang == "en" else base / lang
    return lang_base / "dark" if theme == "dark" else lang_base


def build_demo_catalog() -> dict[str, Any]:
    novels = [
        {
            "id": "genesis",
            "title": "Genesis",
            "author": "Traditional (King James Version)",
            "translatedBy": "King James Version",
            "year": "1611",
            "description": "The first book of the Bible, chronicling the Creation of the world, the Garden of Eden, Noah's Ark, and the journeys of the Patriarchs.",
            "coverImage": "/images/covers/book-of-psalms.jpg",
            "accentColor": "#9d6b34",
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
            "coverImage": "/images/covers/frankenstein.jpg",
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
        "version": "demo-intro-light-v2",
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
        },
    }


def build_demo_books() -> dict[str, dict[str, Any]]:
    genesis = {
        "characters": {
            "narrator": {
                "id": "narrator",
                "name": "Narrator",
                "color": "#9d6b34",
                "description": "The solemn, poetic voice chronicling the Creation and early history of humanity.",
                "personality": "Measured, luminous, and timeless.",
                "relationships": "Guides the reader across all generations from Adam and Eve to Noah and Abraham.",
                "significance": "Frames the opening verses of scripture with reverent cadence.",
                "isMain": True,
                "voiceName": "Archivist (Deep Baritone)",
            },
            "voice_of_god": {
                "id": "voice_of_god",
                "name": "The Voice of Creation",
                "color": "#c98a2c",
                "description": "The sovereign voice speaking light, firmament, seas, and living creatures into being.",
                "personality": "Resonant, serene, and commanding.",
                "relationships": "Creator of heaven, earth, and humanity in the Garden of Eden.",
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
            "hamlet": {
                "id": "hamlet",
                "name": "Prince Hamlet",
                "color": "#b45309",
                "description": "The melancholic Prince of Denmark, a scholar of Wittenberg summoned home by his father's sudden death and his mother's hasty remarriage.",
                "personality": "Brilliant, introspective, fiercely ironic, and haunted by moral doubt.",
                "relationships": "Son of Queen Gertrude and the late King Hamlet; nephew and adversary to King Claudius; devoted confidant of Horatio; beloved of Ophelia.",
                "significance": "Center of the tragedy—his hesitation and philosophical inquiry drive every scene at Elsinore.",
                "isMain": True,
                "voiceName": "Prince (Expressive Tenor)",
            },
            "horatio": {
                "id": "horatio",
                "name": "Horatio",
                "color": "#2563eb",
                "description": "Prince Hamlet's steadfast scholar friend from Wittenberg—calm, skeptical, and incorruptibly loyal.",
                "personality": "Rational, composed, compassionate, and grounded.",
                "relationships": "Closest friend and confidant of Prince Hamlet; trusted by Marcellus on the watch.",
                "significance": "Serves as the audience's moral compass and survives to tell Hamlet's true story.",
                "isMain": True,
                "voiceName": "Scholar (Warm Baritone)",
            },
            "ophelia": {
                "id": "ophelia",
                "name": "Ophelia",
                "color": "#db2777",
                "description": "Polonius's gentle, perceptive daughter caught between her love for Prince Hamlet and her obedience to the Danish court.",
                "personality": "Tender, musical, dutiful, and deeply wounded by Elsinore's deceit.",
                "relationships": "Beloved of Prince Hamlet; sister to Laertes; daughter of Polonius.",
                "significance": "Embodies the innocent collateral cost of court intrigue and Hamlet's feigned madness.",
                "isMain": True,
                "voiceName": "Ophelia (Lyrical Soprano)",
            },
            "claudius": {
                "id": "claudius",
                "name": "King Claudius",
                "color": "#991b1b",
                "description": "Hamlet's uncle and the smooth-spoken new King of Denmark, who seized both crown and queen through secret fratricide.",
                "personality": "Calculating, diplomatic, ambitious, and quietly tormented by guilt.",
                "relationships": "Husband to Queen Gertrude; uncle and rival to Prince Hamlet; ruler over Polonius and the court.",
                "significance": "The usurper whose hidden crime sets the entire tragedy in motion.",
                "isMain": True,
                "voiceName": "King (Commanding Bass)",
            },
            "gertrude": {
                "id": "gertrude",
                "name": "Queen Gertrude",
                "color": "#7c3aed",
                "description": "Queen of Denmark and Hamlet's mother, whose swift marriage to King Claudius fractures her bond with her son.",
                "personality": "Gracious, affectionate, pragmatic, and conflicted.",
                "relationships": "Mother of Prince Hamlet; wife to King Claudius; fond of Ophelia.",
                "significance": "Stands at the emotional fault line between Prince Hamlet and King Claudius.",
                "isMain": True,
                "voiceName": "Queen (Regal Alto)",
            },
            "marcellus": {
                "id": "marcellus",
                "name": "Marcellus",
                "color": "#0d9488",
                "description": "A vigilant officer of the Elsinore watch who summons Horatio to witness the midnight apparition.",
                "personality": "Steadfast, observant, and deeply loyal to Denmark.",
                "relationships": "Guards the battlements alongside Horatio and brings word to Prince Hamlet.",
                "significance": "Voices the play's famous warning that 'something is rotten in the state of Denmark.'",
                "isMain": True,
                "voiceName": "Watchman (Crisp British)",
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
                        "background": "/images/intro/backdrops/hamlet-elsinore.jpg",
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
                            {
                                "characterId": "ophelia",
                                "text": "My lord, I have remembrances of yours, that I have longed long to re-deliver.",
                                "modernText": "My lord, I have keepsakes from you that I have long wanted to return.",
                                "emotion": "sorrowful",
                            },
                            {
                                "characterId": "claudius",
                                "text": "Though yet of Hamlet our dear brother's death the memory be green, we with wisest sorrow think on him.",
                                "modernText": "Although the memory of our dear brother Hamlet's death is still fresh, we remember him with measured grief.",
                                "emotion": "calculating",
                            },
                            {
                                "characterId": "gertrude",
                                "text": "Good Hamlet, cast thy nighted colour off, and let thine eye look like a friend on Denmark.",
                                "modernText": "Dear Hamlet, put aside your dark mourning clothes and look kindly upon the King of Denmark.",
                                "emotion": "pleading",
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
                "color": "#be185d",
                "description": "The quick-witted second Bennet daughter, prized for her independence and sharp observation.",
                "personality": "Lively, perceptive, and spirited.",
                "relationships": "Devoted sister to Jane Bennet; intellectual sparring partner of Fitzwilliam Darcy.",
                "isMain": True,
                "voiceName": "Elizabeth (Bright RP)",
            },
            "darcy": {
                "id": "darcy",
                "name": "Fitzwilliam Darcy",
                "color": "#1d4ed8",
                "description": "Master of Pemberley—reserved and proud in public, yet deeply loyal and principled.",
                "personality": "Guarded, exacting, and quietly honorable.",
                "relationships": "Close friend of Charles Bingley; drawn irresistibly to Elizabeth Bennet.",
                "isMain": True,
                "voiceName": "Darcy (Composed Baritone)",
            },
            "jane": {
                "id": "jane",
                "name": "Jane Bennet",
                "color": "#047857",
                "description": "The eldest Bennet sister, admired across Hertfordshire for her warmth and charitable spirit.",
                "personality": "Gentle, optimistic, and poised.",
                "relationships": "Beloved sister of Elizabeth Bennet; courted by Charles Bingley.",
                "isMain": True,
                "voiceName": "Jane (Warm Alto)",
            },
        },
        "chapters": [
            {
                "id": 1,
                "title": "The Assembly at Meryton & Pemberley",
                "mood": "witty",
                "scenes": [
                    {
                        "id": "pp-1-1",
                        "title": "A Truth Universally Acknowledged",
                        "background": "/images/intro/backdrops/pride-pemberley.jpg",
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
                            {
                                "characterId": "jane",
                                "text": "You are too severe, Lizzy; Mr. Darcy may only be reserved among strangers.",
                                "emotion": "gentle",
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
            route.fulfill(status=200, content_type="application/json", body=json.dumps(catalog))
            return
        if "/api/catalog/themes" in url:
            route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps(
                    {
                        "version": "demo-light-v2",
                        "novelThemes": {
                            "genesis": {
                                "default": "/images/intro/genesis-visual-light.jpg",
                                "eden": "/images/intro/genesis-visual-eden.jpg",
                            },
                            "hamlet": {
                                "default": "/images/intro/backdrops/hamlet-elsinore.jpg",
                            },
                            "pride-prejudice": {
                                "default": "/images/intro/backdrops/pride-pemberley.jpg",
                            },
                        },
                    }
                ),
            )
            return
        if "/api/catalog/auxiliary" in url:
            route.fulfill(status=200, content_type="application/json", body=json.dumps({"version": "demo-v2"}))
            return
        if "/api/novels/" in url and "/data-bundle" in url:
            for book_id, payload in books.items():
                if f"/api/novels/{book_id}/data-bundle" in url:
                    route.fulfill(status=200, content_type="application/json", body=json.dumps(payload))
                    return
            route.fulfill(status=200, content_type="application/json", body=json.dumps(books["genesis"]))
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
            route.fulfill(status=200, content_type="application/json", body=json.dumps({"results": []}))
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


def wait_for_translation_settled(page: Page, lang: str, timeout_ms: int = 8000) -> None:
    if lang == "en":
        return
    try:
        page.wait_for_selector("button:has-text('Traduciendo')", state="hidden", timeout=timeout_ms)
    except Exception:
        pass
    page.wait_for_timeout(800)


def wait_for_app_ready(
    page: Page, selector: str, theme: str = "light", timeout_ms: int = 20000
) -> None:
    page.wait_for_selector(selector, state="visible", timeout=timeout_ms)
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
    page.wait_for_timeout(450)


def save_still(page: Page, filename: str, theme: str = "light", lang: str = "en") -> None:
    out_dir = resolve_out_dir(IMAGE_OUT_DIR, theme, lang)
    out_dir.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(out_dir / filename), type="jpeg", quality=88)


def record_clip(
    browser: Any,
    name: str,
    base_url: str,
    catalog: dict[str, Any],
    books: dict[str, dict[str, Any]],
    action_fn: Any,
    theme: str = "light",
    lang: str = "en",
) -> Path:
    locale = "es-ES" if lang == "es" else "en-US"
    with tempfile.TemporaryDirectory() as tmpdir:
        context = browser.new_context(
            viewport=VIEWPORT,
            record_video_dir=tmpdir,
            record_video_size=VIEWPORT,
            color_scheme=theme,
            locale=locale,
        )
        t_start = time.monotonic()
        page = context.new_page()
        page.add_init_script(make_init_script(theme, lang))
        install_demo_routes(page, catalog, books)
        trim_sec = 0.0
        try:
            trim_sec = float(action_fn(page, base_url, t_start, theme, lang) or 0.0)
        finally:
            video = page.video
            context.close()
        webm_path = Path(video.path())
        out_dir = resolve_out_dir(VIDEO_OUT_DIR, theme, lang)
        out_dir.mkdir(parents=True, exist_ok=True)
        mp4_path = out_dir / f"{name}.mp4"
        poster_path = out_dir / f"{name}-poster.jpg"
        transcode_to_mp4(webm_path, mp4_path, poster_path, trim_start_sec=trim_sec)
        size_kb = mp4_path.stat().st_size / 1024
        print(f"Recorded [{lang}/{theme}] {mp4_path.name} ({size_kb:.1f} KB, trimmed {trim_sec:.1f}s)")
        return mp4_path


def clip_library_discovery(page: Page, base_url: str, t_start: float, theme: str, lang: str = "en") -> float:
    page.goto(f"{base_url}/", wait_until="domcontentloaded")
    wait_for_app_ready(page, "text=/Available Novels|Novelas disponibles/", theme)
    trim_sec = max(0.0, time.monotonic() - t_start)
    page.wait_for_timeout(2000 if lang != "en" else 1400)

    # Capture progress-tracking screenshot (landing page with progress / Currently Reading shelf)
    save_still(page, "progress-tracking.jpg", theme, lang)

    # Switch to Covers view so interactive 3D flip cards appear
    covers_btn = page.locator("button:text-is('Covers'), button:text-is('Portadas')")
    if covers_btn.count() > 0:
        covers_btn.first.click()
        page.wait_for_timeout(1200)

    # Scroll covers nicely into view
    page.mouse.wheel(0, 260)
    page.wait_for_timeout(1000)

    # Hover first cover card to trigger REAL 3D interactive flip!
    flip_cards = page.locator(".book-cover-flip-scene")
    if flip_cards.count() > 0:
        flip_cards.nth(0).hover()
        page.wait_for_timeout(2400)
        save_still(page, "library-gallery.jpg", theme, lang)
    if flip_cards.count() > 1:
        flip_cards.nth(1).hover()
        page.wait_for_timeout(2400)
    # Move mouse away to show smooth flip-back
    page.mouse.move(40, 40)
    page.wait_for_timeout(800)

    # Scroll back up and open Universal Library Search
    page.mouse.wheel(0, -320)
    page.wait_for_timeout(700)
    search_btn = page.locator(
        "input[placeholder*='Search'], button:has-text('Search books'), "
        "input[placeholder*='Buscar'], button:has-text('Buscar')"
    )
    if search_btn.count() > 0:
        search_btn.first.click()
        page.wait_for_timeout(800)
        modal_input = page.locator("input[type='search'], input[type='text']").last
        if modal_input.is_visible():
            modal_input.type("Génesis" if lang == "es" else "Genesis", delay=80)
            page.wait_for_timeout(1800)
            save_still(page, "library-search.jpg", theme, lang)
        page.keyboard.press("Escape")
        page.wait_for_timeout(500)

    # Open Genesis Title Page
    page.goto(f"{base_url}/book/genesis", wait_until="domcontentloaded")
    wait_for_app_ready(page, "text=/Genesis|Génesis/", theme)
    page.wait_for_timeout(2200 if lang != "en" else 1800)
    save_still(page, "genesis-book-menu.jpg", theme, lang)
    page.wait_for_timeout(1000)
    return trim_sec


def clip_genesis_visual_stage(page: Page, base_url: str, t_start: float, theme: str, lang: str = "en") -> float:
    # Scene 2 opens directly on "Let There Be Light"
    page.goto(
        f"{base_url}/read/genesis/1/2/1?mode=visual&version=unabridged",
        wait_until="domcontentloaded",
    )
    wait_for_app_ready(page, "button:has-text('Next'), button:has-text('Siguiente')", theme)
    wait_for_translation_settled(page, lang)
    trim_sec = max(0.0, time.monotonic() - t_start)
    page.wait_for_timeout(1600)
    save_still(page, "genesis-visual-light.jpg", theme, lang)

    # Step through Genesis Chapter 1 verses into Scene 3: Garden Eastward in Eden
    next_btn = page.locator("button:has-text('Next'), button:has-text('Siguiente')")
    for idx in range(4):
        if next_btn.count() > 0 and next_btn.first.is_visible():
            next_btn.first.click()
        else:
            page.keyboard.press("ArrowRight")
        page.wait_for_timeout(1500)
        if idx == 3:
            wait_for_translation_settled(page, lang, timeout_ms=5000)
            save_still(page, "genesis-visual-eden.jpg", theme, lang)

    # Open Stacked Reading View (Book View) directly and spend generous time showcasing it!
    page.goto(
        f"{base_url}/read/genesis/1/2/1?mode=stacked&version=unabridged",
        wait_until="domcontentloaded",
    )
    wait_for_app_ready(page, "text=/In the beginning|En el principio/", theme)
    wait_for_translation_settled(page, lang)
    page.wait_for_timeout(1400)
    save_still(page, "stacked-reading-view.jpg", theme, lang)
    page.mouse.wheel(0, 260)
    page.wait_for_timeout(2000)
    page.mouse.wheel(0, 260)
    page.wait_for_timeout(2000)
    return trim_sec


def clip_hamlet_modern_english(page: Page, base_url: str, t_start: float, theme: str, lang: str = "en") -> float:
    page.goto(
        f"{base_url}/read/hamlet/1/2/1?mode=visual&version=unabridged",
        wait_until="domcontentloaded",
    )
    wait_for_app_ready(page, "button:has-text('Next'), button:has-text('Siguiente')", theme)
    wait_for_translation_settled(page, lang)
    trim_sec = max(0.0, time.monotonic() - t_start)
    page.wait_for_timeout(1400)

    # Ensure Modern English sidebar is visible and capture Hamlet stage screenshot
    modern_btn = page.locator(
        "button:has-text('Modern'), button[title*='Modern'], "
        "button:has-text('Moderno'), button[title*='Moderno']"
    )
    if modern_btn.count() > 0 and modern_btn.first.is_visible():
        if page.locator("text=/THIS PASSAGE|ESTE PASAJE/").count() == 0:
            modern_btn.first.click()
            page.wait_for_timeout(1600)
    save_still(page, "hamlet-stage.jpg", theme, lang)
    page.wait_for_timeout(1800)

    # Advance through Hamlet lines to show synced Modern English updates
    next_btn = page.locator("button:has-text('Next'), button:has-text('Siguiente')")
    for _ in range(3):
        if next_btn.count() > 0 and next_btn.first.is_visible():
            next_btn.first.click()
        else:
            page.keyboard.press("ArrowRight")
        page.wait_for_timeout(1900)

    # Open Language selector to showcase all 16 languages (with Spanish active when lang='es')
    lang_btn = page.locator(
        f"button:has-text('{lang.upper()}'), button:has-text('EN'), button:has-text('ES'), "
        "button[aria-label*='Language'], button[aria-label*='idioma'], button[aria-label*='Idioma']"
    )
    if lang_btn.count() > 0 and lang_btn.first.is_visible():
        lang_btn.first.click()
        page.wait_for_timeout(2600)
        page.keyboard.press("Escape")
        page.wait_for_timeout(600)
    return trim_sec


def clip_characters_dossier_and_map(page: Page, base_url: str, t_start: float, theme: str, lang: str = "en") -> float:
    page.goto(f"{base_url}/book/hamlet", wait_until="domcontentloaded")
    wait_for_app_ready(page, "text=/Hamlet/", theme)
    trim_sec = max(0.0, time.monotonic() - t_start)
    page.wait_for_timeout(1600 if lang != "en" else 1400)

    # Open Dramatis Personae (Character Dossier) — handle localized button labels
    dp_btn = page.locator(
        "button:has-text('Dramatis Personae'), button:has-text('Personajes'), "
        "button:has-text('Elenco'), button:has-text('Reparto')"
    )
    if dp_btn.count() == 0:
        page.mouse.wheel(0, 420)
        page.wait_for_timeout(700)
        dp_btn = page.locator(
            "button:has-text('Dramatis Personae'), button:has-text('Personajes'), "
            "button:has-text('Elenco'), button:has-text('Reparto')"
        )
    if dp_btn.count() > 0:
        try:
            dp_btn.first.scroll_into_view_if_needed(timeout=4000)
        except Exception:
            pass
        dp_btn.first.click()
        page.wait_for_timeout(1800)

        # Click Prince Hamlet to display full dossier
        hamlet_item = page.locator("button:has-text('Prince Hamlet'), button:has-text('Príncipe Hamlet')").first
        if hamlet_item.count() > 0 and hamlet_item.is_visible():
            hamlet_item.click()
            page.wait_for_timeout(1800 if lang != "en" else 1600)
            save_still(page, "character-dossier.jpg", theme, lang)

        # Click Ophelia & King Claudius to show switching dossiers
        ophelia_item = page.locator("button:has-text('Ophelia'), button:has-text('Ofelia')").first
        if ophelia_item.count() > 0 and ophelia_item.is_visible():
            ophelia_item.click()
            page.wait_for_timeout(1800)

        claudius_item = page.locator("button:has-text('King Claudius'), button:has-text('Rey Claudio')").first
        if claudius_item.count() > 0 and claudius_item.is_visible():
            claudius_item.click()
            page.wait_for_timeout(1800)

        # Switch directly to Character Relationship Map from inside Dramatis Personae!
        map_btn = page.locator("button:has-text('Relationship Map'), button:has-text('Mapa de relaciones')").last
        if map_btn.count() > 0 and map_btn.is_visible():
            map_btn.click()
            page.wait_for_timeout(2400)
            save_still(page, "relationship-map.jpg", theme, lang)
            svg_nodes = page.locator("svg g[role='button'], svg circle, button:has-text('Prince Hamlet')")
            if svg_nodes.count() > 0:
                try:
                    svg_nodes.first.click(force=True)
                except Exception:
                    pass
            page.wait_for_timeout(2400)
    return trim_sec


def clip_study_and_offline(page: Page, base_url: str, t_start: float, theme: str, lang: str = "en") -> float:
    page.goto(
        f"{base_url}/read/pride-prejudice/1/2/1?mode=visual&version=unabridged",
        wait_until="domcontentloaded",
    )
    wait_for_app_ready(page, "button:has-text('Next'), button:has-text('Siguiente')", theme)
    wait_for_translation_settled(page, lang)
    trim_sec = max(0.0, time.monotonic() - t_start)
    page.wait_for_timeout(1400)
    save_still(page, "pride-prejudice-stage.jpg", theme, lang)
    page.wait_for_timeout(1400)

    # Open Settings modal to show typography, reading speed, Language (Español!), and Light/Dark themes
    settings_btn = page.locator(
        "button[aria-label*='Settings'], button[title*='Settings'], "
        "button[aria-label*='Configuración'], button[title*='Configuración']"
    )
    if settings_btn.count() > 0 and settings_btn.first.is_visible():
        settings_btn.first.click()
        page.wait_for_timeout(2200)
        page.mouse.wheel(0, 260)
        page.wait_for_timeout(1500)
        page.keyboard.press("Escape")
        page.wait_for_timeout(700)

    # Open Companion modal
    companion_btn = page.locator(
        "button:has-text('Companion'), button[title*='Companion'], "
        "button:has-text('Compañero'), button[title*='Compañero']"
    )
    if companion_btn.count() > 0 and companion_btn.first.is_visible():
        companion_btn.first.click()
        page.wait_for_timeout(2000)
        page.keyboard.press("Escape")
        page.wait_for_timeout(600)

    # Return to Landing Page and open Offline Library modal
    page.goto(f"{base_url}/", wait_until="domcontentloaded")
    wait_for_app_ready(page, "text=/Available Novels|Novelas disponibles/", theme)
    page.wait_for_timeout(800)
    offline_btn = page.locator(
        "button[aria-label*='Offline'], button[title*='Offline'], "
        "button[aria-label*='sin conexión'], button[title*='sin conexión']"
    )
    if offline_btn.count() > 0 and offline_btn.first.is_visible():
        offline_btn.first.click()
        page.wait_for_timeout(2400)
    return trim_sec


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Record Light and/or Dark Mode Novel Navigator intro walkthrough videos and screenshots"
    )
    parser.add_argument("--base-url", default="http://localhost:3000")
    parser.add_argument("--only", default="", help="Comma-separated list of clip names to record")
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
        print("Error: ffmpeg is required to transcode recordings to MP4.", file=sys.stderr)
        return 1

    lang = args.lang.strip().lower() or "en"
    VIDEO_OUT_DIR.mkdir(parents=True, exist_ok=True)
    IMAGE_OUT_DIR.mkdir(parents=True, exist_ok=True)
    catalog = build_demo_catalog()
    books = build_demo_books()
    only_set = {s.strip() for s in args.only.split(",") if s.strip()}
    themes = ["light", "dark"] if args.theme == "both" else [args.theme]

    clips = [
        ("library-discovery", clip_library_discovery),
        ("genesis-visual-stage", clip_genesis_visual_stage),
        ("hamlet-modern-english", clip_hamlet_modern_english),
        ("characters-dossier-and-map", clip_characters_dossier_and_map),
        ("study-and-offline", clip_study_and_offline),
    ]

    with sync_playwright() as p:
        executable = shutil.which("google-chrome") or shutil.which("chromium")
        browser = p.chromium.launch(
            headless=True,
            executable_path=executable if executable else None,
            args=["--no-sandbox", "--disable-gpu"],
        )
        try:
            # Warm up Vite module compilation before recording
            warm_ctx = browser.new_context(
                viewport=VIEWPORT,
                color_scheme=themes[0],
                locale="es-ES" if lang == "es" else "en-US",
            )
            warm_page = warm_ctx.new_page()
            warm_page.add_init_script(make_init_script(themes[0], lang))
            install_demo_routes(warm_page, catalog, books)
            warm_page.goto(f"{args.base_url}/", wait_until="domcontentloaded")
            try:
                wait_for_app_ready(warm_page, "text=/Available Novels|Novelas disponibles/", themes[0], timeout_ms=25000)
            except Exception:
                pass
            warm_ctx.close()

            for theme in themes:
                for clip_name, clip_fn in clips:
                    if only_set and clip_name not in only_set:
                        continue
                    record_clip(browser, clip_name, args.base_url, catalog, books, clip_fn, theme=theme, lang=lang)
        finally:
            browser.close()

    print(f"Walkthrough videos ({lang}: {', '.join(themes)}) saved to {VIDEO_OUT_DIR if lang == 'en' else VIDEO_OUT_DIR / lang}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
