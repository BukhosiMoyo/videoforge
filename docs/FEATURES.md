# VideoForge Studio — Feature Inventory

Status legend: ✅ Built | 🔨 In Progress | 📋 Planned | ❌ Out of Scope

---

## Core Features

| # | Feature | Status | Notes |
|---|---|---|---|
| 1 | Project Management Dashboard | 🔨 In Progress | DB schema done, UI in progress |
| 2 | Script Studio (scene editor, duration calc) | 📋 Planned | |
| 3 | AI Script Generation | 📋 Planned | Uses Manus Forge LLM API |
| 4 | AI Script Enhancement (before/after) | 📋 Planned | |
| 5 | Voice Selection Panel (Kokoro) | 📋 Planned | |
| 6 | Voice speed/pitch controls + preview | 📋 Planned | |
| 7 | Multi-format video generation (16:9, 9:16, 1:1) | 📋 Planned | |
| 8 | Render Job Queue with progress tracking | 📋 Planned | |
| 9 | Video Library gallery | 📋 Planned | |
| 10 | Video playback modal | 📋 Planned | |
| 11 | Local video download | 📋 Planned | |
| 12 | 10-Page Roadmap Tracker | 📋 Planned | |
| 13 | Presenter Upload + Background Replacement | 📋 Planned | |
| 14 | Import existing AI Automation draft.mp4 | 📋 Planned | |

## Infrastructure

| # | Feature | Status | Notes |
|---|---|---|---|
| 15 | Database schema (9 tables) | ✅ Built | All tables created and migrated |
| 16 | Server DB query helpers | ✅ Built | server/db.ts complete |
| 17 | tRPC routers | 🔨 In Progress | |
| 18 | Global dark design system | 🔨 In Progress | |
| 19 | DashboardLayout with sidebar | 📋 Planned | |
| 20 | Manus OAuth authentication | ✅ Built | Provided by template |

## Documentation

| # | Document | Status |
|---|---|---|
| 21 | docs/README.md | ✅ Built |
| 22 | docs/ARCHITECTURE.md | ✅ Built |
| 23 | docs/DATABASE.md | ✅ Built |
| 24 | docs/FEATURES.md | ✅ Built |
| 25 | docs/HANDOFF.md | ✅ Built |
| 26 | docs/DECISIONS.md | ✅ Built |
| 27 | docs/VOICES.md | ✅ Built |
| 28 | docs/RENDER_PIPELINE.md | ✅ Built |

## Explicitly Out of Scope (Phase 1)

| Feature | Reason |
|---|---|
| Social media auto-posting | Deferred to future phase by client |
| HeyGen / AI avatar API | Deferred — client wants to review pricing first |
| CDN or cloud video hosting | All storage is local by design |
| Multi-user / team features | Single-user tool for now |
