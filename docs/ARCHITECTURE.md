# VideoForge Studio — Architecture

## Technology Stack

| Layer | Technology | Version | Notes |
|---|---|---|---|
| Frontend framework | React | 19 | With Vite 7 for bundling |
| Styling | Tailwind CSS | 4 | OKLCH color tokens, dark theme |
| UI components | shadcn/ui + Radix UI | Latest | Accessible, composable primitives |
| Routing | Wouter | 3 | Lightweight client-side routing |
| API layer | tRPC | 11 | End-to-end type-safe procedures |
| Server | Express | 4 | Hosts both API and Vite dev proxy |
| Database ORM | Drizzle ORM | Latest | Schema-first, type-safe queries |
| Database | MySQL / TiDB | 8+ | Managed cloud DB (or Docker locally) |
| Authentication | Manus OAuth | — | Session cookie, JWT-signed |
| LLM integration | Manus Forge API | — | Used for AI script generation/enhancement |
| TTS engine | Kokoro ONNX | 0.4.x | Local inference, runs on Mac via Hermes venv |
| Video rendering | Hyperframes CLI | 0.4.45 | Puppeteer-based HTML-to-MP4 renderer |
| Animation | GSAP | 3.12.5 | Scene timeline animations in compositions |
| Language | TypeScript | 5.9 | Strict mode throughout |

---

## Application Architecture

```
Browser (React SPA)
        │
        │  tRPC over HTTP /api/trpc
        ▼
Express Server (port 3000)
        │
        ├── tRPC Router
        │       ├── auth.*          (login, logout, me)
        │       ├── projects.*      (CRUD, brand config)
        │       ├── scripts.*       (CRUD, AI enhance)
        │       ├── scenes.*        (CRUD, reorder)
        │       ├── voices.*        (list, preview)
        │       ├── renderJobs.*    (create, status, cancel)
        │       ├── videos.*        (list, create, delete)
        │       ├── roadmap.*       (list, update status)
        │       └── presenter.*     (upload, background)
        │
        ├── Drizzle ORM → MySQL/TiDB
        │
        ├── Manus Forge LLM API (server-side only)
        │
        └── Storage (Manus S3 proxy for media uploads)
```

---

## Data Flow: Creating a Video

The following describes the complete flow from project creation to a finished video file.

**Step 1 — Create a Project.** The user creates a project linked to a website page. They define brand colours, tone of voice, target audience, and conversion goal. This data is stored in the `projects` table.

**Step 2 — Write or Generate a Script.** Inside the project, the user opens the Script Studio. They either write scenes manually or use the AI generation feature, which calls the Manus Forge LLM API with the project context. Scenes are stored in the `scenes` table, linked to a `scripts` record.

**Step 3 — Enhance the Script (optional).** The AI enhancement feature sends the existing script to the LLM with optimisation instructions. The user sees a before/after comparison and can accept or reject the suggestions.

**Step 4 — Select a Voice.** The user picks a Kokoro TTS voice from the Voice Selection Panel, adjusts speed and pitch, and can play a short preview sample. The selection is saved to a `voiceProfiles` record.

**Step 5 — Create a Render Job.** The user selects an output format (16:9, 9:16, or 1:1) and quality level, then submits the render job. A `renderJobs` record is created with status `queued`.

**Step 6 — Render Pipeline Executes.** The render pipeline (triggered from the server or run manually via CLI) calls Kokoro TTS to generate the narration audio, builds the Hyperframes HTML composition, and runs `npx hyperframes render`. Progress is polled and updated in the `renderJobs` table.

**Step 7 — Video Saved to Library.** On completion, the output MP4 is stored locally and a `videos` record is created with the local file path. The Roadmap Tracker is updated to reflect the page's render status.

---

## Frontend Route Map

| Route | Component | Description |
|---|---|---|
| `/` | `Dashboard` | Overview stats, recent activity, quick actions |
| `/projects` | `Projects` | Project list with cards |
| `/projects/new` | `ProjectNew` | Create project form |
| `/projects/:id` | `ProjectDetail` | Project overview, scripts, videos |
| `/projects/:id/settings` | `ProjectSettings` | Edit brand, tone, audience |
| `/projects/:id/scripts/new` | `ScriptNew` | Create script |
| `/scripts/:id` | `ScriptStudio` | Scene editor, AI enhancement, preview |
| `/voices` | `VoicePanel` | Voice selection and preview |
| `/render` | `RenderQueue` | Job queue with progress |
| `/library` | `VideoLibrary` | Video gallery |
| `/library/:id` | `VideoDetail` | Playback and metadata |
| `/roadmap` | `Roadmap` | 10-page priority tracker |
| `/presenter` | `PresenterUpload` | Upload and background replacement |

---

## Key Design Decisions

See `DECISIONS.md` for full rationale. The most important decisions are:

**Local video storage.** Videos are stored on the local machine at the path recorded in the database. The app does not upload video files to S3 or any CDN. This was an explicit requirement from the client to keep costs at zero and maintain full control over output files.

**Render pipeline is CLI-based.** The Hyperframes render runs as a child process spawned by the Express server. This means rendering requires the local machine to have Node.js, Hyperframes, and ffmpeg installed. The app UI tracks progress via polling — it does not use WebSockets for the initial build.

**No third-party avatar API.** HeyGen and similar services were explicitly excluded until the client reviews pricing. The presenter upload feature supports background replacement using uploaded media only.

**Manus OAuth.** Authentication uses the platform's built-in OAuth. This means the app requires a Manus account to log in. For a fully self-hosted version, this would need to be replaced with a local auth strategy.
