# VideoForge Studio — Kokoro TTS Voice Catalogue

VideoForge uses the **Kokoro ONNX** text-to-speech engine for narration generation. Kokoro runs entirely locally with no API cost or internet requirement. The model files are cached at `/Users/maxx/.cache/hyperframes/tts/models/` on the Symaxx Mac.

---

## Available Voices

The following voices were confirmed available and tested on the Symaxx machine during the initial build session.

| Voice ID | Gender | Character | Best For | Tested |
|---|---|---|---|---|
| `am_onyx` | Male | Deep, authoritative, confident | Professional explainers, B2B content | ✅ Used in AI Automation video |
| `bm_george` | Male | Warm, British, measured | Educational content, long-form narration | ✅ Tested |
| `bm_daniel` | Male | Clear, neutral British | Corporate, formal presentations | ✅ Tested |
| `am_liam` | Male | Energetic, American | Marketing, upbeat product videos | ✅ Tested |
| `bm_lewis` | Male | Smooth, professional | Brand videos, premium feel | ✅ Tested |
| `af_sarah` | Female | Clear, professional American | General purpose, mixed audience | Available |
| `af_nicole` | Female | Warm, conversational | Social content, approachable brand | Available |
| `bf_emma` | Female | Crisp, British | Corporate, authoritative | Available |

**Prefix key:** `a` = American accent, `b` = British accent, `m` = male, `f` = female.

---

## Recommended Settings

The following settings were used for the AI Automation Hub video and produced the best results:

| Setting | Value | Notes |
|---|---|---|
| Voice | `am_onyx` | Deep, confident, professional |
| Speed | `1.2` | Slightly faster than natural — keeps energy high without sounding rushed |
| Pitch | `1.0` | Natural pitch, no adjustment needed |

For social media content (Reels, TikTok), consider increasing speed to `1.3–1.4` to match the faster pacing expected on those platforms.

---

## How TTS Generation Works

The Kokoro model is invoked via the Hermes agent's Python virtual environment:

```bash
/Users/maxx/.hermes/hermes-agent/venv/bin/python -c "
import kokoro_onnx, soundfile as sf
k = kokoro_onnx.Kokoro('/Users/maxx/.cache/hyperframes/tts/models/kokoro-v1.0.onnx',
                        '/Users/maxx/.cache/hyperframes/tts/models/voices.bin')
samples, rate = k.create('Your narration text here', voice='am_onyx', speed=1.2)
sf.write('output.wav', samples, rate)
"
```

The output WAV is then converted to MP3 using ffmpeg:

```bash
ffmpeg -y -i output.wav -codec:a libmp3lame -qscale:a 2 output.mp3
```

The MP3 is placed in the Hyperframes project directory and referenced in the `index.html` composition via `data-audio-src`.

---

## Adding New Voices

Kokoro supports additional voice packs. To add a new voice, download the voice weights file and place it in the models directory. The voice ID must match the identifier in the `voices.bin` file. Consult the Kokoro ONNX documentation for the full list of available voices and how to download additional packs.

---

## Voice Preview in the App

The Voice Selection Panel in VideoForge generates a short preview sample by calling a server-side tRPC procedure (`voices.preview`) that runs the Kokoro TTS on a fixed sample sentence and returns the audio as a base64-encoded WAV. The client plays this using the HTML5 Audio API.

The sample sentence used for preview is:
> *"At Symaxx, we don't just run campaigns — we build conversion systems that compound over time."*
