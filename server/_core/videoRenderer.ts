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
import os from "os";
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
const MAX_VISUAL_SEGMENT_SECONDS = 5;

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
  layoutHint?: string | null;
  visualSegmentIndex?: number | null;
  visualSegmentCount?: number | null;
  beatCardOffset?: number | null;
  originalSceneId?: number | null;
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

export interface SceneMotionPreviewOptions {
  scenes: Scene[];
  format: "16:9" | "9:16" | "1:1";
  outputDir: string;
  projectName?: string;
  brandPrimary?: string;
  brandSecondary?: string;
  logoUrl?: string;
  websiteUrl?: string;
  contactPhone?: string;
  secondsPerScene?: number;
  maxScenes?: number;
  useStockMedia?: boolean;
  combineClips?: boolean;
  onProgress?: (message: string) => void;
}

export interface SceneMotionPreviewResult {
  sceneId: number;
  sceneIndex: number;
  title: string;
  path: string;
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

  const supportedVoices = new Set([
    "alloy",
    "ash",
    "ballad",
    "coral",
    "echo",
    "fable",
    "onyx",
    "nova",
    "sage",
    "shimmer",
    "verse",
    "marin",
    "cedar",
  ]);
  const legacyVoiceMap: Record<string, string> = {
    am_onyx: "onyx",
    am_liam: "coral",
    bm_george: "cedar",
    bm_daniel: "echo",
    bm_lewis: "ash",
    af_sarah: "nova",
    af_nicole: "coral",
    bf_emma: "shimmer",
  };

  const openAiVoice = legacyVoiceMap[voiceId] || (supportedVoices.has(voiceId) ? voiceId : "coral");
  const ttsInstructions = [
    "Speak like a warm, conversational human marketing consultant advising a business owner.",
    "Use natural pacing, varied intonation, small pauses, clear articulation, and relaxed confidence.",
    "Avoid robotic delivery, announcer cadence, rushing, theatrical emphasis, or an overly salesy tone.",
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
      speed: Math.max(0.8, Math.min(1.15, speed)),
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

function isTransientScreenshotError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /Target closed|Protocol error|Session closed|Navigation timeout|Connection closed/i.test(message);
}

async function retryTransientScreenshotWork<T>(label: string, work: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      lastError = error;
      if (attempt === 3 || !isTransientScreenshotError(error)) throw error;
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[render] ${label} failed on attempt ${attempt}/3, retrying: ${message}`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 2_000));
    }
  }
  throw lastError;
}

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
    protocolTimeout: 120_000,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--allow-file-access-from-files",
    ],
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
    protocolTimeout: 120_000,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--allow-file-access-from-files",
    ],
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
          const offset = Number(video.dataset.clipOffset || 0);
          const speed = Number(video.dataset.clipSpeed || 0.72);
          const requested = offset + (${JSON.stringify(seconds)} * speed);
          const target = Math.min(Math.max(requested, 0), maxTime);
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
  const concatContent = segmentPaths
    .map((p) => `file '${path.resolve(p).replace(/\\/g, "/").replace(/'/g, "'\\''")}'`)
    .join("\n");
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
      await fs.copyFile(tempVideoPath, outputPath);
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
  const phone = outro.contactPhone ? escapeHtml(outro.contactPhone) : "";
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
  .contact { display:flex; justify-content:center; gap:${Math.round(width * 0.018)}px; flex-wrap:wrap; font-size:${small}px; color:rgba(226,232,240,.9); font-weight:800; }
  .contact span + span:before { content:""; display:inline-block; width:5px; height:5px; margin:0 ${Math.round(width * 0.012)}px ${Math.round(height * 0.004)}px 0; border-radius:50%; background:rgba(255,255,255,.36); vertical-align:middle; }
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
      ${(website || phone) ? `<div class="contact">${website ? `<span>${website}</span>` : ""}${phone ? `<span>${phone}</span>` : ""}</div>` : ""}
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

  const clipOffset = sceneIndex * 1.7;
  const mediaTag = isVideo
    ? `<video class="bg-media" src="${source}" data-clip-offset="${clipOffset.toFixed(2)}" data-clip-speed="0.62" muted playsinline preload="auto"></video>`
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

function normalizeBeatId(value: string | undefined): string {
  return (value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function findBeatCopy(beat: VisualBeat, beatCopyPlan: BeatCopyPlan | null, beatIndex = 0): BeatCopy | null {
  if (!beatCopyPlan) return null;
  const target = normalizeBeatId(beat.beatId);
  return beatCopyPlan.beatCopies.find(copy => normalizeBeatId(copy.beatId) === target) ??
    beatCopyPlan.beatCopies[beatIndex] ??
    null;
}

type SceneTemplate =
  | "question-hero"
  | "agent-workflow"
  | "media-left"
  | "media-right"
  | "media-band"
  | "checklist"
  | "metrics"
  | "report"
  | "icon-grid"
  | "icon-showcase"
  | "process"
  | "process-media"
  | "comparison"
  | "cta";

type RenderedBeatCard = {
  iconType: VisualBeat["overlayIdeas"][number]["type"];
  iconName: string;
  tag: string;
  headline: string;
  supportText: string;
  usedCopy: boolean;
};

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

function copyText(value: string | undefined, fallback: string, addPeriod = true, wordLimit = 8): string {
  const cleaned = (value || fallback)
    .replace(/\b(scene|slide|chapter|section|beat)\s*\d*\b/gi, "")
    .replace(/\b(show animated dashboards?:?)\b/gi, "performance dashboards")
    .replace(/\b(dynamic footage of|footage of|shot of)\b/gi, "")
    .replace(/\b(show|display|use|animate|animated|overlay|background|foreground|camera|clip|b-roll|broll)\b/gi, "")
    .replace(/[:;()[\]{}"“”]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = cleaned.split(" ").filter(Boolean).slice(0, wordLimit);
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

function sceneText(scene: Scene, beatPlan?: BeatPlan | null): string {
  return [
    scene.title,
    scene.narration,
    scene.visualNotes ?? "",
    beatPlan?.scenePurpose ?? "",
    ...(beatPlan?.beats ?? []).flatMap(beat => [
      beat.intent,
      beat.visualAction,
      beat.composition,
      ...beat.overlayIdeas.map(overlay => overlay.description),
    ]),
  ].join(" ").toLowerCase();
}

function hasExplicitAiAgentIntent(text: string): boolean {
  return /\b(ai agents?|custom ai|ai automation|automation hub|digital worker|agent-at-work)\b/.test(text);
}

function chooseSceneTemplate(
  scene: Scene,
  sceneIndex: number,
  totalScenes: number,
  beatPlan: BeatPlan,
  media: StockMediaAsset | null
): SceneTemplate {
  const text = sceneText(scene, beatPlan);
  const hintedTemplate = scene.layoutHint as SceneTemplate | undefined;
  if (hintedTemplate && [
    "question-hero",
    "agent-workflow",
    "media-left",
    "media-right",
    "media-band",
    "checklist",
    "metrics",
    "report",
    "icon-grid",
    "icon-showcase",
    "process",
    "process-media",
    "comparison",
    "cta",
  ].includes(hintedTemplate)) {
    if (hintedTemplate === "agent-workflow" && !hasExplicitAiAgentIntent(text)) {
      return "process-media";
    }
    return hintedTemplate;
  }

  const overlayTypes = beatPlan.beats.flatMap(beat => beat.overlayIdeas.map(overlay => overlay.type));
  const isLast = sceneIndex === totalScenes - 1;

  if (isLast) {
    return "cta";
  }

  if (sceneIndex === 0 || /\?/.test(scene.title) || /\b(hook|question|struggle|problem|challenge|stuck)\b/.test(text)) {
    return "question-hero";
  }

  if (/\b(report|dashboard|performance|metric|analytics|results|roi)\b/.test(text)) {
    return sceneIndex % 2 === 0 ? "report" : "metrics";
  }

  if (/\b(growth|conversion|lead quality|cost|value|pricing|revenue)\b/.test(text) || overlayTypes.includes("chart")) {
    return sceneIndex % 3 === 1 ? (media ? "media-band" : "icon-showcase") : "metrics";
  }

  if (/\b(step|process|workflow|system|automation|pipeline|journey|approach|strategy|strategic|integration|support)\b/.test(text)) {
    return sceneIndex % 2 === 0 ? "process-media" : "process";
  }

  if (hasExplicitAiAgentIntent(text)) {
    return "agent-workflow";
  }

  if (/\b(before|after|different|instead|compare|versus)\b/.test(text)) {
    return "comparison";
  }

  if (/\b(point|list|check|benefit|feature|include|service|offer)\b/.test(text) || beatPlan.beats.length >= 3) {
    return sceneIndex % 2 === 0 ? "icon-showcase" : "checklist";
  }

  if (!media || /\b(ai|agent|automation|idea|strategy|brand|social|email)\b/.test(text)) {
    return sceneIndex % 2 === 0 ? "icon-showcase" : "icon-grid";
  }

  const fallbackCycle: SceneTemplate[] = ["media-right", "media-left", "media-band"];
  return fallbackCycle[sceneIndex % fallbackCycle.length];
}

function renderPanelIcon(type: string): string {
  if (type === "bot") {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="7" width="14" height="11" rx="3"/><path d="M12 7V4"/><path d="M8 13h.01"/><path d="M16 13h.01"/><path d="M9 18v2"/><path d="M15 18v2"/></svg>`;
  }
  if (type === "calendar") {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4"/><path d="M16 3v4"/><path d="M4 10h16"/><path d="M8 14h3"/><path d="M13 14h3"/></svg>`;
  }
  if (type === "database") {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="5" rx="7" ry="3"/><path d="M5 5v6c0 1.7 3.1 3 7 3s7-1.3 7-3V5"/><path d="M5 11v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/></svg>`;
  }
  if (type === "chat") {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a8 8 0 0 1-8 8H8l-5 3 2-5a8 8 0 1 1 16-6Z"/><path d="M8 11h8"/><path d="M8 15h5"/></svg>`;
  }
  if (type === "team") {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 11a4 4 0 1 0-8 0"/><path d="M4 20a8 8 0 0 1 16 0"/><path d="M17 7a3 3 0 0 1 3 3"/><path d="M20 20a6 6 0 0 0-3-5"/></svg>`;
  }
  if (type === "workflow") {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="6" height="6" rx="1"/><rect x="15" y="4" width="6" height="6" rx="1"/><rect x="9" y="15" width="6" height="6" rx="1"/><path d="M9 7h6"/><path d="M18 10v2a3 3 0 0 1-3 3"/><path d="M6 10v2a3 3 0 0 0 3 3"/></svg>`;
  }
  if (type === "target") {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><path d="M12 2v4"/><path d="M22 12h-4"/><path d="M12 22v-4"/><path d="M2 12h4"/></svg>`;
  }
  if (type === "website") {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18"/><path d="M7 13h5"/><path d="M7 16h9"/></svg>`;
  }
  if (type === "spark") {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18"/><path d="M3 12h18"/><path d="m6 6 12 12"/><path d="m18 6-12 12"/></svg>`;
  }
  if (type === "chart") {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19V5"/><path d="M4 19h16"/><path d="m7 15 3-3 3 2 5-7"/></svg>`;
  }
  if (type === "comment_bubble") {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a8 8 0 0 1-8 8H8l-5 3 2-5a8 8 0 1 1 16-6Z"/><path d="M8 11h8"/><path d="M8 15h5"/></svg>`;
  }
  if (type === "cta") {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/><path d="M5 5v14"/></svg>`;
  }
  if (type === "icon") {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18"/><path d="M3 12h18"/><path d="m6 6 12 12"/><path d="m18 6-12 12"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m20 6-11 11-5-5"/></svg>`;
}

function chooseSemanticIcon(cardText: string, sceneIndex: number, beatIndex: number): string {
  const text = cardText.toLowerCase();
  if (/\b(ai|agent|automation|automate|smart)\b/.test(text)) return "bot";
  if (/\b(chat|customer|inquir|message|response|reply)\b/.test(text)) return "chat";
  if (/\b(appointment|booking|schedule|calendar)\b/.test(text)) return "calendar";
  if (/\b(data|dashboard|organizing|report|database)\b/.test(text)) return "database";
  if (/\b(workflow|process|integrat|system|pipeline)\b/.test(text)) return "workflow";
  if (/\b(team|support|collabor|people|hands-on)\b/.test(text)) return "team";
  if (/\b(growth|result|performance|metric|scale|faster|overhead)\b/.test(text)) return "chart";
  if (/\b(visit|website|site|page)\b/.test(text)) return "website";
  if (/\b(target|lead|conversion|action)\b/.test(text)) return "target";
  const cycle = ["workflow", "bot", "chart", "chat", "calendar", "database", "team", "target"];
  return cycle[(sceneIndex + beatIndex) % cycle.length] ?? "workflow";
}

function buildBeatCards(
  beatPlan: BeatPlan,
  sceneIndex: number,
  beatCopyPlan: BeatCopyPlan | null,
  beatCardOffset = 0
): {
  cards: RenderedBeatCard[];
  overlaysGenerated: number;
  overlayTypes: string[];
  overlaysKept: number;
  overlaysRemoved: number;
  copySimplified: boolean;
  beatCopyUsed: boolean;
} {
  const orderedBeats = beatPlan.beats.length
    ? [...beatPlan.beats.slice(beatCardOffset), ...beatPlan.beats.slice(0, beatCardOffset)]
    : beatPlan.beats;
  const beats = orderedBeats.slice(0, 3);
  const overlayTypes = new Set<string>();
  let overlaysGenerated = 0;
  let overlaysRemoved = 0;
  let copySimplified = false;
  let beatCopyUsed = false;

  const cards = beats.map((beat, beatIndex): RenderedBeatCard => {
    const overlay = chooseBeatOverlay(beat, sceneIndex);
    const fallbackCopy = fallbackVisualCopy(beatIndex);
    const sourceBeatIndex = beatPlan.beats.findIndex(item => item.beatId === beat.beatId);
    const matchedBeatCopy = findBeatCopy(beat, beatCopyPlan, sourceBeatIndex >= 0 ? sourceBeatIndex : beatIndex);
    const beatCopy = matchedBeatCopy ?? { ...fallbackCopy, beatId: beat.beatId };
    beatCopyUsed = beatCopyUsed || Boolean(matchedBeatCopy);
    const headline = copyText(beatCopy.headline, fallbackCopy.headline || "Stay visible.", false, 5);
    const supportText = copyText(
      beatCopy.supportText ||
        beatCopy.statLabel ||
        beatCopy.ctaText ||
        beatCopy.commentBubble ||
        beatCopy.uiLabel,
      fallbackCopy.supportText || "One clear supporting point.",
      true,
      6
    );
    const tag = copyText(beatCopy.tagText, fallbackCopy.tagText || `Point ${beatIndex + 1}`, false, 2);
    copySimplified = copySimplified || !matchedBeatCopy || headline !== (beatCopy.headline || fallbackCopy.headline);
    overlaysRemoved += Math.max(0, beat.overlayIdeas.filter(item => item.type !== "none").length - 1);
    if (overlay.type !== "none") {
      overlaysGenerated += 1;
      overlayTypes.add(overlay.type);
    }

    return {
      iconType: overlay.type,
      iconName: chooseSemanticIcon(`${headline} ${supportText} ${tag} ${beat.intent} ${beat.visualAction}`, sceneIndex, beatIndex),
      tag,
      headline,
      supportText,
      usedCopy: Boolean(matchedBeatCopy),
    };
  });

  return {
    cards,
    overlaysGenerated,
    overlayTypes: Array.from(overlayTypes),
    overlaysKept: overlaysGenerated,
    overlaysRemoved,
    copySimplified,
    beatCopyUsed,
  };
}

function renderInfoCards(cards: RenderedBeatCard[], variant: "stack" | "grid" | "compact" = "stack"): string {
  const visibleCards = cards.slice(0, variant === "compact" ? 2 : 3);
  return `
    <div class="card-list ${variant}">
      ${visibleCards.map((card, index) => `
        <article class="info-card" style="--delay:${(0.18 + index * 0.18).toFixed(2)}s">
          <span class="card-icon">${renderPanelIcon(card.iconName)}</span>
          <span class="card-kicker">${escapeHtml(card.tag)}</span>
          <strong>${escapeHtml(card.headline)}</strong>
          <em>${escapeHtml(card.supportText)}</em>
        </article>
      `).join("")}
    </div>`;
}

function renderBrandMark(logoMarkup: string, projectName: string): string {
  return `<div class="brand-row">${logoMarkup}<span>${projectName}</span></div>`;
}

function extractQuestion(scene: Scene): string | null {
  const source = `${scene.title}. ${scene.narration}`;
  const match = source.match(/([^.!?]{8,120}\?)/);
  return match?.[1]?.replace(/\s+/g, " ").trim() ?? null;
}

function renderSceneHeadline(scene: Scene, template: SceneTemplate): string {
  if (template === "question-hero") {
    const question = extractQuestion(scene);
    if (question) return question;
  }
  return scene.title;
}

function renderMediaTag(media: StockMediaAsset | null, mediaBaseUrl: string | undefined, sceneIndex: number): string {
  const isVideo = media?.type === "video" && mediaBaseUrl;
  let source = media ? media.renderUri ?? pathToFileURL(media.posterPath ?? media.localPath).href : "";
  if (isVideo && media?.localPath) {
    const relPath = path.relative(OUTPUT_DIR, media.localPath).split(path.sep).join("/");
    source = `${mediaBaseUrl}/${relPath}`;
  }

  if (!media) {
    return `
      <div class="abstract-visual">
        <span class="orbital o1"></span>
        <span class="orbital o2"></span>
        <span class="orbital o3"></span>
        <span class="visual-glyph">${renderPanelIcon(sceneIndex % 3 === 0 ? "chart" : sceneIndex % 3 === 1 ? "icon" : "ui_card")}</span>
      </div>`;
  }

  return isVideo
    ? `<video class="media-visual" src="${source}" data-clip-offset="${(sceneIndex * 2.1).toFixed(2)}" data-clip-speed="0.62" muted playsinline preload="auto"></video>`
    : `<img class="media-visual" src="${source}" alt="" />`;
}

function renderMediaFrame(mediaTag: string, label = ""): string {
  return `
    <section class="media-frame" aria-hidden="true">
      ${label ? `<span class="media-label">${escapeHtml(label)}</span>` : ""}
      ${mediaTag}
    </section>`;
}

function renderMetricVisual(cards: RenderedBeatCard[]): string {
  return `
    <section class="metric-board" aria-hidden="true">
      <div class="metric-main">
        <span>${escapeHtml("Growth")}</span>
        <strong>${escapeHtml("Measured growth")}</strong>
      </div>
      <div class="metric-chart">
        <i style="--h:38%"></i>
        <i style="--h:62%"></i>
        <i style="--h:84%"></i>
        <i style="--h:96%"></i>
      </div>
      <div class="metric-row">
        <span>${renderPanelIcon("chart")}${escapeHtml("Audience growth")}</span>
        <span>${renderPanelIcon("ui_card")}${escapeHtml("Conversion lift")}</span>
      </div>
    </section>`;
}

function renderReportVisual(cards: RenderedBeatCard[]): string {
  const rows = cards.slice(0, 3);
  const labels = ["Qualified traffic", "Campaign clarity", "Next action"];
  return `
    <section class="report-board" aria-hidden="true">
      <div class="report-header">
        <span></span><span></span><span></span>
      </div>
      <div class="report-score">
        <strong>${escapeHtml("Performance")}</strong>
        <em>${escapeHtml("Live metrics")}</em>
      </div>
      <div class="report-bars">
        <i style="--w:72%"></i>
        <i style="--w:88%"></i>
        <i style="--w:58%"></i>
      </div>
      <div class="report-list">
        ${rows.map((row, index) => `<span>${renderPanelIcon(row.iconName)}${escapeHtml(labels[index] ?? "Clear metric")}</span>`).join("")}
      </div>
    </section>`;
}

function renderIconShowcase(cards: RenderedBeatCard[]): string {
  const fallbackCards: RenderedBeatCard[] = [
    { iconType: "chart", iconName: "chart", tag: "Signal", headline: "Track the right signal", supportText: "See what is working.", usedCopy: false },
    { iconType: "comment_bubble", iconName: "chat", tag: "Audience", headline: "Create better engagement", supportText: "Make the message clear.", usedCopy: false },
    { iconType: "cta", iconName: "target", tag: "Action", headline: "Move people to act", supportText: "Give the next step.", usedCopy: false },
    { iconType: "ui_card", iconName: "website", tag: "Content", headline: "Keep every idea focused", supportText: "Use one clear point.", usedCopy: false },
    { iconType: "icon", iconName: "spark", tag: "Brand", headline: "Stay visually consistent", supportText: "Keep the system aligned.", usedCopy: false },
    { iconType: "shape", iconName: "workflow", tag: "Flow", headline: "Build a better sequence", supportText: "Let each scene breathe.", usedCopy: false },
  ];
  const targetCount = cards.length >= 5 ? 6 : 3;
  const visibleCards = [...cards, ...fallbackCards].slice(0, targetCount);
  return `
    <section class="icon-showcase-grid" aria-hidden="true">
      ${visibleCards.map((card, index) => `
        <article class="icon-showcase-tile" style="--delay:${(0.14 + index * 0.14).toFixed(2)}s">
          <span>${renderPanelIcon(card.iconName)}</span>
          <strong>${escapeHtml(card.headline)}</strong>
          <em>${escapeHtml(card.supportText)}</em>
        </article>
      `).join("")}
    </section>`;
}

function renderAgentWorkflowVisual(cards: RenderedBeatCard[]): string {
  const visibleCards = cards.slice(0, 3);
  return `
    <section class="agent-visual" aria-hidden="true">
      <div class="agent-path p1"></div>
      <div class="agent-path p2"></div>
      <div class="agent-path p3"></div>
      ${visibleCards.map((card, index) => `
        <article class="agent-task task-${index + 1}" style="--delay:${(0.18 + index * 0.2).toFixed(2)}s">
          <span>${renderPanelIcon(card.iconName)}</span>
          <strong>${escapeHtml(card.headline)}</strong>
          <em>${escapeHtml(card.supportText)}</em>
        </article>
      `).join("")}
    </section>`;
}

function renderTemplateBody(args: {
  template: SceneTemplate;
  title: string;
  projectName: string;
  logoMarkup: string;
  mediaTag: string;
  cards: RenderedBeatCard[];
  websiteUrl?: string;
  contactPhone?: string;
  sceneIndex: number;
  totalScenes: number;
}): string {
  const brand = renderBrandMark(args.logoMarkup, args.projectName);
  const cardsStack = renderInfoCards(args.cards, args.template === "media-left" || args.template === "media-right" ? "compact" : "stack");
  const progress = `<div class="scene-progress"><span>${String(args.sceneIndex + 1).padStart(2, "0")}</span><span class="bar"><span></span></span></div>`;
  const contact = args.contactPhone || args.websiteUrl || "symaxx.com";

  if (args.template === "question-hero") {
    return `
      <section class="stage hero-stage">
        ${brand}
        <div class="hero-copy">
          <span class="eyebrow">Question</span>
          <h1>${args.title}</h1>
          <div class="hero-support">
            ${args.cards.slice(0, 2).map((card, index) => `
              <article style="--delay:${(0.35 + index * 0.22).toFixed(2)}s">
                <span>${renderPanelIcon(card.iconName)}</span>
                <strong>${escapeHtml(card.headline)}</strong>
              </article>
            `).join("")}
          </div>
        </div>
        <div class="hero-visual" aria-hidden="true">
          <span></span><span></span><span></span>
        </div>
        ${progress}
      </section>`;
  }

  if (args.template === "agent-workflow") {
    return `
      <section class="stage agent-workflow-stage">
        <section class="copy-panel flush">
          ${brand}
          <h1>${args.title}</h1>
          ${renderInfoCards(args.cards.slice(0, 1), "compact")}
          ${progress}
        </section>
        ${renderAgentWorkflowVisual(args.cards)}
      </section>`;
  }

  if (args.template === "media-left" || args.template === "media-right") {
    const media = renderMediaFrame(args.mediaTag);
    const copy = `
      <section class="copy-panel">
        ${brand}
        <h1>${args.title}</h1>
        ${cardsStack}
        ${progress}
      </section>`;
    return `
      <section class="stage split-stage">
        ${args.template === "media-left" ? media : copy}
        ${args.template === "media-left" ? copy : media}
      </section>`;
  }

  if (args.template === "media-band") {
    return `
      <section class="stage media-band-stage">
        ${brand}
        <h1>${args.title}</h1>
        <div class="media-band-layout">
          ${renderMediaFrame(args.mediaTag)}
          ${renderInfoCards(args.cards.slice(0, 2), "compact")}
        </div>
        ${progress}
      </section>`;
  }

  if (args.template === "metrics") {
    return `
      <section class="stage two-column-stage">
        <section class="copy-panel flush">
          ${brand}
          <h1>${args.title}</h1>
          ${renderInfoCards(args.cards.slice(0, 2), "compact")}
          ${progress}
        </section>
        ${renderMetricVisual(args.cards)}
      </section>`;
  }

  if (args.template === "report") {
    return `
      <section class="stage two-column-stage">
        ${renderReportVisual(args.cards)}
        <section class="copy-panel flush">
          ${brand}
          <h1>${args.title}</h1>
          ${renderInfoCards(args.cards.slice(0, 2), "compact")}
          ${progress}
        </section>
      </section>`;
  }

  if (args.template === "process") {
    return `
      <section class="stage process-stage">
        <section class="copy-panel flush">
          ${brand}
          <h1>${args.title}</h1>
          ${progress}
        </section>
        <section class="process-rail" aria-hidden="true">
          ${args.cards.slice(0, 3).map((card, index) => `
            <article class="process-step" style="--delay:${(0.18 + index * 0.2).toFixed(2)}s">
              <span>${String(index + 1).padStart(2, "0")}</span>
              <strong>${escapeHtml(card.headline)}</strong>
              <em>${escapeHtml(card.supportText)}</em>
            </article>
          `).join("")}
        </section>
      </section>`;
  }

  if (args.template === "process-media") {
    return `
      <section class="stage process-stage process-media-stage">
        <section class="copy-panel flush">
          ${brand}
          <h1>${args.title}</h1>
          <div class="inline-media-frame">
            ${renderMediaFrame(args.mediaTag)}
          </div>
          ${progress}
        </section>
        <section class="process-rail" aria-hidden="true">
          ${args.cards.slice(0, 3).map((card, index) => `
            <article class="process-step" style="--delay:${(0.18 + index * 0.2).toFixed(2)}s">
              <span>${String(index + 1).padStart(2, "0")}</span>
              <strong>${escapeHtml(card.headline)}</strong>
              <em>${escapeHtml(card.supportText)}</em>
            </article>
          `).join("")}
        </section>
      </section>`;
  }

  if (args.template === "comparison") {
    const first = args.cards[0] ?? { headline: "Before", supportText: "Manual work", iconType: "shape", iconName: "workflow", tag: "", usedCopy: false };
    const second = args.cards[1] ?? { headline: "After", supportText: "Clear growth", iconType: "chart", iconName: "chart", tag: "", usedCopy: false };
    return `
      <section class="stage comparison-stage">
        ${brand}
        <h1>${args.title}</h1>
        <div class="comparison-grid" aria-hidden="true">
          <article>
            <span>Before</span>
            <strong>${escapeHtml(first.headline)}</strong>
            <em>${escapeHtml(first.supportText)}</em>
          </article>
          <b>${renderPanelIcon("target")}</b>
          <article>
            <span>After</span>
            <strong>${escapeHtml(second.headline)}</strong>
            <em>${escapeHtml(second.supportText)}</em>
          </article>
        </div>
        ${progress}
      </section>`;
  }

  if (args.template === "cta") {
    return `
      <section class="stage cta-stage">
        ${brand}
        <div class="cta-copy">
          <span class="eyebrow">Next Step</span>
          <h1>${args.title}</h1>
          <strong>${escapeHtml(contact)}</strong>
        </div>
        ${progress}
      </section>`;
  }

  if (args.template === "icon-showcase") {
    return `
      <section class="stage icon-showcase-stage">
        ${brand}
        <h1>${args.title}</h1>
        ${renderIconShowcase(args.cards)}
        ${progress}
      </section>`;
  }

  return `
    <section class="stage grid-stage">
      ${brand}
      <h1>${args.title}</h1>
      ${renderInfoCards(args.cards, "grid")}
      ${progress}
    </section>`;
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
  mediaBaseUrl?: string,
  logoUrl?: string,
  websiteUrl?: string,
  contactPhone?: string
): { html: string; metadata: BeatRenderingSceneMetadata } {
  const dimensions = {
    "16:9": { width: 1920, height: 1080 },
    "9:16": { width: 1080, height: 1920 },
    "1:1": { width: 1080, height: 1080 },
  };
  const { width, height } = dimensions[format];
  const primary = brandPrimary || "#6366f1";
  const secondary = brandSecondary || "#f59e0b";
  const proj = escapeHtml(projectName || "VideoForge");
  const resolvedLogoUrl = resolveRenderableAssetUrl(logoUrl);
  const logoMarkup = resolvedLogoUrl
    ? `<img class="scene-logo" src="${escapeHtml(resolvedLogoUrl)}" alt="" />`
    : `<span class="brand-dot"></span>`;
  const mediaTag = renderMediaTag(media, mediaBaseUrl, sceneIndex);
  const isPortrait = format === "9:16";
  const isSquare = format === "1:1";
  const small = Math.round(isPortrait ? width * 0.024 : isSquare ? width * 0.016 : width * 0.0105);
  const pad = Math.round(width * (isPortrait ? 0.08 : 0.055));
  const template = chooseSceneTemplate(scene, sceneIndex, totalScenes, beatPlan, media);
  const beatCards = buildBeatCards(beatPlan, sceneIndex, beatCopyPlan, scene.beatCardOffset ?? 0);
  const duration = Math.max(5, scene.durationSeconds || 6);
  const displayTitle = escapeHtml(renderSceneHeadline(scene, template));
  const bodyMarkup = renderTemplateBody({
    template,
    title: displayTitle,
    projectName: proj,
    logoMarkup,
    mediaTag,
    cards: beatCards.cards,
    websiteUrl,
    contactPhone,
    sceneIndex,
    totalScenes,
  });

  const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8">
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  :root { --primary:${primary}; --secondary:${secondary}; --duration:${duration}s; }
  html, body { width:${width}px; height:${height}px; overflow:hidden; background:#05070c; color:#fff; font-family:Inter,ui-sans-serif,system-ui,-apple-system,sans-serif; }
  .scene { position:relative; width:100%; height:100%; overflow:hidden; isolation:isolate; background:#05070c; }
  .scene:before { content:""; position:absolute; inset:0; z-index:0; background:linear-gradient(135deg,#05070c 0%,#111827 52%,#07090f 100%); }
  .scene:after { content:""; position:absolute; inset:0; z-index:1; background:linear-gradient(180deg,rgba(255,255,255,.035),rgba(0,0,0,.22)); pointer-events:none; }
  .stage { position:relative; z-index:2; width:100%; height:100%; padding:${Math.round(height * 0.075)}px ${pad}px; }
  .split-stage, .two-column-stage, .process-stage, .agent-workflow-stage { display:grid; grid-template-columns:minmax(0, .96fr) minmax(0, 1.04fr); gap:${Math.round(width * 0.035)}px; align-items:stretch; }
  .template-media-left .split-stage { grid-template-columns:minmax(0, 1.04fr) minmax(0, .96fr); }
  .copy-panel, .media-frame, .metric-board, .report-board, .process-rail { border-radius:${Math.round(width * 0.018)}px; border:1px solid rgba(255,255,255,.12); background:rgba(5,7,12,.88); box-shadow:0 30px 90px rgba(0,0,0,.38); overflow:hidden; }
  .copy-panel { padding:${Math.round(width * 0.024)}px; display:flex; flex-direction:column; justify-content:center; gap:${Math.round(height * 0.026)}px; }
  .copy-panel.flush { background:transparent; box-shadow:none; border-color:transparent; padding:${Math.round(width * 0.018)}px 0; }
  .brand-row { display:flex; align-items:center; gap:${Math.round(width * 0.012)}px; color:rgba(226,232,240,.82); font-size:${small}px; font-weight:850; min-height:${Math.round(height * 0.046)}px; }
  .scene-logo { max-width:${Math.round(width * 0.095)}px; max-height:${Math.round(height * 0.052)}px; object-fit:contain; display:block; }
  .brand-dot { width:${Math.round(width * 0.017)}px; height:${Math.round(width * 0.017)}px; border-radius:50%; background:linear-gradient(135deg,${primary},${secondary}); box-shadow:0 0 30px ${primary}88; flex:0 0 auto; }
  h1 { color:#fff; font-size:${Math.round(isPortrait ? width * 0.062 : isSquare ? width * 0.046 : width * 0.035)}px; line-height:1.04; font-weight:950; letter-spacing:0; text-wrap:balance; max-width:100%; }
  .copy-panel h1 { font-size:${Math.round(isPortrait ? width * 0.054 : isSquare ? width * 0.04 : width * 0.029)}px; }
  .eyebrow, .card-kicker, .media-label { color:${secondary}; font-size:${Math.round(small * 0.92)}px; line-height:1; font-weight:950; text-transform:uppercase; letter-spacing:0; }
  .card-list { display:flex; flex-direction:column; gap:${Math.round(height * 0.018)}px; }
  .card-list.grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:${Math.round(width * 0.018)}px; width:100%; }
  .info-card { min-height:${Math.round(height * 0.132)}px; padding:${Math.round(width * 0.014)}px; border-radius:${Math.round(width * 0.011)}px; background:rgba(15,23,42,.94); border:1px solid rgba(255,255,255,.13); display:grid; grid-template-columns:${Math.round(width * 0.03)}px minmax(0,1fr); grid-template-rows:auto auto 1fr; column-gap:${Math.round(width * 0.012)}px; align-items:start; overflow:hidden; opacity:0; animation:cardIn .52s ease forwards; animation-delay:var(--delay); }
  .card-list.compact .info-card { min-height:${Math.round(height * 0.118)}px; }
  .card-icon { width:${Math.round(width * 0.03)}px; height:${Math.round(width * 0.03)}px; border-radius:${Math.round(width * 0.007)}px; display:grid; place-items:center; color:#08111f; background:linear-gradient(135deg,${primary},${secondary}); grid-row:1 / span 3; }
  .card-icon svg, .visual-glyph svg, .metric-row svg, .report-list svg, .comparison-grid b svg, .hero-support svg, .agent-visual svg { width:62%; height:62%; fill:none; stroke:currentColor; stroke-width:2.4; stroke-linecap:round; stroke-linejoin:round; }
  .card-kicker { grid-column:2; display:block; }
  .info-card strong { grid-column:2; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; color:#fff; font-size:${Math.round(isPortrait ? width * 0.03 : isSquare ? width * 0.021 : width * 0.0132)}px; line-height:1.17; font-weight:900; margin-top:${Math.round(height * 0.008)}px; }
  .info-card em { grid-column:2; display:-webkit-box; -webkit-line-clamp:1; -webkit-box-orient:vertical; overflow:hidden; color:rgba(226,232,240,.72); font-size:${Math.round(isPortrait ? width * 0.019 : isSquare ? width * 0.014 : width * 0.0085)}px; line-height:1.3; font-style:normal; margin-top:${Math.round(height * 0.01)}px; }
  .media-frame { position:relative; background:#111827; }
  .media-visual { width:100%; height:100%; object-fit:cover; filter:saturate(.96) contrast(1.04) brightness(.82); transform:scale(1.02); animation:mediaShift var(--duration) ease-in-out both; }
  .media-label { position:absolute; z-index:3; top:${Math.round(height * 0.024)}px; left:${Math.round(width * 0.018)}px; padding:${Math.round(height * 0.009)}px ${Math.round(width * 0.01)}px; border-radius:999px; background:rgba(5,7,12,.7); }
  .abstract-visual { position:relative; width:100%; height:100%; background:linear-gradient(135deg,#0b1220,#111827 50%,#080b11); overflow:hidden; }
  .orbital { position:absolute; border:2px solid rgba(255,255,255,.16); border-radius:${Math.round(width * 0.035)}px; transform:rotate(8deg); }
  .o1 { left:14%; top:14%; width:34%; height:28%; border-color:${primary}88; }
  .o2 { right:12%; top:26%; width:36%; height:34%; border-color:${secondary}88; transform:rotate(-11deg); }
  .o3 { left:28%; bottom:14%; width:44%; height:26%; border-color:rgba(255,255,255,.22); transform:rotate(2deg); }
  .visual-glyph { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:${Math.round(width * 0.13)}px; height:${Math.round(width * 0.13)}px; border-radius:${Math.round(width * 0.026)}px; display:grid; place-items:center; color:#08111f; background:linear-gradient(135deg,${primary},${secondary}); box-shadow:0 30px 90px ${primary}44; }
  .visual-glyph svg { width:44%; height:44%; }
  .hero-stage, .grid-stage, .cta-stage, .comparison-stage, .icon-showcase-stage, .media-band-stage { display:flex; flex-direction:column; justify-content:center; gap:${Math.round(height * 0.04)}px; }
  .hero-stage { align-items:flex-start; padding-right:${Math.round(width * 0.28)}px; }
  .hero-copy { max-width:${Math.round(width * 0.58)}px; display:flex; flex-direction:column; gap:${Math.round(height * 0.026)}px; }
  .hero-copy h1 { font-size:${Math.round(isPortrait ? width * 0.076 : isSquare ? width * 0.062 : width * 0.052)}px; }
  .hero-support { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:${Math.round(width * 0.016)}px; width:${Math.round(width * 0.44)}px; max-width:100%; }
  .hero-support article { min-height:${Math.round(height * 0.11)}px; padding:${Math.round(width * 0.014)}px; border-radius:${Math.round(width * 0.012)}px; background:rgba(15,23,42,.88); border:1px solid rgba(255,255,255,.12); display:grid; grid-template-columns:${Math.round(width * 0.036)}px 1fr; gap:${Math.round(width * 0.012)}px; align-items:center; opacity:0; animation:cardIn .52s ease forwards; animation-delay:var(--delay); }
  .hero-support span { width:${Math.round(width * 0.036)}px; height:${Math.round(width * 0.036)}px; border-radius:${Math.round(width * 0.009)}px; display:grid; place-items:center; color:#08111f; background:linear-gradient(135deg,${primary},${secondary}); }
  .hero-support strong { color:#fff; font-size:${Math.round(width * 0.012)}px; line-height:1.18; font-weight:900; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
  .hero-visual { position:absolute; right:${pad}px; top:${Math.round(height * 0.2)}px; width:${Math.round(width * 0.24)}px; height:${Math.round(width * 0.24)}px; }
  .hero-visual span { position:absolute; inset:0; border-radius:50%; border:2px solid ${primary}77; animation:ringIn 2.8s ease-in-out infinite alternate; }
  .hero-visual span:nth-child(2) { inset:16%; border-color:${secondary}77; animation-delay:-.8s; }
  .hero-visual span:nth-child(3) { inset:32%; border-color:rgba(255,255,255,.28); animation-delay:-1.6s; }
  .grid-stage .brand-row, .comparison-stage .brand-row, .cta-stage .brand-row, .icon-showcase-stage .brand-row, .media-band-stage .brand-row { position:absolute; left:${pad}px; top:${Math.round(height * 0.075)}px; }
  .grid-stage h1, .comparison-stage h1, .icon-showcase-stage h1, .media-band-stage h1 { max-width:${Math.round(width * 0.72)}px; }
  .grid-stage .card-list { margin-top:${Math.round(height * 0.015)}px; }
  .icon-showcase-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:${Math.round(width * 0.018)}px; margin-top:${Math.round(height * 0.012)}px; }
  .icon-showcase-tile { min-height:${Math.round(height * 0.25)}px; padding:${Math.round(width * 0.02)}px; border-radius:${Math.round(width * 0.014)}px; background:rgba(15,23,42,.94); border:1px solid rgba(255,255,255,.12); display:flex; flex-direction:column; justify-content:center; gap:${Math.round(height * 0.014)}px; opacity:0; animation:cardIn .52s ease forwards; animation-delay:var(--delay); }
  .icon-showcase-tile span { width:${Math.round(width * 0.062)}px; height:${Math.round(width * 0.062)}px; border-radius:${Math.round(width * 0.014)}px; display:grid; place-items:center; color:#08111f; background:linear-gradient(135deg,${primary},${secondary}); box-shadow:0 18px 58px ${primary}33; }
  .icon-showcase-tile svg { width:52%; height:52%; fill:none; stroke:currentColor; stroke-width:2.4; stroke-linecap:round; stroke-linejoin:round; }
  .icon-showcase-tile strong { color:#fff; font-size:${Math.round(isPortrait ? width * 0.034 : isSquare ? width * 0.024 : width * 0.017)}px; line-height:1.14; font-weight:950; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
  .icon-showcase-tile em { color:rgba(226,232,240,.72); font-size:${Math.round(isPortrait ? width * 0.021 : isSquare ? width * 0.015 : width * 0.01)}px; line-height:1.32; font-style:normal; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
  .media-band-layout { display:grid; grid-template-columns:minmax(0,1.38fr) minmax(${Math.round(width * 0.28)}px,.62fr); gap:${Math.round(width * 0.026)}px; align-items:stretch; height:${Math.round(height * 0.47)}px; margin-top:${Math.round(height * 0.01)}px; }
  .media-band-layout .card-list { justify-content:center; }
  .media-band-layout .media-frame { height:100%; }
  .inline-media-frame { height:${Math.round(height * 0.26)}px; min-height:${Math.round(height * 0.22)}px; }
  .inline-media-frame .media-frame { height:100%; }
  .agent-workflow-stage { align-items:center; }
  .agent-visual { position:relative; min-height:${Math.round(height * 0.66)}px; border-radius:${Math.round(width * 0.018)}px; border:1px solid rgba(255,255,255,.12); background:radial-gradient(circle at 50% 50%, ${primary}22 0, transparent 30%), rgba(5,7,12,.68); overflow:hidden; box-shadow:0 30px 90px rgba(0,0,0,.32); }
  .agent-path { position:absolute; left:50%; top:50%; height:2px; width:${Math.round(width * 0.28)}px; background:linear-gradient(90deg,${secondary},transparent); transform-origin:left center; opacity:.52; }
  .agent-path.p1 { transform:rotate(-28deg); }
  .agent-path.p2 { transform:rotate(0deg); }
  .agent-path.p3 { transform:rotate(28deg); }
  .agent-task { position:absolute; width:${Math.round(width * 0.22)}px; min-height:${Math.round(height * 0.16)}px; padding:${Math.round(width * 0.014)}px; border-radius:${Math.round(width * 0.014)}px; background:rgba(15,23,42,.94); border:1px solid rgba(255,255,255,.12); display:grid; grid-template-columns:${Math.round(width * 0.04)}px 1fr; grid-template-rows:auto auto; column-gap:${Math.round(width * 0.012)}px; align-items:center; opacity:0; animation:cardIn .52s ease forwards; animation-delay:var(--delay); }
  .agent-task span { grid-row:1 / span 2; width:${Math.round(width * 0.04)}px; height:${Math.round(width * 0.04)}px; border-radius:${Math.round(width * 0.009)}px; display:grid; place-items:center; color:#08111f; background:linear-gradient(135deg,${primary},${secondary}); }
  .agent-task strong { color:#fff; font-size:${Math.round(width * 0.014)}px; line-height:1.15; font-weight:950; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
  .agent-task em { color:rgba(226,232,240,.7); font-size:${Math.round(width * 0.0088)}px; line-height:1.25; font-style:normal; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; margin-top:${Math.round(height * 0.006)}px; }
  .agent-task.task-1 { left:${Math.round(width * 0.035)}px; top:${Math.round(height * 0.09)}px; }
  .agent-task.task-2 { right:${Math.round(width * 0.035)}px; top:${Math.round(height * 0.25)}px; }
  .agent-task.task-3 { left:${Math.round(width * 0.08)}px; bottom:${Math.round(height * 0.09)}px; }
  .metric-board, .report-board { padding:${Math.round(width * 0.026)}px; background:rgba(248,250,252,.96); color:#0f172a; display:flex; flex-direction:column; justify-content:space-between; }
  .metric-main span, .report-score em, .comparison-grid span { display:block; color:#64748b; font-size:${small}px; font-weight:900; text-transform:uppercase; letter-spacing:0; }
  .metric-main strong { display:block; color:#0f172a; font-size:${Math.round(width * 0.046)}px; line-height:1; font-weight:950; margin-top:${Math.round(height * 0.014)}px; }
  .metric-chart { display:flex; align-items:end; gap:${Math.round(width * 0.018)}px; height:${Math.round(height * 0.42)}px; }
  .metric-chart i { flex:1; height:var(--h); border-radius:${Math.round(width * 0.012)}px ${Math.round(width * 0.012)}px 0 0; background:linear-gradient(180deg,${primary},${secondary}); animation:barRise .8s ease both; }
  .metric-row, .report-list { display:grid; grid-template-columns:1fr 1fr; gap:${Math.round(width * 0.014)}px; }
  .metric-row span, .report-list span { min-height:${Math.round(height * 0.07)}px; display:flex; align-items:center; gap:${Math.round(width * 0.01)}px; padding:${Math.round(width * 0.012)}px; border-radius:${Math.round(width * 0.01)}px; background:#e2e8f0; color:#0f172a; font-size:${Math.round(width * 0.011)}px; font-weight:850; overflow:hidden; }
  .metric-row svg, .report-list svg { width:${Math.round(width * 0.021)}px; height:${Math.round(width * 0.021)}px; color:${primary}; flex:0 0 auto; }
  .report-header { display:flex; gap:${Math.round(width * 0.008)}px; }
  .report-header span { width:${Math.round(width * 0.012)}px; height:${Math.round(width * 0.012)}px; border-radius:50%; background:#cbd5e1; }
  .report-score strong { display:block; color:#0f172a; font-size:${Math.round(width * 0.035)}px; line-height:1.05; font-weight:950; margin-bottom:${Math.round(height * 0.012)}px; }
  .report-bars { display:flex; flex-direction:column; gap:${Math.round(height * 0.018)}px; }
  .report-bars i { width:var(--w); height:${Math.round(height * 0.028)}px; border-radius:999px; background:linear-gradient(90deg,${primary},${secondary}); animation:barWidth .9s ease both; }
  .process-rail { background:transparent; border-color:transparent; box-shadow:none; display:grid; grid-template-rows:repeat(3,1fr); gap:${Math.round(height * 0.025)}px; }
  .process-step { padding:${Math.round(width * 0.02)}px; border-radius:${Math.round(width * 0.014)}px; background:rgba(15,23,42,.94); border:1px solid rgba(255,255,255,.12); display:grid; grid-template-columns:${Math.round(width * 0.055)}px 1fr; column-gap:${Math.round(width * 0.018)}px; align-items:center; opacity:0; animation:cardIn .52s ease forwards; animation-delay:var(--delay); }
  .process-step span { grid-row:1 / span 2; color:${secondary}; font-size:${Math.round(width * 0.025)}px; font-weight:950; }
  .process-step strong { color:#fff; font-size:${Math.round(width * 0.017)}px; line-height:1.15; font-weight:900; }
  .process-step em { color:rgba(226,232,240,.72); font-size:${Math.round(width * 0.0105)}px; line-height:1.3; font-style:normal; margin-top:${Math.round(height * 0.008)}px; }
  .comparison-grid { display:grid; grid-template-columns:minmax(0,1fr) ${Math.round(width * 0.08)}px minmax(0,1fr); gap:${Math.round(width * 0.026)}px; align-items:center; }
  .comparison-grid article { min-height:${Math.round(height * 0.34)}px; padding:${Math.round(width * 0.024)}px; border-radius:${Math.round(width * 0.018)}px; background:rgba(15,23,42,.94); border:1px solid rgba(255,255,255,.12); display:flex; flex-direction:column; justify-content:center; }
  .comparison-grid article:last-child { background:rgba(248,250,252,.96); color:#0f172a; }
  .comparison-grid strong { display:block; font-size:${Math.round(width * 0.026)}px; line-height:1.1; font-weight:950; margin:${Math.round(height * 0.018)}px 0; }
  .comparison-grid em { color:rgba(226,232,240,.72); font-size:${Math.round(width * 0.012)}px; line-height:1.35; font-style:normal; }
  .comparison-grid article:last-child em { color:#475569; }
  .comparison-grid b { width:${Math.round(width * 0.056)}px; height:${Math.round(width * 0.056)}px; border-radius:50%; display:grid; place-items:center; color:#08111f; background:linear-gradient(135deg,${primary},${secondary}); }
  .cta-stage { align-items:center; text-align:center; }
  .cta-copy { display:flex; flex-direction:column; align-items:center; gap:${Math.round(height * 0.024)}px; max-width:${Math.round(width * 0.66)}px; }
  .cta-copy h1 { font-size:${Math.round(isPortrait ? width * 0.07 : isSquare ? width * 0.055 : width * 0.044)}px; }
  .cta-copy strong { display:inline-flex; align-items:center; justify-content:center; min-height:${Math.round(height * 0.075)}px; padding:0 ${Math.round(width * 0.026)}px; border-radius:999px; background:linear-gradient(135deg,${primary},${secondary}); color:#08111f; font-size:${Math.round(isPortrait ? width * 0.034 : width * 0.018)}px; font-weight:950; }
  .cta-stage .card-list { width:${Math.round(width * 0.48)}px; }
  .scene-progress { display:flex; align-items:center; gap:${Math.round(width * 0.012)}px; color:rgba(226,232,240,.7); font-size:${small}px; font-weight:800; margin-top:auto; }
  .scene-progress .bar { flex:1; width:auto; height:4px; background:rgba(255,255,255,.14); border-radius:99px; overflow:hidden; }
  .scene-progress .bar span { display:block; height:100%; width:${((sceneIndex + 1) / totalScenes) * 100}%; background:linear-gradient(90deg,${primary},${secondary}); }
  .grid-stage .scene-progress, .comparison-stage .scene-progress, .cta-stage .scene-progress, .hero-stage .scene-progress, .icon-showcase-stage .scene-progress, .media-band-stage .scene-progress { position:absolute; left:${pad}px; right:${pad}px; bottom:${Math.round(height * 0.04)}px; }
  @keyframes mediaShift { from { transform:scale(1.02) translate3d(0,0,0); } to { transform:scale(1.08) translate3d(-1%,.6%,0); } }
  @keyframes cardIn { from { opacity:0; transform:translateY(18px); } to { opacity:1; transform:translateY(0); } }
  @keyframes ringIn { from { transform:scale(.96); opacity:.48; } to { transform:scale(1.04); opacity:1; } }
  @keyframes barRise { from { height:7%; } to { height:var(--h); } }
  @keyframes barWidth { from { width:10%; } to { width:var(--w); } }

  .format-9-16 .split-stage, .format-9-16 .two-column-stage, .format-9-16 .process-stage, .format-9-16 .agent-workflow-stage, .format-1-1 .split-stage, .format-1-1 .two-column-stage, .format-1-1 .process-stage, .format-1-1 .agent-workflow-stage { grid-template-columns:1fr; grid-template-rows:minmax(0,.9fr) minmax(0,1.1fr); gap:${Math.round(height * 0.026)}px; }
  .format-9-16 .hero-stage, .format-1-1 .hero-stage { padding-right:${pad}px; align-items:center; text-align:center; }
  .format-9-16 .hero-copy, .format-1-1 .hero-copy { max-width:100%; }
  .format-9-16 .hero-support, .format-1-1 .hero-support { width:100%; grid-template-columns:1fr; }
  .format-9-16 .hero-visual, .format-1-1 .hero-visual { opacity:.35; right:50%; transform:translateX(50%); }
  .format-9-16 .card-list.grid, .format-1-1 .card-list.grid { grid-template-columns:1fr; }
  .format-9-16 .icon-showcase-grid, .format-1-1 .icon-showcase-grid { grid-template-columns:1fr; }
  .format-9-16 .media-band-layout, .format-1-1 .media-band-layout { grid-template-columns:1fr; height:auto; }
  .format-9-16 .media-band-layout .media-frame, .format-1-1 .media-band-layout .media-frame { height:${Math.round(height * 0.28)}px; }
  .format-9-16 .cta-stage .card-list, .format-1-1 .cta-stage .card-list { width:100%; }
  .format-9-16 .comparison-grid, .format-1-1 .comparison-grid { grid-template-columns:1fr; }
  .format-9-16 .comparison-grid b, .format-1-1 .comparison-grid b { justify-self:center; transform:rotate(90deg); }
</style></head>
<body>
  <main class="scene template-${template} format-${format.replace(':', '-')}">
    ${bodyMarkup}
  </main>
</body></html>`;

  return {
    html,
    metadata: {
      sceneId: scene.id,
      usedBeatRendering: true,
      beatCount: beatPlan.beats.length,
      overlaysGenerated: beatCards.overlaysGenerated,
      overlayTypes: beatCards.overlayTypes,
      layoutMode: template,
      overlaysKept: beatCards.overlaysKept,
      overlaysRemoved: beatCards.overlaysRemoved,
      copySimplified: beatCards.copySimplified,
      beatCopyUsed: beatCards.beatCopyUsed,
      maxSimultaneousVisibleOverlays: Math.min(3, beatCards.cards.length),
      fallbackReason: null,
    },
  };
}

type VisualSceneSegment = {
  sourceScene: Scene;
  scene: Scene;
  sourceSceneIndex: number;
  visualIndex: number;
  visualCount: number;
  audioPath: string;
  duration: number;
  media: StockMediaAsset | null;
  beatPlan: BeatPlan | null;
  beatCopyPlan: BeatCopyPlan | null;
};

function splitNarrationSentences(text: string): string[] {
  const sentences = text
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?])\s+/)
    .map(sentence => sentence.trim())
    .filter(Boolean);
  return sentences.length ? sentences : [text.replace(/\s+/g, " ").trim()].filter(Boolean);
}

function pickVisualSegmentLayouts(scene: Scene, sceneIndex: number, totalScenes: number, count: number): SceneTemplate[] {
  const text = `${scene.title} ${scene.narration} ${scene.visualNotes ?? ""}`.toLowerCase();
  const isFirst = sceneIndex === 0;
  const isLast = sceneIndex === totalScenes - 1;
  const take = (layouts: SceneTemplate[]) => layouts.slice(0, count);

  if (isLast) {
    const lastLayouts: SceneTemplate[] = ["media-band", "icon-showcase", "cta"];
    return lastLayouts.slice(Math.max(0, lastLayouts.length - count));
  }

  if (/\b(report|dashboard|performance|metric|analytics|results|roi|response times|satisfaction)\b/.test(text)) {
    return take(["report", "metrics", "comparison", "media-band"]);
  }

  if (/\b(integration|support|collaborat|team|hands-on|test|daily operations)\b/.test(text)) {
    return take(["process-media", "icon-showcase", "media-band", "process"]);
  }

  if (hasExplicitAiAgentIntent(text)) {
    return take(["agent-workflow", "icon-showcase", "process-media", "media-band"]);
  }

  if (/\b(automation|workflow|customer inquiries|appointment|bookings|data)\b/.test(text)) {
    return take(["process-media", "icon-showcase", "media-band", "process"]);
  }

  if (/\b(problem|challenge|struggle|juggling|repetitive|overwhelm|focus)\b/.test(text) || isFirst) {
    return take(["question-hero", "comparison", "icon-showcase", "media-band"]);
  }

  return take(["media-band", "icon-showcase", "report", "process-media"]);
}

function createVisualSubScenes(
  scene: Scene,
  sceneIndex: number,
  totalScenes: number,
  duration: number,
  beatCopyPlan: BeatCopyPlan | null
): Scene[] {
  const count = Math.max(1, Math.ceil(duration / MAX_VISUAL_SEGMENT_SECONDS));
  const segmentDuration = duration / count;
  const sentences = splitNarrationSentences(scene.narration);
  const layouts = pickVisualSegmentLayouts(scene, sceneIndex, totalScenes, count);
  const copies = beatCopyPlan?.beatCopies ?? [];

  return Array.from({ length: count }, (_, index): Scene => {
    const copy = copies[index % Math.max(1, copies.length)];
    const sentence = sentences[index % Math.max(1, sentences.length)] ?? scene.narration;
    const title = index === 0
      ? scene.title
      : copy?.headline || firstWords(sentence, scene.title, 6);
    const support = copy?.supportText || copy?.uiLabel || copy?.statLabel || copy?.commentBubble || sentence;
    return {
      ...scene,
      title,
      narration: sentence,
      visualNotes: [scene.visualNotes, support].filter(Boolean).join(" "),
      durationSeconds: segmentDuration,
      layoutHint: layouts[index] ?? layouts[layouts.length - 1] ?? "icon-showcase",
      visualSegmentIndex: index,
      visualSegmentCount: count,
      beatCardOffset: index,
      originalSceneId: scene.id,
    };
  });
}

async function splitAudioForVisualSegments(
  audioPath: string,
  outputDir: string,
  sceneIndex: number,
  durations: number[]
): Promise<Array<{ path: string; duration: number }>> {
  if (durations.length <= 1) {
    return [{ path: audioPath, duration: durations[0] ?? await getAudioDuration(audioPath) }];
  }

  const chunks: Array<{ path: string; duration: number }> = [];
  let start = 0;
  for (let i = 0; i < durations.length; i++) {
    const requestedDuration = durations[i];
    const chunkPath = path.join(outputDir, `scene_${sceneIndex}_visual_${i}.mp3`);
    await execAsync(
      `ffmpeg -y -ss ${start.toFixed(3)} -t ${requestedDuration.toFixed(3)} -i "${audioPath}" ` +
      `-ac 1 -ar 24000 -codec:a libmp3lame -q:a 4 "${chunkPath}"`
    );
    const actualDuration = await getAudioDuration(chunkPath);
    chunks.push({ path: chunkPath, duration: actualDuration || requestedDuration });
    start += requestedDuration;
  }
  return chunks;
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

function firstWords(value: string | null | undefined, fallback: string, limit = 6): string {
  const text = (value || fallback).replace(/\s+/g, " ").trim();
  const words = text.split(" ").filter(Boolean).slice(0, limit);
  return words.join(" ") || fallback;
}

function previewTagForScene(scene: Scene, index: number): string {
  const text = `${scene.title} ${scene.narration} ${scene.visualNotes ?? ""}`.toLowerCase();
  if (/\b(problem|challenge|struggle|stuck|miss|blend|waste)\b/.test(text)) return "Challenge";
  if (/\b(result|growth|metric|lead|conversion|performance|roi|report|data)\b/.test(text)) return "Result";
  if (/\b(next|visit|contact|ready|start|book)\b/.test(text)) return "Action";
  return index === 0 ? "Hook" : "Point";
}

function createPreviewBeatPlan(scene: Scene, sceneIndex: number, totalScenes: number): BeatPlan {
  const isLast = sceneIndex === totalScenes - 1;
  const overlayType: VisualBeat["overlayIdeas"][number]["type"] = isLast
    ? "cta"
    : /\b(result|growth|metric|lead|conversion|performance|roi|report|data)\b/i.test(`${scene.title} ${scene.narration} ${scene.visualNotes ?? ""}`)
      ? "chart"
      : "ui_card";

  return {
    sceneId: scene.id,
    scenePosition: scene.position,
    scenePurpose: scene.title,
    totalBeats: 2,
    beats: [
      {
        beatId: `${scene.id}-preview-1`,
        sceneId: scene.id,
        position: 0,
        startPercent: 0,
        endPercent: 50,
        intent: "Introduce the main point in a fixed, aligned side panel.",
        visualAction: "Keep media clean while a single aligned card enters the side panel.",
        composition: "Fixed editorial side panel with separate media area.",
        motion: "Card slides upward softly and holds long enough to read.",
        overlayIdeas: [{ type: "ui_card", description: "Aligned primary point card." }],
      },
      {
        beatId: `${scene.id}-preview-2`,
        sceneId: scene.id,
        position: 1,
        startPercent: 50,
        endPercent: 100,
        intent: "Add one supporting point below the main text.",
        visualAction: "Stack one support card below the first card without covering media.",
        composition: "Vertical card stack inside the same side panel.",
        motion: "Second card enters in sequence and holds.",
        overlayIdeas: [{ type: overlayType, description: "Aligned support point with icon." }],
      },
    ],
  };
}

function createPreviewBeatCopyPlan(scene: Scene): BeatCopyPlan {
  const tag = previewTagForScene(scene, scene.position);
  const primaryLine = tag === "Result"
    ? "Track the right signals"
    : tag === "Challenge"
      ? "Make the problem clear"
      : tag === "Action"
        ? "Guide the next step"
        : copyText(firstWords(scene.title, "Focused message", 5), "Focused message", false, 5);
  const secondaryLine = tag === "Result"
    ? "Turn insight into action"
    : tag === "Challenge"
      ? "Show the better path"
      : tag === "Action"
        ? "Visit the website"
        : "Keep attention moving";
  const supportLine = tag === "Result"
    ? "Track what is working."
    : tag === "Challenge"
      ? "Make the problem visible."
      : tag === "Action"
        ? "Make the next step clear."
        : "Keep the message focused.";
  return {
    sceneId: scene.id,
    beatCopies: [
      {
        beatId: `${scene.id}-preview-1`,
        headline: primaryLine,
        supportText: supportLine,
        uiLabel: `${tag} one`,
        tagText: tag,
      },
      {
        beatId: `${scene.id}-preview-2`,
        headline: secondaryLine,
        supportText: supportLine,
        statLabel: /\b(result|growth|metric|lead|conversion|performance|roi|report|data)\b/i.test(`${scene.title} ${scene.narration} ${scene.visualNotes ?? ""}`)
          ? "Track what converts"
          : "Aligned support",
        ctaText: "Visit Website",
        uiLabel: `${tag} two`,
        tagText: "Detail",
      },
    ],
  };
}

export async function renderSceneMotionPreviews(options: SceneMotionPreviewOptions): Promise<{
  clips: SceneMotionPreviewResult[];
  combinedPath: string | null;
}> {
  await ensureDirs();
  await fs.mkdir(options.outputDir, { recursive: true });

  const dimensions = {
    "16:9": { width: 1920, height: 1080 },
    "9:16": { width: 1080, height: 1920 },
    "1:1": { width: 1080, height: 1080 },
  };
  const { width, height } = dimensions[options.format];
  const seconds = Math.max(3, Math.min(10, options.secondsPerScene ?? 5));
  const previewScenes = options.scenes
    .slice(0, Math.max(1, Math.min(options.maxScenes ?? 5, options.scenes.length)))
    .map(scene => ({ ...scene, durationSeconds: seconds }));

  const mediaAssets: Array<StockMediaAsset | null> = [];
  if (options.useStockMedia && (ENV.pexelsApiKey || ENV.unsplashAccessKey)) {
    for (let i = 0; i < previewScenes.length; i++) {
      const scene = previewScenes[i];
      options.onProgress?.(`Finding preview media ${i + 1}/${previewScenes.length}: ${scene.title}`);
      const media = await resolveSceneStockMedia({
        title: scene.title,
        narration: scene.narration,
        visualNotes: scene.visualNotes,
        sceneIndex: i,
        format: options.format,
      }).catch(() => null);
      mediaAssets.push(media);
    }
  } else {
    mediaAssets.push(...previewScenes.map(() => null));
  }

  const mediaServer = new EphemeralMediaServer(OUTPUT_DIR);
  let mediaBaseUrl = "";
  try {
    mediaBaseUrl = await mediaServer.start();
  } catch (err) {
    console.warn("[VideoRenderer] Failed to start EphemeralMediaServer for motion previews:", err);
  }

  const clips: SceneMotionPreviewResult[] = [];
  try {
    for (let i = 0; i < previewScenes.length; i++) {
      const scene = previewScenes[i];
      options.onProgress?.(`Rendering motion preview ${i + 1}/${previewScenes.length}: ${scene.title}`);
      const beatPlan = createPreviewBeatPlan(scene, i, previewScenes.length);
      const beatCopyPlan = createPreviewBeatCopyPlan(scene);
      const rendered = generateBeatAwareSceneHTML(
        scene,
        i,
        previewScenes.length,
        options.format,
        beatPlan,
        beatCopyPlan,
        mediaAssets[i],
        options.brandPrimary,
        options.brandSecondary,
        options.projectName,
        mediaBaseUrl,
        options.logoUrl,
        options.websiteUrl,
        options.contactPhone
      );
      const outputPath = path.join(options.outputDir, `clip_${String(i + 1).padStart(2, "0")}.mp4`);
      await renderHTMLToSilentVideoSegment(rendered.html, outputPath, width, height, seconds, 12);
      clips.push({
        sceneId: scene.id,
        sceneIndex: i,
        title: scene.title,
        path: outputPath,
      });
    }

    const combinedPath = options.combineClips ? path.join(options.outputDir, "combined-preview.mp4") : null;
    if (combinedPath) {
      await assembleVideo(clips.map(clip => clip.path), combinedPath, options.format);
    }
    return { clips, combinedPath };
  } finally {
    await mediaServer.stop();
  }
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
  const fps = options.quality === "preview" ? 2 : options.quality === "draft" ? 12 : 60;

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
    timings.notes.push(`Narration scenes are split into visual segments of ${MAX_VISUAL_SEGMENT_SECONDS}s or less to avoid static long scenes.`);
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

  const visualSegments: VisualSceneSegment[] = [];
  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    const beatPlan = ENV.useBeatRendering ? findBeatPlanForScene(scene, beatPlans) : null;
    const beatCopyPlan = ENV.useBeatRendering ? findBeatCopyPlanForScene(scene, beatCopyPlans) : null;
    const duration = audioFiles[i]?.duration || scene.durationSeconds || 5;
    const visualSubScenes = createVisualSubScenes(scene, i, scenes.length, duration, beatCopyPlan);
    const audioChunks = await splitAudioForVisualSegments(
      audioFiles[i].path,
      jobDir,
      i,
      visualSubScenes.map(subScene => subScene.durationSeconds ?? duration / visualSubScenes.length)
    );

    for (let segmentIndex = 0; segmentIndex < visualSubScenes.length; segmentIndex++) {
      visualSegments.push({
        sourceScene: scene,
        scene: visualSubScenes[segmentIndex],
        sourceSceneIndex: i,
        visualIndex: segmentIndex,
        visualCount: visualSubScenes.length,
        audioPath: audioChunks[segmentIndex]?.path ?? audioFiles[i].path,
        duration: audioChunks[segmentIndex]?.duration ?? visualSubScenes[segmentIndex].durationSeconds ?? duration / visualSubScenes.length,
        media: mediaAssets[i],
        beatPlan,
        beatCopyPlan,
      });
    }
  }

  console.log(`[VideoRenderer] Split ${scenes.length} narration scenes into ${visualSegments.length} visual segments (max ${MAX_VISUAL_SEGMENT_SECONDS}s target).`);

  let htmlSlides: string[];
  const htmlGenerationStart = nowMs();
  const renderStableVisualSegment = (segment: VisualSceneSegment, visualSegmentIndex: number): string => {
    if (ENV.useBeatRendering && segment.beatPlan) {
      const rendered = generateBeatAwareSceneHTML(
        segment.scene,
        visualSegmentIndex,
        visualSegments.length,
        format,
        segment.beatPlan,
        segment.beatCopyPlan,
        segment.media,
        brandPrimary,
        brandSecondary,
        projectName,
        mediaBaseUrl,
        brandIdentity?.logoUrl,
        brandIdentity?.websiteUrl || websiteUrl,
        brandIdentity?.contactPhone
      );
      beatRenderingMetadata.scenesUsed += 1;
      beatRenderingMetadata.scenes.push(rendered.metadata);
      return rendered.html;
    }

    if (ENV.useBeatRendering) {
      beatRenderingMetadata.scenes.push({
        sceneId: segment.sourceScene.id,
        usedBeatRendering: false,
        beatCount: 0,
        overlaysGenerated: 0,
        overlayTypes: [],
        fallbackReason: "No BeatPlan was available for this visual segment.",
      });
    }

    return generateFallbackSceneHTML(
      segment.scene,
      visualSegmentIndex,
      visualSegments.length,
      format,
      brandPrimary,
      brandSecondary,
      projectName,
      segment.media,
      mediaBaseUrl
    );
  };
  
  try {
    if (process.env.VIDEOFORGE_AI_HTML === "1") {
      try {
      const visualSceneInputs = visualSegments.map(segment => ({
        title: segment.scene.title,
        narration: segment.scene.narration,
        visualNotes: segment.scene.visualNotes || undefined,
        durationSeconds: segment.duration,
      }));
      htmlSlides = await generateAllSceneHtml({
        scenes: visualSceneInputs,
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
        for (const segment of visualSegments) {
          beatRenderingMetadata.scenes.push({
            sceneId: segment.sourceScene.id,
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
        htmlSlides = visualSegments.map(renderStableVisualSegment);
      }
    } else {
      htmlSlides = visualSegments.map(renderStableVisualSegment);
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

    // ── Step 3: Screenshot each visual segment ───────────────────────────────
    const segmentPaths: string[] = [];
    let outroDuration = 0;

    for (let i = 0; i < visualSegments.length; i++) {
      const segment = visualSegments[i];
      const scene = segment.sourceScene;
      const progressPct = Math.round((i / visualSegments.length) * 35) + 40; // 40-75%
      onProgress?.(
        progressPct,
        "rendering_scenes",
        `Rendering visual segment ${i + 1}/${visualSegments.length}: "${segment.scene.title}"`
      );

      const segmentPath = path.join(jobDir, `segment_${i.toString().padStart(3, "0")}.mp4`);
      const html = htmlSlides[i] ?? generateFallbackSceneHTML(
        segment.scene,
        i,
        visualSegments.length,
        format,
        brandPrimary,
        brandSecondary,
        projectName,
        segment.media,
        mediaBaseUrl
      );
      const renderMetrics = await retryTransientScreenshotWork(
        `visual segment ${i + 1}/${visualSegments.length}`,
        () => renderHTMLToVideoSegment(
          html,
          segment.audioPath,
          segmentPath,
          width,
          height,
          segment.duration,
          fps,
          (frame, frameCount) => {
            const sceneStart = 40 + (i / visualSegments.length) * 35;
            const sceneSpan = 35 / visualSegments.length;
            const progressPct = Math.min(79, Math.round(sceneStart + (frame / frameCount) * sceneSpan));
            onProgress?.(
              progressPct,
              "rendering_scenes",
              `Rendering visual segment ${i + 1}/${visualSegments.length} frame ${frame}/${frameCount}...`
            );
          }
        )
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
      contactPhone: projectName?.toLowerCase().includes("symaxx") ? "+27 68 580 6084" : undefined,
    }) : null;

    if (!ENV.useBrandedOutro) {
      const metadataStart = nowMs();
      await writeOutroMetadata(jobId, {
        enabled: false,
        logoUsed: false,
        brandName: brandIdentity?.brandName || projectName || "VideoForge",
        ctaText: brandIdentity?.ctaText || "",
        website: brandIdentity?.websiteUrl || websiteUrl,
        contactPhone: brandIdentity?.contactPhone,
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
        const outroMetrics = await retryTransientScreenshotWork(
          "branded outro",
          () => renderHTMLToSilentVideoSegment(
            outroHtml,
            outroPath,
            width,
            height,
            outroPlan.durationSeconds,
            fps
          )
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
          contactPhone: outroPlan.contactPhone,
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
          contactPhone: outroPlan.contactPhone,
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
    const sadTalkerPath = path.join(os.homedir(), "SadTalker");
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
  const sadTalkerPath = path.join(os.homedir(), "SadTalker");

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
