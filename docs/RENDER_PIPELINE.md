# VideoForge Studio — Render Pipeline Guide

This document describes how the complete video render pipeline works, from a script in the database to a finished MP4 file on the local machine.

---

## Pipeline Overview

```
Script (scenes in DB)
        │
        ▼
1. Narration Generation (Kokoro TTS)
        │  → narration.wav + narration.mp3
        ▼
2. Composition Build (Hyperframes HTML)
        │  → index.html (GSAP timeline, 1920×1080 or variant)
        ▼
3. Lint & Validate
        │  → npx hyperframes lint (0 errors required)
        ▼
4. Frame Capture & Encode (Hyperframes render)
        │  → draft.mp4 (30fps, H.264, AAC audio)
        ▼
5. Video Library Entry Created
        │  → videos table record with localPath
        ▼
6. Roadmap Status Updated
        │  → roadmapPages.renderStatus = 'complete'
```

---

## Step 1: Narration Generation

The narration text is assembled from all scenes in order. The Kokoro ONNX model is invoked via the Hermes Python venv to produce a WAV file, which is then converted to MP3 by ffmpeg.

**Key parameters:**
- Voice: selected from the Voice Selection Panel (default: `am_onyx`)
- Speed: 0.5–2.0 (default: 1.2)
- Output: `{project_dir}/narration.mp3` and `{project_dir}/narration.wav`

**Duration formula:** The actual rendered audio duration determines the total video length. The app's duration estimate (charCount / 14.5) is used for planning only.

---

## Step 2: Composition Build

The Hyperframes HTML composition is a single `index.html` file that contains:
- All scene `<div>` elements with `class="scene clip"` and `data-start` / `data-duration` attributes
- A GSAP timeline in a `<script>` block that animates scene transitions
- An `<audio>` element with `data-audio-src="narration.mp3"` that Hyperframes automatically mixes into the output
- Brand colours from the project settings applied as CSS custom properties

**Format dimensions:**

| Format | Width | Height | Use Case |
|---|---|---|---|
| 16:9 | 1920px | 1080px | YouTube, website embed |
| 9:16 | 1080px | 1920px | Instagram Reels, TikTok |
| 1:1 | 1080px | 1080px | LinkedIn, square posts |

---

## Step 3: Lint & Validate

Before rendering, the composition is validated with:

```bash
npx hyperframes@0.4.45 lint
```

Common lint errors and fixes:

| Error | Fix |
|---|---|
| `gsap_exit_missing_hard_kill` | Add `tl.set("#sceneN", { opacity: 0 }, exitTime)` after each exit tween |
| `gsap_animates_clip_element` with `visibility` | Remove `visibility` from `tl.set()` on clip elements — framework manages this |
| `scene_layer_missing_visibility_kill` | Warning only — does not block render |
| `composition_file_too_large` | Warning only — split into sub-compositions if > 400 lines |

The render proceeds if there are 0 errors (warnings are acceptable).

---

## Step 4: Frame Capture & Encode

```bash
cd {project_dir}
npx hyperframes@0.4.45 render --output draft.mp4
```

For production quality:

```bash
npx hyperframes@0.4.45 render --quality high --output final.mp4
```

**Render performance on the Symaxx Mac (M-series, 12 cores):**
- Draft quality: ~2–3 minutes for a 100-second video
- High quality: ~5–8 minutes for a 100-second video

The renderer uses 4 parallel workers by default (auto-detected from core count). GPU acceleration is used via the system browser.

**Output format:** H.264 video, AAC audio, MP4 container. Compatible with all major platforms.

---

## Step 5: Video Library Entry

On render completion, the server creates a `videos` record:

```ts
await createVideo({
  projectId,
  renderJobId,
  userId,
  title: `${projectName} — ${format} ${quality}`,
  format,
  durationSeconds,
  fileSizeMb,
  localPath: outputPath,
  voiceId,
  pageSlug,
});
```

The `localPath` is the absolute path to the MP4 on the local machine.

---

## Step 6: Roadmap Update

After a video is created, the corresponding `roadmapPages` record is updated:

```ts
await updateRoadmapPage(roadmapPageId, {
  renderStatus: 'complete',
  videoId: newVideoId,
});
```

---

## Troubleshooting

**"Failed to load resource: 404"** during render — Non-blocking. The renderer tried to load an external icon or font that was not cached. The video renders correctly with fallback rendering.

**Render hangs at 65%** — Usually a memory issue. Close other applications and retry. The render uses ~2–4 GB RAM for a 100-second 1080p video.

**Audio not in output** — Verify `narration.mp3` exists in the project directory and that the `data-audio-src` attribute in `index.html` points to the correct relative path.

**Kokoro TTS fails** — Check that the Hermes venv is intact at `/Users/maxx/.hermes/hermes-agent/venv/` and that the model files exist at `/Users/maxx/.cache/hyperframes/tts/models/`.
