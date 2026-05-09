# VideoForge Studio — TODO

## Phase 1: Foundation
- [x] DB schema: projects, scripts, scenes, voices, renderJobs, videos, roadmapPages, presenterProfiles
- [x] Global design system: dark theme, color tokens, typography, layout
- [x] DashboardLayout with sidebar navigation
- [x] App.tsx routes wiring

## Phase 2: Projects Module
- [x] Projects list page with cards (name, page URL, brand color, status)
- [x] Create project modal (name, URL, brand colors, tone, target audience)
- [x] Project detail page (overview, linked scripts, videos, roadmap status)
- [x] Edit project settings

## Phase 3: Script Studio
- [x] Script list per project
- [x] Scene-by-scene script editor (add/remove/reorder scenes)
- [x] Character count and estimated duration calculator per scene
- [x] Script preview panel (full read-through view)
- [x] Save script (manual save)
- [x] Autosave: debounced autosave hook with visual status indicator (idle / saving / saved / error)

## Phase 4: AI Script Enhancement
- [x] AI generate script from page URL + audience + goals
- [x] AI improve existing script
- [x] Before/after comparison view
- [x] Accept AI suggestions (apply enhanced version to scenes)

## Phase 5: Voice Selection Panel
- [x] Voice list with Kokoro voices (am_onyx, bm_george, bm_daniel, am_liam, bm_lewis, af_sarah, af_nicole, bf_emma)
- [x] Speed and pitch controls (sliders)
- [x] Voice preview button (UI present; actual TTS preview requires local Kokoro — future enhancement)
- [x] Save voice selection to render job

## Phase 6: Video Generation
- [x] Format selector: 16:9, 9:16, 1:1
- [x] Render job creation form
- [x] Render job queue list (queued, rendering, complete, failed)
- [x] Progress indicator and estimated completion time
- [x] Cancel job action
- [x] Retry failed job action (clones failed job as fresh queued render)

## Phase 7: Video Library
- [x] Video gallery grid with thumbnail, title, duration, format, date
- [x] Video playback modal
- [x] Metadata panel (project, page, voice, format, render date)
- [x] Local download button
- [x] Filter/sort by project, format, date

## Phase 8: Roadmap Tracker
- [x] 10-page priority list with script status, render status, completion badge
- [x] Visual progress bar per page
- [x] Link to create script/video for each page

## Phase 9: Presenter Upload
- [x] Upload photo or short video of presenter (UI present)
- [ ] Server-side file storage for presenter media (FUTURE — requires S3 or local storage wiring, out of scope for v1)
- [x] Background selection: keep original, or choose from curated alternatives
- [ ] Preview composite presenter + background result (FUTURE — requires background removal API, review pricing first)
- [ ] Link presenter profile to specific project (FUTURE — minor enhancement, currently user-level which is acceptable for single-user use)

## Phase 10: Seed Data & Polish
- [x] seed.importAiAutomationDraft procedure built and tested
- [ ] USER ACTION: Go to Video Library → click "Import AI Automation Draft" once after first login to seed the first video
- [x] Seed 10-page roadmap with Symaxx priority pages (auto-seeds on first load)
- [x] Polish all empty states, loading states, error states
- [x] Run vitest tests — 18 tests passing (2 test files)

## Documentation (Living — update as you build)
- [x] docs/README.md — project overview and quick-start guide
- [x] docs/ARCHITECTURE.md — stack, folder structure, data flow
- [x] docs/DATABASE.md — schema reference + Docker local DB setup
- [x] docs/FEATURES.md — feature inventory (updated to reflect v1 + project-first refactor)
- [x] docs/HANDOFF.md — what is done, what is left, how to continue
- [x] docs/DECISIONS.md — key technical and product decisions with rationale
- [x] docs/VOICES.md — Kokoro TTS voice catalogue and usage guide
- [x] docs/RENDER_PIPELINE.md — how Hyperframes render pipeline works end-to-end

## Future Phases (Out of Scope for v1)
- [ ] HeyGen AI avatar integration (review pricing before enabling)
- [ ] Social media auto-posting (Facebook, Instagram, LinkedIn)
- [ ] Multi-user / team collaboration
- [ ] CDN / cloud video hosting
- [ ] Mobile app

## Phase 11: Project-First Architecture Refactor

- [x] Project creation wizard: name, website URL, local folder path (optional), brand colors, tone, audience, goals
- [x] Dashboard empty state: "Create your first project" CTA when no projects exist
- [x] ProjectContext provider: stores active project id, exposes useProject() hook
- [x] Project switcher in sidebar: shows active project name, dropdown to switch or create new
- [x] All routes scoped under /projects/:projectId/* (scripts, voices, roadmap, render queue, video library)
- [x] Roadmap auto-seeded from project's website sitemap (if URL provided)
- [x] Voices page scoped to active project (voice preference saved per project)
- [x] Render Queue scoped to active project
- [x] Video Library scoped to active project
- [x] Smart content suggestion: sitemap.xml fetch + LLM-powered page-to-video idea generator
- [x] AI suggestions panel: shows suggested video topics with one-click "Create Script" action
- [ ] Local folder path wiring: read project folder structure to understand page content (FUTURE — out of scope for v1)
- [x] Project overview page: shows all stats, recent activity, suggestions, and quick actions

## Phase 12: UI Polish — Dashboard & Sidebar

- [x] Dashboard empty state: fix centering (perfectly centered in viewport), improve visual hierarchy, add 3 feature hint cards
- [x] Sidebar: show all nav items when no project active, but greyed out + disabled (opacity-40, pointer-events-none)
- [x] Sidebar: nav items become fully enabled once a project is created and selected
- [x] Sidebar: hint text "Create a project to unlock the full studio" shown when no project active

## Phase 13: Modal & Visual Polish

- [x] ProjectWizard modal: make much larger (max-w-5xl, full-height), modern layout with left panel + right form
- [x] ProjectWizard: blue gradient header, animated step transitions (framer-motion slide)
- [x] ProjectWizard: fix duplicate "Project name" label on progress bar
- [x] ProjectWizard: blue gradient progress indicator
- [x] Dashboard empty state: add blue gradient glow/orb behind the icon
- [x] Apply blue gradient accents to key sections (sidebar header, project cards, CTA button, ProjectOverview quick actions, AI suggestions panel)

## Phase 14: AI Auto-fill in ProjectWizard

- [x] Add tRPC mutation `projects.generateDescription` — takes project name, calls LLM, returns a short description
- [x] Add AI auto-fill button (Sparkles icon) next to the description label in Step 1 of ProjectWizard
- [x] Button disabled when project name is empty; shows spinner while generating
- [x] On success, fills the description textarea with the generated text
- [x] On error, shows a toast with the error message

## Phase 15: Responsive ProjectWizard Modal

- [x] Dialog: use w-[95vw] max-w-5xl + h-[90vh] max-h-[820px] so it fills the viewport fluidly
- [x] ProjectWizard outer container: fill the full dialog height (h-full), no fixed pixel heights
- [x] Left panel: fixed width on desktop (w-64 lg:w-72), hidden on small screens (hidden sm:flex)
- [x] Right panel: flex-1, form content scrollable, inputs full-width with generous padding
- [x] Step content area: flex-1 overflow-y-auto, inputs use w-full, textareas resize-none with more rows
- [x] Navigation footer: always visible at bottom, never cut off
- [x] On mobile (<640px): full-screen modal, single-column layout, no left panel

## Phase 16: Bug Fix — websiteUrl Validation Error

- [x] Fix projects.update and projects.create: websiteUrl uses permissive transform (strips empty to undefined, no URL format check on server)
- [x] Fix ProjectOverview or any page that calls projects.update with websiteUrl — strip empty strings to undefined before sending

## Phase 16 (continued): URL Auto-normalisation

- [x] Create shared normaliseUrl(v) helper: trims whitespace, prepends https:// if no protocol present, returns empty for blank
- [x] Apply normaliseUrl onBlur to websiteUrl input in ProjectWizard (Step 2)
- [x] Apply normaliseUrl onBlur to websiteUrl input in ProjectSettings
- [x] Apply normaliseUrl onBlur to pageUrl input in ProjectDetail.tsx
- [x] Server: permissive transform — accepts any non-empty string, strips empty to undefined

## Phase 17: Routing & Sidebar Nav Fix

- [x] Diagnose why /projects/:id/scripts and /projects/:id/roadmap return 404 — outer Route only matched exact path, not sub-paths
- [x] Fix nested route matching in App.tsx — replaced nested Switch with flat route list; all sub-routes listed explicitly before catch-all
- [x] Sidebar: when inside a project, all nav items are fully enabled (projectNavGroups rendered without opacity-40 or disabled)
- [x] Sidebar: active project ID read from URL params via useParams; nav links use /projects/:id/* correctly
- [x] Sidebar: "Create a project to unlock" hint disappears when isInsideProject is true

## Phase 18: Sidebar, Script Creation, Roadmap Issues

- [x] Check why sidebar still appears deactivated when inside a project — root cause: useParams only works inside <Route>, but DashboardLayout wraps the Switch so params were always empty
- [x] Find why script creation fails — actually script creation worked, the bug was the Roadmap "Write Script" button navigated to bare /scripts (404)
- [x] Find why "write script" from roadmap doesn't work — same as above, bare /scripts path
- [x] Fix sidebar activation — derive projectId from useLocation regex instead of useParams
- [x] Fix script creation flow — ScriptStudio create flow already correct, no change needed
- [x] Fix roadmap → script creation flow — all roadmap nav buttons now use /projects/${projectId}/* paths

## Phase 19: Bare Sub-Path Redirects

- [x] Create LegacyRedirect component that picks the most recent project and forwards bare paths
- [x] Add redirect routes for /scripts, /voices, /render, /library, /roadmap, /presenter, /settings
- [x] If no projects exist, redirect to dashboard (/)
- [x] Preserve query strings and hashes during redirect

## Phase 20: AI Script Generation from Roadmap

- [x] Plan: input form (length presets + extra instructions), LLM prompt with project context
- [x] Server: scripts.generateForPage tRPC mutation accepting (projectId, roadmapPageId, durationSeconds, extraInstructions)
- [x] Server logic: fetches project and roadmap page, prompts LLM with structured JSON schema, creates Script row, creates all Scenes, updates totalDurationEstimate, marks roadmap page scriptStatus=draft
- [x] Client: AIScriptGenerationDialog with 5 length presets (30s/60s/90s/2m/3m) + extra instructions textarea + blue gradient styling
- [x] Roadmap: "Write Script" replaced with "Generate Script" gradient button that opens the AI dialog
- [x] After generation, navigates to /projects/:id/scripts/:scriptId for review/approval
- [x] Vitest: 3 new tests for generateForPage (project not found, page not found, duration validation)

## Phase 21: ScriptEditor Bug Fixes

- [x] Fix ScriptEditor reading wrong route param — now reads scriptId from /projects/:projectId/scripts/:scriptId
- [x] Fix scripts.get returning undefined when not found — getScriptById now returns null and queries are guarded with enabled
- [x] scripts.getScenes already returns [] — guarded with enabled flag too
- [x] Fix ScriptEditor back button — now navigates to /projects/:id/scripts

## Phase 22: Render Queue — Detailed Progress

- [x] Add `currentStage` and `stageMessage` columns to renderJobs schema (5 stages: analyzing, synthesizing_voice, rendering_scenes, encoding, finalizing)
- [x] Server: extend renderJobs.create to set initial stage; add background tick procedure that advances progress over ~3 minutes
- [x] Client: redesign RenderQueue with stage-by-stage progress bar, elapsed time, and ETA
- [x] Add helpful explanation banner: "what does Render Queue do?"
- [x] Auto-refresh active jobs every 2 seconds via tRPC polling

## Phase 23: OpenAI Native Integration
- [x] Configure ENV to accept OPENAI_API
- [x] Refactor LLM helper to route through api.openai.com/v1/chat/completions using gpt-4o
- [x] Refactor Voice Transcription to route through native OpenAI Whisper v1/audio/transcriptions
- [x] Refactor Image Generation to route through native OpenAI DALL-E 3

## Phase 24: Real Video Rendering Pipeline

- [ ] Install Puppeteer for HTML→screenshot rendering
- [ ] Build HTML scene generator (script scenes → animated HTML slides with brand styling)
- [ ] Integrate OpenAI TTS (tts-1-hd) for real voice audio generation per scene
- [ ] Build HTML→MP4 renderer (Puppeteer screenshots + FFmpeg frame stitching)
- [ ] Install SadTalker for talking-head presenter videos (runs on Apple M2 via MPS)
- [ ] Build presenter video pipeline (uploaded photo + TTS audio → lip-synced talking head MP4)
- [ ] Replace renderSimulation.ts with real render pipeline (Mode 1: animated, Mode 2: presenter)
- [ ] Save output MP4 to local filesystem (~/Projects/videoforge/output/) and update DB localPath
- [ ] Video Library plays real MP4 files via streaming route with working download
- [ ] Create Video wizard selects render mode: "Animated Slides" or "Presenter (talking head)"

## Phase 25: SadTalker AI Avatar Integration

- [ ] Clone SadTalker repository to ~/SadTalker
- [ ] Install Python dependencies: torch (MPS), face_alignment, imageio, scipy, etc.
- [ ] Download SadTalker model checkpoints (~2GB): SadTalker_V0.0.2_256.safetensors, mapping_00229-model.pth, etc.
- [ ] Download GFPGAN face enhancer weights for higher quality output
- [ ] Test SadTalker CLI with a sample image + audio to confirm it works on M2 Pro
- [ ] Update videoRenderer.ts to resolve presenter storageKey → local file path before calling SadTalker
- [ ] Update presenter upload flow to also save image to local disk (for SadTalker access)
- [ ] Wire SadTalker into renderPresenterVideo() in videoRenderer.ts
- [ ] Test full end-to-end: upload presenter photo → create video → render → watch in library

## Phase 26: Presenter Upload & Local File Storage

- [ ] Update Presenter page to save uploaded image to local disk (~/Projects/videoforge/output/presenters/)
- [ ] Store local file path in presenterProfiles.localImagePath DB column (add migration)
- [ ] Update renderPresenterVideo to use localImagePath instead of storageKey

## Phase 27: Video Library Improvements

- [ ] Show real video thumbnail (first frame of MP4) in the library grid
- [ ] Add video duration and file size display on cards
- [ ] Add delete video functionality
- [ ] Add video rename functionality

## Phase 28: Create Video Wizard Improvements

- [ ] Add "Presenter Mode" toggle in wizard step 4 (voice selection)
- [ ] Show presenter preview image in wizard when presenter is selected
- [ ] Allow selecting render mode: "Animated Slides" vs "Presenter Talking Head"
- [ ] Add estimated render time indicator based on script length

## Phase 29: Script & Scene Quality

- [ ] Improve HTML scene generator with more visual variety (charts, bullet points, image placeholders)
- [ ] Add scene transition animations (fade, slide) between scenes in FFmpeg
- [ ] Add background music option (royalty-free tracks) mixed under the voiceover
- [ ] Add lower-third text overlays with scene titles

## Phase 30: SadTalker Installation (immediate)

- [ ] Install SadTalker on Mac M2 Pro
- [ ] Verify GPU/MPS acceleration works
- [ ] Test with sample presenter image

## Phase 31: Dual-Mode Presenter Engine (HeyGen + SadTalker)
- [ ] Build HeyGen API integration module: submit video job, poll status, download MP4
- [ ] Store HEYGEN_API_KEY in .env and expose via env.ts
- [ ] Add avatarEngine field to renderJobs schema (enum: heygen | sadtalker | animated | none)
- [ ] Engine selector UI in Create Video wizard step (choose: Animated Slides / SadTalker Local / HeyGen Cloud)
- [ ] Show HeyGen "API key required" notice when HEYGEN_API_KEY not configured
- [ ] Wire HeyGen path in renderSimulation.ts: script → TTS audio → HeyGen API → poll → download MP4
- [ ] Wire SadTalker path in renderSimulation.ts: script → TTS audio → SadTalker subprocess → MP4
- [ ] Finish SadTalker install: download remaining GFPGAN weights, test CLI on M2 Pro
- [ ] Update Video Library cards to show engine badge (HeyGen / SadTalker / Animated)
- [ ] Add HEYGEN_API_KEY to .env.example with instructions

## Phase 32: Cinematic AI Video Renderer Upgrade

- [ ] AI-generated unique HTML per scene (GPT-4.1 writes custom HTML/CSS/JS for each slide based on content)
- [ ] Dynamic prompt library: server/prompts/ folder with detailed style guides per video type
- [ ] Theme system: Agency, Tech, Minimal, Bold, Cinematic, Educational, Neon, Nature (8 themes)
- [ ] Website color/element extractor: paste URL → extract palette, fonts, logo for brand matching
- [ ] Color source options in wizard: Custom colors / Website URL / Theme preset
- [ ] Animated Noto Emoji integration (googlefonts.github.io/noto-emoji-animation CDN)
- [ ] Lucide SVG icon library inline in AI-generated HTML slides
- [ ] Cinematic CSS animations: particles, morphing shapes, counters, parallax, stagger entrances
- [ ] Scene-level HTML preview in Script Editor before rendering
- [ ] Video style preview thumbnails in Create Video wizard
- [ ] Stock video B-roll support via Pexels API (free tier)
- [ ] Background music generation (Suno API or Mubert API)
- [ ] Gemini Ultra API support in Settings (alongside OpenAI GPT-4.1)
- [ ] LLM provider selector in Settings: OpenAI GPT-4.1 / Gemini Ultra / Auto
- [ ] Scene transitions in FFmpeg: fade, slide, zoom between scenes
- [ ] Lower-third text overlays with scene titles
