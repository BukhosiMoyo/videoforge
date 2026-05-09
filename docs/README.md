# VideoForge Studio — Project Overview

**VideoForge Studio** is a premium, locally-run video production dashboard built for Symaxx Digital. It enables the team to create, script, voice, render, and manage AI-generated marketing videos for every page of the Symaxx website — all from a single, beautifully designed interface.

This document is the starting point for any developer or AI agent picking up this project. Read this file first, then proceed to the other documents in this `docs/` folder.

---

## Purpose

The core problem this application solves is fragmentation. Before VideoForge, creating a video for a website page required running multiple disconnected tools: Hyperframes CLI for rendering, Kokoro TTS for voice generation, manual file management for assets, and no central record of what had been produced. VideoForge brings all of this into one place.

The application is **not** a SaaS product. It runs locally on the developer's machine and stores all video files locally. There is no CDN, no social media posting, and no third-party avatar API integrated at this stage.

---

## Who Built This

This application was designed and built by **Manus AI** in collaboration with the Symaxx team. The initial build session took place on 6 May 2026. The primary contact is Maxx (owner of Symaxx Digital).

---

## Quick Start

**Prerequisites:** Node.js 22+, pnpm, a running MySQL database (see `docs/DATABASE.md` for Docker setup), and the environment variables listed below.

```bash
# 1. Install dependencies
cd /path/to/videoforge
pnpm install

# 2. Set up environment variables
cp .env.example .env
# Fill in DATABASE_URL and other required values

# 3. Run the development server
pnpm dev

# 4. Open the app
# Navigate to http://localhost:3000
```

The app uses Manus OAuth for authentication. On first login, the owner account is automatically promoted to admin role.

---

## Key Concepts

**Projects** are the top-level organisational unit. Each project corresponds to a specific page on the Symaxx website (e.g. "AI Automation Hub" maps to `symaxx.com/ai-automation`). A project holds brand colours, tone of voice, target audience, and conversion goal — all of which feed into AI script generation.

**Scripts** belong to a project and contain one or more **Scenes**. Each scene has narration text, visual direction notes, and an automatically calculated duration estimate based on average speaking speed. The Script Studio allows scene-by-scene editing with a live duration counter.

**Render Jobs** are the bridge between a script and a finished video. A render job records the voice selection, output format (16:9 / 9:16 / 1:1), quality setting, and tracks progress from queued through to complete or failed.

**Videos** are the final output. They are stored locally on the machine and referenced in the database by their local file path. The Video Library provides a gallery view with playback, metadata, and a download button.

**Roadmap Pages** represent the 10 priority pages identified for video content. The Roadmap Tracker shows the script status, render status, and completion percentage for each page at a glance.

---

## Repository Structure

```
videoforge/
├── client/               # React 19 frontend (Vite + Tailwind 4)
│   └── src/
│       ├── pages/        # Feature page components
│       ├── components/   # Reusable UI components
│       ├── contexts/     # React contexts (theme, auth)
│       └── App.tsx       # Route definitions
├── server/               # Express + tRPC backend
│   ├── routers/          # Feature-specific tRPC routers
│   ├── db.ts             # Database query helpers
│   └── routers.ts        # Root router aggregator
├── drizzle/              # Database schema and migrations
│   └── schema.ts         # Single source of truth for all tables
├── docs/                 # This documentation folder
│   ├── README.md         # You are here
│   ├── ARCHITECTURE.md   # Stack and data flow
│   ├── DATABASE.md       # Schema reference + Docker setup
│   ├── FEATURES.md       # Feature inventory with status
│   ├── HANDOFF.md        # What is done, what is left
│   ├── DECISIONS.md      # Technical and product decisions
│   ├── VOICES.md         # Kokoro TTS voice catalogue
│   └── RENDER_PIPELINE.md # Hyperframes render pipeline guide
└── todo.md               # Flat task checklist (always up to date)
```

---

## Related Projects

| Project | Location | Purpose |
|---|---|---|
| Symaxx Website | `/Users/maxx/Projects/Symaxx Website` | The Next.js website that videos are created for |
| symaxx-seo-video | `/Users/maxx/Projects/symaxx-seo-video` | First video project (SEO page, already rendered) |
| symaxx-ai-automation-video | `/Users/maxx/Projects/symaxx-ai-automation-video` | AI Automation Hub video (draft.mp4 complete) |

---

## Documentation Index

| File | Description |
|---|---|
| `ARCHITECTURE.md` | Full stack overview, folder structure, data flow diagrams |
| `DATABASE.md` | All table schemas, column definitions, and Docker MySQL setup |
| `FEATURES.md` | Every feature with current build status |
| `HANDOFF.md` | Handoff guide — what is complete, what is in progress, what is next |
| `DECISIONS.md` | Why key technical and product decisions were made |
| `VOICES.md` | All available Kokoro TTS voices, characteristics, and usage |
| `RENDER_PIPELINE.md` | How the Hyperframes + Kokoro render pipeline works end-to-end |
