# VideoForge Debug Deposit

This package is meant to be shared with another AI assistant for review/debugging.

## Goal

Improve VideoForge's generated videos so they feel like polished marketing videos instead of slide decks.

## Main Issues

- Some media repeats inside the same video.
- The outro can reuse earlier media instead of becoming a designed CTA ending.
- Scenes can still feel like one stock image plus a text overlay.
- Videos need more dynamic visual structure:
  - multiple visual beats per scene
  - stock photos/videos
  - animated illustration overlays
  - UI callouts
  - charts/cards/comment bubbles
  - better transitions
  - branded intro/outro
- The render settings should eventually expose options for:
  - stock media
  - illustration overlays
  - animated overlays
  - intro
  - outro
  - CTA
  - logo
  - social links
  - brand colors

## Important Constraints

- Do not include or request `.env` secrets.
- Pexels is currently the only confirmed stock media API.
- Unsplash access is pending.
- Product UI/copy/layout should stay minimal and consistent with the existing app unless explicitly changed.
- Avoid visible labels like "Scene 1", "Slide", "Chapter", or production language in generated videos.

## Most Relevant Files

- `server/_core/videoRenderer.ts`
  - Main renderer.
  - Generates HTML scenes, previews, screenshots, audio, and final MP4 segments.
- `server/_core/stockMedia.ts`
  - Picks and downloads stock media.
  - Currently selects one asset per scene and needs stronger repeat prevention / multi-asset support.
- `server/_core/sceneHtmlGenerator.ts`
  - AI HTML scene generator when enabled.
- `server/routers/scripts.ts`
  - Script generation, enhancement, and natural marketing video rules.
- `server/routers/renderJobs.ts`
  - Render job creation and default render settings.
- `server/_core/renderSimulation.ts`
  - Real render lifecycle and progress updates.
- `scripts/preview-render-frames.ts`
  - Fast preview-frame tool.
- `docs/prompt-library.md`
  - Current prompt map.
- `server/prompts/`
  - Prompt storage folder.

## Recommended Next Improvements

1. Media selection
   - Track selected provider IDs during a render.
   - Reject repeated media.
   - Select 2-4 assets per scene when possible.
   - Prefer assets with clean composition and space for overlays.

2. Dynamic scenes
   - Convert each scene into timed visual beats.
   - Use beat-level transitions and animated overlays.
   - Reduce reliance on one full-screen background per scene.

3. Outro
   - Add a specific outro renderer.
   - Use logo/brand name, CTA button, website/social links, and brand colors.
   - Do not reuse the first scene's media as the ending.

4. Intro
   - Add optional logo/brand opening.
   - Keep it short.

5. Brand kit
   - Support logo upload.
   - Store custom brand colors.
   - Optionally extract colors from logo or website.

6. Prompt storage
   - Wire TypeScript code to load prompt files from `server/prompts/`.
   - Avoid duplicating important prompt rules inside multiple TypeScript files.

## Verification Already Used

- `npm run check`
- `npm run preview:frames`
- Manual full render test
- Frame contact sheet inspection

