# VideoForge Prompt Library

This file is the current prompt map for VideoForge. It is meant to give us one place to review the AI instructions before we move every prompt into a formal prompt storage system.

## Current Prompt Locations

### Script Writing

File: `server/routers/scripts.ts`

Used for:
- Generating a script from the Script Studio flow.
- Generating a script from a roadmap/service page.
- Enhancing an existing script.
- Generating a script from the Create Video wizard idea flow.

Current global rules:

```text
Video style rules:
- Write for a realistic marketing video, not a slide deck or PowerPoint.
- The viewer must never hear or see production labels like "scene one", "scene 1", "slide", "chapter", or "section".
- Scene titles are internal planning handles only. Make them short content beats, not labels.
- Narration must sound like a confident brand narrator speaking naturally.
- Educate first and sell second. Be helpful, grounded, and specific; avoid hype, gimmicks, jokes, and filler.
- Visual notes must describe real footage, product/action shots, subtle motion, and supporting graphics. Do not ask for visible scene numbers, title cards, or script labels.
```

Prompt entry points:

```text
generateScript
Purpose: Write a general page script.
Output: JSON with title and scenes.
Location: server/routers/scripts.ts
```

```text
generateForPage
Purpose: Write a script for a roadmap/service page.
Output: JSON with title and scenes, then persists script and scenes.
Location: server/routers/scripts.ts
```

```text
enhanceScript
Purpose: Rewrite an existing script to improve clarity, engagement, and conversion.
Output: JSON scenes with improved narration and visual notes.
Location: server/routers/scripts.ts
```

```text
generateFromIdea
Purpose: Write a script from the Create Video wizard idea.
Output: JSON with title and scenes, then persists script and scenes.
Location: server/routers/scripts.ts
```

## Scene HTML / Motion Design

File: `server/_core/sceneHtmlGenerator.ts`

Used when `VIDEOFORGE_AI_HTML=1`.

Controls:
- How AI-generated HTML scenes are designed.
- Motion style.
- Whether each scene uses diagrams, icons, charts, or illustrations.
- Whether scene labels are forbidden.

Current hard rule:

```text
Never show production labels such as "Scene 1", "Scene 1 of 4", "slide", "chapter", "section", or any numbering that makes the video feel like a script.
```

Theme prompt files:

```text
server/prompts/agency.md
server/prompts/bold.md
server/prompts/cinematic.md
server/prompts/educational.md
server/prompts/minimal.md
server/prompts/neon.md
server/prompts/tech.md
```

These files describe visual styles, layout archetypes, animation behavior, and color usage for each theme.

## Visual Strategy

Files:

```text
server/_core/visualStrategy.ts
server/prompts/video/visual-strategy.md
```

Used for:
- Creating a first-class strategy object after the script/scenes exist and before rendering.
- Defining the overall video arc, pacing, visual language, avoid list, brand tone, audience, conversion goal, and optional intro/outro style.
- Writing inspectable render metadata to `output/render-metadata/job_<id>_visual_strategy.json`.

Current limitation:
- The strategy is generated and logged, but it does not change visual output yet.
- Scene memory, beat planning, media dedupe, intro/outro composition, and renderer changes are intentionally not part of this step.

## Scene Memory

File: `server/_core/sceneMemory.ts`

Used for:
- Creating render-level memory for a single video render.
- Tracking layout intents, media queries, provider asset ids, motion styles, visual patterns, and scene summaries.
- Writing inspectable render metadata to `output/render-metadata/job_<id>_scene_memory.json`.

Current limitation:
- Memory is initialized and written as metadata, but it does not influence rendering yet.
- Beat planning, media dedupe, scene summarization, and visual output changes are intentionally not part of this step.

## Directed Scenes

Files:

```text
server/_core/directedScenes.ts
server/prompts/video/directed-scenes.md
```

Used for:
- Transforming shallow script scenes into richer creative direction objects.
- Defining each scene's purpose, emotion, layout intent, media strategy, motion style, visual pattern, and avoid list.
- Producing `memoryUpdate` fields that update render-level scene memory.
- Writing inspectable render metadata to `output/render-metadata/job_<id>_directed_scenes.json`.

Current limitation:
- Directed scenes update metadata only. They do not change renderer output yet.
- Beat planning, media dedupe, intro/outro rendering, and HTML composition changes are intentionally not part of this step.

## Beat Plans

Files:

```text
server/_core/beatPlans.ts
server/prompts/video/beat-planner.md
```

Used for:
- Breaking each directed scene into 2-5 smaller visual beats.
- Defining percentage timing, visual action, composition, CSS-friendly motion, media needs, and overlay ideas.
- Writing inspectable render metadata to `output/render-metadata/job_<id>_beat_plans.json`.

Current limitation:
- Beat plans are metadata only. They do not change renderer output, media selection, dedupe, intro/outro rendering, or HTML composition yet.
- Scene memory is not further updated from beat-level patterns in this step.

## Beat Copy

Files:

```text
server/_core/beatCopy.ts
server/prompts/video/beat-copy.md
```

Used for:
- Turning internal BeatPlan direction into short, polished on-screen overlay copy.
- Creating copy for UI cards, stat cards, comment bubbles, mini headlines, CTA fragments, labels, and tags.
- Preventing renderer overlays from showing internal planning/prompt language.
- Writing inspectable render metadata to `output/render-metadata/job_<id>_beat_copy.json`.

Current limitation:
- Beat copy does not change narration.
- It does not add animations, multi-asset rendering, intro/outro rendering, or timeline sync.
- If generation fails, the renderer receives safe fallback copy instead of raw BeatPlan text.

## Media Needs

Files:

```text
server/_core/mediaNeeds.ts
server/prompts/video/media-needs-planner.md
```

Used for:
- Converting beat-level media needs into structured stock media search intentions.
- Defining concrete queries, alternate queries, mood, composition needs, visual purpose, avoid lists, preferred asset type, and safe zone.
- Writing inspectable render metadata to `output/render-metadata/job_<id>_media_needs.json`.

Current limitation:
- Media needs are metadata only. They do not change Pexels/Unsplash selection, media dedupe, multi-asset selection, renderer output, or HTML composition yet.

## Media Selection Preparation

File: `server/_core/mediaSelectionPlan.ts`

Used for:
- Converting `MediaNeedsPlan` into candidate stock search requests.
- Preparing render-level media selection memory for provider IDs, source URLs, and queries.
- Detecting repeated queries in metadata without changing actual stock API behavior.
- Previewing real stock media selection conservatively when stock API keys are available.
- Writing inspectable render metadata to `output/render-metadata/job_<id>_media_selection_plan.json`.

Current limitation:
- This is metadata-only preparation. Preview selection may call Pexels or Unsplash when API keys are available.
- It does not replace `resolveSceneStockMedia()`.
- It does not select multiple assets or change renderer output yet.
- It limits preview selection to at most 2 media needs per scene.

## Media Usage Adapter

Files:

```text
server/_core/videoRenderer.ts
server/_core/env.ts
```

Used for:
- Allowing the renderer to optionally consume preview-selected media from `MediaSelectionPlan`.
- Keeping the behavior disabled by default behind `VIDEOFORGE_USE_MEDIA_SELECTION_PLAN=1`.
- Mapping one selected media asset per scene into the current `StockMediaAsset` renderer shape.
- Writing inspectable render metadata to `output/render-metadata/job_<id>_media_usage.json`.

Current limitation:
- Only one selected asset per scene can be consumed.
- Primary selected assets are preferred.
- If disabled or if selected media is unusable, the existing `resolveSceneStockMedia()` path remains the fallback.
- Beat timing, multi-asset rendering, intro/outro rendering, and layout composition are still not consumed.

## Stable Renderer Rules

File: `server/_core/videoRenderer.ts`

Used by default when AI HTML generation is off.

Controls:
- Stock media scene layout.
- Fallback scene layout.
- Frame preview rendering.
- Full MP4 rendering.
- Whether stock media uses Pexels posters or local media.
- Whether scene labels appear.

Current behavior:
- No visible `Scene 1 of 4` labels.
- Pexels video poster frames are embedded into scene HTML as data URIs so screenshots do not go blank.
- Scene title remains visible as the main overlay.
- A small brand footer and Pexels credit remain visible.

Current limitation:
- The renderer still behaves like one background per scene with text overlay.
- It does not yet build multi-shot scenes, animated illustration overlays, intro sequences, outro sequences, logo lockups, or CTA compositions.

## Stock Media Selection

File: `server/_core/stockMedia.ts`

Used for:
- Choosing Pexels video/photo assets per scene.
- Caching media.
- Extracting poster frames from Pexels videos.

Current query rules:

```text
social / instagram / facebook / linkedin / content / post / caption / calendar
→ marketing team creating content office

audience / engagement / comments / community / followers / messages
→ happy business owner using phone customers

strategy / planning / creative / campaign / brand
→ creative agency team planning campaign

report / analytics / metrics / performance / roi / results / growth
→ marketing analytics team laptop office

consultation / book / call / meeting / client
→ business consultation meeting happy client

workflow / system / automation / crm / email / process
→ business team workflow laptop office
```

Current limitation:
- It picks one asset per scene.
- It can repeat assets across scenes.
- It does not yet reject visually weak or repeated media.
- It does not yet pick multiple media assets per scene.

## Roadmap / Page Strategy Prompts

Files:

```text
server/routers/projects.ts
server/routers/roadmap.ts
```

Used for:
- Choosing which website pages should become videos.
- Ranking pages by importance.
- Creating video roadmap pages.

Current limitation:
- These prompts are embedded in TypeScript.
- They should move into central prompt files.

## Voice Prompt

File: `server/_core/videoRenderer.ts`

Used for OpenAI TTS.

Current instruction:

```text
Speak like a confident senior brand narrator for a polished business video.
Use natural pacing, clear articulation, warm authority, and subtle emotional emphasis.
Avoid sounding robotic, rushed, theatrical, or overly salesy.
```

## Prompt Storage

Initial prompt storage now exists in this structure:

```text
server/prompts/
  README.md
  script/
    natural-marketing-video-rules.md
  video/
    visual-strategy.md
    directed-scenes.md
    beat-planner.md
    media-needs-planner.md
  visuals/
    dynamic-marketing-renderer.md
    intro.md
    outro.md
    cta.md
  media/
    pexels-query-rules.md
    media-selection.md
    media-rejection.md
  voice/
    narrator.md
  strategy/
    service-page-video.md
```

The remaining work is to wire the TypeScript code to load these files directly instead of keeping duplicated prompt text embedded in code.

## Next Prompt Work

The next prompt pass should add rules for:

- Multi-shot scenes: each scene can contain 2-4 visual moments instead of one static background.
- Media variety: prevent repeating the same image/video inside one final video unless explicitly requested.
- Illustration overlays: add animated shapes, icons, charts, comment bubbles, content cards, analytics callouts, and CTA buttons over stock media.
- Intro templates: logo reveal, brand color motion, optional opening image/illustration.
- Outro templates: logo, CTA button, social handles, website, contact details, and optional brand pattern.
- Project brand extraction: logo upload, website colors, manual brand colors, and custom brand assets.
- Render options: toggles for stock media, illustrations, animated overlays, intro, outro, CTA, logo, social links, and brand colors.

## Current Service Video Prompt Direction

For service-page videos, the ideal instruction should be:

```text
Create a realistic marketing video for a service page.
The video should feel like a polished commercial/explainer, not a slide deck.
Use natural narration, real-world business context, and visual direction that mixes footage, subtle illustrations, animated UI callouts, charts, and branded CTA moments.
Do not display scene numbers, slide labels, chapter labels, or production language.
Avoid keeping one static image on screen for too long. Each scene should have multiple visual beats and motion layers.
The outro must include a polished CTA moment with the brand/logo, website or social links when available, and one clear action.
```
