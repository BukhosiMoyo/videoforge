# VideoForge Studio — Technical & Product Decisions

This document records the key decisions made during the design and build of VideoForge Studio, along with the rationale for each. Any future developer or AI agent should read this before making changes that might conflict with these decisions.

---

## Decision 1: Local Video Storage Only

**Decision:** Video files are stored on the local machine. The `videos.localPath` column stores the absolute path. No video bytes are uploaded to S3 or any CDN.

**Rationale:** The client explicitly requested this. Videos are large files (7–50 MB each), and the client wants to download them manually and post to social media themselves. Cloud storage for video would add cost and complexity with no benefit at this stage.

**Impact:** The app cannot be deployed as a public web service without changing the storage strategy. If this decision is reversed in the future, the `videos.storageKey` column already exists in the schema to hold an S3 key.

---

## Decision 2: Render Pipeline is CLI-Based, Not a Managed Service

**Decision:** Video rendering is done by spawning a child process that runs `npx hyperframes render` on the local machine. The app server manages the job queue and polls for progress.

**Rationale:** Hyperframes is a local CLI tool. There is no hosted API for it. The client's machine already has Node.js, ffmpeg, and the Hyperframes cache installed from previous video projects.

**Impact:** Rendering only works when the app is running on the same machine that has Hyperframes installed. It cannot render on a remote server without installing the full toolchain there.

---

## Decision 3: No Third-Party Avatar API in Phase 1

**Decision:** HeyGen and similar AI avatar services are explicitly excluded from Phase 1.

**Rationale:** The client wants to review pricing before any integration is built. HeyGen charges per video minute and requires a subscription. The decision was made to surface this clearly and wait for explicit approval before building the integration.

**How to add it later:** Create a `server/routers/avatar.ts` router with a `generate` procedure that calls the HeyGen API. Add a `heygenAvatarId` and `heygenApiKey` field to the project settings. The render pipeline would then call HeyGen to generate a presenter clip before compositing it into the Hyperframes composition.

---

## Decision 4: Manus OAuth for Authentication

**Decision:** The app uses Manus OAuth (the platform's built-in auth) rather than a custom username/password system.

**Rationale:** The template provides this out of the box with zero configuration. Since this is a single-user internal tool, a full custom auth system would be over-engineering.

**Impact:** The app requires a Manus account to log in. For a fully standalone version, replace `server/_core/oauth.ts` and the session cookie logic with a local strategy (e.g. Passport.js with a local strategy and bcrypt).

---

## Decision 5: Duration Estimation Formula

**Decision:** Scene duration is estimated as `charCount / 14.5` seconds, where 14.5 is the approximate characters-per-second rate for the Kokoro `am_onyx` voice at 1.2x speed.

**Rationale:** This was derived empirically from the AI Automation Hub video: the narration was 97 seconds long and contained approximately 1,400 characters, giving ~14.4 chars/second. The formula is a useful approximation for planning purposes, not a guarantee.

**Impact:** The actual rendered duration will vary slightly based on voice, speed setting, and punctuation pauses. The estimate should be treated as ±10%.

---

## Decision 6: Dark Theme as Default

**Decision:** The app uses a dark theme by default with the Symaxx brand palette (background #0F0F1A, primary #7C3AED, accent #F59E0B).

**Rationale:** Video production tools (DaVinci Resolve, Premiere Pro, After Effects) universally use dark themes because they reduce eye strain during long editing sessions and make video thumbnails and colour previews more accurate.

---

## Decision 7: tRPC Over REST

**Decision:** All client-server communication uses tRPC procedures, not REST endpoints.

**Rationale:** The template provides tRPC with end-to-end type safety. This eliminates an entire class of bugs where the frontend and backend disagree on data shapes. The cost is a slightly steeper learning curve for developers unfamiliar with tRPC.

---

## Decision 8: Kokoro ONNX for TTS (Not OpenAI TTS)

**Decision:** Voice generation uses the locally-installed Kokoro ONNX model via the Hermes agent's Python venv, not the OpenAI TTS API.

**Rationale:** Kokoro runs entirely offline with no per-character cost. The model is already cached on the client's machine from previous video projects. The quality is comparable to OpenAI TTS for the voices used.

**Impact:** TTS generation requires the Hermes venv to be available at `/Users/maxx/.hermes/hermes-agent/venv/`. If the app is moved to a different machine, the Kokoro model must be installed there first.
