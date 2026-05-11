/**
 * VideoForge Real Render Pipeline
 *
 * Mode 1: Animated HTML slides → Puppeteer screenshots → FFmpeg MP4
 * Mode 2: Presenter talking-head → SadTalker (photo + audio → lip-synced video)
 *
 * Both modes use OpenAI's current TTS model for voice generation.
 * Animated mode uses GPT-4.1 via sceneHtmlGenerator.ts for cinematic AI slides.
 */

import { exec as execCb } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import path from "path";
import { pathToFileURL } from "url";
import { ENV } from "./env.js";
import { generateAllSceneHtml, type VideoTheme, type BrandColors } from "./sceneHtmlGenerator.js";
import { getStockMediaTiming, resetStockMediaTiming, resolveSceneStockMedia, type StockMediaAsset } from "./stockMedia.js";
import type { SelectedMediaAsset } from "./mediaSelectionPlan.js";
import type { BeatPlan, VisualBeat } from "./beatPlans.js";
import type { BeatCopy, BeatCopyPlan } from "./beatCopy.js";
import { createOutroPlan, type BrandIdentity, type OutroMetadata, type OutroPlan } from "./brandIdentity.js";
import { elapsedMs, getOrCreateSceneTiming, nowMs, writeRenderTimingMetadata, type RenderTimingMetadata } from "./renderTimings.js";
import { EphemeralMediaServer } from "./ephemeralMediaServer.js";
import type { BackgroundMusicPlan } from "./backgroundMusic.js";
import type { ProjectVideoContext } from "./projectContext.js";

const execAsync = promisify(execCb);

// ─── Config ──────────────────────────────────────────────────────────────────

const OUTPUT_DIR = path.resolve(process.cwd(), "output");
const VIDEOS_DIR = path.join(OUTPUT_DIR, "videos");
const AUDIO_DIR = path.join(OUTPUT_DIR, "audio");
const FRAMES_DIR = path.join(OUTPUT_DIR, "frames");
const TEMP_DIR = path.join(OUTPUT_DIR, "temp");
const RENDER_METADATA_DIR = path.join(OUTPUT_DIR, "render-metadata");

// Ensure directories exist
async function ensureDirs() {
  await fs.mkdir(VIDEOS_DIR, { recursive: true });
  await fs.mkdir(AUDIO_DIR, { recursive: true });
  await fs.mkdir(FRAMES_DIR, { recursive: true });
  await fs.mkdir(TEMP_DIR, { recursive: true });
}

// ─── Types ───────────────────────────────────────────────────────────────────

export interface Scene {
  id: number;
  title: string;
  narration: string;
  visualNotes?: string | null;
  position: number;
  durationSeconds?: number | null;
}

export interface RenderOptions {
  jobId: number;
  projectId: number;
  scriptId: number;
  scenes: Scene[];
  voiceId: string;
  voiceSpeed: number;
  format: "16:9" | "9:16" | "1:1";
  quality: "preview" | "draft" | "high";
  presenterId?: number | null;
  presenterImagePath?: string | null;
  projectName?: string;
  videoTitle?: string;
  brandPrimary?: string;
  brandSecondary?: string;
  brandBackground?: string;
  brandIdentity?: BrandIdentity;
  theme?: VideoTheme;
  websiteUrl?: string;
  selectedMediaAssets?: SelectedMediaAsset[];
  beatPlans?: BeatPlan[];
  beatCopyPlans?: BeatCopyPlan[];
  timings?: RenderTimingMetadata;
  backgroundMusic?: BackgroundMusicPlan;
  projectContext?: ProjectVideoContext;
  onProgress?: (progress: number, stage: string, message: string) => void;
}

export interface RenderResult {
  outputPath: string;
  durationSeconds: number;
  fileSizeMb: number;
}

export interface ScenePreviewOptions {
  scenes: Scene[];
  format: "16:9" | "9:16" | "1:1";
  outputDir: string;
  projectName?: string;
  brandPrimary?: string;
  brandSecondary?: string;
  onProgress?: (message: string) => void;
}

export interface ScenePreviewResult {
  sceneId: number;
  sceneIndex: number;
  title: string;
  path: string;
  media?: {
    provider: StockMediaAsset["provider"];
    type: StockMediaAsset["type"];
    query: string;
    attribution?: string;
    localPath: string;
    posterPath?: string;
  } | null;
}

async function pMap<T, R>(items: T[], concurrency: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let currentIndex = 0;
  
  const worker = async () => {
    while (currentIndex < items.length) {
      const index = currentIndex++;
      results[index] = await fn(items[index], index);
    }
  };
  
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

type MediaUsageScene = {
  sceneId: number;
  usedSource: "media_selection_plan" | "existing_resolver" | "fallback_no_media";
  needId?: string | null;
  provider?: StockMediaAsset["provider"] | null;
  providerId?: string | null;
  query?: string | null;
  fallbackReason?: string | null;
};

type MediaUsageMetadata = {
  enabled: boolean;
  scenes: MediaUsageScene[];
};

type BeatRenderingSceneMetadata = {
  sceneId: number;
  usedBeatRendering: boolean;
  beatCount: number;
  overlaysGenerated: number;
  overlayTypes: string[];
  layoutMode?: string | null;
  overlaysKept?: number;
  overlaysRemoved?: number;
  copySimplified?: boolean;
  beatCopyUsed?: boolean;
  maxSimultaneousVisibleOverlays?: number;
  fallbackReason?: string | null;
};

type BeatRenderingMetadata = {
  enabled: boolean;
  scenesUsed: number;
  beatHandoffMode?: "strict";
  maxSimultaneousVisibleTextGroups?: number;
  overlapPolicy?: "none" | "minimal";
  scenes: BeatRenderingSceneMetadata[];
};

function selectedMediaToStockMedia(asset: SelectedMediaAsset): StockMediaAsset | null {
  if (!asset.localPath) return null;
  return {
    type: asset.type,
    provider: asset.provider,
    providerId: asset.providerId,
    localPath: asset.localPath,
    posterPath: asset.posterPath,
    renderUri: asset.renderUri,
    sourceUrl: asset.sourceUrl,
    photographer: asset.photographer,
    attribution: asset.attribution,
    query: asset.query,
  };
}

function findSelectedMediaForScene(scene: Scene, selectedMediaAssets: SelectedMediaAsset[] = []): SelectedMediaAsset | null {
  const sceneAssets = selectedMediaAssets.filter(asset => asset.sceneId === scene.id);
  return sceneAssets.find(asset => asset.role === "primary") ?? sceneAssets[0] ?? null;
}

async function writeMediaUsageMetadata(jobId: number, metadata: MediaUsageMetadata): Promise<string> {
  await fs.mkdir(RENDER_METADATA_DIR, { recursive: true });
  const outputPath = path.join(RENDER_METADATA_DIR, `job_${jobId}_media_usage.json`);
  await fs.writeFile(outputPath, `${JSON.stringify(metadata, null, 2)}\n`, "utf-8");
  return outputPath;
}

async function writeBeatRenderingMetadata(jobId: number, metadata: BeatRenderingMetadata): Promise<string> {
  await fs.mkdir(RENDER_METADATA_DIR, { recursive: true });
  const outputPath = path.join(RENDER_METADATA_DIR, `job_${jobId}_beat_rendering.json`);
  await fs.writeFile(outputPath, `${JSON.stringify(metadata, null, 2)}\n`, "utf-8");
  return outputPath;
}

async function writeOutroMetadata(jobId: number, metadata: OutroMetadata): Promise<string> {
  await fs.mkdir(RENDER_METADATA_DIR, { recursive: true });
  const outputPath = path.join(RENDER_METADATA_DIR, `job_${jobId}_outro.json`);
  await fs.writeFile(outputPath, `${JSON.stringify(metadata, null, 2)}\n`, "utf-8");
  return outputPath;
}

// ─── OpenAI TTS ──────────────────────────────────────────────────────────────

export async function generateTTSAudio(
  text: string,
  voiceId: string,
  speed: number,
  outputPath: string
): Promise<string> {
  const apiKey = ENV.openAiApiKey;
  if (!apiKey) throw new Error("OpenAI API key not configured. Set OPENAI_API in .env");

  const voiceMap: Record<string, string> = {
    am_onyx: "cedar",
    am_liam: "marin",
    bm_george: "cedar",
    bm_daniel: "marin",
    bm_lewis: "cedar",
    af_sarah: "marin",
    af_nicole: "marin",
    bf_emma: "marin",
  };

  const openAiVoice = voiceMap[voiceId] || "marin";
  const ttsInstructions = [
    "Speak like a confident senior brand narrator for a polished business video.",
    "Use natural pacing, clear articulation, warm authority, and subtle emotional emphasis.",
    "Avoid sounding robotic, rushed, theatrical, or overly salesy.",
  ].join(" ");

  const response = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-4o-mini-tts",
      input: text,
      voice: openAiVoice,
      instructions: ttsInstructions,
      speed: Math.max(0.85, Math.min(1.25, speed)),
      response_format: "mp3",
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`OpenAI TTS failed: ${response.status} - ${errText}`);
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  await fs.writeFile(outputPath, buffer);
  return outputPath;
}

async function getAudioDuration(filePath: string): Promise<number> {
  const { stdout } = await execAsync(
    `ffprobe -v quiet -show_entries format=duration -of csv=p=0 "${filePath}"`
  );
  return parseFloat(stdout.trim()) || 5;
}

// ─── Puppeteer Screenshot Renderer ──────────────────────────────────────────

async function renderHTMLToVideoSegment(
  html: string,
  audioPath: string,
  outputPath: string,
  width: number,
  height: number,
  duration: number,
  fps: number,
  onFrameProgress?: (frame: number, frameCount: number) => void
): Promise<{ frameCaptureMs: number; ffmpegMs: number; screenshotCount: number }> {
  const puppeteer = await import("puppeteer");
  const frameDir = path.join(TEMP_DIR, `frames_${Date.now()}_${Math.random().toString(36).slice(2)}`);
  await fs.mkdir(frameDir, { recursive: true });
  let frameCaptureMs = 0;
  let ffmpegMs = 0;
  let frameCount = Math.max(1, Math.ceil(duration * fps));

  const browser = await puppeteer.default.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-gpu", "--allow-file-access-from-files"],
  });

  try {
    const captureStart = nowMs();
    const page = await browser.newPage();
    await page.setViewport({ width, height });
    await page.setContent(html, { waitUntil: "networkidle0", timeout: 30000 }).catch(async () => {
      await page.setContent(html, { waitUntil: "domcontentloaded" });
    });
    // Allow CSS animations and fonts to load
    await new Promise((r) => setTimeout(r, 800));

    frameCount = Math.max(1, Math.ceil(duration * fps));
    for (let frame = 0; frame < frameCount; frame++) {
      const timeMs = frameCount === 1 ? 0 : (frame / (frameCount - 1)) * duration * 1000;
      await page.evaluate((ms) => {
        const animations = document.getAnimations();
        for (const animation of animations) {
          try {
            animation.pause();
            animation.currentTime = ms;
          } catch {
            // Ignore animations the browser cannot seek.
          }
        }
        window.dispatchEvent(new CustomEvent("videoforge:render-frame", { detail: { timeMs: ms } }));
      }, timeMs);
      await seekPageVideos(page, timeMs / 1000);

      const framePath = path.join(frameDir, `frame_${frame.toString().padStart(5, "0")}.png`);
      await page.screenshot({ path: framePath, type: "png" });
      if (frame === 0 || frame === frameCount - 1 || frame % Math.max(1, Math.round(fps * 2)) === 0) {
        onFrameProgress?.(frame + 1, frameCount);
      }
    }
    await page.close();
    frameCaptureMs = elapsedMs(captureStart);
  } finally {
    await browser.close();
  }

  const ffmpegStart = nowMs();
  await execAsync(
    `ffmpeg -y -framerate ${fps} -i "${path.join(frameDir, "frame_%05d.png")}" -i "${audioPath}" ` +
      `-c:v libx264 -preset veryfast -crf 20 -c:a aac -b:a 192k ` +
      `-pix_fmt yuv420p -shortest "${outputPath}"`
  );
  ffmpegMs = elapsedMs(ffmpegStart);

  await fs.rm(frameDir, { recursive: true, force: true });
  return { frameCaptureMs, ffmpegMs, screenshotCount: frameCount };
}

async function renderHTMLToSilentVideoSegment(
  html: string,
  outputPath: string,
  width: number,
  height: number,
  duration: number,
  fps: number,
  onFrameProgress?: (frame: number, frameCount: number) => void
): Promise<{ frameCaptureMs: number; ffmpegMs: number; screenshotCount: number }> {
  const puppeteer = await import("puppeteer");
  const frameDir = path.join(TEMP_DIR, `frames_${Date.now()}_${Math.random().toString(36).slice(2)}`);
  await fs.mkdir(frameDir, { recursive: true });
  let frameCaptureMs = 0;
  let ffmpegMs = 0;
  let frameCount = Math.max(1, Math.ceil(duration * fps));

  const browser = await puppeteer.default.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-gpu", "--allow-file-access-from-files"],
  });

  try {
    const captureStart = nowMs();
    const page = await browser.newPage();
    await page.setViewport({ width, height });
    await page.setContent(html, { waitUntil: "networkidle0", timeout: 30000 }).catch(async () => {
      await page.setContent(html, { waitUntil: "domcontentloaded" });
    });
    await new Promise((r) => setTimeout(r, 800));

    frameCount = Math.max(1, Math.ceil(duration * fps));
    for (let frame = 0; frame < frameCount; frame++) {
      const timeMs = frameCount === 1 ? 0 : (frame / (frameCount - 1)) * duration * 1000;
      await page.evaluate((ms) => {
        const animations = document.getAnimations();
        for (const animation of animations) {
          try {
            animation.pause();
            animation.currentTime = ms;
          } catch {
            // Ignore animations the browser cannot seek.
          }
        }
      }, timeMs);
      const framePath = path.join(frameDir, `frame_${frame.toString().padStart(5, "0")}.png`);
      await page.screenshot({ path: framePath, type: "png" });
      if (frame === 0 || frame === frameCount - 1 || frame % Math.max(1, Math.round(fps * 2)) === 0) {
        onFrameProgress?.(frame + 1, frameCount);
      }
    }
    await page.close();
    frameCaptureMs = elapsedMs(captureStart);
  } finally {
    await browser.close();
  }

  const ffmpegStart = nowMs();
  await execAsync(
    `ffmpeg -y -framerate ${fps} -i "${path.join(frameDir, "frame_%05d.png")}" ` +
      `-f lavfi -i anullsrc=channel_layout=mono:sample_rate=24000 -t ${duration} ` +
      `-c:v libx264 -preset veryfast -crf 20 -c:a aac -b:a 192k ` +
      `-pix_fmt yuv420p -shortest "${outputPath}"`
  );
  ffmpegMs = elapsedMs(ffmpegStart);

  await fs.rm(frameDir, { recursive: true, force: true });
  return { frameCaptureMs, ffmpegMs, screenshotCount: frameCount };
}

async function seekPageVideos(page: any, seconds: number): Promise<void> {
  await page.evaluate(`
    (async () => {
      const videos = Array.from(document.querySelectorAll("video"));
      await Promise.all(videos.map((video) => new Promise((resolve) => {
        const finish = () => resolve();
        const seek = () => {
          if (!Number.isFinite(video.duration) || video.duration <= 0) {
            finish();
            return;
          }
          const maxTime = Math.max(video.duration - 0.05, 0);
          const target = Math.min(Math.max(${JSON.stringify(seconds)} % video.duration, 0), maxTime);
          if (Math.abs(video.currentTime - target) < 0.04 && video.readyState >= 2) {
            finish();
            return;
          }
          const timeout = setTimeout(finish, 900);
          video.addEventListener("seeked", () => {
            clearTimeout(timeout);
            finish();
          }, { once: true });
          video.pause();
          video.currentTime = target;
        };
        if (video.readyState >= 1) {
          seek();
        } else {
          const timeout = setTimeout(finish, 1200);
          video.addEventListener("loadedmetadata", () => {
            clearTimeout(timeout);
            seek();
          }, { once: true });
          video.load();
        }
      })));
    })()
  `);
  await new Promise((r) => setTimeout(r, 80));
}

async function renderHTMLPreviewFrame(
  html: string,
  outputPath: string,
  width: number,
  height: number,
  timeMs = 1500
): Promise<void> {
  const puppeteer = await import("puppeteer");
  const browser = await puppeteer.default.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-gpu", "--allow-file-access-from-files"],
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width, height });
    await page.setContent(html, { waitUntil: "networkidle0", timeout: 30000 }).catch(async () => {
      await page.setContent(html, { waitUntil: "domcontentloaded" });
    });
    await new Promise((r) => setTimeout(r, 800));
    await page.evaluate((ms) => {
      for (const animation of document.getAnimations()) {
        try {
          animation.pause();
          animation.currentTime = ms;
        } catch {
          // Ignore animations the browser cannot seek.
        }
      }
    }, timeMs);
    await seekPageVideos(page, timeMs / 1000);
    await page.screenshot({ path: outputPath, type: "png" });
    await page.close();
  } finally {
    await browser.close();
  }
}

// ─── FFmpeg Video Assembly ───────────────────────────────────────────────────

async function assembleVideo(
  segmentPaths: string[],
  outputPath: string,
  _format: "16:9" | "9:16" | "1:1",
  backgroundMusic?: BackgroundMusicPlan
): Promise<number> {
  const concatDir = path.join(TEMP_DIR, `concat_${Date.now()}`);
  await fs.mkdir(concatDir, { recursive: true });

  const concatListPath = path.join(concatDir, "concat_list.txt");
  const concatContent = segmentPaths.map((p) => `file '${p}'`).join("\n");
  await fs.writeFile(concatListPath, concatContent);

  const start = nowMs();
  
  if (!backgroundMusic) {
    await execAsync(
      `ffmpeg -y -f concat -safe 0 -i "${concatListPath}" -c copy "${outputPath}"`
    );
  } else {
    // 1. Concat without music first into a temporary file
    const tempVideoPath = path.join(concatDir, "temp_assembled.mp4");
    await execAsync(
      `ffmpeg -y -f concat -safe 0 -i "${concatListPath}" -c copy "${tempVideoPath}"`
    );

    // 2. Mix in the background music
    try {
      // Get exact duration of the concatenated video to set fade out
      const probeResult = await execAsync(`ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${tempVideoPath}"`);
      const durationStr = typeof probeResult === 'object' && 'stdout' in probeResult ? probeResult.stdout : (probeResult as any).toString();
      const videoDuration = parseFloat(durationStr);
      
      const { volume, fadeInSeconds, fadeOutSeconds } = backgroundMusic;
      const localPath = backgroundMusic.track.localPath;
      
      // Safety check: if video duration couldn't be parsed, fallback
      if (isNaN(videoDuration) || videoDuration <= 0) {
        throw new Error("Could not parse video duration from ffprobe");
      }

      const fadeOutStart = Math.max(0, videoDuration - fadeOutSeconds);

      // amix filter:
      // [0:a] is narration (volume 1.0)
      // [1:a] is looped background music (ducked volume, faded in/out)
      // duration=first ensures the music stops when the video ends.
      const filterComplex = `[1:a]volume=${volume},afade=t=in:st=0:d=${fadeInSeconds},afade=t=out:st=${fadeOutStart}:d=${fadeOutSeconds}[a1];[0:a]volume=1.0[a0];[a0][a1]amix=inputs=2:duration=first:dropout_transition=2[a]`;

      await execAsync(
        `ffmpeg -y -i "${tempVideoPath}" -stream_loop -1 -i "${localPath}" -filter_complex "${filterComplex}" -map 0:v -map "[a]" -c:v copy -c:a aac "${outputPath}"`
      );
    } catch (err) {
      console.warn("[assembleVideo] Failed to mix background music, falling back to original narration.", err);
      // Fallback to simple copy
      await execAsync(`cp "${tempVideoPath}" "${outputPath}"`);
    }
  }

  const finalConcatMs = elapsedMs(start);
  await fs.rm(concatDir, { recursive: true, force: true });
  return finalConcatMs;
}

// ─── Stable HTML Scene Generator ─────────────────────────────────────────────

type StableTemplate = "hero" | "workflow" | "metrics" | "timeline" | "comparison" | "network" | "cta";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function resolveRenderableAssetUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (/^(https?:|data:|file:)/i.test(value)) return value;
  return pathToFileURL(value).href;
}

function generateOutroHTML(
  outro: OutroPlan,
  format: "16:9" | "9:16" | "1:1",
  brandIdentity: BrandIdentity | undefined,
  brandPrimary?: string,
  brandSecondary?: string,
  brandBackground?: string
): string {
  const dimensions = {
    "16:9": { width: 1920, height: 1080 },
    "9:16": { width: 1080, height: 1920 },
    "1:1": { width: 1080, height: 1080 },
  };
  const { width, height } = dimensions[format];
  const primary = brandIdentity?.primaryColor || brandPrimary || "#6366f1";
  const secondary = brandIdentity?.secondaryColor || brandSecondary || "#f59e0b";
  const background = brandIdentity?.backgroundColor || brandBackground || "#05070c";
  const isPortrait = format === "9:16";
  const isSquare = format === "1:1";
  const pad = Math.round(width * (isPortrait ? 0.085 : isSquare ? 0.08 : 0.075));
  const headlineSize = Math.round(width * (isPortrait ? 0.08 : isSquare ? 0.065 : 0.05));
  const small = Math.round(width * (isPortrait ? 0.03 : isSquare ? 0.02 : 0.016));
  const logoUrl = resolveRenderableAssetUrl(outro.logoUrl);
  const brandName = escapeHtml(outro.brandName);
  const ctaText = escapeHtml(outro.ctaText);
  const website = outro.websiteUrl ? escapeHtml(outro.websiteUrl.replace(/^https?:\/\//i, "").replace(/\/$/, "")) : "";
  const socials = (outro.socialLinks ?? []).slice(0, 4);
  const socialText = socials
    .map(link => escapeHtml(link.label || link.platform))
    .join("<span></span>");
  const logoMarkup = logoUrl
    ? `<img class="logo" src="${escapeHtml(logoUrl)}" alt="" />`
    : `<div class="brand-lockup">${brandName}</div>`;

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8">
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  :root { --primary:${primary}; --secondary:${secondary}; --duration:${outro.durationSeconds}s; }
  html, body { width:${width}px; height:${height}px; overflow:hidden; background:${background}; color:#fff; font-family:Inter,ui-sans-serif,system-ui,-apple-system,sans-serif; }
  .outro { position:relative; width:100%; height:100%; overflow:hidden; isolation:isolate; display:grid; place-items:center; padding:${pad}px; background:linear-gradient(135deg,${background} 0%,#0b1020 58%,#05070c 100%); }
  .outro:before { content:""; position:absolute; inset:-15%; z-index:0; background:radial-gradient(circle at 22% 22%, ${primary}55 0, transparent 24%), radial-gradient(circle at 82% 74%, ${secondary}44 0, transparent 24%); filter:blur(18px); opacity:.9; animation:atmosphere var(--duration) ease-in-out both; }
  .outro:after { content:""; position:absolute; inset:${Math.round(width * 0.025)}px; z-index:1; border:1px solid rgba(255,255,255,.12); border-radius:${Math.round(width * 0.024)}px; pointer-events:none; }
  .content { position:relative; z-index:2; width:100%; max-width:${Math.round(width * (isPortrait ? 0.85 : isSquare ? 0.78 : 0.7))}px; display:flex; flex-direction:column; align-items:center; text-align:center; gap:${Math.round(height * 0.035)}px; animation:contentIn .7s ease both; }
  .logo { max-width:${Math.round(width * (isPortrait ? 0.45 : isSquare ? 0.28 : 0.18))}px; max-height:${Math.round(height * 0.16)}px; object-fit:contain; filter:drop-shadow(0 18px 54px rgba(0,0,0,.45)); }
  .brand-lockup { font-size:${Math.round(width * (isPortrait ? 0.08 : isSquare ? 0.05 : 0.038))}px; line-height:1; font-weight:950; letter-spacing:0; }
  h1 { font-size:${headlineSize}px; line-height:1.02; font-weight:950; max-width:${Math.round(width * (isPortrait ? 0.85 : isSquare ? 0.75 : 0.6))}px; text-wrap:balance; }
  .cta { display:inline-flex; align-items:center; justify-content:center; min-height:${Math.round(height * 0.06)}px; padding:0 ${Math.round(width * (isPortrait ? 0.06 : 0.03))}px; border-radius:999px; background:linear-gradient(135deg,var(--primary),var(--secondary)); color:#fff; font-size:${small}px; font-weight:900; box-shadow:0 22px 70px ${primary}55; }
  .website { font-size:${small}px; color:rgba(226,232,240,.9); font-weight:750; }
  .socials { display:flex; flex-wrap:wrap; justify-content:center; align-items:center; gap:${Math.round(width * 0.014)}px; color:rgba(226,232,240,.72); font-size:${Math.round(small * .78)}px; font-weight:750; }
  .socials span { width:5px; height:5px; border-radius:50%; background:rgba(255,255,255,.36); display:inline-block; }
  @keyframes atmosphere { from { transform:scale(1) rotate(0deg); } to { transform:scale(1.08) rotate(4deg); } }
  @keyframes contentIn { from { opacity:0; transform:translateY(28px) scale(.985); } to { opacity:1; transform:translateY(0) scale(1); } }
</style></head>
<body>
  <main class="outro">
    <section class="content">
      ${logoMarkup}
      <h1>${ctaText}</h1>
      <div class="cta">${website ? "Visit Website" : "Get Started"}</div>
      ${website ? `<div class="website">${website}</div>` : ""}
      ${socialText ? `<div class="socials">${socialText}</div>` : ""}
    </section>
  </main>
</body></html>`;
}

function pickStableTemplate(scene: Scene, sceneIndex: number, totalScenes: number): StableTemplate {
  const text = `${scene.title} ${scene.narration} ${scene.visualNotes ?? ""}`.toLowerCase();
  if (sceneIndex === 0) return "hero";
  if (/\b(before|after|instead|versus|vs|problem|manual|repetitive|hours|waste|disconnect|fragment|stuck)\b/.test(text)) return "comparison";
  if (/\b(metric|measure|result|increase|faster|growth|revenue|percent|conversion|response|performance|roi|3x|30%)\b/.test(text)) return "metrics";
  if (sceneIndex === totalScenes - 1 || /\b(call to action|book|contact|start|ready|next step|consultation)\b/.test(text)) return "cta";
  if (/\b(step|process|stage|journey|timeline|first|then|finally|sequence)\b/.test(text)) return "timeline";
  if (/\b(workflow|system|automation|automated|crm|email|report|follow|tool|pipeline|integration)\b/.test(text)) return "workflow";
  if (/\b(connect|network|data|lead|customer|message|sync|platform|hub)\b/.test(text)) return "network";
  const cycle: StableTemplate[] = ["workflow", "metrics", "timeline", "comparison", "network"];
  return cycle[sceneIndex % cycle.length];
}

function renderStableVisual(template: StableTemplate, width: number, height: number, primary: string, secondary: string) {
  const cardW = Math.round(width * 0.15);
  const cardPad = Math.round(width * 0.014);
  const radius = Math.round(width * 0.014);

  if (template === "workflow") {
    return `
      <div class="workflow">
        ${["Lead", "Qualify", "Trigger", "Follow up", "Report"].map((label, i) => `
          <div class="flow-node n${i + 1}">
            <b>${label}</b><span>${i === 0 ? "Captured" : i === 1 ? "Scored" : i === 2 ? "Automated" : i === 3 ? "Delivered" : "Measured"}</span>
          </div>
        `).join("")}
        <div class="flow-line"></div>
        <div class="flow-pulse"></div>
      </div>`;
  }

  if (template === "metrics") {
    return `
      <div class="metrics-viz">
        <div class="metric-big">3x</div>
        <div class="bars">
          <span style="--h:42%"><b>Speed</b></span>
          <span style="--h:68%"><b>Quality</b></span>
          <span style="--h:88%"><b>Growth</b></span>
        </div>
        <div class="sparkline"><i></i><i></i><i></i><i></i></div>
      </div>`;
  }

  if (template === "timeline") {
    return `
      <div class="timeline-viz">
        ${["Discover", "Design", "Automate", "Optimize"].map((label, i) => `
          <div class="milestone m${i + 1}"><em>${String(i + 1).padStart(2, "0")}</em><b>${label}</b><span></span></div>
        `).join("")}
        <div class="timeline-line"></div>
      </div>`;
  }

  if (template === "comparison") {
    return `
      <div class="compare-viz">
        <div class="side before"><small>Before</small><b>Manual</b><span>Scattered tasks</span><i></i><i></i><i></i></div>
        <div class="switch-arrow">→</div>
        <div class="side after"><small>After</small><b>Automated</b><span>Connected system</span><i></i><i></i><i></i></div>
      </div>`;
  }

  if (template === "network") {
    return `
      <div class="network-viz">
        <div class="hub">AI</div>
        ${["CRM", "Email", "Ads", "Sales", "Data", "Ops"].map((label, i) => `<div class="net-node p${i + 1}">${label}</div>`).join("")}
        <svg viewBox="0 0 ${width} ${height}" class="net-lines" aria-hidden="true">
          <line x1="${width * 0.5}" y1="${height * 0.34}" x2="${width * 0.22}" y2="${height * 0.18}" />
          <line x1="${width * 0.5}" y1="${height * 0.34}" x2="${width * 0.77}" y2="${height * 0.2}" />
          <line x1="${width * 0.5}" y1="${height * 0.34}" x2="${width * 0.18}" y2="${height * 0.52}" />
          <line x1="${width * 0.5}" y1="${height * 0.34}" x2="${width * 0.78}" y2="${height * 0.54}" />
          <line x1="${width * 0.5}" y1="${height * 0.34}" x2="${width * 0.34}" y2="${height * 0.72}" />
          <line x1="${width * 0.5}" y1="${height * 0.34}" x2="${width * 0.66}" y2="${height * 0.72}" />
        </svg>
      </div>`;
  }

  if (template === "cta") {
    return `
      <div class="cta-viz">
        <div class="target t1"></div><div class="target t2"></div><div class="target t3"></div>
        <div class="cta-button">Book Call</div>
        <div class="cta-card cta-a"><b>Clear offer</b><span>One focused action</span></div>
        <div class="cta-card cta-b"><b>Fast path</b><span>Less friction</span></div>
      </div>`;
  }

  return `
    <div class="hero-viz">
      <div class="ring"></div><div class="ring two"></div>
      <div class="core">AI</div>
      <div class="hero-card hc1"><b>Input</b><span>Signal captured</span></div>
      <div class="hero-card hc2"><b>System</b><span>Workflows active</span></div>
      <div class="hero-card hc3"><b>Output</b><span>Result delivered</span></div>
    </div>`;
}

function generateMediaSceneHTML(
  scene: Scene,
  sceneIndex: number,
  totalScenes: number,
  format: "16:9" | "9:16" | "1:1",
  media: StockMediaAsset,
  brandPrimary?: string,
  brandSecondary?: string,
  projectName?: string,
  mediaBaseUrl?: string
): string {
  const dimensions = {
    "16:9": { width: 1920, height: 1080 },
    "9:16": { width: 1080, height: 1920 },
    "1:1": { width: 1080, height: 1080 },
  };
  const { width, height } = dimensions[format];
  const primary = brandPrimary || "#6366f1";
  const secondary = brandSecondary || "#f59e0b";
  const title = escapeHtml(scene.title);
  const proj = escapeHtml(projectName || "VideoForge");
  
  const isVideo = media.type === "video" && mediaBaseUrl;
  let source = media.renderUri ?? pathToFileURL(media.posterPath ?? media.localPath).href;
  if (isVideo && media.localPath) {
    const relPath = path.relative(OUTPUT_DIR, media.localPath).split(path.sep).join("/");
    source = `${mediaBaseUrl}/${relPath}`;
  }

  const mediaTag = isVideo 
    ? `<video class="bg-media" src="${source}" autoplay loop muted playsinline></video>` 
    : `<img class="bg-media" src="${source}" alt="" />`;
  const headlineSize = Math.round(width * (format === "9:16" ? 0.06 : 0.044));
  const small = Math.round(width * 0.011);
  const pad = Math.round(width * 0.055);
  const layout = sceneIndex % 3 === 1 ? "right" : sceneIndex % 3 === 2 ? "center" : "left";

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8">
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  :root { --primary:${primary}; --secondary:${secondary}; --duration:${Math.max(5, scene.durationSeconds || 6)}s; }
  html, body { width:${width}px; height:${height}px; overflow:hidden; background:#020617; color:#fff; font-family:Inter,ui-sans-serif,system-ui,-apple-system,sans-serif; }
  .scene { position:relative; width:100%; height:100%; overflow:hidden; isolation:isolate; }
  .bg-media { position:absolute; inset:0; z-index:0; width:100%; height:100%; object-fit:cover; transform:scale(1.01); filter:saturate(1.08) contrast(1.02) brightness(1.08); animation:kenburns var(--duration) ease-in-out both; }
  .scene:before { content:""; position:absolute; inset:0; z-index:1; background:linear-gradient(90deg,rgba(2,6,23,.72) 0%,rgba(2,6,23,.36) 32%,rgba(2,6,23,.04) 68%,rgba(2,6,23,.18) 100%); }
  .scene.right:before { background:linear-gradient(270deg,rgba(2,6,23,.72) 0%,rgba(2,6,23,.36) 32%,rgba(2,6,23,.04) 68%,rgba(2,6,23,.18) 100%); }
  .scene.center:before { background:radial-gradient(circle at 50% 62%,rgba(2,6,23,.58) 0,rgba(2,6,23,.26) 35%,rgba(2,6,23,.06) 72%); }
  .scene:after { content:""; position:absolute; inset:0; z-index:2; background:linear-gradient(180deg,rgba(0,0,0,.08),rgba(0,0,0,.24)); pointer-events:none; }
  .content { position:relative; z-index:3; height:100%; padding:${Math.round(height * 0.075)}px ${pad}px; display:flex; align-items:flex-end; justify-content:flex-start; }
  .scene.right .content { justify-content:flex-end; }
  .scene.center .content { justify-content:center; align-items:center; text-align:center; }
  .copy { max-width:${Math.round(width * (format === "9:16" ? 0.78 : 0.38))}px; animation:copyIn 900ms ease both; }
  h1 { font-size:${headlineSize}px; line-height:1.02; letter-spacing:-.015em; font-weight:950; text-wrap:balance; text-shadow:0 22px 80px rgba(0,0,0,.9); }
  .footer { position:absolute; z-index:4; left:${pad}px; right:${pad}px; bottom:${Math.round(height * 0.035)}px; display:flex; justify-content:space-between; align-items:center; color:rgba(226,232,240,.72); font-size:${small}px; text-shadow:0 10px 28px rgba(0,0,0,.7); }
  .bar { width:${Math.round(width * 0.22)}px; height:4px; background:rgba(255,255,255,.14); border-radius:99px; overflow:hidden; }
  .bar span { display:block; height:100%; width:${((sceneIndex + 1) / totalScenes) * 100}%; background:linear-gradient(90deg,${primary},${secondary}); }
  @keyframes kenburns { from { transform:scale(1.04) translate3d(0,0,0); } to { transform:scale(1.14) translate3d(-2.4%,1.6%,0); } }
  @keyframes copyIn { from { opacity:0; transform:translateY(30px); } to { opacity:1; transform:translateY(0); } }
</style></head>
<body>
  <main class="scene ${layout}">
    ${mediaTag}
    <section class="content">
      <div class="copy">
        <h1>${title}</h1>
      </div>
    </section>
    <div class="footer"><span>${proj}</span><span class="bar"><span></span></span></div>
  </main>
</body></html>`;
}

function findBeatPlanForScene(scene: Scene, beatPlans: BeatPlan[] = []): BeatPlan | null {
  return beatPlans.find(plan => plan.sceneId === scene.id || plan.scenePosition === scene.position) ?? null;
}

function findBeatCopyPlanForScene(scene: Scene, beatCopyPlans: BeatCopyPlan[] = []): BeatCopyPlan | null {
  return beatCopyPlans.find(plan => plan.sceneId === scene.id) ?? null;
}

function findBeatCopy(beat: VisualBeat, beatCopyPlan: BeatCopyPlan | null): BeatCopy | null {
  return beatCopyPlan?.beatCopies.find(copy => copy.beatId === beat.beatId) ?? null;
}

type BeatLayoutMode = "split-left-copy" | "split-right-copy" | "image-card-focus" | "clean-stat-card" | "comment-focus" | "cta-focus";

const beatLayoutModes: BeatLayoutMode[] = [
  "split-left-copy",
  "split-right-copy",
  "image-card-focus",
  "clean-stat-card",
  "comment-focus",
  "cta-focus",
];

function fallbackVisualCopy(index: number): BeatCopy {
  const variants: BeatCopy[] = [
    {
      beatId: "",
      headline: "Stay visible.",
      supportText: "Consistent content keeps momentum.",
      uiLabel: "Content rhythm",
      tagText: "Visible",
    },
    {
      beatId: "",
      headline: "Make every post count.",
      supportText: "Clear ideas. Sharper execution.",
      statLabel: "Momentum",
      tagText: "Focused",
    },
    {
      beatId: "",
      headline: "Turn attention into action.",
      commentBubble: "This feels relevant.",
      uiLabel: "Engagement",
      tagText: "Human",
    },
    {
      beatId: "",
      headline: "Book the next step.",
      ctaText: "Book a consultation",
      supportText: "Clear path. Real outcomes.",
      tagText: "Next",
    },
  ];
  return variants[index % variants.length] ?? variants[0];
}

function copyText(value: string | undefined, fallback: string, addPeriod = true): string {
  const cleaned = (value || fallback)
    .replace(/\b(scene|slide|chapter|section|beat)\s*\d*\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  const words = cleaned.split(" ").filter(Boolean).slice(0, 8);
  const text = words.join(" ").trim() || fallback;
  if (!addPeriod || /[.!?]$/.test(text)) return text;
  return `${text}.`;
}

function chooseBeatOverlay(beat: VisualBeat, sceneIndex: number): VisualBeat["overlayIdeas"][number] {
  const usable = beat.overlayIdeas.filter(overlay => overlay.type !== "none");
  const preferred = usable.find(overlay => ["chart", "comment_bubble", "cta", "ui_card", "icon"].includes(overlay.type));
  return preferred ?? usable[0] ?? {
    type: sceneIndex % 2 === 0 ? "ui_card" : "shape",
    description: "Focused support point.",
  };
}

function chooseBeatLayoutMode(beatPlan: BeatPlan, sceneIndex: number): BeatLayoutMode {
  const overlayTypes = beatPlan.beats.flatMap(beat => beat.overlayIdeas.map(overlay => overlay.type));
  if (overlayTypes.includes("cta")) return "cta-focus";
  if (overlayTypes.includes("comment_bubble")) return "comment-focus";
  if (overlayTypes.includes("chart")) return "clean-stat-card";
  return beatLayoutModes[sceneIndex % 3] ?? "split-left-copy";
}

function renderCleanBeatSupport(
  overlay: VisualBeat["overlayIdeas"][number],
  beatCopy: BeatCopy,
  beatIndex: number
): string {
  const fallback = fallbackVisualCopy(beatIndex);
  const headline = escapeHtml(copyText(
    overlay.type === "chart" ? beatCopy.statLabel : overlay.type === "comment_bubble" ? beatCopy.commentBubble : overlay.type === "cta" ? beatCopy.ctaText : beatCopy.uiLabel,
    beatCopy.supportText || beatCopy.headline || fallback.supportText || "Clear content. Better momentum."
  ));

  if (overlay.type === "chart") {
    return `
      <div class="beat-support stat-support">
        <strong>${headline}</strong>
        <div class="stat-bars"><i></i><i></i><i></i></div>
      </div>`;
  }

  if (overlay.type === "comment_bubble") {
    return `
      <div class="beat-support comment-support">
        <span></span>
        <strong>${headline}</strong>
      </div>`;
  }

  if (overlay.type === "cta") {
    return `
      <div class="beat-support cta-support">
        <strong>${headline}</strong>
        <em>Book a consultation</em>
      </div>`;
  }

  if (overlay.type === "icon") {
    return `
      <div class="beat-support icon-support">
        <div><i></i><i></i><i></i></div>
        <strong>${headline}</strong>
      </div>`;
  }

  if (overlay.type === "shape") {
    return `
      <div class="shape-accent shape-${beatIndex + 1}"><i></i><i></i></div>`;
  }

  return `
    <div class="beat-support card-support">
      <strong>${headline}</strong>
      <span>${beatIndex % 2 === 0 ? "Built to stay visible." : "Designed to keep moving."}</span>
    </div>`;
}

function renderBeatLayers(
  beatPlan: BeatPlan,
  sceneIndex: number,
  beatCopyPlan: BeatCopyPlan | null
): {
  html: string;
  overlaysGenerated: number;
  overlayTypes: string[];
  overlaysKept: number;
  overlaysRemoved: number;
  copySimplified: boolean;
  beatCopyUsed: boolean;
} {
  const beats = beatPlan.beats.slice(0, 4);
  const overlayTypes = new Set<string>();
  let overlaysGenerated = 0;
  let overlaysRemoved = 0;
  let copySimplified = false;
  let beatCopyUsed = false;

  const html = beats.map((beat, beatIndex) => {
    const overlay = chooseBeatOverlay(beat, sceneIndex);
    const fallbackCopy = fallbackVisualCopy(beatIndex);
    const beatCopy = findBeatCopy(beat, beatCopyPlan) ?? { ...fallbackCopy, beatId: beat.beatId };
    beatCopyUsed = beatCopyUsed || Boolean(findBeatCopy(beat, beatCopyPlan));
    const headline = copyText(beatCopy.headline, fallbackCopy.headline || "Stay visible.");
    copySimplified = copySimplified || !findBeatCopy(beat, beatCopyPlan);
    overlaysRemoved += Math.max(0, beat.overlayIdeas.filter(item => item.type !== "none").length - 1);
    if (overlay.type !== "none") {
      overlaysGenerated += 1;
      overlayTypes.add(overlay.type);
    }

    const delay = (0.15 + beatIndex * 1.65).toFixed(2);
    const support = overlay.type === "none" ? "" : renderCleanBeatSupport(overlay, beatCopy, beatIndex);
    return `
      <div class="beat-phase beat-${beatIndex + 1}" style="--beat-delay:${delay}s;">
        <div class="beat-copy-block">
          <span>${escapeHtml(copyText(beatCopy.tagText, fallbackCopy.tagText || "Focus", false))}</span>
          <strong>${escapeHtml(headline)}</strong>
        </div>
        ${support}
      </div>`;
  }).join("");

  return {
    html,
    overlaysGenerated,
    overlayTypes: Array.from(overlayTypes),
    overlaysKept: overlaysGenerated,
    overlaysRemoved,
    copySimplified,
    beatCopyUsed,
  };
}

function generateBeatAwareSceneHTML(
  scene: Scene,
  sceneIndex: number,
  totalScenes: number,
  format: "16:9" | "9:16" | "1:1",
  beatPlan: BeatPlan,
  beatCopyPlan: BeatCopyPlan | null,
  media: StockMediaAsset | null,
  brandPrimary?: string,
  brandSecondary?: string,
  projectName?: string,
  mediaBaseUrl?: string
): { html: string; metadata: BeatRenderingSceneMetadata } {
  const dimensions = {
    "16:9": { width: 1920, height: 1080 },
    "9:16": { width: 1080, height: 1920 },
    "1:1": { width: 1080, height: 1080 },
  };
  const { width, height } = dimensions[format];
  const primary = brandPrimary || "#6366f1";
  const secondary = brandSecondary || "#f59e0b";
  const title = escapeHtml(scene.title);
  const proj = escapeHtml(projectName || "VideoForge");

  const isVideo = media?.type === "video" && mediaBaseUrl;
  let source = media ? media.renderUri ?? pathToFileURL(media.posterPath ?? media.localPath).href : "";
  if (isVideo && media && media.localPath) {
    const relPath = path.relative(OUTPUT_DIR, media.localPath).split(path.sep).join("/");
    source = `${mediaBaseUrl}/${relPath}`;
  }

  const mediaTag = media 
    ? (isVideo 
      ? `<video class="media-visual" src="${source}" autoplay loop muted playsinline></video>` 
      : `<img class="media-visual" src="${source}" alt="" />`) 
    : `<div class="media-visual bg-abstract"></div>`;
  const isPortrait = format === "9:16";
  const isSquare = format === "1:1";
  const headlineSize = Math.round(isPortrait ? width * 0.08 : isSquare ? width * 0.06 : width * 0.036);
  const small = Math.round(isPortrait ? width * 0.024 : isSquare ? width * 0.016 : width * 0.011);
  const pad = Math.round(width * (isPortrait ? 0.08 : 0.055));
  const layoutMode = chooseBeatLayoutMode(beatPlan, sceneIndex);
  const beatLayers = renderBeatLayers(beatPlan, sceneIndex, beatCopyPlan);
  const duration = Math.max(5, scene.durationSeconds || 6);
  const imagePanelClass = layoutMode === "split-right-copy" ? "image-left" : "image-right";
  const copyPanelClass = layoutMode === "split-right-copy" ? "copy-right" : "copy-left";

  const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8">
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  :root { --primary:${primary}; --secondary:${secondary}; --duration:${duration}s; }
  html, body { width:${width}px; height:${height}px; overflow:hidden; background:#05070c; color:#fff; font-family:Inter,ui-sans-serif,system-ui,-apple-system,sans-serif; }
  .scene { position:relative; width:100%; height:100%; overflow:hidden; isolation:isolate; background:linear-gradient(135deg,#05070c 0%,#111827 56%,#090b10 100%); }
  .scene:before { content:""; position:absolute; inset:0; z-index:0; background:radial-gradient(circle at 12% 18%, ${primary}33 0, transparent 24%), radial-gradient(circle at 82% 76%, ${secondary}25 0, transparent 22%); }
  .media-panel { position:absolute; z-index:1; top:${Math.round(height * 0.085)}px; bottom:${Math.round(height * 0.085)}px; width:${Math.round(width * 0.44)}px; border-radius:${Math.round(width * 0.018)}px; overflow:hidden; background:#111827; box-shadow:0 34px 110px rgba(0,0,0,.52); border:1px solid rgba(255,255,255,.1); }
  .media-panel.image-right { right:${pad}px; }
  .media-panel.image-left { left:${pad}px; }
  .media-panel.card-focus { width:${Math.round(width * 0.38)}px; height:${Math.round(height * 0.56)}px; top:${Math.round(height * 0.18)}px; right:${pad}px; bottom:auto; }
  .media-panel.full-soft { inset:0; width:100%; height:100%; border-radius:0; border:0; opacity:.3; filter:blur(1px); }
  .media-visual { width:100%; height:100%; object-fit:cover; filter:saturate(.96) contrast(1.04) brightness(.78); transform:scale(1.03); animation:mediaShift 4.8s ease-in-out both; }
  .bg-abstract { background:radial-gradient(circle at 18% 22%, ${primary}66 0, transparent 24%), radial-gradient(circle at 82% 28%, ${secondary}55 0, transparent 26%), linear-gradient(135deg,#020617 0%,#101827 52%,#040712 100%); }
  .content { position:absolute; z-index:4; top:${Math.round(height * 0.095)}px; bottom:${Math.round(height * 0.095)}px; width:${Math.round(width * 0.42)}px; display:flex; flex-direction:column; justify-content:center; pointer-events:none; }
  .content.copy-left { left:${pad}px; }
  .content.copy-right { right:${pad}px; }
  .layout-image-card-focus .content, .layout-clean-stat-card .content, .layout-comment-focus .content, .layout-cta-focus .content { left:${pad}px; width:${Math.round(width * 0.43)}px; }
  .copy { animation:copyIn .58s ease both; }
  h1 { font-size:${headlineSize}px; line-height:1.02; font-weight:950; text-wrap:balance; text-shadow:0 18px 58px rgba(0,0,0,.8); }
  .beat-layer { position:absolute; inset:0; z-index:5; pointer-events:none; }
  .beat-phase { position:absolute; inset:0; opacity:0; animation:beatPhase 2.35s ease both; animation-delay:var(--beat-delay); }
  .beat-copy-block { position:absolute; left:${pad}px; bottom:${Math.round(height * 0.16)}px; width:${Math.round(width * 0.38)}px; padding:${Math.round(width * 0.018)}px; border-radius:${Math.round(width * 0.014)}px; background:rgba(5,7,12,.94); border:1px solid rgba(255,255,255,.14); box-shadow:0 24px 84px rgba(0,0,0,.48); }
  .split-right-copy .beat-copy-block { left:auto; right:${pad}px; }
  .beat-copy-block span { display:block; color:${secondary}; font-size:${small}px; font-weight:900; margin-bottom:${Math.round(height * 0.012)}px; }
  .beat-copy-block strong { display:block; color:#fff; font-size:${Math.round(width * 0.024)}px; line-height:1.1; font-weight:950; }
  .beat-support { position:absolute; right:${pad}px; top:${Math.round(height * 0.25)}px; width:${Math.round(width * 0.28)}px; padding:${Math.round(width * 0.018)}px; border-radius:${Math.round(width * 0.014)}px; background:#f8fafc; color:#0f172a; box-shadow:0 28px 88px rgba(0,0,0,.42); border:1px solid rgba(15,23,42,.08); }
  .split-right-copy .beat-support { right:auto; left:${pad}px; }
  .beat-support strong { display:block; font-size:${Math.round(width * 0.019)}px; line-height:1.12; font-weight:950; }
  .beat-support span, .beat-support em { display:block; margin-top:${Math.round(height * 0.014)}px; color:#334155; font-size:${Math.round(width * 0.012)}px; line-height:1.3; font-style:normal; }
  .stat-bars { display:flex; align-items:end; gap:${Math.round(width * 0.01)}px; height:${Math.round(height * 0.12)}px; margin-top:${Math.round(height * 0.025)}px; }
  .stat-bars i { flex:1; border-radius:999px 999px 0 0; background:linear-gradient(180deg,${primary},${secondary}); animation:barPulse .9s ease-in-out infinite alternate; }
  .stat-bars i:nth-child(1){height:45%}.stat-bars i:nth-child(2){height:72%;animation-delay:.1s}.stat-bars i:nth-child(3){height:96%;animation-delay:.2s}
  .comment-support { border-radius:${Math.round(width * 0.026)}px; }
  .comment-support span { width:${Math.round(width * 0.024)}px; height:${Math.round(width * 0.024)}px; border-radius:50%; background:linear-gradient(135deg,${primary},${secondary}); margin:0 0 ${Math.round(height * 0.018)}px 0; }
  .cta-support { background:linear-gradient(135deg,${primary},${secondary}); color:#fff; }
  .cta-support em { color:rgba(255,255,255,.84); }
  .icon-support div { display:flex; gap:${Math.round(width * 0.01)}px; margin-bottom:${Math.round(height * 0.02)}px; }
  .icon-support i { width:${Math.round(width * 0.025)}px; height:${Math.round(width * 0.025)}px; border-radius:50%; background:${primary}; box-shadow:0 0 28px ${primary}66; }
  .shape-accent { position:absolute; right:${Math.round(width * 0.16)}px; top:${Math.round(height * 0.16)}px; width:${Math.round(width * 0.18)}px; height:${Math.round(width * 0.18)}px; opacity:.74; }
  .shape-accent i { position:absolute; inset:0; border:3px solid ${secondary}; border-radius:${Math.round(width * 0.032)}px; transform:rotate(10deg); }
  .shape-accent i + i { transform:translate(${Math.round(width * 0.05)}px,${Math.round(height * 0.04)}px) rotate(-12deg); border-color:${primary}; }
  .layout-image-card-focus .media-panel { width:${Math.round(width * 0.34)}px; height:${Math.round(height * 0.48)}px; top:${Math.round(height * 0.16)}px; right:${pad}px; bottom:auto; }
  .layout-clean-stat-card .media-panel, .layout-comment-focus .media-panel, .layout-cta-focus .media-panel { inset:0; width:100%; height:100%; border-radius:0; border:0; opacity:.24; filter:blur(1px); }
  .layout-clean-stat-card .beat-support, .layout-comment-focus .beat-support, .layout-cta-focus .beat-support { right:${pad}px; top:${Math.round(height * 0.28)}px; width:${Math.round(width * 0.32)}px; }
  .footer { position:absolute; z-index:7; left:${pad}px; right:${pad}px; bottom:${Math.round(height * 0.035)}px; display:flex; justify-content:space-between; align-items:center; color:rgba(226,232,240,.78); font-size:${small}px; text-shadow:0 10px 28px rgba(0,0,0,.7); }
  .bar { width:${Math.round(width * 0.22)}px; height:4px; background:rgba(255,255,255,.14); border-radius:99px; overflow:hidden; }
  .bar span { display:block; height:100%; width:${((sceneIndex + 1) / totalScenes) * 100}%; background:linear-gradient(90deg,${primary},${secondary}); }

  /* Format Overrides for Portrait (9:16) */
  .format-9-16 .media-panel:not(.full-soft) { width:auto; left:${pad}px; right:${pad}px; top:${Math.round(height * 0.12)}px; height:${Math.round(height * 0.42)}px; bottom:auto; border-radius:${Math.round(width * 0.04)}px; }
  .format-9-16 .media-panel.card-focus { width:auto; left:${pad}px; right:${pad}px; top:${Math.round(height * 0.12)}px; height:${Math.round(height * 0.42)}px; }
  .format-9-16 .content, .format-9-16.layout-image-card-focus .content, .format-9-16.layout-clean-stat-card .content, .format-9-16.layout-comment-focus .content, .format-9-16.layout-cta-focus .content { width:auto; left:${pad}px; right:${pad}px; top:${Math.round(height * 0.56)}px; bottom:${Math.round(height * 0.12)}px; align-items:center; text-align:center; }
  .format-9-16 .beat-copy-block { width:auto; left:${pad}px; right:${pad}px; bottom:${Math.round(height * 0.18)}px; text-align:center; border-radius:${Math.round(width * 0.03)}px; padding:${Math.round(width * 0.05)}px; background:rgba(5,7,12,.99); border:2px solid rgba(255,255,255,.18); }
  .format-9-16 .beat-copy-block strong { font-size:${Math.round(width * 0.058)}px; line-height:1.05; }
  .format-9-16 .beat-support, .format-9-16.layout-clean-stat-card .beat-support, .format-9-16.layout-comment-focus .beat-support, .format-9-16.layout-cta-focus .beat-support { width:auto; left:${pad}px; right:${pad}px; top:${Math.round(height * 0.6)}px; text-align:center; border-radius:${Math.round(width * 0.03)}px; padding:${Math.round(width * 0.05)}px; }
  .format-9-16 .beat-support strong { font-size:${Math.round(width * 0.048)}px; }
  .format-9-16 .beat-support span, .format-9-16 .beat-support em { font-size:${Math.round(width * 0.028)}px; }
  .format-9-16 .footer { left:${pad}px; right:${pad}px; bottom:${Math.round(height * 0.04)}px; font-size:${Math.round(small * 1.2)}px; }

  /* Format Overrides for Square (1:1) */
  .format-1-1 .media-panel:not(.full-soft) { width:auto; left:${pad}px; right:${pad}px; top:${Math.round(height * 0.1)}px; height:${Math.round(height * 0.42)}px; bottom:auto; border-radius:${Math.round(width * 0.025)}px; }
  .format-1-1 .media-panel.card-focus { width:auto; left:${pad * 2}px; right:${pad * 2}px; top:${Math.round(height * 0.1)}px; height:${Math.round(height * 0.42)}px; }
  .format-1-1 .content, .format-1-1.layout-image-card-focus .content, .format-1-1.layout-clean-stat-card .content, .format-1-1.layout-comment-focus .content, .format-1-1.layout-cta-focus .content { width:auto; left:${pad}px; right:${pad}px; top:${Math.round(height * 0.54)}px; bottom:${Math.round(height * 0.1)}px; align-items:center; text-align:center; }
  .format-1-1 .beat-copy-block { width:auto; left:${pad}px; right:${pad}px; bottom:${Math.round(height * 0.14)}px; text-align:center; }
  .format-1-1 .beat-support, .format-1-1.layout-clean-stat-card .beat-support, .format-1-1.layout-comment-focus .beat-support, .format-1-1.layout-cta-focus .beat-support { width:auto; left:${pad}px; right:${pad}px; top:${Math.round(height * 0.55)}px; text-align:center; }

  @keyframes mediaShift { 0% { transform:scale(1.03) translate3d(0,0,0); } 100% { transform:scale(1.08) translate3d(-1%,.6%,0); } }
  @keyframes copyIn { from { opacity:0; transform:translateY(24px); } to { opacity:1; transform:translateY(0); } }
  @keyframes beatPhase { 0% { opacity:0; transform:translateY(16px) scale(.98); } 10% { opacity:1; transform:translateY(0) scale(1); } 60% { opacity:1; transform:translateY(0) scale(1); } 70% { opacity:0; transform:translateY(-14px) scale(.98); pointer-events:none; } 100% { opacity:0; transform:translateY(-14px) scale(.98); pointer-events:none; } }
  @keyframes barPulse { from { transform:scaleY(.72); opacity:.75; } to { transform:scaleY(1); opacity:1; } }
</style></head>
<body>
  <main class="scene layout-${layoutMode} ${layoutMode} format-${format.replace(':', '-')}">
    <div class="media-panel ${imagePanelClass} ${layoutMode === "image-card-focus" ? "card-focus" : ""}">${mediaTag}</div>
    <div class="beat-layer" aria-hidden="true">${beatLayers.html}</div>
    <section class="content ${copyPanelClass}">
      <div class="copy">
        <h1>${title}</h1>
      </div>
    </section>
    <div class="footer"><span>${proj}</span><span class="bar"><span></span></span></div>
  </main>
</body></html>`;

  return {
    html,
    metadata: {
      sceneId: scene.id,
      usedBeatRendering: true,
      beatCount: beatPlan.beats.length,
      overlaysGenerated: beatLayers.overlaysGenerated,
      overlayTypes: beatLayers.overlayTypes,
      layoutMode,
      overlaysKept: beatLayers.overlaysKept,
      overlaysRemoved: beatLayers.overlaysRemoved,
      copySimplified: beatLayers.copySimplified,
      beatCopyUsed: beatLayers.beatCopyUsed,
      maxSimultaneousVisibleOverlays: 1,
      fallbackReason: null,
    },
  };
}

function generateFallbackSceneHTML(
  scene: Scene,
  sceneIndex: number,
  totalScenes: number,
  format: "16:9" | "9:16" | "1:1",
  brandPrimary?: string,
  brandSecondary?: string,
  projectName?: string,
  media?: StockMediaAsset | null,
  mediaBaseUrl?: string
): string {
  if (media) {
    return generateMediaSceneHTML(scene, sceneIndex, totalScenes, format, media, brandPrimary, brandSecondary, projectName, mediaBaseUrl);
  }

  const dimensions = {
    "16:9": { width: 1920, height: 1080 },
    "9:16": { width: 1080, height: 1920 },
    "1:1": { width: 1080, height: 1080 },
  };
  const { width, height } = dimensions[format];
  const primary = brandPrimary || "#6366f1";
  const secondary = brandSecondary || "#8b5cf6";
  const template = pickStableTemplate(scene, sceneIndex, totalScenes);
  const isTitle = sceneIndex === 0;
  const title = escapeHtml(scene.title);
  const narration = escapeHtml(scene.narration.slice(0, 220));
  const visualNotes = escapeHtml((scene.visualNotes || "Connected systems, moving data, and measurable outcomes").slice(0, 130));
  const proj = escapeHtml(projectName || "");
  const isPortrait = format === "9:16";
  const isSquare = format === "1:1";
  const large = Math.round(isPortrait ? width * 0.09 : isSquare ? width * 0.066 : width * (isTitle ? 0.056 : 0.044));
  const body = Math.round(isPortrait ? width * 0.04 : isSquare ? width * 0.03 : width * 0.021);
  const small = Math.round(isPortrait ? width * 0.024 : isSquare ? width * 0.018 : width * 0.012);
  const padX = Math.round(width * (isPortrait ? 0.08 : 0.06));
  const padY = Math.round(height * (isPortrait ? 0.12 : 0.07));
  const visual = renderStableVisual(template, width, height, primary, secondary);

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8">
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  :root { --primary:${primary}; --secondary:${secondary}; --duration:${Math.max(5, scene.durationSeconds || 6)}s; }
  body {
    width:${width}px; height:${height}px;
    background:#050914; color:#f8fafc;
    font-family:Inter,ui-sans-serif,system-ui,-apple-system,sans-serif;
    overflow:hidden; position:relative;
  }
  body:before {
    content:""; position:absolute; inset:0;
    background:
      radial-gradient(circle at 16% 18%, ${primary}60 0, transparent 20%),
      radial-gradient(circle at 78% 20%, ${secondary}55 0, transparent 22%),
      radial-gradient(circle at 65% 80%, ${primary}40 0, transparent 28%),
      linear-gradient(135deg, #050914 0%, #101827 54%, #070b16 100%);
    animation:bgShift var(--duration) ease-in-out infinite alternate;
  }
  body:after {
    content:""; position:absolute; inset:0;
    background-image:linear-gradient(${primary}15 1px,transparent 1px),linear-gradient(90deg,${primary}15 1px,transparent 1px);
    background-size:${Math.round(width * 0.045)}px ${Math.round(width * 0.045)}px;
    mask-image:radial-gradient(circle at 65% 52%, black, transparent 68%);
    opacity:.35; animation:gridDrift var(--duration) linear infinite;
  }
  .stage { position:relative; z-index:1; width:100%; height:100%; padding:${padY}px ${padX}px; display:grid; grid-template-columns:${template === "metrics" || template === "comparison" ? "0.9fr 1.15fr" : template === "timeline" ? "1fr 1fr" : "1.05fr 1fr"}; gap:${Math.round(width * 0.045)}px; align-items:center; }
  .copy { ${template === "metrics" ? "order:2;" : ""} max-width:${Math.round(width * 0.44)}px; animation:copyIn 900ms ease both; }
  .title { font-size:${large}px; font-weight:900; line-height:1.02; letter-spacing:-.02em; margin-bottom:${Math.round(height * 0.03)}px; text-wrap:balance; }
  .narration { font-size:${body}px; line-height:1.42; color:#cbd5e1; max-width:${Math.round(width * 0.42)}px; }
  .note { margin-top:${Math.round(height * 0.028)}px; display:inline-flex; color:#93c5fd; background:#0f172acc; border:1px solid ${primary}55; border-radius:${Math.round(width * 0.012)}px; padding:${Math.round(height * 0.014)}px ${Math.round(width * 0.014)}px; font-size:${small}px; line-height:1.35; max-width:${Math.round(width * 0.34)}px; }
  .visual { position:relative; height:${Math.round(height * 0.68)}px; min-width:0; animation:visualIn 900ms 160ms ease both; }
  .visual b { font-weight:900; }
  .visual small, .visual span { color:#94a3b8; }

  .hero-viz, .workflow, .metrics-viz, .timeline-viz, .compare-viz, .network-viz, .cta-viz { position:absolute; inset:0; }
  .ring { position:absolute; inset:6%; border-radius:50%; border:1px solid ${primary}55; box-shadow:0 0 80px ${primary}20 inset; animation:spin calc(var(--duration) * 1.8) linear infinite; }
  .ring.two { inset:17%; border-color:${secondary}55; animation-direction:reverse; }
  .core { position:absolute; left:50%; top:50%; width:${Math.round(width * 0.12)}px; height:${Math.round(width * 0.12)}px; transform:translate(-50%,-50%); border-radius:${Math.round(width * 0.022)}px; background:linear-gradient(135deg,${primary},${secondary}); display:grid; place-items:center; font-size:${Math.round(width * 0.018)}px; font-weight:900; box-shadow:0 24px 90px ${primary}55; animation:pulse 2.4s ease-in-out infinite; }
  .hero-card, .flow-node, .milestone, .side, .cta-card { position:absolute; border-radius:${Math.round(width * 0.014)}px; padding:${Math.round(width * 0.014)}px; background:#0f172add; border:1px solid #60a5fa44; box-shadow:0 20px 70px #0008; backdrop-filter:blur(16px); animation:float var(--duration) ease-in-out infinite alternate; }
  .hero-card b, .flow-node b, .milestone b, .side b, .cta-card b { display:block; font-size:${Math.round(width * 0.014)}px; margin-bottom:${Math.round(height * 0.008)}px; }
  .hero-card span, .flow-node span, .milestone span, .side span, .cta-card span { display:block; font-size:${Math.round(width * 0.01)}px; line-height:1.35; color:#94a3b8; }
  .hc1 { left:1%; top:12%; width:${Math.round(width * 0.15)}px; } .hc2 { right:3%; top:20%; width:${Math.round(width * 0.15)}px; animation-delay:-1s; } .hc3 { left:18%; bottom:6%; width:${Math.round(width * 0.15)}px; animation-delay:-2s; }

  .workflow { display:flex; align-items:center; justify-content:space-between; gap:${Math.round(width * 0.01)}px; }
  .flow-node { position:relative; width:${Math.round(width * 0.12)}px; min-height:${Math.round(height * 0.16)}px; display:flex; flex-direction:column; justify-content:center; animation-delay:calc(var(--i, 1) * -.35s); }
  .flow-node:after { content:""; position:absolute; right:${Math.round(width * -0.03)}px; top:50%; width:${Math.round(width * 0.045)}px; height:2px; background:linear-gradient(90deg,${primary},${secondary}); box-shadow:0 0 24px ${primary}; }
  .flow-node:last-of-type:after { display:none; }
  .n1 { --i:1; } .n2 { --i:2; } .n3 { --i:3; } .n4 { --i:4; } .n5 { --i:5; }
  .flow-line { position:absolute; left:5%; right:5%; top:50%; height:1px; background:${primary}22; }
  .flow-pulse { position:absolute; top:calc(50% - ${Math.round(width * 0.01)}px); left:4%; width:${Math.round(width * 0.02)}px; height:${Math.round(width * 0.02)}px; border-radius:50%; background:${secondary}; box-shadow:0 0 40px ${secondary}; animation:movePulse 3.4s ease-in-out infinite; }

  .metrics-viz { display:grid; grid-template-columns:.82fr 1fr; align-items:end; gap:${Math.round(width * 0.04)}px; }
  .metric-big { align-self:center; font-size:${Math.round(width * 0.12)}px; font-weight:950; color:#fff; text-shadow:0 0 70px ${secondary}; animation:countGlow 2.8s ease-in-out infinite; }
  .bars { height:${Math.round(height * 0.52)}px; display:flex; gap:${Math.round(width * 0.028)}px; align-items:end; }
  .bars span { flex:1; min-width:0; height:var(--h); border-radius:${Math.round(width * 0.018)}px ${Math.round(width * 0.018)}px 0 0; background:linear-gradient(180deg,${secondary},${primary}); box-shadow:0 0 45px ${primary}55; position:relative; animation:barRise 1.2s ease both; }
  .bars b { position:absolute; bottom:${Math.round(height * -0.055)}px; left:0; right:0; text-align:center; font-size:${small}px; }
  .sparkline { position:absolute; left:4%; right:4%; top:18%; height:${Math.round(height * 0.22)}px; border-bottom:1px solid ${primary}33; }
  .sparkline i { position:absolute; bottom:0; width:25%; height:3px; background:${secondary}; transform-origin:left; box-shadow:0 0 30px ${secondary}; animation:scan 2.2s ease-in-out infinite; }
  .sparkline i:nth-child(1){left:0;transform:rotate(-18deg)} .sparkline i:nth-child(2){left:24%;transform:rotate(14deg)} .sparkline i:nth-child(3){left:48%;transform:rotate(-10deg)} .sparkline i:nth-child(4){left:70%;transform:rotate(18deg)}

  .timeline-viz { padding-left:${Math.round(width * 0.08)}px; }
  .timeline-line { position:absolute; left:${Math.round(width * 0.1)}px; top:8%; bottom:8%; width:3px; background:linear-gradient(${primary},${secondary}); box-shadow:0 0 35px ${primary}; }
  .milestone { left:${Math.round(width * 0.14)}px; width:${Math.round(width * 0.34)}px; display:grid; grid-template-columns:${Math.round(width * 0.05)}px 1fr; align-items:center; }
  .milestone em { grid-row:1 / span 2; font-style:normal; color:${secondary}; font-size:${Math.round(width * 0.022)}px; font-weight:900; }
  .m1{top:4%}.m2{top:29%;animation-delay:-.8s}.m3{top:54%;animation-delay:-1.6s}.m4{top:78%;animation-delay:-2.4s}
  .milestone span { position:absolute; left:${Math.round(width * -0.052)}px; top:50%; width:${Math.round(width * 0.018)}px; height:${Math.round(width * 0.018)}px; border-radius:50%; background:${secondary}; box-shadow:0 0 35px ${secondary}; }

  .compare-viz { display:grid; grid-template-columns:1fr ${Math.round(width * 0.08)}px 1fr; align-items:center; gap:${Math.round(width * 0.02)}px; }
  .side { position:relative; min-height:${Math.round(height * 0.5)}px; display:flex; flex-direction:column; justify-content:center; }
  .side small { color:${secondary}; text-transform:uppercase; letter-spacing:.18em; font-size:${small}px; }
  .side b { font-size:${Math.round(width * 0.033)}px; color:#fff; }
  .side i { display:block; width:80%; height:${Math.round(height * 0.025)}px; margin-top:${Math.round(height * 0.018)}px; border-radius:999px; background:${primary}22; }
  .after i { background:linear-gradient(90deg,${primary},${secondary}); box-shadow:0 0 30px ${primary}55; animation:scan 2s ease-in-out infinite; }
  .switch-arrow { color:${secondary}; font-size:${Math.round(width * 0.05)}px; font-weight:900; text-align:center; animation:pulseArrow 1.8s ease-in-out infinite; }

  .network-viz { }
  .hub { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:${Math.round(width * 0.13)}px; height:${Math.round(width * 0.13)}px; border-radius:50%; display:grid; place-items:center; background:linear-gradient(135deg,${primary},${secondary}); font-size:${Math.round(width * 0.024)}px; font-weight:950; box-shadow:0 0 80px ${primary}; animation:pulse 2.4s infinite; }
  .net-lines { position:absolute; inset:0; width:100%; height:100%; stroke:${primary}; stroke-width:2; opacity:.45; }
  .net-node { position:absolute; width:${Math.round(width * 0.09)}px; height:${Math.round(width * 0.09)}px; display:grid; place-items:center; border-radius:50%; background:#0f172add; border:1px solid ${secondary}66; box-shadow:0 0 40px ${primary}33; font-size:${small}px; font-weight:800; animation:float var(--duration) ease-in-out infinite alternate; }
  .p1{left:12%;top:8%}.p2{right:12%;top:10%;animation-delay:-.7s}.p3{left:6%;top:48%;animation-delay:-1.2s}.p4{right:8%;top:50%;animation-delay:-1.8s}.p5{left:28%;bottom:4%;animation-delay:-2.5s}.p6{right:26%;bottom:4%;animation-delay:-3s}

  .cta-viz { display:grid; place-items:center; }
  .target { position:absolute; border-radius:50%; border:1px solid ${primary}55; box-shadow:0 0 80px ${primary}22 inset; animation:targetPulse 3s ease-in-out infinite; }
  .t1{width:${Math.round(width*.48)}px;height:${Math.round(width*.48)}px}.t2{width:${Math.round(width*.34)}px;height:${Math.round(width*.34)}px;animation-delay:-1s}.t3{width:${Math.round(width*.2)}px;height:${Math.round(width*.2)}px;animation-delay:-2s}
  .cta-button { z-index:2; border-radius:999px; padding:${Math.round(height * 0.028)}px ${Math.round(width * 0.04)}px; background:linear-gradient(90deg,${primary},${secondary}); color:white; font-size:${Math.round(width * 0.024)}px; font-weight:950; box-shadow:0 25px 90px ${secondary}66; animation:pulse 2.4s ease-in-out infinite; }
  .cta-card { width:${Math.round(width * 0.18)}px; } .cta-a{left:4%;top:18%}.cta-b{right:4%;bottom:16%;animation-delay:-1.4s}

  .footer { position:absolute; z-index:2; left:${padX}px; right:${padX}px; bottom:${Math.round(height * 0.04)}px; display:flex; justify-content:space-between; align-items:center; color:#64748b; font-size:${small}px; }
  .bar { height:4px; width:${Math.round(width * 0.22)}px; border-radius:999px; background:#1e293b; overflow:hidden; }
  .bar span { display:block; height:100%; width:${((sceneIndex + 1) / totalScenes) * 100}%; background:linear-gradient(90deg,${primary},${secondary}); }
  @keyframes bgShift { from { transform:scale(1); filter:saturate(1); } to { transform:scale(1.06); filter:saturate(1.25); } }
  @keyframes gridDrift { from { background-position:0 0; } to { background-position:${Math.round(width * 0.09)}px ${Math.round(width * 0.09)}px; } }
  @keyframes copyIn { from { opacity:0; transform:translateY(28px); } to { opacity:1; transform:translateY(0); } }
  @keyframes visualIn { from { opacity:0; transform:scale(.94); } to { opacity:1; transform:scale(1); } }
  @keyframes spin { to { transform:rotate(360deg); } }
  @keyframes pulse { 0%,100% { transform:translate(-50%,-50%) scale(1); } 50% { transform:translate(-50%,-50%) scale(1.06); } }
  @keyframes float { from { transform:translate3d(0,0,0); } to { transform:translate3d(0,-${Math.round(height * 0.025)}px,0); } }
  @keyframes scan { 0%,100% { opacity:.25; filter:blur(0); } 50% { opacity:1; filter:blur(1px); } }
  @keyframes countGlow { 0%,100% { transform:translateY(-50%) scale(1); } 50% { transform:translateY(-50%) scale(1.06); } }
  @keyframes movePulse { 0% { left:4%; opacity:.25; } 15%,85% { opacity:1; } 100% { left:93%; opacity:.25; } }
  @keyframes barRise { from { height:8%; } to { height:var(--h); } }
  @keyframes pulseArrow { 0%,100% { transform:translateX(-8px); opacity:.55; } 50% { transform:translateX(8px); opacity:1; } }
  @keyframes targetPulse { 0%,100% { transform:scale(.96); opacity:.55; } 50% { transform:scale(1.04); opacity:1; } }

  /* Format Overrides for Portrait (9:16) */
  .format-9-16 .stage { grid-template-columns:1fr; grid-template-rows:1fr 1.2fr; align-items:start; padding-top:${padY}px; gap:${Math.round(height * 0.04)}px; }
  .format-9-16 .copy { max-width:100%; text-align:center; order:1 !important; }
  .format-9-16 .narration { max-width:100%; margin:0 auto; }
  .format-9-16 .note { max-width:90%; margin: ${Math.round(height * 0.028)}px auto 0 auto; display:flex; justify-content:center; }
  .format-9-16 .visual { height:100%; width:100%; min-height:${Math.round(height * 0.4)}px; order:2 !important; }
  .format-9-16 .footer { left:${padX}px; right:${padX}px; bottom:${Math.round(height * 0.04)}px; font-size:${Math.round(small * 1.2)}px; }
  .format-9-16 .hc1 { left:2%; top:5%; width:${Math.round(width * 0.28)}px; } .format-9-16 .hc2 { right:2%; top:15%; width:${Math.round(width * 0.28)}px; } .format-9-16 .hc3 { left:18%; bottom:10%; width:${Math.round(width * 0.28)}px; }
  .format-9-16 .milestone { left:${Math.round(width * 0.2)}px; width:${Math.round(width * 0.6)}px; }
  .format-9-16 .timeline-line { left:${Math.round(width * 0.15)}px; }
  .format-9-16 .metrics-viz { grid-template-columns:1fr; grid-template-rows:auto 1fr; gap:${Math.round(height * 0.02)}px; align-items:center; }
  .format-9-16 .metric-big { font-size:${Math.round(width * 0.2)}px; text-align:center; }
  .format-9-16 .bars { height:${Math.round(height * 0.35)}px; }
  .format-9-16 .side b { font-size:${Math.round(width * 0.06)}px; }
  .format-9-16 .flow-node { width:${Math.round(width * 0.18)}px; min-height:${Math.round(height * 0.1)}px; }
  .format-9-16 .flow-node:after { width:${Math.round(width * 0.02)}px; right:${Math.round(width * -0.015)}px; }
  .format-9-16 .core { width:${Math.round(width * 0.2)}px; height:${Math.round(width * 0.2)}px; font-size:${Math.round(width * 0.03)}px; }
  .format-9-16 .net-node { width:${Math.round(width * 0.15)}px; height:${Math.round(width * 0.15)}px; }
  .format-9-16 .cta-card { width:${Math.round(width * 0.35)}px; }
  .format-9-16 .cta-button { font-size:${Math.round(width * 0.045)}px; }

  /* Format Overrides for Square (1:1) */
  .format-1-1 .stage { grid-template-columns:1fr; grid-template-rows:0.8fr 1.2fr; align-items:start; padding-top:${padY}px; gap:${Math.round(height * 0.04)}px; }
  .format-1-1 .copy { max-width:100%; text-align:center; order:1 !important; }
  .format-1-1 .narration { max-width:100%; margin:0 auto; }
  .format-1-1 .note { max-width:80%; margin: ${Math.round(height * 0.028)}px auto 0 auto; display:flex; justify-content:center; }
  .format-1-1 .visual { height:100%; width:100%; min-height:${Math.round(height * 0.4)}px; order:2 !important; }
  .format-1-1 .hc1 { width:${Math.round(width * 0.22)}px; } .format-1-1 .hc2 { width:${Math.round(width * 0.22)}px; } .format-1-1 .hc3 { width:${Math.round(width * 0.22)}px; }
  .format-1-1 .milestone { left:${Math.round(width * 0.2)}px; width:${Math.round(width * 0.6)}px; }
  .format-1-1 .timeline-line { left:${Math.round(width * 0.15)}px; }
  .format-1-1 .metrics-viz { grid-template-columns:1fr; grid-template-rows:auto 1fr; gap:${Math.round(height * 0.02)}px; align-items:center; }
  .format-1-1 .metric-big { font-size:${Math.round(width * 0.16)}px; text-align:center; }
  .format-1-1 .bars { height:${Math.round(height * 0.35)}px; }
  .format-1-1 .side b { font-size:${Math.round(width * 0.045)}px; }
  .format-1-1 .core { width:${Math.round(width * 0.16)}px; height:${Math.round(width * 0.16)}px; font-size:${Math.round(width * 0.025)}px; }
  .format-1-1 .net-node { width:${Math.round(width * 0.12)}px; height:${Math.round(width * 0.12)}px; }
  .format-1-1 .cta-card { width:${Math.round(width * 0.25)}px; }
  .format-1-1 .cta-button { font-size:${Math.round(width * 0.035)}px; }
</style></head>
<body class="format-${format.replace(':', '-')}">
  <div class="stage">
    <section class="copy">
      <h1 class="title">${title}</h1>
      <p class="narration">${narration}</p>
      <div class="note">${visualNotes}</div>
    </section>
    <section class="visual" aria-hidden="true">
      ${visual}
    </section>
  </div>
  <div class="footer">
    <span>${proj || "VideoForge"}</span>
    <span class="bar"><span></span></span>
  </div>
</body></html>`;
}

export async function renderScenePreviewFrames(options: ScenePreviewOptions): Promise<ScenePreviewResult[]> {
  await ensureDirs();
  await fs.mkdir(options.outputDir, { recursive: true });

  const dimensions = {
    "16:9": { width: 1920, height: 1080 },
    "9:16": { width: 1080, height: 1920 },
    "1:1": { width: 1080, height: 1080 },
  };
  const { width, height } = dimensions[options.format];

  const mediaAssets: Array<StockMediaAsset | null> = [];
  if (ENV.pexelsApiKey || ENV.unsplashAccessKey) {
    for (let i = 0; i < options.scenes.length; i++) {
      const scene = options.scenes[i];
      options.onProgress?.(`Finding stock media for scene ${i + 1}/${options.scenes.length}: ${scene.title}`);
      const media = await resolveSceneStockMedia({
        title: scene.title,
        narration: scene.narration,
        visualNotes: scene.visualNotes,
        sceneIndex: i,
        format: options.format,
      }).catch((err) => {
        console.warn(`[stockMedia] Preview scene ${i + 1} lookup failed:`, err);
        return null;
      });
      mediaAssets.push(media);
    }
  }

  const mediaServer = new EphemeralMediaServer(OUTPUT_DIR);
  let mediaBaseUrl = "";
  try {
    mediaBaseUrl = await mediaServer.start();
  } catch (err) {
    console.warn("[VideoRenderer] Failed to start EphemeralMediaServer for preview frames:", err);
  }

  const results: ScenePreviewResult[] = [];
  try {
    for (let i = 0; i < options.scenes.length; i++) {
      const scene = options.scenes[i];
      const media = mediaAssets[i] ?? null;
      const html = generateFallbackSceneHTML(
        scene,
        i,
        options.scenes.length,
        options.format,
        options.brandPrimary,
        options.brandSecondary,
        options.projectName,
        media,
        mediaBaseUrl
      );
      const outputPath = path.join(options.outputDir, `scene_${String(i + 1).padStart(2, "0")}.png`);
      options.onProgress?.(`Rendering preview frame ${i + 1}/${options.scenes.length}: ${scene.title}`);
      await renderHTMLPreviewFrame(html, outputPath, width, height);
      results.push({
        sceneId: scene.id,
        sceneIndex: i,
        title: scene.title,
        path: outputPath,
        media: media ? {
          provider: media.provider,
          type: media.type,
          query: media.query,
          attribution: media.attribution,
          localPath: media.localPath,
          posterPath: media.posterPath,
        } : null,
      });
    }
  } finally {
    await mediaServer.stop();
  }

  return results;
}

// ─── Main Render Functions ───────────────────────────────────────────────────

/**
 * Mode 1: Render animated HTML slides video
 * Script scenes → AI-generated HTML slides → Screenshots → FFmpeg MP4
 */
export async function renderAnimatedVideo(options: RenderOptions): Promise<RenderResult> {
  await ensureDirs();

  const {
    jobId,
    scenes,
    voiceId,
    voiceSpeed,
    format,
    brandPrimary,
    brandSecondary,
    brandBackground,
    brandIdentity,
    projectName,
    videoTitle,
    theme,
    websiteUrl,
    selectedMediaAssets,
    beatPlans,
    beatCopyPlans,
    timings,
    onProgress,
  } = options;

  const jobDir = path.join(FRAMES_DIR, `job_${jobId}`);
  await fs.mkdir(jobDir, { recursive: true });

  const dimensions = {
    "16:9": { width: 1920, height: 1080 },
    "9:16": { width: 1080, height: 1920 },
    "1:1": { width: 1080, height: 1080 },
  };
  const { width, height } = dimensions[format];
  const fps = options.quality === "preview" ? 2 : options.quality === "draft" ? 12 : 30;

  if (timings) {
    timings.renderConfig = {
      fps,
      format,
      width,
      height,
      frameCaptureMode: "sequential-puppeteer-screenshots",
      browserLifecycle: "new-browser-per-scene",
      ffmpegPreset: "veryfast",
      useMediaSelectionPlan: ENV.useMediaSelectionPlan,
      useBeatRendering: ENV.useBeatRendering,
      useBrandedOutro: ENV.useBrandedOutro,
    };
    timings.notes.push("Frame capture uses Puppeteer screenshots sequentially for every rendered frame.");
    timings.notes.push("Each scene render opens a new Puppeteer browser/page, then FFmpeg encodes that scene.");
  }

  // ── Step 1: Generate TTS audio for all scenes ─────────────────────────────
  onProgress?.(5, "synthesizing_voice", "Generating voiceover audio for all scenes...");

  const audioFiles = await pMap(scenes, 5, async (scene, i) => {
    const progressPct = Math.round((i / scenes.length) * 30) + 5; // 5-35%
    onProgress?.(
      progressPct,
      "synthesizing_voice",
      `Generating voice for scene ${i + 1}/${scenes.length}: "${scene.title}"`
    );

    const audioPath = path.join(AUDIO_DIR, `job_${jobId}_scene_${i}.mp3`);
    const ttsStart = nowMs();
    await generateTTSAudio(scene.narration, voiceId, voiceSpeed, audioPath);
    const ttsMs = elapsedMs(ttsStart);
    const duration = await getAudioDuration(audioPath);
    if (timings) {
      const sceneTiming = getOrCreateSceneTiming(timings, scene.id);
      sceneTiming.ttsMs += ttsMs;
      sceneTiming.durationSeconds = duration;
      timings.ttsMs += ttsMs;
    }
    return { path: audioPath, duration };
  });

  // ── Step 2: Generate stable animated HTML scenes ──────────────────────────
  onProgress?.(35, "rendering_scenes", "Generating animated visual scenes...");

  const brandColors: BrandColors = {
    primary: brandPrimary || "#6366f1",
    secondary: brandSecondary || "#8b5cf6",
  };

  const sceneInputs = scenes.map((scene, i) => ({
    title: scene.title,
    narration: scene.narration,
    visualNotes: scene.visualNotes || undefined,
    durationSeconds: audioFiles[i]?.duration || scene.durationSeconds || 5,
  }));

  const mediaAssets: Array<StockMediaAsset | null> = [];
  const mediaUsage: MediaUsageMetadata = {
    enabled: ENV.useMediaSelectionPlan,
    scenes: [],
  };
  if (ENV.pexelsApiKey || ENV.unsplashAccessKey) {
    resetStockMediaTiming();
    const stockResults = await pMap(scenes, 5, async (scene, i) => {
      onProgress?.(
        Math.min(39, 35 + i),
        "rendering_scenes",
        `Finding stock media for scene ${i + 1}/${scenes.length}...`
      );
      let media: StockMediaAsset | null = null;
      let usage: MediaUsageScene | null = null;
      const mediaStart = nowMs();

      if (ENV.useMediaSelectionPlan) {
        const selectedAsset = findSelectedMediaForScene(scene, selectedMediaAssets);
        const selectedMedia = selectedAsset ? selectedMediaToStockMedia(selectedAsset) : null;
        if (selectedAsset && selectedMedia) {
          media = selectedMedia;
          usage = {
            sceneId: scene.id,
            usedSource: "media_selection_plan",
            needId: selectedAsset.needId,
            provider: selectedAsset.provider,
            providerId: selectedAsset.providerId ?? null,
            query: selectedAsset.query,
            fallbackReason: null,
          };
        } else if (selectedAsset && !selectedMedia) {
          usage = {
            sceneId: scene.id,
            usedSource: "existing_resolver",
            needId: selectedAsset.needId,
            provider: selectedAsset.provider,
            providerId: selectedAsset.providerId ?? null,
            query: selectedAsset.query,
            fallbackReason: "Selected media asset was missing a localPath, so the existing resolver was used.",
          };
        }
      }

      if (!media) {
        media = await resolveSceneStockMedia({
          title: scene.title,
          narration: scene.narration,
          visualNotes: scene.visualNotes,
          sceneIndex: i,
          format,
        }).catch((err) => {
          console.warn(`[stockMedia] Scene ${i + 1} lookup failed:`, err);
          return null;
        });
        if (media) {
          usage = usage ?? {
            sceneId: scene.id,
            usedSource: "existing_resolver",
            needId: null,
            provider: media.provider,
            providerId: media.providerId ?? null,
            query: media.query,
            fallbackReason: ENV.useMediaSelectionPlan ? "No usable selected media asset was available for this scene." : null,
          };
        }
      }

      const mediaMs = elapsedMs(mediaStart);
      return {
        media,
        usage: usage ?? {
          sceneId: scene.id,
          usedSource: "fallback_no_media",
          needId: null,
          provider: null,
          providerId: null,
          query: null,
          fallbackReason: ENV.useMediaSelectionPlan ? "No selected media asset or resolver media was available." : "Existing resolver returned no media.",
        },
        mediaMs,
      };
    });

    const stockTiming = getStockMediaTiming();
    if (timings) timings.posterFrameExtractionMs += stockTiming.posterFrameExtractionMs;

    for (let i = 0; i < scenes.length; i++) {
      const scene = scenes[i];
      const result = stockResults[i];
      mediaAssets.push(result.media);
      mediaUsage.scenes.push(result.usage);
      if (timings) {
        const sceneTiming = getOrCreateSceneTiming(timings, scene.id);
        sceneTiming.mediaMs += result.mediaMs;
        timings.mediaMs += result.mediaMs;
      }
    }
  } else {
    for (const scene of scenes) {
      mediaUsage.scenes.push({
        sceneId: scene.id,
        usedSource: "fallback_no_media",
        needId: null,
        provider: null,
        providerId: null,
        query: null,
        fallbackReason: "No stock media API key is configured.",
      });
      mediaAssets.push(null);
    }
  }

  try {
    const metadataStart = nowMs();
    const outputPath = await writeMediaUsageMetadata(jobId, mediaUsage);
    if (timings) timings.metadataWritingMs += elapsedMs(metadataStart);
    console.log(`[mediaUsage] Job ${jobId} metadata written to ${outputPath}`);
  } catch (err) {
    console.warn(`[mediaUsage] Job ${jobId} metadata skipped:`, err);
  }

  const beatRenderingMetadata: BeatRenderingMetadata = {
    enabled: ENV.useBeatRendering,
    scenesUsed: 0,
    beatHandoffMode: "strict",
    maxSimultaneousVisibleTextGroups: 1,
    overlapPolicy: "minimal",
    scenes: [],
  };

  const mediaServer = new EphemeralMediaServer(OUTPUT_DIR);
  let mediaBaseUrl = "";
  try {
    mediaBaseUrl = await mediaServer.start();
  } catch (err) {
    console.warn("[VideoRenderer] Failed to start EphemeralMediaServer, falling back to static images:", err);
  }

  let htmlSlides: string[];
  const htmlGenerationStart = nowMs();
  
  try {
    if (process.env.VIDEOFORGE_AI_HTML === "1") {
      try {
      htmlSlides = await generateAllSceneHtml({
        scenes: sceneInputs,
        theme: theme || "auto",
        brandColors,
        projectName: projectName || "VideoForge",
        videoTitle: videoTitle || scenes[0]?.title || "Untitled Video",
        websiteUrl,
        projectContext: options.projectContext,
        canvasWidth: width,
        canvasHeight: height,
      });
      console.log(`[VideoRenderer] Generated ${htmlSlides.length} AI HTML slides`);
      if (ENV.useBeatRendering) {
        for (const scene of scenes) {
          beatRenderingMetadata.scenes.push({
            sceneId: scene.id,
            usedBeatRendering: false,
            beatCount: 0,
            overlaysGenerated: 0,
            overlayTypes: [],
            fallbackReason: "AI HTML renderer path does not consume BeatPlans.",
          });
        }
      }
      } catch (err) {
        console.error("[VideoRenderer] AI slide generation failed, using stable renderer:", err);
        htmlSlides = scenes.map((scene, i) => {
          const beatPlan = ENV.useBeatRendering ? findBeatPlanForScene(scene, beatPlans) : null;
          const beatCopyPlan = ENV.useBeatRendering ? findBeatCopyPlanForScene(scene, beatCopyPlans) : null;
          if (ENV.useBeatRendering && beatPlan) {
            const rendered = generateBeatAwareSceneHTML(scene, i, scenes.length, format, beatPlan, beatCopyPlan, mediaAssets[i], brandPrimary, brandSecondary, projectName, mediaBaseUrl);
            beatRenderingMetadata.scenesUsed += 1;
            beatRenderingMetadata.scenes.push(rendered.metadata);
            return rendered.html;
          }
          if (ENV.useBeatRendering) {
            beatRenderingMetadata.scenes.push({
              sceneId: scene.id,
              usedBeatRendering: false,
              beatCount: 0,
              overlaysGenerated: 0,
              overlayTypes: [],
              fallbackReason: "No BeatPlan was available for this scene.",
            });
          }
          return generateFallbackSceneHTML(scene, i, scenes.length, format, brandPrimary, brandSecondary, projectName, mediaAssets[i], mediaBaseUrl);
        });
      }
    } else {
      htmlSlides = scenes.map((scene, i) => {
        const beatPlan = ENV.useBeatRendering ? findBeatPlanForScene(scene, beatPlans) : null;
        const beatCopyPlan = ENV.useBeatRendering ? findBeatCopyPlanForScene(scene, beatCopyPlans) : null;
        if (ENV.useBeatRendering && beatPlan) {
          const rendered = generateBeatAwareSceneHTML(scene, i, scenes.length, format, beatPlan, beatCopyPlan, mediaAssets[i], brandPrimary, brandSecondary, projectName, mediaBaseUrl);
          beatRenderingMetadata.scenesUsed += 1;
          beatRenderingMetadata.scenes.push(rendered.metadata);
          return rendered.html;
        }
        if (ENV.useBeatRendering) {
          beatRenderingMetadata.scenes.push({
            sceneId: scene.id,
            usedBeatRendering: false,
            beatCount: 0,
            overlaysGenerated: 0,
            overlayTypes: [],
            fallbackReason: "No BeatPlan was available for this scene.",
          });
        }
        return generateFallbackSceneHTML(scene, i, scenes.length, format, brandPrimary, brandSecondary, projectName, mediaAssets[i], mediaBaseUrl);
      });
    }
    const htmlGenerationMs = elapsedMs(htmlGenerationStart);
    if (timings) {
      timings.htmlGenerationMs += htmlGenerationMs;
      const perSceneHtmlMs = scenes.length ? Math.round(htmlGenerationMs / scenes.length) : 0;
      for (const scene of scenes) {
        getOrCreateSceneTiming(timings, scene.id).htmlGenerationMs += perSceneHtmlMs;
      }
    }

    try {
      const metadataStart = nowMs();
      const outputPath = await writeBeatRenderingMetadata(jobId, beatRenderingMetadata);
      if (timings) timings.metadataWritingMs += elapsedMs(metadataStart);
      console.log(`[beatRendering] Job ${jobId} metadata written to ${outputPath}`);
    } catch (err) {
      console.warn(`[beatRendering] Job ${jobId} metadata skipped:`, err);
    }

    // ── Step 3: Screenshot each HTML slide ───────────────────────────────────
    const segmentPaths: string[] = [];
    let outroDuration = 0;

    for (let i = 0; i < scenes.length; i++) {
      const scene = scenes[i];
      const progressPct = Math.round((i / scenes.length) * 35) + 40; // 40-75%
      onProgress?.(
        progressPct,
        "rendering_scenes",
        `Rendering animated scene ${i + 1}/${scenes.length}...`
      );

      const segmentPath = path.join(jobDir, `segment_${i.toString().padStart(3, "0")}.mp4`);
      const html = htmlSlides[i] ?? generateFallbackSceneHTML(scene, i, scenes.length, format, brandPrimary, brandSecondary, projectName, mediaAssets[i], mediaBaseUrl);
      const renderMetrics = await renderHTMLToVideoSegment(
        html,
        audioFiles[i].path,
        segmentPath,
        width,
        height,
        audioFiles[i].duration,
        fps,
        (frame, frameCount) => {
          const sceneStart = 40 + (i / scenes.length) * 35;
          const sceneSpan = 35 / scenes.length;
          const progressPct = Math.min(79, Math.round(sceneStart + (frame / frameCount) * sceneSpan));
          onProgress?.(
            progressPct,
            "rendering_scenes",
            `Rendering scene ${i + 1}/${scenes.length} frame ${frame}/${frameCount}...`
          );
        }
      );
      if (timings) {
        const sceneTiming = getOrCreateSceneTiming(timings, scene.id);
        sceneTiming.frameCaptureMs += renderMetrics.frameCaptureMs;
        sceneTiming.ffmpegMs += renderMetrics.ffmpegMs;
        sceneTiming.screenshotCount += renderMetrics.screenshotCount;
        timings.frameCaptureMs += renderMetrics.frameCaptureMs;
        timings.ffmpegMs += renderMetrics.ffmpegMs;
        timings.screenshotCount += renderMetrics.screenshotCount;
      }

      segmentPaths.push(segmentPath);
    }

    const outroPlan = ENV.useBrandedOutro ? createOutroPlan(brandIdentity ?? {
      brandName: projectName || "VideoForge",
      websiteUrl,
      primaryColor: brandPrimary,
      secondaryColor: brandSecondary,
      backgroundColor: brandBackground,
    }) : null;

    if (!ENV.useBrandedOutro) {
      const metadataStart = nowMs();
      await writeOutroMetadata(jobId, {
        enabled: false,
        logoUsed: false,
        brandName: brandIdentity?.brandName || projectName || "VideoForge",
        ctaText: brandIdentity?.ctaText || "",
        website: brandIdentity?.websiteUrl || websiteUrl,
        socialLinksCount: brandIdentity?.socialLinks?.length ?? 0,
        duration: 0,
        fallbackReason: "VIDEOFORGE_USE_BRANDED_OUTRO is not enabled.",
      }).then(() => {
        if (timings) timings.metadataWritingMs += elapsedMs(metadataStart);
      }).catch(err => console.warn(`[outro] Job ${jobId} metadata skipped:`, err));
    } else if (!outroPlan) {
      const metadataStart = nowMs();
      await writeOutroMetadata(jobId, {
        enabled: true,
        logoUsed: false,
        brandName: "",
        ctaText: "",
        website: undefined,
        socialLinksCount: 0,
        duration: 0,
        fallbackReason: "No brand identity was available for outro rendering.",
      }).then(() => {
        if (timings) timings.metadataWritingMs += elapsedMs(metadataStart);
      }).catch(err => console.warn(`[outro] Job ${jobId} metadata skipped:`, err));
    } else {
      try {
        onProgress?.(79, "rendering_scenes", "Rendering branded outro...");
        const outroPath = path.join(jobDir, `segment_${scenes.length.toString().padStart(3, "0")}_outro.mp4`);
        const outroHtml = generateOutroHTML(outroPlan, format, brandIdentity, brandPrimary, brandSecondary, brandBackground);
        const outroMetrics = await renderHTMLToSilentVideoSegment(
          outroHtml,
          outroPath,
          width,
          height,
          outroPlan.durationSeconds,
          fps
        );
        if (timings) {
          timings.frameCaptureMs += outroMetrics.frameCaptureMs;
          timings.ffmpegMs += outroMetrics.ffmpegMs;
          timings.screenshotCount += outroMetrics.screenshotCount;
          timings.notes.push(`Branded outro added ${outroMetrics.screenshotCount} screenshots.`);
        }
        segmentPaths.push(outroPath);
        outroDuration = outroPlan.durationSeconds;
        const metadataStart = nowMs();
        const outroMetadataPath = await writeOutroMetadata(jobId, {
          enabled: true,
          logoUsed: Boolean(outroPlan.logoUrl),
          brandName: outroPlan.brandName,
          ctaText: outroPlan.ctaText,
          website: outroPlan.websiteUrl,
          socialLinksCount: outroPlan.socialLinks?.length ?? 0,
          duration: outroPlan.durationSeconds,
          fallbackReason: null,
        });
        if (timings) timings.metadataWritingMs += elapsedMs(metadataStart);
        console.log(`[outro] Job ${jobId} metadata written to ${outroMetadataPath}`);
      } catch (err) {
        console.warn(`[outro] Job ${jobId} render skipped:`, err);
        const metadataStart = nowMs();
        await writeOutroMetadata(jobId, {
          enabled: true,
          logoUsed: false,
          brandName: outroPlan.brandName,
          ctaText: outroPlan.ctaText,
          website: outroPlan.websiteUrl,
          socialLinksCount: outroPlan.socialLinks?.length ?? 0,
          duration: 0,
          fallbackReason: err instanceof Error ? err.message : "Outro render failed.",
        }).then(() => {
          if (timings) timings.metadataWritingMs += elapsedMs(metadataStart);
        }).catch(metadataErr => console.warn(`[outro] Job ${jobId} metadata skipped:`, metadataErr));
      }
    }

    // ── Step 4: Assemble final video ──────────────────────────────────────────
    onProgress?.(80, "encoding", "Assembling final video with FFmpeg...");

    const outputFilename = `video_${jobId}_${Date.now()}.mp4`;
    const outputPath = path.join(VIDEOS_DIR, outputFilename);
    const finalConcatMs = await assembleVideo(segmentPaths, outputPath, format, options.backgroundMusic);
    if (timings) {
      timings.finalConcatMs += finalConcatMs;
      timings.ffmpegMs += finalConcatMs;
    }

    const stats = await fs.stat(outputPath);
    const fileSizeMb = parseFloat((stats.size / (1024 * 1024)).toFixed(2));
    const totalDuration = audioFiles.reduce((sum, a) => sum + a.duration, 0) + outroDuration;

    // Cleanup frames
    await fs.rm(jobDir, { recursive: true, force: true });

    onProgress?.(100, "complete", "Render complete!");

    if (timings) {
      timings.totalMs = Math.max(0, Date.now() - Date.parse(timings.startedAt));
      writeRenderTimingMetadata(timings)
        .then(outputPath => console.log(`[timings] Job ${jobId} metadata written to ${outputPath}`))
        .catch(err => console.warn(`[timings] Job ${jobId} metadata skipped:`, err));
    }

    return {
      outputPath,
      durationSeconds: Math.round(totalDuration),
      fileSizeMb,
    };
  } finally {
    await mediaServer.stop();
  }
}

// ─── Mode 2: Presenter Video ─────────────────────────────────────────────────

export async function renderPresenterVideo(options: RenderOptions): Promise<RenderResult> {
  await ensureDirs();

  const { jobId, scenes, voiceId, voiceSpeed, presenterImagePath, onProgress } = options;

  if (!presenterImagePath) {
    console.warn("[renderPresenterVideo] No presenter image, falling back to animated mode");
    return renderAnimatedVideo(options);
  }

  onProgress?.(10, "synthesizing_voice", "Generating full voiceover...");

  const fullNarration = scenes.map((s) => s.narration).join(". ");
  const fullAudioPath = path.join(AUDIO_DIR, `job_${jobId}_full.mp3`);
  await generateTTSAudio(fullNarration, voiceId, voiceSpeed, fullAudioPath);
  const totalDuration = await getAudioDuration(fullAudioPath);

  onProgress?.(30, "rendering_scenes", "Generating talking-head video...");

  const outputFilename = `video_${jobId}_presenter_${Date.now()}.mp4`;
  const outputPath = path.join(VIDEOS_DIR, outputFilename);

  try {
    const sadTalkerAvailable = await checkSadTalkerAvailable();
    if (sadTalkerAvailable) {
      await runSadTalker(presenterImagePath, fullAudioPath, outputPath, onProgress);
    } else {
      onProgress?.(50, "rendering_scenes", "Creating presenter video (static + voiceover)...");
      await createStaticPresenterVideo(presenterImagePath, fullAudioPath, outputPath, options.format);
    }
  } catch (err) {
    console.error("[renderPresenterVideo] SadTalker failed, using static fallback:", err);
    await createStaticPresenterVideo(presenterImagePath, fullAudioPath, outputPath, options.format);
  }

  const stats = await fs.stat(outputPath);
  const fileSizeMb = parseFloat((stats.size / (1024 * 1024)).toFixed(2));

  onProgress?.(100, "complete", "Render complete!");

  return {
    outputPath,
    durationSeconds: Math.round(totalDuration),
    fileSizeMb,
  };
}

// ─── SadTalker Integration ───────────────────────────────────────────────────

async function checkSadTalkerAvailable(): Promise<boolean> {
  try {
    const sadTalkerPath = path.resolve(process.env.HOME || "~", "SadTalker");
    await fs.access(sadTalkerPath);
    return true;
  } catch {
    return false;
  }
}

async function runSadTalker(
  imagePath: string,
  audioPath: string,
  outputPath: string,
  onProgress?: (progress: number, stage: string, message: string) => void
): Promise<void> {
  const sadTalkerPath = path.resolve(process.env.HOME || "~", "SadTalker");

  onProgress?.(40, "rendering_scenes", "Running SadTalker lip-sync generation...");

  const resultDir = path.join(TEMP_DIR, `sadtalker_${Date.now()}`);
  await fs.mkdir(resultDir, { recursive: true });

  await execAsync(
    `cd "${sadTalkerPath}" && python3 inference.py ` +
      `--driven_audio "${audioPath}" ` +
      `--source_image "${imagePath}" ` +
      `--result_dir "${resultDir}" ` +
      `--enhancer gfpgan ` +
      `--still ` +
      `--preprocess crop`,
    { timeout: 300000 }
  );

  onProgress?.(80, "encoding", "Processing SadTalker output...");

  const files = await fs.readdir(resultDir, { recursive: true });
  const mp4File = files.find((f) => f.toString().endsWith(".mp4"));

  if (mp4File) {
    await fs.copyFile(path.join(resultDir, mp4File.toString()), outputPath);
  } else {
    throw new Error("SadTalker did not produce an output video");
  }

  await fs.rm(resultDir, { recursive: true, force: true });
}

async function createStaticPresenterVideo(
  imagePath: string,
  audioPath: string,
  outputPath: string,
  format: "16:9" | "9:16" | "1:1"
): Promise<void> {
  const dimensions = {
    "16:9": { width: 1920, height: 1080 },
    "9:16": { width: 1080, height: 1920 },
    "1:1": { width: 1080, height: 1080 },
  };
  const { width, height } = dimensions[format];

  await execAsync(
    `ffmpeg -y -loop 1 -i "${imagePath}" -i "${audioPath}" ` +
      `-c:v libx264 -tune stillimage -c:a aac -b:a 192k ` +
      `-vf "scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black" ` +
      `-pix_fmt yuv420p -shortest "${outputPath}"`
  );
}
