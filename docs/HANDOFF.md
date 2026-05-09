# VideoForge Studio — Handoff Guide

> **Last updated:** May 2026 — reflects v1 complete + project-first refactor + autosave + retry

This document is written for any developer or AI agent picking up this project. It describes exactly what has been completed, what is deferred, and how to continue — in the order it should be done.

---

## Current State (as of 6 May 2026)

### What Is Complete

The application is **fully functional and running**. All core features are implemented and tested.

| Area | Status |
|---|---|
| Database schema (9 tables) | ✅ Complete |
| All tRPC routers (7 feature routers) | ✅ Complete |
| Dark design system (CSS variables, Plus Jakarta Sans) | ✅ Complete |
| Project-first architecture | ✅ Complete |
| Dashboard with empty state + project grid | ✅ Complete |
| ProjectWizard (4-step: name/URL, brand, tone, goals) | ✅ Complete |
| ProjectOverview (stats, quick actions, AI suggestions) | ✅ Complete |
| ProjectSettings (edit brand, tone, URL, local folder) | ✅ Complete |
| Script Studio (scene editor, duration calc, autosave) | ✅ Complete |
| AI Script Generation + Enhancement (before/after) | ✅ Complete |
| Autosave hook (debounced 1.5s, flush on navigate) | ✅ Complete |
| Voice Selection Panel (8 Kokoro voices, speed/pitch) | ✅ Complete |
| Voice profiles saved per project | ✅ Complete |
| Render Queue (create, cancel, retry with validation) | ✅ Complete |
| Multi-format support (16:9, 9:16, 1:1) | ✅ Complete |
| Video Library (gallery, playback modal, download) | ✅ Complete |
| Roadmap Tracker (auto-seeds from sitemap or AI) | ✅ Complete |
| Presenter Upload (photo/video + background selection) | ✅ Complete |
| AI Video Suggestions (sitemap.xml parser + LLM) | ✅ Complete |
| Seed: AI Automation draft.mp4 import procedure | ✅ Complete |
| 32 vitest tests passing | ✅ Complete |
| TypeScript: 0 errors | ✅ Complete |
| docs/ folder (8 reference documents) | ✅ Complete |

### What Is Deferred (Out of Scope for v1)

These items are intentionally not built. Review costs and confirm before implementing:

| Feature | Reason Deferred |
|---|---|
| Background removal / composite preview in Presenter | Requires paid API (e.g. Remove.bg, Replicate) — review pricing first |
| Presenter media file storage | Requires S3 or local path wiring — design decision needed |
| HeyGen AI avatar integration | Requires HeyGen API key — review pricing before enabling |
| Social media auto-posting | Explicitly out of scope — user will post manually |
| Local folder path wiring | Read project folder structure for page content — future enhancement |
| Multi-user / team collaboration | Single-user for now |
| Autosave for new scripts with 0 scenes | Edge case — autosave activates after first scene is added |

---

## Architecture Overview

```
/home/ubuntu/videoforge/
├── client/src/
│   ├── contexts/ProjectContext.tsx   ← Active project state (reads from URL)
│   ├── hooks/useAutosave.ts          ← Debounced autosave hook
│   ├── components/
│   │   ├── DashboardLayout.tsx       ← Sidebar nav (global vs project-scoped)
│   │   ├── ProjectWizard.tsx         ← 4-step project creation wizard
│   │   └── AutosaveIndicator.tsx     ← Save status pill in Script Editor
│   └── pages/
│       ├── Dashboard.tsx             ← /  (project grid + empty state)
│       ├── ProjectOverview.tsx       ← /projects/:id
│       ├── ProjectSettings.tsx       ← /projects/:id/settings
│       ├── ScriptStudio.tsx          ← /projects/:id/scripts
│       ├── ScriptEditor.tsx          ← /projects/:id/scripts/:scriptId
│       ├── Voices.tsx                ← /projects/:id/voices
│       ├── RenderQueue.tsx           ← /projects/:id/render
│       ├── VideoLibrary.tsx          ← /projects/:id/library
│       ├── Roadmap.tsx               ← /projects/:id/roadmap
│       └── Presenter.tsx             ← /projects/:id/presenter
├── server/
│   ├── db.ts                         ← All Drizzle query helpers
│   └── routers/
│       ├── projects.ts               ← CRUD + suggestVideoIdeas (sitemap + LLM)
│       ├── scripts.ts                ← CRUD + AI generate + AI enhance
│       ├── voices.ts                 ← Voice profiles per project
│       ├── renderJobs.ts             ← Create / cancel / retry with validation
│       ├── videos.ts                 ← Video library CRUD
│       ├── roadmap.ts                ← Roadmap pages + seedForProject
│       ├── presenter.ts              ← Presenter profiles
│       └── seed.ts                   ← importAiAutomationDraft one-time seed
├── drizzle/schema.ts                 ← Authoritative DB schema
└── docs/                             ← Living documentation (8 files)
```

---

## Route Structure

All production routes are scoped under `/projects/:projectId/`:

| Route | Page |
|---|---|
| `/` | Dashboard (project list / empty state) |
| `/projects/:id` | Project Overview |
| `/projects/:id/settings` | Project Settings |
| `/projects/:id/scripts` | Script Studio |
| `/projects/:id/scripts/:scriptId` | Script Editor |
| `/projects/:id/voices` | Voice Selection |
| `/projects/:id/render` | Render Queue |
| `/projects/:id/library` | Video Library |
| `/projects/:id/roadmap` | Roadmap Tracker |
| `/projects/:id/presenter` | Presenter Upload |

---

## Environment Setup for a New Developer

```bash
# Open the project
cd /home/ubuntu/videoforge

# Install dependencies
pnpm install

# Required environment variables (injected automatically by Manus platform):
# DATABASE_URL, JWT_SECRET, VITE_APP_ID, OAUTH_SERVER_URL, VITE_OAUTH_PORTAL_URL
# BUILT_IN_FORGE_API_KEY, BUILT_IN_FORGE_API_URL (for LLM features)

# Run dev server
pnpm dev

# Run tests
pnpm test

# TypeScript check
npx tsc --noEmit
```

For a local Docker database instead of the cloud DB, see `docs/DATABASE.md`.

---

## First-Time Setup After Login

1. Log in via Manus OAuth
2. Click **"Create your first project"** on the Dashboard
3. Fill in the 4-step wizard (name, website URL, brand colors, tone)
4. On the Project Overview, click **"Analyse Sitemap"** to generate AI video suggestions
5. Go to **Video Library** and click **"Import AI Automation Draft"** to seed the first video

---

## Key Files to Read First

1. `todo.md` — flat task checklist with current completion status
2. `drizzle/schema.ts` — all table definitions
3. `server/db.ts` — all query helpers
4. `docs/ARCHITECTURE.md` — stack and data flow
5. `docs/DECISIONS.md` — why things were built the way they were
6. `docs/VOICES.md` — Kokoro TTS voice catalogue
7. `docs/RENDER_PIPELINE.md` — how Hyperframes render pipeline works

---

## Contacts

**Client:** Maxx, Symaxx Digital (owner of the Symaxx website)
**Original build:** Manus AI, 6 May 2026
**Related projects on the same machine:** `/Users/maxx/Projects/symaxx-ai-automation-video/` (first rendered video)
