# VideoForge Architecture Answers for Prompt Redesign

This document answers the questions from the external ChatGPT review. It is based on the current VideoForge codebase.

## Short Diagnosis

The external diagnosis is mostly correct.

VideoForge currently treats a scene as a single narration block with one visual direction. The renderer can animate HTML over time, but the app does not yet have a first-class cinematic scene model with timed beats, multiple media assets, visual memory, shot progression, or speech-synchronized animation.

The current system is closer to:

```text
SCRIPT -> SCENES -> ONE HTML COMPOSITION PER SCENE -> SCREENSHOTS -> MP4
```

It should probably evolve toward:

```text
SCRIPT
-> VISUAL STRATEGY
-> SCENE DIRECTOR
-> BEAT PLANNER
-> MEDIA ORCHESTRATOR
-> MOTION DESIGNER
-> HTML COMPOSER
-> TIMELINE ENGINE
-> RENDER
```

## 1. Scene Architecture

### Exact Generated Scene Object

Database scene fields are defined in `drizzle/schema.ts`:

```ts
{
  id: number;
  scriptId: number;
  position: number;
  title: string | null;
  narration: string;
  visualNotes: string | null;
  durationEstimate: number | null;
  charCount: number | null;
  createdAt: Date;
  updatedAt: Date;
}
```

The renderer maps database scenes into this render shape in `server/_core/renderSimulation.ts`:

```ts
{
  id: number;
  title: string;
  narration: string;
  visualNotes?: string | null;
  position: number;
  durationSeconds?: number | null;
}
```

### Supported Fields

Supported scene fields today:

- `id`
- `title`
- `narration`
- `visualNotes`
- `position`
- `durationSeconds`

There is no official scene field for:

- beats
- shots
- layers
- asset lists
- transitions
- word timing
- subtitles
- camera movement
- design intent
- intro/outro type
- CTA object
- brand/logo/social metadata

### Can a Scene Contain Multiple Timed Layers or Beats?

No, not as structured data.

The AI-generated HTML or stable HTML template can contain multiple DOM elements and CSS animations, but the scene object itself does not model timed layers/beats. Any timing is embedded inside generated CSS or hard-coded HTML.

### Is It Strictly Background/Text/Animation/Voice?

Mostly yes in the default stable renderer:

- background stock media or fallback animated graphic
- title/narration/visual notes text
- CSS animation
- one voice audio file per scene

When stock media exists, the current default layout is basically:

```text
one stock image/poster background
dark overlay
scene title
footer/credit/progress bar
Ken Burns animation
voice audio
```

### Does the Renderer Support Timelines/Keyframes Internally?

It supports CSS `@keyframes`, not a formal internal timeline engine.

The renderer captures frames at 24fps and advances CSS animations by setting `animation.currentTime` in Puppeteer. This means CSS animations do render over time. But there is no JSON timeline like:

```json
[{ "start": 0, "end": 2.5, "layer": "mediaA" }]
```

### Does It Support Multiple Media Assets in One Scene?

Not currently.

`resolveSceneStockMedia()` returns a single `StockMediaAsset | null` per scene.

### Does It Support Absolute Positioning and Z-Index Layering?

Yes at the HTML/CSS level.

The generated and stable HTML use absolute positioning, z-index, CSS grid, transforms, overlays, and layered DOM elements. The limitation is not browser capability. The limitation is the orchestration model.

### Does It Support Animation Libraries?

Not currently. The AI HTML generator explicitly says:

```text
Use CSS @keyframes for all animations — no JavaScript animation libraries
```

So GSAP, Framer Motion, Anime.js, and Motion One are not used. Raw CSS animation is the supported path today.

### Does It Render via Puppeteer Screenshots/Video Capture?

Yes. It renders by:

1. Loading HTML in Puppeteer.
2. Setting the viewport.
3. Advancing animations per frame.
4. Taking PNG screenshots.
5. Encoding screenshots + audio into MP4 with FFmpeg.
6. Concatenating scene MP4 segments into the final video.

### Does It Render Actual DOM Animations or Static Frame Captures?

It renders actual DOM/CSS animation over time by capturing many static screenshots.

The important part: the final video is made from static screenshots, but each screenshot is captured at a different animation time.

## 2. Prompt Flow

### Full Pipeline Order

Typical flow:

1. User creates/generates a script.
2. `server/routers/scripts.ts` asks the LLM for JSON script + scenes.
3. Scenes are stored in the database.
4. User queues a render.
5. `server/routers/renderJobs.ts` creates a render job.
6. `server/_core/renderSimulation.ts` loads job, script, scenes, project branding.
7. `server/_core/videoRenderer.ts` generates one TTS audio file per scene.
8. `server/_core/stockMedia.ts` optionally selects one stock media asset per scene.
9. `server/_core/videoRenderer.ts` creates HTML per scene:
   - default: stable template renderer
   - optional: AI HTML generator if `VIDEOFORGE_AI_HTML=1`
10. Puppeteer screenshots each scene over time.
11. FFmpeg creates one MP4 per scene.
12. FFmpeg concatenates segments.
13. Video record is created.
14. Render job becomes complete.

### Which Prompt Generates the Script?

File: `server/routers/scripts.ts`

Main prompt entry points:

- `generateScript`
- `generateForPage`
- `enhanceScript`
- `generateFromIdea`

All use the shared embedded rule block:

```ts
NATURAL_MARKETING_VIDEO_RULES
```

This rule block has also been copied into:

```text
server/prompts/script/natural-marketing-video-rules.md
```

But the code still uses the embedded TypeScript constant today.

### Which Prompt Converts Script to Scenes?

There is no separate script-to-scenes prompt.

The script generation prompt directly returns:

```json
{
  "title": "...",
  "scenes": [
    {
      "position": 0,
      "title": "...",
      "narration": "...",
      "visualNotes": "..."
    }
  ]
}
```

### Which Prompt Generates HTML?

File: `server/_core/sceneHtmlGenerator.ts`

Only used when:

```text
VIDEOFORGE_AI_HTML=1
```

Otherwise the stable renderer in `server/_core/videoRenderer.ts` generates HTML without an LLM.

### Which Prompt Selects Stock Media?

No LLM prompt currently selects media.

File: `server/_core/stockMedia.ts`

Media selection uses regex query mapping and Pexels/Unsplash API search. Example:

```ts
social / instagram / facebook / linkedin / content / post / caption / calendar
-> "marketing team creating content office"
```

### Which Prompt Determines Overlays/UI/Charts?

Default renderer:

- no prompt
- hard-coded templates in `server/_core/videoRenderer.ts`
- template types: `hero`, `workflow`, `metrics`, `timeline`, `comparison`, `network`, `cta`

AI HTML mode:

- `server/_core/sceneHtmlGenerator.ts`
- plus theme files in `server/prompts/*.md`

### Which Prompt Determines Transitions?

No dedicated transition prompt exists.

Transitions are currently implicit CSS animations inside each scene. Scene-to-scene transitions are effectively hard cuts because segments are concatenated with FFmpeg.

### Which Model Is Used at Each Stage?

The LLM wrapper is `server/_core/llm.ts`.

Default chat model:

```text
gpt-4.1
```

If `OPENAI_API` is set, it calls OpenAI Chat Completions directly. If not, it falls back to a Forge API endpoint.

TTS model:

```text
gpt-4o-mini-tts
```

TTS voices mapped from app voice IDs:

- `am_liam` -> `marin`
- `am_onyx` -> `cedar`
- other app voices map to `marin` or `cedar`

### Are Prompts Centralized or Duplicated?

Mixed.

Central files now exist under `server/prompts/`, but several important prompts are still embedded in TypeScript:

- script prompts in `server/routers/scripts.ts`
- AI HTML system prompt in `server/_core/sceneHtmlGenerator.ts`
- voice instructions in `server/_core/videoRenderer.ts`
- media query rules in `server/_core/stockMedia.ts`
- strategy prompts in `server/routers/projects.ts` and `server/routers/roadmap.ts`

### Most Important Current Prompts

Most important:

1. `server/routers/scripts.ts` because it defines the scene structure and visual notes.
2. `server/_core/videoRenderer.ts` stable renderer because it is the default visual system.
3. `server/_core/stockMedia.ts` because it chooses the stock media.
4. `server/_core/sceneHtmlGenerator.ts` if AI HTML mode is enabled.

## 3. Current Video Strategy

### Average Scene Length

Script generation computes:

```ts
sceneCount = Math.max(3, Math.min(8, Math.round(durationSeconds / 15)))
```

So the intended average is about 15 seconds per scene.

Actual rendered duration is based on generated TTS audio duration per scene.

### Scenes Per Video

Usually 3-8 scenes, depending on requested duration.

### Average Video Length

The create flow allows 15-600 seconds. The recent tested service-page video was around one minute.

### Is Pacing Tied to Narration Timing?

Partially.

Each scene's visual segment duration is set from the generated audio duration. But internal visual pacing is not tied to word timings or semantic beats.

### Does Each Scene Map to One Paragraph or Sentence?

Each scene maps to one generated narration block. That block can contain multiple sentences, but the renderer treats it as one scene unit.

### Are Scenes Generated Independently or With Awareness of Previous Scenes?

Script scenes are generated together in one JSON call, so the script model can see all scenes when writing them.

HTML scene generation, when enabled, generates each scene sequentially, but each scene prompt only receives:

- scene index
- total scenes
- current title
- current narration
- current visual notes
- project/video/brand data
- theme
- website palette

It does not receive previous rendered HTML, previous selected media, previous layouts, or previous visual summaries.

### Does AI Know What Previous Scenes Looked Like?

No.

This likely explains repeated layouts, repeated rhythm, and weak whole-video visual progression.

## 4. Media System

### How Are Pexels Assets Selected?

File: `server/_core/stockMedia.ts`

Selection flow:

1. Build text from `title + narration + visualNotes`.
2. Choose query using regex rules.
3. Search Pexels videos first.
4. If no video, search Pexels photos.
5. If no Pexels result and Unsplash key exists, search Unsplash photos.
6. Download selected asset.
7. For videos, extract poster frame with FFmpeg.
8. Renderer currently uses the poster/data URI for reliability.

### Is Semantic Search Used?

Only the stock API's own text search. No embeddings.

### Are Embeddings Used?

No.

### Are Tags Stored?

No.

### Are Orientations/Safe Zones Checked?

Orientation is requested from API based on output format:

- `16:9` -> landscape
- `9:16` -> portrait
- `1:1` -> square

Safe zones are not checked.

### Does AI See Thumbnails Before Selection?

No.

### Is Asset Scoring Implemented?

No.

### Is Duplicate Prevention Implemented?

No meaningful duplicate prevention exists yet.

The page number is varied by query and scene index, but there is no render-level used-asset set and no reject/retry loop.

### Are Videos Preferred Over Photos?

Yes. Pexels video search runs first, then photo search.

However, for rendering reliability, the current media scene uses a poster frame as an `<img>`, not the moving video file.

### Is Motion Detection/Scoring Implemented?

No.

### Sample Media Response Object

Current `StockMediaAsset` shape:

```ts
{
  type: "video" | "photo";
  provider: "pexels" | "unsplash";
  localPath: string;
  posterPath?: string;
  renderUri?: string;
  sourceUrl: string;
  photographer?: string;
  attribution?: string;
  query: string;
}
```

Example selected asset metadata:

```json
{
  "type": "video",
  "provider": "pexels",
  "localPath": "output/media-cache/pexels_video_12345.mp4",
  "posterPath": "output/media-cache/pexels_video_12345_poster.jpg",
  "renderUri": "data:image/jpeg;base64,...",
  "sourceUrl": "https://www.pexels.com/video/...",
  "photographer": "Creator Name",
  "attribution": "Video by Creator Name on Pexels",
  "query": "marketing team creating content office"
}
```

## 5. HTML Generation

### Is HTML AI-Generated Fully or Template-Assisted?

Both paths exist:

Default:

- template-assisted / deterministic stable renderer in `server/_core/videoRenderer.ts`

Optional:

- fully AI-generated static HTML/CSS/JS in `server/_core/sceneHtmlGenerator.ts` when `VIDEOFORGE_AI_HTML=1`

### Does AI Generate Tailwind, Raw CSS, React, or Static HTML?

AI HTML mode generates:

- complete static HTML
- raw CSS in `<style>`
- optional inline JS in `<script>`
- no React
- no Tailwind
- no external animation libraries

### Is There a Design System?

For product UI, yes: React components, Tailwind-ish classes, Radix/shadcn style components.

For rendered video scenes, there is not yet a formal video design system. There are:

- theme prompt files
- stable templates
- hard-coded visual archetypes
- brand colors

### Are There Reusable Layout Primitives?

Only inside the stable renderer functions. There is no reusable scene-composition engine yet.

### Is There a Scene Composition Engine?

Not yet.

Current renderer creates one full HTML document per scene. It does not compose a scene from structured objects like media layers, text layers, beat layers, charts, or CTA components.

### Can AI Generate Advanced Scene Types?

Technically, yes in AI HTML mode, if the HTML/CSS is self-contained and within browser capabilities:

- split-screen scenes
- floating cards
- animated charts
- kinetic typography
- masked reveals
- glassmorphism
- UI simulations
- cinematic overlays
- fake app interfaces

But there are constraints:

- no external JS animation libraries
- no external images except allowed font/emoji resources
- no first-class media asset list passed into AI HTML mode today
- no structured timeline
- no previous-scene visual memory
- no validation/scoring beyond basic rendering success

So the browser can support it, but the current orchestration is too thin to guarantee it consistently.

## 6. Branding System

### Is There Already a Render Settings Schema?

Yes, but limited.

Render jobs support:

- `voiceId`
- `voiceSpeed`
- `format`
- `quality`
- `presenterId`
- `avatarEngine`
- `theme`
- `websiteUrl`

No render settings yet for:

- stock media toggle
- illustrations toggle
- overlays toggle
- intro toggle
- outro toggle
- CTA toggle
- logo
- social links
- custom brand asset set

### Is Branding Stored Per Project?

Yes, basic branding is stored on `projects`:

- `brandPrimary`
- `brandSecondary`
- `brandBackground`
- `tone`
- `targetAudience`
- `conversionGoal`
- `description`
- `websiteUrl`
- `pageUrl`

No logo field exists yet in the project schema.

### Can Scenes Access Global Brand Variables?

Yes, render options pass:

- `projectName`
- `videoTitle`
- `brandPrimary`
- `brandSecondary`
- `websiteUrl`
- `theme`

AI HTML also gets `brandColors` and optional extracted website palette.

### Can Prompts Access Those Variables?

Yes for AI script prompts and AI HTML prompts. The stable renderer uses them directly without LLM prompt logic.

### Is There a Brand Memory Object?

No formal brand memory object exists.

There are project fields, but no consolidated brand kit like:

```json
{
  "logo": "...",
  "colors": [],
  "fonts": [],
  "tone": "...",
  "socialLinks": [],
  "cta": "...",
  "visualStyle": "..."
}
```

## 7. Voice + Timing

### How Is Narration Generated?

Script narration is generated by the chat model in `server/routers/scripts.ts`.

Audio is generated scene-by-scene in `server/_core/videoRenderer.ts` using OpenAI TTS:

```text
model: gpt-4o-mini-tts
```

### How Are Timestamps Calculated?

There are no word-level timestamps.

The system:

1. Generates MP3 for each scene.
2. Uses `ffprobe` to get audio duration.
3. Sets that scene's visual segment length to the audio duration.

### Does the Renderer Know Exact Word Timing?

No.

### Is There Subtitle Timing?

No.

### Is There Beat Synchronization?

No formal beat synchronization.

Animations can run over the scene duration using CSS variables, but they are not synchronized to specific words or phrases.

### Can Animations Align to Speech Timing?

Only roughly, by percentages of total scene duration. Not by exact word timing.

## 8. Current Models

### OpenAI Models Used

Chat/text generation:

```text
gpt-4.1
```

Configured in `server/_core/llm.ts`.

TTS:

```text
gpt-4o-mini-tts
```

Configured in `server/_core/videoRenderer.ts`.

### Temperature Settings

No temperature is explicitly set in the LLM wrapper. It uses provider defaults.

### Max Tokens

Most script calls do not set `maxTokens`.

AI HTML generation sets:

```ts
maxTokens: 4000
```

### Structured Outputs

Script generation uses `response_format: { type: "json_schema" }` with strict schemas.

AI HTML generation does not use structured outputs. It asks for raw HTML.

### Retry Logic

No robust LLM retry logic is present in the inspected path.

AI HTML mode has a fallback: if AI HTML generation throws, the stable renderer is used.

### Hallucination Safeguards

Some safeguards exist:

- JSON schema for script outputs.
- Strict prompt rules forbidding scene labels.
- AI HTML prompt forbids external files except limited resources.
- Renderer falls back to stable HTML if AI HTML fails.

Missing safeguards:

- no visual QA scoring
- no thumbnail review before media selection
- no duplicate media detector
- no scene-memory validator
- no prompt centralization enforcement
- no structured visual plan validation

## 9. Most Important Question

### What Does VideoForge Currently Believe a Scene Is?

Currently, VideoForge believes a scene is:

```text
A single narration unit with an internal title, optional visual notes, one estimated/actual duration, and one generated HTML composition rendered with one audio file.
```

In the default stock-media path, it is even narrower:

```text
One stock media background + one text/title layer + simple overlays + one audio narration segment.
```

It does not yet believe a scene is:

- an emotional moment
- a sequence of timed shots
- a composition of media layers
- a beat-synchronized animation container
- a progressive visual argument
- a rhythm-aware part of a full video arc

That is the core reason the output can still feel like a slide deck.

## Recommended Architecture Direction

The external suggestion is aligned with the codebase needs.

Recommended new data model:

```ts
type VisualStrategy = {
  videoArc: string;
  pacing: "calm" | "balanced" | "high-energy";
  visualLanguage: string[];
  avoid: string[];
  sceneMemory: SceneMemory[];
};

type DirectedScene = {
  id: number;
  purpose: string;
  emotion: string;
  narration: string;
  durationSeconds: number;
  beats: VisualBeat[];
  transitionIn?: TransitionSpec;
  transitionOut?: TransitionSpec;
};

type VisualBeat = {
  start: number;
  end: number;
  intent: string;
  mediaNeed?: MediaNeed;
  layers: LayerSpec[];
  motion: MotionSpec;
};

type LayerSpec =
  | { type: "stock_media"; assetRole: string; crop: string; zIndex: number }
  | { type: "illustration"; description: string; zIndex: number }
  | { type: "ui_card"; content: string; zIndex: number }
  | { type: "chart"; chartKind: string; dataIntent: string; zIndex: number }
  | { type: "cta"; label: string; zIndex: number };
```

Recommended new pipeline:

```text
SCRIPT
-> VISUAL STRATEGY JSON
-> DIRECTED SCENES JSON
-> BEAT PLAN JSON
-> MEDIA QUERIES + MEDIA SELECTION
-> MEDIA SCORING + DEDUPE
-> HTML COMPOSITION
-> FRAME PREVIEW QA
-> FINAL RENDER
```

## Highest-Value Fixes

1. Add a beat planner before HTML generation.
2. Select multiple media assets per scene.
3. Track used media IDs and reject repeats.
4. Add scene memory so later scenes know previous layouts/media.
5. Add a formal outro renderer instead of treating the last scene as a normal scene.
6. Add structured brand kit support.
7. Add timeline data independent of CSS.
8. Add frame preview QA before full render.
9. Centralize all prompts under `server/prompts/`.

