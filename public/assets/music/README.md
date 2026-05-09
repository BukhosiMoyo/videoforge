# Background Music Library

This directory contains the local, curated library of background music used by the VideoForge rendering pipeline.

## Important Requirements

**1. Licensing:**
All tracks placed in this directory MUST be royalty-free or properly licensed for commercial and public use. DO NOT place copyrighted or unlicensed music here.

**2. Filenames and Moods:**
The AI selects music based on the generated `VisualStrategy` and maps it to specific file names. The supported files are:
- `cinematic.mp3`
- `uplifting.mp3`
- `corporate.mp3`
- `motivational.mp3`
- `tech.mp3`
- `minimal.mp3`

**3. Recommended Format:**
- Format: `.mp3` or `.wav` (MP3 preferred for smaller bundle sizes).
- Sample Rate: 44.1kHz or 48kHz.
- Bitrate: 192kbps or higher.

**4. Recommended Duration:**
Tracks should ideally be at least 60 seconds long. Shorter tracks are supported and will loop automatically using FFmpeg's `-stream_loop` feature, but longer tracks sound more natural since they won't repeat phrases frequently.

**5. Volume Guidance:**
Tracks do not need to be artificially lowered in volume before saving them here. The VideoForge audio pipeline will automatically "duck" the background music volume (defaulting to a safe level, e.g., 0.15 relative to 1.0 narration) and apply dynamic fade-ins and fade-outs to match the video duration.

## Fallback Behavior

If the renderer attempts to select a track (e.g., `uplifting.mp3`) but the file does not exist, the renderer will safely fall back to a narration-only export without crashing. The metadata output (`job_<id>_music.json`) will document the fallback reason.
