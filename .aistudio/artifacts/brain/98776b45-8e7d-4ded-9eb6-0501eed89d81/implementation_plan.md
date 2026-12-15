# Import Parable of the Sower by Octavia E. Butler

A comprehensive visual novel adaptation of Octavia E. Butler’s 1993 speculative fiction masterpiece *Parable of the Sower*. Readers can experience Lauren Olamina’s journey through 2020s climate-ravaged California, her hyperempathy syndrome, the destruction of the walled enclave of Robledo, her perilous journey north along Highway 101, and the founding of the Earthseed community, Acorn.

***

## User Review & Critical Decisions

> [!IMPORTANT]
> The following decisions were confirmed by the user in Phase 1:
> - **Reading Editions**: Both **Abridged** and **Unabridged** editions will be included.
> - **Narrative Scope**: The full dystopian arc from Robledo cul-de-sac through the fiery diaspora on Highway 101 to the founding of Earthseed Acorn in Humboldt County.
> - **Art Direction**: **Gritty Afrofuturist & California cli-fi realism** with evocative environmental backgrounds depicting drought, wildfire smoke, walled cul-de-sacs, scavengers, Highway 101, coastal redwoods, and Earthseed gatherings.

***

## 1. Overview & Core Concept

- **What It Does**: Integrates *Parable of the Sower* into the library with full support for dual reading editions (Abridged for a focused 20-minute visual narrative; Unabridged for an immersive chapter-by-chapter chronicle), character profile cards with hyperempathy mechanics, atmospheric Earthseed verse epigraphs, and custom thematic backgrounds.
- **Target Audience**: Readers of literary science fiction, dystopian climate fiction, and Afrofuturist masterworks seeking an immersive, accessible visual novel format.
- **Key Value**: Delivers the prescient voice of Octavia E. Butler with respectful narrative fidelity, dramatic character dialogues, and vivid California landscapes reflecting the climate crisis and the spiritual resilience of Earthseed ("*All that you touch You Change. All that you Change Changes you. The only lasting truth Is Change. God Is Change.*").

***

## 2. User Experience & Visual Design

- **Library Placement & Title Page**:
  - Registered in `src/data/novels/metadata.ts` with ID `'parable-of-the-sower'`.
  - Rich burnt sienna / copper accent color (`#c2410c` / `#9a3412`) reflecting the parched California landscape and Earthseed clay.
  - Title page presents the book description, publication year (1993), author credit, reading time estimates, source reference link, and an interactive switcher between **Abridged** and **Unabridged** modes.
- **Visual Identity & Atmosphere**:
  - *Color Palette*: Desert dust, burnt terracotta (`#c2410c`), smoky twilight charcoal (`#1c1917`), dried chaparral gold (`#d97706`), and lush coastal redwood emerald (`#15803d`).
  - *Typography*: High-contrast serif headings (`Cormorant Garamond`) paired with clean readable dialogue prose (`Inter` / `Geist`) and italicized Earthseed verse callouts.
  - *Thematic Backgrounds*:
    1. `robledo_cul_de_sac`: Walled suburban enclave with guarded iron gates, drought-stricken lawns, and distant mountain smoke.
    2. `olamina_home`: Modest stucco house with candlelit study, seed jars, and family bible.
    3. `robledo_in_flames`: Fiery night assault with pyromaniac drug-crazed raiders and burning roofs.
    4. `highway_101`: Sunbaked asphalt highway crowded with weary, armed pedestrian refugees and scavengers.
    5. `coastal_camp`: Rocky Pacific shoreline campsite with driftwood fire and watchful night guards.
    6. `acorn_community`: Northern California coastal redwood valley with tilled soil, hand-built wooden shelters, and nascent Earthseed gathering.
    7. `default`: Scorched California foothills under orange haze.

***

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Dual Abridged & Unabridged Editions**
  - *Chosen Approach*: Implement a concise 4-chapter Abridged edition capturing the key milestones (Robledo Enclave, The Fall & Pyros, The Road North, Sowing Acorn) and a comprehensive multi-chapter Unabridged edition covering Lauren's intimate journal entries, theological debates, danger encounters, and Earthseed verses.
  - *Why*: Accommodates both casual readers seeking the essence of Butler's novel and devoted fans wanting the depth of the full journey.
- **Decision 2: Character System with Hyperempathy & Earthseed Roles**
  - *Chosen Approach*: Define rich profiles for Lauren Olamina, Reverend Olamina, Cory Olamina, Keith Olamina, Harry Balter, Zahra Moss, Bankole, Allie & Jill Gilchrist, and the Narrator with distinct personality, relationship, and significance attributes.
  - *Why*: Deepens engagement and allows readers to inspect character motivations and hyperempathy traits in character detail modals.
- **Decision 3: Seamless Integration with On-Demand Dynamic Loading**
  - *Chosen Approach*: Register `'parable-of-the-sower'` inside `src/data/bookData.ts` using dynamic `import()` caching so the dev server and bundle memory remain lightweight.

***

## 4. Technical Architecture & System Flow

```
┌────────────────────────────────────────────────────────┐
│                   Visual Library                       │
│              src/components/NovelLanding.tsx           │
└──────────────────────────┬─────────────────────────────┘
                           │ User selects "Parable of the Sower"
                           ▼
┌────────────────────────────────────────────────────────┐
│                   Title View (App.tsx)                 │
│  - Story Description & Historical Context              │
│  - Source Reference Link & Reading Estimates           │
│  - Version Toggle: [Abridged] / [Unabridged]           │
└──────────────────────────┬─────────────────────────────┘
                           │ Begin Reading
                           ▼
┌────────────────────────────────────────────────────────┐
│               getNovelData('parable-of-the-sower')     │
│                 (Cached Dynamic Import)                │
└──────────────────────────┬─────────────────────────────┘
                           │
       ┌───────────────────┴───────────────────┐
       ▼                                       ▼
┌──────────────────────────────┐ ┌──────────────────────────────┐
│ src/data/novels/             │ │ src/data/thematicBackgrounds │
│   parable-of-the-sower/      │ │   'parable-of-the-sower'     │
│  ├── characters.ts           │ │   mapping to high-res        │
│  ├── abridged.ts             │ │   curated cli-fi backdrops   │
│  ├── unabridgedChapters.ts   │ └──────────────────────────────┘
│  └── index.ts                │
└──────────────────────────────┘
```

### File Changes Required

1. **`src/data/novels/parable-of-the-sower/characters.ts`**: Character definitions with hyperempathy details, background colors, and relationship ties.
2. **`src/data/novels/parable-of-the-sower/abridged.ts`**: 4-part abridged journey with Earthseed epigraphs and dramatic dialogue sequences.
3. **`src/data/novels/parable-of-the-sower/unabridgedChapters.ts`**: Detailed chapter-by-chapter progression following the 2024–2027 journal entries.
4. **`src/data/novels/parable-of-the-sower/index.ts`**: Exporting `parableOfTheSowerData`.
5. **`src/data/novels/metadata.ts`**: Adding metadata entry for `parable-of-the-sower` with genre tags, estimates, and styling.
6. **`src/data/bookData.ts`**: Dynamic import case for `'parable-of-the-sower'`.
7. **`src/data/thematicBackgrounds.ts`**: Adding fallback backdrop mappings for Robledo, the highway, camp, firestorm, and Acorn.

***

## 5. Verification Plan

- Run `lint_applet` (`tsc --noEmit`) to verify zero TypeScript or import errors.
- Run `compile_applet` (`vite build`) to ensure bundle compilation succeeds.
- Check server health (`/api/health`) and verify the novel renders in the library, on the title screen, and in the reading viewer in both Abridged and Unabridged modes.
