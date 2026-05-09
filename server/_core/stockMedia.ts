import fs from "fs/promises";
import path from "path";
import { createHash } from "crypto";
import { execFile as execFileCb } from "child_process";
import { promisify } from "util";
import { ENV } from "./env.js";

const execFile = promisify(execFileCb);

export type StockMediaAsset = {
  type: "video" | "photo";
  provider: "pexels" | "unsplash";
  providerId?: string;
  localPath: string;
  posterPath?: string;
  renderUri?: string;
  sourceUrl: string;
  photographer?: string;
  attribution?: string;
  query: string;
};

type SceneMediaInput = {
  title: string;
  narration: string;
  visualNotes?: string | null;
  sceneIndex: number;
  format: "16:9" | "9:16" | "1:1";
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
  { pattern: /\b(social|instagram|facebook|linkedin|content|post|caption|calendar)\b/i, query: "marketing team creating content office" },
  { pattern: /\b(audience|engagement|comments|community|followers|messages)\b/i, query: "happy business owner using phone customers" },
  { pattern: /\b(strategy|planning|creative|campaign|brand)\b/i, query: "creative agency team planning campaign" },
  { pattern: /\b(report|analytics|metrics|performance|roi|results|growth)\b/i, query: "marketing analytics team laptop office" },
  { pattern: /\b(consultation|book|call|meeting|client)\b/i, query: "business consultation meeting happy client" },
  { pattern: /\b(workflow|system|automation|crm|email|process)\b/i, query: "business team workflow laptop office" },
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

  return words.length ? `${words.join(" ")} business marketing` : "small business marketing team";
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

  for (const video of data.videos ?? []) {
    const files = [...(video.video_files ?? [])]
      .filter(file => file.file_type?.includes("mp4") && file.width >= 960)
      .sort((a, b) => Math.abs(a.width - 1920) - Math.abs(b.width - 1920));
    const file = files[0];
    if (!file) continue;

    const localPath = await downloadAsset(file.link, `pexels_video_${video.id}${mediaExtension(file.link, ".mp4")}`);
    const posterPath = await extractVideoPoster(localPath);
    const renderUri = posterPath ? await fileDataUri(posterPath) : undefined;
    return {
      type: "video",
      provider: "pexels",
      providerId: String(video.id),
      localPath,
      posterPath,
      renderUri,
      sourceUrl: video.url,
      photographer: video.user?.name,
      attribution: video.user?.name ? `Video by ${video.user.name} on Pexels` : "Video from Pexels",
      query,
    };
  }

  return null;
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
  const photo = data.photos?.[0];
  const src = photo?.src?.large2x ?? photo?.src?.large ?? photo?.src?.original;
  if (!photo || !src) return null;

  const localPath = await downloadAsset(src, `pexels_photo_${photo.id}${mediaExtension(src, ".jpg")}`);
  const renderUri = await fileDataUri(localPath);
  return {
    type: "photo",
    provider: "pexels",
    providerId: String(photo.id),
    localPath,
    renderUri,
    sourceUrl: photo.url,
    photographer: photo.photographer,
    attribution: photo.photographer ? `Photo by ${photo.photographer} on Pexels` : "Photo from Pexels",
    query,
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
  const photo = data.results?.[0];
  const src = photo?.urls?.raw
    ? `${photo.urls.raw}&w=1920&q=85&fit=crop`
    : photo?.urls?.full ?? photo?.urls?.regular;
  if (!photo || !src) return null;

  const localPath = await downloadAsset(src, `unsplash_photo_${photo.id}.jpg`);
  const renderUri = await fileDataUri(localPath);
  return {
    type: "photo",
    provider: "unsplash",
    providerId: photo.id,
    localPath,
    renderUri,
    sourceUrl: photo.links?.html ?? "https://unsplash.com",
    photographer: photo.user?.name,
    attribution: photo.user?.name ? `Photo by ${photo.user.name} on Unsplash` : "Photo from Unsplash",
    query,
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
