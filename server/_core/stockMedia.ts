import fs from "fs/promises";
import path from "path";
import { createHash } from "crypto";
import { execFile as execFileCb } from "child_process";
import { promisify } from "util";
import { ENV } from "./env.js";

const execFile = promisify(execFileCb);

export type StockMediaAsset = {
  type: "video" | "photo";
  provider: "pexels" | "unsplash" | "local";
  providerId?: string;
  localPath: string;
  posterPath?: string;
  renderUri?: string;
  sourceUrl: string;
  photographer?: string;
  attribution?: string;
  query: string;
  score?: number;
  scoreReasons?: string[];
  qualityWarnings?: string[];
  rejectionReasons?: string[];
  abstractPenalty?: number;
  humanContextBoost?: number;
  selectedResolution?: { width: number; height: number };
};

type SceneMediaInput = {
  title: string;
  narration: string;
  visualNotes?: string | null;
  sceneIndex: number;
  format: "16:9" | "9:16" | "1:1";
  preferredAssetType?: "video" | "photo" | "either";
};

export type StockMediaTimingSnapshot = {
  searchMs: number;
  downloadMs: number;
  posterFrameExtractionMs: number;
  cacheHits: number;
  downloads: number;
};

const stockMediaTiming: StockMediaTimingSnapshot = {
  searchMs: 0,
  downloadMs: 0,
  posterFrameExtractionMs: 0,
  cacheHits: 0,
  downloads: 0,
};

function nowMs(): number {
  return Number(process.hrtime.bigint() / BigInt(1000000));
}

function elapsedMs(startMs: number): number {
  return Math.max(0, nowMs() - startMs);
}

export function resetStockMediaTiming(): void {
  stockMediaTiming.searchMs = 0;
  stockMediaTiming.downloadMs = 0;
  stockMediaTiming.posterFrameExtractionMs = 0;
  stockMediaTiming.cacheHits = 0;
  stockMediaTiming.downloads = 0;
}

export function getStockMediaTiming(): StockMediaTimingSnapshot {
  return { ...stockMediaTiming };
}

export type StockMediaQueryInput = {
  query: string;
  sceneIndex: number;
  format: "16:9" | "9:16" | "1:1";
  preferredAssetType?: "video" | "photo" | "either";
};

const OUTPUT_DIR = path.resolve(process.cwd(), "output");
const MEDIA_CACHE_DIR = path.join(OUTPUT_DIR, "media-cache");

const QUERY_RULES: Array<{ pattern: RegExp; query: string }> = [
  { pattern: /\b(social|instagram|facebook|linkedin|content|post|caption|calendar)\b/i, query: "team planning content calendar laptop" },
  { pattern: /\b(audience|engagement|comments|community|followers|messages)\b/i, query: "person using phone customer messages" },
  { pattern: /\b(strategy|planning|creative|campaign|brand)\b/i, query: "team planning brand project whiteboard" },
  { pattern: /\b(report|analytics|metrics|performance|roi|results|growth)\b/i, query: "analytics dashboard laptop review" },
  { pattern: /\b(consultation|book|call|meeting|client)\b/i, query: "professional meeting friendly conversation" },
  { pattern: /\b(workflow|system|automation|crm|email|process)\b/i, query: "team workflow dashboard laptop" },
];

function hash(value: string): string {
  return createHash("sha1").update(value).digest("hex").slice(0, 12);
}

function mediaExtension(url: string, fallback: string): string {
  try {
    const parsed = new URL(url);
    const ext = path.extname(parsed.pathname).toLowerCase();
    return ext || fallback;
  } catch {
    return fallback;
  }
}

function mimeForPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  return "image/jpeg";
}

async function fileDataUri(filePath: string): Promise<string | undefined> {
  try {
    const buffer = await fs.readFile(filePath);
    return `data:${mimeForPath(filePath)};base64,${buffer.toString("base64")}`;
  } catch {
    return undefined;
  }
}

function pickQuery(input: SceneMediaInput): string {
  const text = `${input.title} ${input.narration} ${input.visualNotes ?? ""}`;
  const rule = QUERY_RULES.find(r => r.pattern.test(text));
  if (rule) return rule.query;

  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(word => word.length > 4 && !["their", "there", "every", "video", "scene", "business"].includes(word))
    .slice(0, 5);

  return words.length ? `${words.join(" ")} project context` : "people reviewing project information";
}

function orientationFor(format: SceneMediaInput["format"]) {
  if (format === "9:16") return "portrait";
  if (format === "1:1") return "square";
  return "landscape";
}

async function downloadAsset(url: string, filename: string): Promise<string> {
  await fs.mkdir(MEDIA_CACHE_DIR, { recursive: true });
  const localPath = path.join(MEDIA_CACHE_DIR, filename);

  try {
    await fs.access(localPath);
    stockMediaTiming.cacheHits += 1;
    return localPath;
  } catch {
    // Download below.
  }

  const start = nowMs();
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Media download failed: ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  await fs.writeFile(localPath, buffer);
  stockMediaTiming.downloadMs += elapsedMs(start);
  stockMediaTiming.downloads += 1;
  return localPath;
}

async function extractVideoPoster(videoPath: string): Promise<string | undefined> {
  const posterPath = videoPath.replace(/\.[a-z0-9]+$/i, "_poster.jpg");
  try {
    await fs.access(posterPath);
    return posterPath;
  } catch {
    // Extract below.
  }

  const start = nowMs();
  await execFile("ffmpeg", [
    "-y",
    "-ss", "1.5",
    "-i", videoPath,
    "-frames:v", "1",
    "-q:v", "2",
    "-strict", "unofficial",
    posterPath,
  ]).catch((err) => {
    console.warn(`[stockMedia] Could not extract poster for ${videoPath}: ${err.message}`);
  });
  stockMediaTiming.posterFrameExtractionMs += elapsedMs(start);

  try {
    await fs.access(posterPath);
    return posterPath;
  } catch {
    return undefined;
  }
}

function scoreMediaAsset(
  assetType: "video" | "photo",
  width: number,
  height: number,
  url: string,
  query: string,
  preferredAssetType?: "video" | "photo" | "either"
) {
  let score = 100;
  const reasons: string[] = [];
  const warnings: string[] = [];
  const rejections: string[] = [];
  let abstractPenalty = 0;
  let humanContextBoost = 0;

  // 1. Asset Type Preference
  if (assetType === "video") {
    if (preferredAssetType === "video" || preferredAssetType === "either" || !preferredAssetType) {
      score += 40;
      reasons.push("Preferred asset type (Video)");
    }
  } else {
    if (preferredAssetType === "photo") {
      score += 40;
      reasons.push("Preferred asset type (Photo)");
    } else if (preferredAssetType === "video") {
      score -= 20;
      warnings.push("Fallback to photo when video was preferred");
    }
  }

  // 2. Resolution Preference
  if (width >= 1920 || height >= 1920) {
    score += 20;
    reasons.push("High resolution (1080p+)");
  } else if (width < 1080 && height < 1080) {
    score -= 30;
    warnings.push("Low resolution media (< 1080p)");
  }

  const urlSlug = url.toLowerCase();
  const queryLower = query.toLowerCase();

  // 3. Abstract Penalty (Strong Rejection)
  const abstractTerms = [
    "abstract", "particles", "neon", "waves", "wave", "glowing", "glow", 
    "digital tunnel", "matrix", "cyber", "futuristic background", 
    "technology background", "ai background", "data stream", "loop background", 
    "screensaver", "laser", "vortex"
  ];
  const hasAbstractSlug = abstractTerms.some(t => urlSlug.includes(t));
  const hasAbstractQuery = abstractTerms.some(t => queryLower.includes(t));

  if (hasAbstractSlug || hasAbstractQuery) {
    abstractPenalty = -100;
    score += abstractPenalty;
    rejections.push("Rejected: Contains abstract/flashy tech pattern");
  }

  // 4. Human / Action elements Boost
  const humanTerms = [
    "people", "person", "meeting", "team", "woman", "man", "customer", 
    "client", "employee", "friends", "group", "social", "phone", "laptop", 
    "handshake", "business owner", "entrepreneur", "dashboard", "office", 
    "working", "planning", "conversation", "hands", "marketing team"
  ];
  const isHumanQuery = humanTerms.some(t => queryLower.includes(t));
  const hasHumanInSlug = humanTerms.some(t => urlSlug.includes(t));
  
  if (isHumanQuery && hasHumanInSlug) {
    humanContextBoost = 40;
    score += humanContextBoost;
    reasons.push("Contains requested human/action elements");
  } else if (isHumanQuery && !hasHumanInSlug) {
    score -= 10;
    warnings.push("May lack requested human/action elements");
  }

  // 5. Avoid weak generic patterns
  const weakPatterns = ["empty-desk", "handshake", "blank", "posing", "smiling-at-camera", "wall", "texture", "background"];
  if (weakPatterns.some(p => urlSlug.includes(p))) {
    score -= 40;
    warnings.push("Contains weak/generic stock pattern");
  }

  return { score, scoreReasons: reasons, qualityWarnings: warnings, rejectionReasons: rejections, abstractPenalty, humanContextBoost };
}

async function searchPexelsVideo(input: SceneMediaInput, query: string): Promise<StockMediaAsset | null> {
  if (!ENV.pexelsApiKey) return null;
  const searchStart = nowMs();

  const page = (parseInt(hash(`${query}:${input.sceneIndex}`).slice(0, 2), 16) % 5) + 1;
  const url = new URL("https://api.pexels.com/v1/videos/search");
  url.searchParams.set("query", query);
  url.searchParams.set("orientation", orientationFor(input.format));
  url.searchParams.set("size", "medium");
  url.searchParams.set("per_page", "12");
  url.searchParams.set("page", page.toString());

  const response = await fetch(url, {
    headers: { Authorization: ENV.pexelsApiKey },
  });
  stockMediaTiming.searchMs += elapsedMs(searchStart);
  if (!response.ok) return null;
  const data = await response.json() as {
    videos?: Array<{
      id: number;
      url: string;
      user?: { name?: string };
      video_files?: Array<{ link: string; width: number; height: number; file_type?: string; quality?: string }>;
    }>;
  };

  const candidates = (data.videos ?? []).map(video => {
    const files = [...(video.video_files ?? [])]
      .filter(file => file.file_type?.includes("mp4") && file.width >= 960)
      .sort((a, b) => Math.abs(a.width - 1920) - Math.abs(b.width - 1920));
    const file = files[0];
    if (!file) return null;

    // preferredAssetType is not in SceneMediaInput currently, so we extract it if passed
    // We will update SceneMediaInput to accept preferredAssetType optional later or use "video" default
    const scoring = scoreMediaAsset("video", file.width, file.height, video.url, query, input.preferredAssetType);
    return { video, file, ...scoring };
  }).filter(c => c !== null).sort((a, b) => (b?.score ?? 0) - (a?.score ?? 0));

  if (candidates.length === 0) return null;
  const best = candidates[0]!;

  const localPath = await downloadAsset(best.file.link, `pexels_video_${best.video.id}${mediaExtension(best.file.link, ".mp4")}`);
  const posterPath = await extractVideoPoster(localPath);
  const renderUri = posterPath ? await fileDataUri(posterPath) : undefined;
  return {
    type: "video",
    provider: "pexels",
    providerId: String(best.video.id),
    localPath,
    posterPath,
    renderUri,
    sourceUrl: best.video.url,
    photographer: best.video.user?.name,
    attribution: best.video.user?.name ? `Video by ${best.video.user.name} on Pexels` : "Video from Pexels",
    query,
    score: best.score,
    scoreReasons: best.scoreReasons,
    qualityWarnings: best.qualityWarnings,
    rejectionReasons: best.rejectionReasons,
    abstractPenalty: best.abstractPenalty,
    humanContextBoost: best.humanContextBoost,
    selectedResolution: { width: best.file.width, height: best.file.height }
  };
}

async function searchPexelsPhoto(input: SceneMediaInput, query: string): Promise<StockMediaAsset | null> {
  if (!ENV.pexelsApiKey) return null;
  const searchStart = nowMs();

  const page = (parseInt(hash(`photo:${query}:${input.sceneIndex}`).slice(0, 2), 16) % 8) + 1;
  const url = new URL("https://api.pexels.com/v1/search");
  url.searchParams.set("query", query);
  url.searchParams.set("orientation", orientationFor(input.format));
  url.searchParams.set("per_page", "12");
  url.searchParams.set("page", page.toString());

  const response = await fetch(url, {
    headers: { Authorization: ENV.pexelsApiKey },
  });
  stockMediaTiming.searchMs += elapsedMs(searchStart);
  if (!response.ok) return null;
  const data = await response.json() as {
    photos?: Array<{
      id: number;
      url: string;
      photographer?: string;
      src?: { original?: string; large2x?: string; large?: string; landscape?: string; portrait?: string };
    }>;
  };
  const candidates = (data.photos ?? []).map(photo => {
    const src = photo?.src?.large2x ?? photo?.src?.large ?? photo?.src?.original;
    if (!src) return null;
    
    const width = 1920; // Pexels doesn't reliably return width in this basic endpoint structure, but large2x is typically high res
    const height = 1080;
    const scoring = scoreMediaAsset("photo", width, height, photo.url, query, input.preferredAssetType);
    return { photo, src, ...scoring };
  }).filter(c => c !== null).sort((a, b) => (b?.score ?? 0) - (a?.score ?? 0));

  if (candidates.length === 0) return null;
  const best = candidates[0]!;

  const localPath = await downloadAsset(best.src, `pexels_photo_${best.photo.id}${mediaExtension(best.src, ".jpg")}`);
  const renderUri = await fileDataUri(localPath);
  return {
    type: "photo",
    provider: "pexels",
    providerId: String(best.photo.id),
    localPath,
    renderUri,
    sourceUrl: best.photo.url,
    photographer: best.photo.photographer,
    attribution: best.photo.photographer ? `Photo by ${best.photo.photographer} on Pexels` : "Photo from Pexels",
    query,
    score: best.score,
    scoreReasons: best.scoreReasons,
    qualityWarnings: best.qualityWarnings,
    rejectionReasons: best.rejectionReasons,
    abstractPenalty: best.abstractPenalty,
    humanContextBoost: best.humanContextBoost,
    selectedResolution: { width: 1920, height: 1080 } // approximation for photo
  };
}

async function searchUnsplashPhoto(input: SceneMediaInput, query: string): Promise<StockMediaAsset | null> {
  if (!ENV.unsplashAccessKey) return null;
  const searchStart = nowMs();

  const page = (parseInt(hash(`unsplash:${query}:${input.sceneIndex}`).slice(0, 2), 16) % 8) + 1;
  const url = new URL("https://api.unsplash.com/search/photos");
  url.searchParams.set("query", query);
  url.searchParams.set("orientation", input.format === "9:16" ? "portrait" : "landscape");
  url.searchParams.set("per_page", "10");
  url.searchParams.set("page", page.toString());

  const response = await fetch(url, {
    headers: { Authorization: `Client-ID ${ENV.unsplashAccessKey}` },
  });
  stockMediaTiming.searchMs += elapsedMs(searchStart);
  if (!response.ok) return null;
  const data = await response.json() as {
    results?: Array<{
      id: string;
      links?: { html?: string; download_location?: string };
      user?: { name?: string };
      urls?: { raw?: string; full?: string; regular?: string };
    }>;
  };
  const candidates = (data.results ?? []).map(photo => {
    const src = photo?.urls?.raw
      ? `${photo.urls.raw}&w=1920&q=85&fit=crop`
      : photo?.urls?.full ?? photo?.urls?.regular;
    if (!src) return null;
    
    // Unsplash results don't always provide width/height here without more detailed types, assuming high res due to raw/full
    const width = 1920; 
    const height = 1080;
    const url = photo.links?.html ?? "https://unsplash.com";
    const scoring = scoreMediaAsset("photo", width, height, url, query, input.preferredAssetType);
    return { photo, src, url, ...scoring };
  }).filter(c => c !== null).sort((a, b) => (b?.score ?? 0) - (a?.score ?? 0));

  if (candidates.length === 0) return null;
  const best = candidates[0]!;

  const localPath = await downloadAsset(best.src, `unsplash_photo_${best.photo.id}.jpg`);
  const renderUri = await fileDataUri(localPath);
  return {
    type: "photo",
    provider: "unsplash",
    providerId: best.photo.id,
    localPath,
    renderUri,
    sourceUrl: best.url,
    photographer: best.photo.user?.name,
    attribution: best.photo.user?.name ? `Photo by ${best.photo.user.name} on Unsplash` : "Photo from Unsplash",
    query,
    score: best.score,
    scoreReasons: best.scoreReasons,
    qualityWarnings: best.qualityWarnings,
    rejectionReasons: best.rejectionReasons,
    abstractPenalty: best.abstractPenalty,
    humanContextBoost: best.humanContextBoost,
    selectedResolution: { width: 1920, height: 1080 }
  };
}

export function hasStockMediaApi(): boolean {
  return Boolean(ENV.pexelsApiKey || ENV.unsplashAccessKey);
}

export async function resolveStockMediaForQuery(input: StockMediaQueryInput): Promise<StockMediaAsset | null> {
  const sceneInput: SceneMediaInput = {
    title: input.query,
    narration: input.query,
    sceneIndex: input.sceneIndex,
    format: input.format,
    preferredAssetType: input.preferredAssetType,
  };

  if (input.preferredAssetType === "video") {
    return (
      await searchPexelsVideo(sceneInput, input.query) ??
      await searchPexelsPhoto(sceneInput, input.query) ??
      await searchUnsplashPhoto(sceneInput, input.query)
    );
  }

  if (input.preferredAssetType === "photo") {
    return (
      await searchPexelsPhoto(sceneInput, input.query) ??
      await searchUnsplashPhoto(sceneInput, input.query) ??
      await searchPexelsVideo(sceneInput, input.query)
    );
  }

  return (
    await searchPexelsVideo(sceneInput, input.query) ??
    await searchPexelsPhoto(sceneInput, input.query) ??
    await searchUnsplashPhoto(sceneInput, input.query)
  );
}

export async function resolveSceneStockMedia(input: SceneMediaInput): Promise<StockMediaAsset | null> {
  const query = pickQuery(input);
  return (
    await searchPexelsVideo(input, query) ??
    await searchPexelsPhoto(input, query) ??
    await searchUnsplashPhoto(input, query)
  );
}
