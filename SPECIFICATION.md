# Remix: Novel Navigator - Application Specification

## 1. Overview
**Remix: Novel Navigator** is an immersive visual novel platform designed to transform classic literature into engaging, multi-sensory experiences. By combining the timeless narratives of classic novels with modern AI capabilities—including dynamic image generation and high-quality synthetic voices—the application provides a unique way to consume world-class literature.

## 2. Key Features

### 2.1 Novel Explorer & Library
- **Landing Page:** A visual library where users can browse available classic novels.
- **Novel Metadata:** Each novel displays its title, author, year, genre, and estimated reading time for both abridged and unabridged versions.
- **Pinning:** Users can "pin" their favorite novels to the top of their library for quick access.

### 2.2 Immersive Reading Engine
- **Scene-Based Presentation:** Novels are broken down into chapters and scenes, presenting one dialogue line or narrative block at a time.
- **Visuals:** Dynamic backgrounds and character sprites that reflect the current context of the story.
- **Animations:** Smooth transitions between scenes and dialogue lines using `motion`.
- **Dialogue UI:** A clear, stylized dialogue box that can be hidden to view the full background art.

### 2.3 AI-Generated Assets
- **Backgrounds:** Scenes are accompanied by context-aware backgrounds. If a pre-defined background is missing, the system can generate one based on the scene's description.
- **Character Sprites:** Each character has a unique visual representation, generated via AI to maintain consistency throughout the novel.
- **Synthetic Voices (TTS):** 
    - Integration with ElevenLabs for high-fidelity character voices.
    - Fallback to standard web speech API for accessibility.
    - Per-character voice mappings and overrides.

### 2.4 User Experience & Personalization
- **Progress Synchronization:** Reading position (chapter, scene, dialogue index) is saved to the cloud (Firebase) and synced across devices.
- **Bookmarks:** Ability to save "favorite moments" with a preview snippet of the text and the exact timestamp.
- **Reading Settings:**
    - Adjustable reading speed.
    - Auto-advance toggle with customizable delay.
    - Global and per-novel audio settings.
    - Manual voice and background overrides.

### 2.5 Admin & Content Tools
- **Novel Importer:** Tools to import classic text from sources like Project Gutenberg, parsing them into structured chapters and scenes.
- **Prompt Management:** Admin panel to fine-tune the AI prompts used for image generation to ensure stylistic consistency across a novel.
- **Asset Migration:** Utilities to migrate locally cached assets (sprites, audio) to cloud storage (S3).

## 3. Technical Architecture

### 3.1 Stack
- **Frontend:** React 19, Vite, Tailwind CSS 4.0.
- **UI Components:** custom components built with shadcn/ui patterns and Tailwind.
- **State Management:** React Hooks (useState, useEffect, useMemo, useCallback).
- **Animations:** Framer Motion (`motion/react`).
- **Icons:** Lucide React.
- **Backend:** Node.js + Express (Full-stack setup).
- **Database:** Firebase Firestore (NoSQL).
- **Authentication:** Firebase Auth (Google Login).
- **Storage:** AWS S3 (Images, Sprites, Audio files).

### 3.2 Key Integrations
- **Google Gemini API:** Used for generating image prompts and potentially describing scenes/characters for asset generation.
- **ElevenLabs:** Primary provider for high-quality character voices.
- **Project Gutenberg (indirectly):** Source of the underlying novel texts.

## 4. API Endpoints (Express Backend)

The backend acts as a secure proxy for sensitive services and provides utilities for asset management.

### 4.1 S3 Proxy & Utilities
- `POST /api/s3/upload`: Uploads base64 image data (sprites/backgrounds) to S3.
- `POST /api/s3/upload-json`: Uploads JSON configuration files to S3.
- `GET /api/s3/list`: Lists assets in S3 for a specific novel or prefix.
- `GET /api/s3/get`: Fetches and streams an asset from S3 to the client.
- `GET /api/s3/exists`: Checks if a specific asset exists in S3.
- `POST /api/s3/migrate-local`: (Admin only) Migrates locally saved backgrounds to S3.
- `POST /api/s3/clear-novel`: (Admin only) Deletes all assets associated with a novel from S3.

### 4.2 Text-to-Speech (TTS)
- `POST /api/tts/elevenlabs`: Proxies requests to ElevenLabs to generate speech from text, returning base64 audio.
- `GET /api/tts/elevenlabs/voices`: Lists available voices from the user's ElevenLabs account.

### 4.3 Content Import
- `GET /api/import/fetch`: Proxies requests to external sources like Project Gutenberg to fetch raw book text, bypassing CORS restrictions.

## 5. Data Models

### 5.1 Novel Structure (`Novel`)
- **Metadata:** Title, Author, Year, Description, Style Prompts.
- **Chapters:** Array of Chapter objects.
- **Scenes:** Array of Scene objects (within Chapters), containing:
    - ID, Title, Background description.
    - **Dialogue:** Array of lines, each with a character ID and text.
- **Characters:** A map of character IDs to their metadata (Name, Color, Description, Voice mapping).

### 5.2 User Data (Firestore)
- **UserProfile:** Basic info, role (admin/user).
- **UserProgress:** Current chapter, scene, and dialogue indices per novel.
- **UserSettings:** Preferences (speed, audio, overrides) per novel.
- **Bookmarks:** Saved points in the story.
- **GlobalSettings:** Pinned novels list.

## 6. Security & Infrastructure
- **Firestore Security Rules:** Implements Attribute-Based Access Control (ABAC) to ensure users can only modify their own progress and settings.
- **S3 Access:** handled via a server-side proxy in `server.ts` to protect AWS credentials.
- **Gemini API:** Server-side access via environment variables.

## 7. Development Workflow
- **Development Server:** Runs on port 3000 using `tsx server.ts`.
- **Build Process:** Vite builds the frontend into `dist/`, which is then served by the Express production server.
- **Deployment:** Container-ready (Cloud Run compatible) via standard Node.js entry point.
