import fs from "fs/promises";
import path from "path";
import type { MediaNeedsPlan, PlannedMediaNeed } from "./mediaNeeds.js";
import { hasStockMediaApi, resolveStockMediaForQuery, type StockMediaAsset } from "./stockMedia.js";

const OUTPUT_DIR = path.resolve(process.cwd(), "output", "render-metadata");

export type SelectedMediaAsset = {
  needId: string;
  sceneId: number;
  beatId?: string;
  role: "primary" | "cutaway" | "texture" | "background" | "overlay";
  provider: "pexels" | "unsplash" | "local";
  providerId?: string;
  type: "video" | "photo";
  query: string;
  localPath?: string;
  posterPath?: string;
  renderUri?: string;
  sourceUrl: string;
  photographer?: string;
  attribution?: string;
  safeZone?: string;
  compositionNeed?: string;
  score?: number;
  scoreReasons?: string[];
  qualityWarnings?: string[];
  rejectionReasons?: string[];
  abstractPenalty?: number;
  humanContextBoost?: number;
  selectedResolution?: { width: number; height: number };
};

export type MediaSelectionMemory = {
  usedProviderIds: string[];
  usedQueries: string[];
  usedSourceUrls: string[];
};

export type MediaCandidateSearchRequest = {
  needId: string;
  sceneId: number;
  scenePosition: number;
  beatId: string;
  beatPosition: number;
  role: PlannedMediaNeed["role"];
  query: string;
  alternateQueries: string[];
  preferredAssetType: PlannedMediaNeed["preferredAssetType"];
  safeZone: PlannedMediaNeed["safeZone"];
  compositionNeed: string;
  mood: string;
  avoid: string[];
};

export type MediaSelectionPlan = {
  videoTitle: string;
  totalRequests: number;
  requests: MediaCandidateSearchRequest[];
  selectedAssets: SelectedMediaAsset[];
  rejectedRepeats: Array<{
    needId: string;
    query?: string;
    provider?: string;
    reason: string;
    providerId?: string;
    sourceUrl?: string;
  }>;
  memory: MediaSelectionMemory;
  fallbackNotes: string[];
};

function addUnique(target: string[], value?: string): void {
  const normalized = value?.trim();
  if (!normalized || target.includes(normalized)) return;
  target.push(normalized);
}

function normalizeQuery(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

export function createEmptyMediaSelectionMemory(): MediaSelectionMemory {
  return {
    usedProviderIds: [],
    usedQueries: [],
    usedSourceUrls: [],
  };
}

export function recordSelectedMediaAsset(
  memory: MediaSelectionMemory,
  asset: Pick<SelectedMediaAsset, "provider" | "providerId" | "query" | "sourceUrl">
): MediaSelectionMemory {
  addUnique(memory.usedProviderIds, asset.providerId ? `${asset.provider}:${asset.providerId}` : undefined);
  addUnique(memory.usedQueries, normalizeQuery(asset.query));
  addUnique(memory.usedSourceUrls, asset.sourceUrl);
  return memory;
}

export function shouldRejectRepeatedMediaAsset(
  memory: MediaSelectionMemory,
  asset: Pick<SelectedMediaAsset, "provider" | "providerId" | "query" | "sourceUrl">
): boolean {
  const providerKey = asset.providerId ? `${asset.provider}:${asset.providerId}` : undefined;
  if (providerKey && memory.usedProviderIds.includes(providerKey)) return true;
  if (asset.sourceUrl && memory.usedSourceUrls.includes(asset.sourceUrl)) return true;
  return Boolean(asset.query && memory.usedQueries.includes(normalizeQuery(asset.query)));
}

function stockAssetToSelectedMediaAsset(
  request: MediaCandidateSearchRequest,
  asset: StockMediaAsset
): SelectedMediaAsset {
  return {
    needId: request.needId,
    sceneId: request.sceneId,
    beatId: request.beatId,
    role: request.role,
    provider: asset.provider,
    providerId: asset.providerId,
    type: asset.type,
    query: asset.query,
    localPath: asset.localPath,
    posterPath: asset.posterPath,
    renderUri: asset.renderUri,
    sourceUrl: asset.sourceUrl,
    photographer: asset.photographer,
    attribution: asset.attribution,
    safeZone: request.safeZone,
    compositionNeed: request.compositionNeed,
    score: asset.score,
    scoreReasons: asset.scoreReasons,
    qualityWarnings: asset.qualityWarnings,
    rejectionReasons: asset.rejectionReasons,
    abstractPenalty: asset.abstractPenalty,
    humanContextBoost: asset.humanContextBoost,
    selectedResolution: asset.selectedResolution,
  };
}

export function mediaNeedsToCandidateSearchRequests(
  mediaNeedsPlan: MediaNeedsPlan
): MediaCandidateSearchRequest[] {
  return mediaNeedsPlan.needs.map(need => ({
    needId: need.needId,
    sceneId: need.sceneId,
    scenePosition: need.scenePosition,
    beatId: need.beatId,
    beatPosition: need.beatPosition,
    role: need.role,
    query: need.query,
    alternateQueries: need.alternateQueries,
    preferredAssetType: need.preferredAssetType,
    safeZone: need.safeZone,
    compositionNeed: need.compositionNeed,
    mood: need.mood,
    avoid: need.avoid,
  }));
}

export function createMediaSelectionPlanFromNeeds(
  mediaNeedsPlan: MediaNeedsPlan,
  memory: MediaSelectionMemory = createEmptyMediaSelectionMemory()
): MediaSelectionPlan {
  const requests = mediaNeedsToCandidateSearchRequests(mediaNeedsPlan);
  const seenQueries = new Set<string>();
  const rejectedRepeats: MediaSelectionPlan["rejectedRepeats"] = [];

  for (const request of requests) {
    const normalized = normalizeQuery(request.query);
    if (seenQueries.has(normalized) || memory.usedQueries.includes(normalized)) {
      rejectedRepeats.push({
        needId: request.needId,
        reason: "Repeated query in media needs plan",
        query: request.query,
      });
    } else {
      seenQueries.add(normalized);
    }
  }

  return {
    videoTitle: mediaNeedsPlan.videoTitle,
    totalRequests: requests.length,
    requests,
    selectedAssets: [],
    rejectedRepeats,
    memory,
    fallbackNotes: [
      "Metadata-only media selection preparation.",
      "No stock API calls were made.",
      "Existing resolveSceneStockMedia() behavior is unchanged.",
      "selectedAssets remains empty until a later step enables actual media selection.",
    ],
  };
}

export async function previewSelectMediaForPlan(
  mediaSelectionPlan: MediaSelectionPlan,
  options: {
    format: "16:9" | "9:16" | "1:1";
    maxNeedsPerScene?: number;
  }
): Promise<MediaSelectionPlan> {
  const maxNeedsPerScene = options.maxNeedsPerScene ?? 2;
  const selectedAssets: SelectedMediaAsset[] = [];
  const rejectedRepeats: MediaSelectionPlan["rejectedRepeats"] = [...mediaSelectionPlan.rejectedRepeats];
  const memory = createEmptyMediaSelectionMemory();
  const fallbackNotes = [...mediaSelectionPlan.fallbackNotes];

  if (!hasStockMediaApi()) {
    return {
      ...mediaSelectionPlan,
      selectedAssets,
      rejectedRepeats,
      memory,
      fallbackNotes: [
        ...fallbackNotes,
        "Preview stock selection skipped because no stock media API key is configured.",
      ],
    };
  }

  const sceneCounts = new Map<number, number>();
  for (const request of mediaSelectionPlan.requests) {
    const currentSceneCount = sceneCounts.get(request.sceneId) ?? 0;
    if (currentSceneCount >= maxNeedsPerScene) {
      fallbackNotes.push(`Skipped ${request.needId}: conservative limit of ${maxNeedsPerScene} media needs per scene.`);
      continue;
    }

    const queries = [request.query, ...request.alternateQueries]
      .map(query => query.trim())
      .filter((query, index, all) => query && all.indexOf(query) === index);

    let selected = false;
    for (const query of queries) {
      const asset = await resolveStockMediaForQuery({
        query,
        sceneIndex: request.scenePosition,
        format: options.format,
        preferredAssetType: request.preferredAssetType,
      }).catch((err) => {
        fallbackNotes.push(`Lookup failed for ${request.needId} using "${query}": ${err.message || "unknown error"}`);
        return null;
      });

      if (!asset) {
        fallbackNotes.push(`No preview asset found for ${request.needId} using "${query}".`);
        continue;
      }

      const selectedAsset = stockAssetToSelectedMediaAsset(request, asset);
      if (shouldRejectRepeatedMediaAsset(memory, selectedAsset)) {
        rejectedRepeats.push({
          needId: request.needId,
          query,
          provider: selectedAsset.provider,
          providerId: selectedAsset.providerId,
          sourceUrl: selectedAsset.sourceUrl,
          reason: "Repeated provider ID, source URL, or query in preview selection",
        });
        continue;
      }

      recordSelectedMediaAsset(memory, selectedAsset);
      selectedAssets.push(selectedAsset);
      sceneCounts.set(request.sceneId, currentSceneCount + 1);
      selected = true;
      break;
    }

    if (!selected) {
      fallbackNotes.push(`No non-repeated preview asset selected for ${request.needId}.`);
    }
  }

  return {
    ...mediaSelectionPlan,
    selectedAssets,
    rejectedRepeats,
    memory,
    fallbackNotes: [
      ...fallbackNotes.filter((note, index, all) => all.indexOf(note) === index),
      "Preview selection called stock media APIs and cached selected files when API keys were available.",
      "Existing resolveSceneStockMedia() render behavior is unchanged.",
    ],
  };
}

export async function writeMediaSelectionPlanMetadata(
  jobId: number,
  mediaSelectionPlan: MediaSelectionPlan
): Promise<string> {
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  const outputPath = path.join(OUTPUT_DIR, `job_${jobId}_media_selection_plan.json`);
  await fs.writeFile(outputPath, `${JSON.stringify(mediaSelectionPlan, null, 2)}\n`, "utf-8");
  return outputPath;
}
