<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Novel Navigator

Interactive visual-novel literary reader and curated library built with React, Vite, Express, AWS S3, Neon PostgreSQL, and Firebase Auth.

## Run Locally

**Prerequisites:** Node.js

1. Install dependencies:
   `npm install`
2. Configure environment variables in `.env.local` (see `.env.example`)
3. Run the app:
   `npm run dev`

## Verification & Maintenance

- `npm run check` — Runs TypeScript check (`npm run lint`), automated unit/contract/invariant tests (`npm test`), and refreshes `CODE_INDEX.md` (`npm run index:code`).
- `npm test` — Runs the fast offline Vitest suite (`tests/**/*.test.ts`).

## Developer Reference (Three-Tier JIT Context Tree)

- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — **Tier-0 Router**: system overview, standing UI/UX rules, recursive self-improvement protocol, and routing table to domain cards.
- [`docs/context/`](./docs/context/01-catalog-and-discovery.md) — **Tier-1 Domain Cards** (`01`–`09`): feature-mapped data paths, design patterns, pitfalls, and macro architectural cost-benefit analysis.
- `docs/context/<domain>/*.md` — **Tier-2 Submodule Design Cards**: deep design notes for specific modules read or modified during prompt request processing, linked from their parent Tier-1 card.
- [`CODE_INDEX.md`](./CODE_INDEX.md) — Auto-generated index of files, Express route handlers, exports, Tier-1/Tier-2 context cards, and large-file landmarks (`grep` for lookups instead of reading in full).
