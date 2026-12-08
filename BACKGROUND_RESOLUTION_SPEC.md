# Remix: Novel Navigator - Background Resolution Specification

## 1. Overview
The Background Resolution Logic is a centralized system that determines the image shown for a scene's background. It relies exclusively on the `assignments.json` manifest stored in S3 as the sole source of truth for custom assets, falling back to local defaults only if no assignment is found.

## 2. Resolution Hierarchy (By Precedence)

### Tier 1: Page-Specific Assignments (Dialogue Level)
Used when a specific dialogue line within a scene has an explicit background mapped in `assignments.json`.
1.  **Global Page Assignment:** Checked in `globalPageImageOverrides` (provisioned via S3 `assignments.json`).
    -   **Deterministic Key:** `{novelId}-c{chapterIndex}-s{sceneIndex}-{dialogueIndex}`
    -   **Legacy Key:** `{sceneId}_{dialogueIndex}`

### Tier 2: Scene-Specific Assignments
Used for the overall scene if no page-level assignment exists.
1.  **Global Scene Assignment:** Checked in `globalSceneImageOverrides` (provisioned via S3 `assignments.json`).
    -   **Deterministic Key:** `{novelId}-c{chapterIndex}-s{sceneIndex}`
    -   **Legacy Key:** `{sceneId}`

### Tier 3: Category-Based Assignments
Resolves the background based on the category name defined in the scene data.
1.  **Global Category Assignment:** Checked in `globalBackgroundOverrides` (provisioned via S3 `assignments.json`).
    -   Key: The filename or category string from `scene.background` (e.g., "Library").

### Tier 4: Local Fallback
1.  **Local Asset:** If no assignment exists in the cloud manifest, the system attempts to load `/images/backgrounds/{category}.png` from the local public directory.

## 3. Implementation Details

### 3.1 Source of Truth
The `assignments.json` file is loaded upon novel selection. It contains mappings for `backgrounds`, `scenes`, `pages`, and `sprites`. All other discovery mechanisms (S3 listing, thematic fallbacks, local storage overrides) have been removed to ensure consistency and performance.

### 3.2 Deterministic Keys
Keys are 1-indexed for chapters to match human-readable numbering:
-   **Scene Key:** `[novel-id]-c[chapter-index+1]-s[scene-index]`
-   **Page Key:** `[novel-id]-c[chapter-index+1]-s[scene-index]-[dialogue-index]`

### 3.3 Asset Versioning & Sanitization
-   **S3 Proxying:** All S3 URLs are sanitized to go through `/api/s3/get?key=...` to handle authentication and CORS.
-   **Cache Busting:** An `assetVersion` timestamp is appended to URLs (`?v=...`) to force refreshes.

## 4. Key Functions
-   `resolveSceneBackground(scene, dialogueIdx, state)`: The entry point for resolution. It now strictly uses the `overrides` object populated from `assignments.json`.
-   `loadS3Backgrounds(novelId)`: Fetches the `assignments.json` manifest and populates the global resolution state.
