/**
 * HeyGen API client for AI avatar video generation.
 *
 * Docs: https://docs.heygen.com/reference/generate-video-v2
 *
 * Flow:
 *   1. createHeyGenVideo()  → returns { videoId }
 *   2. pollHeyGenVideo()    → polls until status === "completed" | "failed"
 *   3. downloadHeyGenVideo() → downloads the MP4 to a local path
 */

import fs from "fs";
import path from "path";
import https from "https";
import http from "http";

const HEYGEN_BASE = "https://api.heygen.com";

function getApiKey(): string {
  const key = process.env.HEYGEN_API_KEY;
  if (!key) throw new Error("HEYGEN_API_KEY is not set in .env");
  return key;
}

// ─── Types ────────────────────────────────────────────────────────────────────

export interface HeyGenAvatarInput {
  /** HeyGen avatar_id — from your HeyGen dashboard or list-avatars API */
  avatarId: string;
  /** The script text to speak */
  script: string;
  /** Voice ID from HeyGen (or leave undefined to use avatar's default voice) */
  voiceId?: string;
  /** Output resolution: 360p | 480p | 720p | 1080p */
  resolution?: "360p" | "480p" | "720p" | "1080p";
  /** Aspect ratio */
  ratio?: "16:9" | "9:16" | "1:1";
}

export interface HeyGenVideoStatus {
  videoId: string;
  status: "pending" | "processing" | "completed" | "failed";
  videoUrl?: string;
  error?: string;
}

// ─── List available avatars ───────────────────────────────────────────────────

export async function listHeyGenAvatars(): Promise<Array<{ avatarId: string; avatarName: string; gender: string; previewImageUrl: string }>> {
  const res = await fetch(`${HEYGEN_BASE}/v2/avatars`, {
    headers: {
      "X-Api-Key": getApiKey(),
      "Content-Type": "application/json",
    },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`HeyGen list avatars failed (${res.status}): ${body}`);
  }
  const data = await res.json() as any;
  return (data.data?.avatars ?? []).map((a: any) => ({
    avatarId: a.avatar_id,
    avatarName: a.avatar_name,
    gender: a.gender ?? "unknown",
    previewImageUrl: a.preview_image_url ?? "",
  }));
}

// ─── List available voices ────────────────────────────────────────────────────

export async function listHeyGenVoices(): Promise<Array<{ voiceId: string; language: string; gender: string; name: string }>> {
  const res = await fetch(`${HEYGEN_BASE}/v2/voices`, {
    headers: {
      "X-Api-Key": getApiKey(),
      "Content-Type": "application/json",
    },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`HeyGen list voices failed (${res.status}): ${body}`);
  }
  const data = await res.json() as any;
  return (data.data?.voices ?? []).map((v: any) => ({
    voiceId: v.voice_id,
    language: v.language ?? "en",
    gender: v.gender ?? "unknown",
    name: v.display_name ?? v.name ?? v.voice_id,
  }));
}

// ─── Create a video ───────────────────────────────────────────────────────────

export async function createHeyGenVideo(input: HeyGenAvatarInput): Promise<{ videoId: string }> {
  const body = {
    video_inputs: [
      {
        character: {
          type: "avatar",
          avatar_id: input.avatarId,
          avatar_style: "normal",
        },
        voice: input.voiceId
          ? { type: "text", input_text: input.script, voice_id: input.voiceId }
          : { type: "text", input_text: input.script },
        background: { type: "color", value: "#1a1a2e" },
      },
    ],
    dimension: resolutionToDimension(input.resolution ?? "720p", input.ratio ?? "16:9"),
    aspect_ratio: null,
    test: false,
  };

  const res = await fetch(`${HEYGEN_BASE}/v2/video/generate`, {
    method: "POST",
    headers: {
      "X-Api-Key": getApiKey(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`HeyGen video creation failed (${res.status}): ${errBody}`);
  }

  const data = await res.json() as any;
  const videoId = data.data?.video_id ?? data.video_id;
  if (!videoId) throw new Error(`HeyGen returned no video_id: ${JSON.stringify(data)}`);
  return { videoId };
}

// ─── Poll video status ────────────────────────────────────────────────────────

export async function getHeyGenVideoStatus(videoId: string): Promise<HeyGenVideoStatus> {
  const res = await fetch(`${HEYGEN_BASE}/v1/video_status.get?video_id=${encodeURIComponent(videoId)}`, {
    headers: {
      "X-Api-Key": getApiKey(),
      "Content-Type": "application/json",
    },
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`HeyGen status check failed (${res.status}): ${errBody}`);
  }

  const data = await res.json() as any;
  const d = data.data ?? data;

  return {
    videoId,
    status: d.status ?? "pending",
    videoUrl: d.video_url ?? undefined,
    error: d.error ?? undefined,
  };
}

// ─── Poll until done ──────────────────────────────────────────────────────────

export async function pollHeyGenVideo(
  videoId: string,
  opts: { intervalMs?: number; timeoutMs?: number; onProgress?: (pct: number) => void } = {}
): Promise<HeyGenVideoStatus> {
  const { intervalMs = 5000, timeoutMs = 600_000, onProgress } = opts;
  const deadline = Date.now() + timeoutMs;
  let attempt = 0;

  while (Date.now() < deadline) {
    const status = await getHeyGenVideoStatus(videoId);

    if (status.status === "completed") {
      onProgress?.(100);
      return status;
    }
    if (status.status === "failed") {
      throw new Error(`HeyGen render failed: ${status.error ?? "unknown error"}`);
    }

    // Estimate progress: processing usually takes 1-3 min
    attempt++;
    const estimatedPct = Math.min(90, attempt * 5);
    onProgress?.(estimatedPct);

    await new Promise(r => setTimeout(r, intervalMs));
  }

  throw new Error(`HeyGen video timed out after ${timeoutMs / 1000}s`);
}

// ─── Download the finished video ─────────────────────────────────────────────

export async function downloadHeyGenVideo(videoUrl: string, destPath: string): Promise<void> {
  await fs.promises.mkdir(path.dirname(destPath), { recursive: true });

  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(destPath);
    const protocol = videoUrl.startsWith("https") ? https : http;

    const request = protocol.get(videoUrl, (response) => {
      if (response.statusCode === 301 || response.statusCode === 302) {
        // Follow redirect
        const redirectUrl = response.headers.location!;
        file.close();
        fs.unlinkSync(destPath);
        downloadHeyGenVideo(redirectUrl, destPath).then(resolve).catch(reject);
        return;
      }
      if (response.statusCode !== 200) {
        reject(new Error(`Download failed with status ${response.statusCode}`));
        return;
      }
      response.pipe(file);
      file.on("finish", () => { file.close(); resolve(); });
    });

    request.on("error", (err) => {
      fs.unlink(destPath, () => {});
      reject(err);
    });
  });
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function resolutionToDimension(resolution: string, ratio: string): { width: number; height: number } {
  const dims: Record<string, Record<string, { width: number; height: number }>> = {
    "16:9": {
      "360p":  { width: 640,  height: 360  },
      "480p":  { width: 854,  height: 480  },
      "720p":  { width: 1280, height: 720  },
      "1080p": { width: 1920, height: 1080 },
    },
    "9:16": {
      "360p":  { width: 360,  height: 640  },
      "480p":  { width: 480,  height: 854  },
      "720p":  { width: 720,  height: 1280 },
      "1080p": { width: 1080, height: 1920 },
    },
    "1:1": {
      "360p":  { width: 360,  height: 360  },
      "480p":  { width: 480,  height: 480  },
      "720p":  { width: 720,  height: 720  },
      "1080p": { width: 1080, height: 1080 },
    },
  };
  return dims[ratio]?.[resolution] ?? { width: 1280, height: 720 };
}

// ─── Check if HeyGen is configured ───────────────────────────────────────────

export function isHeyGenConfigured(): boolean {
  return !!process.env.HEYGEN_API_KEY;
}
