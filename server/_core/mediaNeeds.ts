import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { invokeLLM } from "./llm.js";
import type { BeatPlan, VisualBeat } from "./beatPlans.js";
import type { DirectedScene } from "./directedScenes.js";
import type { SceneMemory } from "./sceneMemory.js";
import type { VisualStrategy } from "./visualStrategy.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROMPT_PATH = path.join(__dirname, "../prompts/video/media-needs-planner.md");
const OUTPUT_DIR = path.resolve(process.cwd(), "output", "render-metadata");

export type PlannedMediaNeed = {
  needId: string;
  sceneId: number;
  scenePosition: number;
  beatId: string;
  beatPosition: number;
  role: "primary" | "cutaway" | "texture" | "background" | "overlay";
  query: string;
  alternateQueries: string[];
  mood: string;
  compositionNeed: string;
  visualPurpose: string;
  avoid: string[];
  preferredAssetType: "video" | "photo" | "either";
  safeZone: "left" | "right" | "center" | "top" | "bottom" | "open";
};

export type MediaNeedsPlan = {
  videoTitle: string;
  totalNeeds: number;
  needs: PlannedMediaNeed[];
};

export type GenerateMediaNeedsInput = {
  videoTitle: string;
  visualStrategy: VisualStrategy;
  sceneMemory: SceneMemory;
  directedScenes: DirectedScene[];
  beatPlans: BeatPlan[];
  brand: {
    projectName?: string;
    brandPrimary?: string;
    brandSecondary?: string;
    websiteUrl?: string;
    tone?: string;
    targetAudience?: string;
    conversionGoal?: string;
  };
};

type MediaRole = PlannedMediaNeed["role"];
type PreferredAssetType = PlannedMediaNeed["preferredAssetType"];
type SafeZone = PlannedMediaNeed["safeZone"];

const mediaRoles: MediaRole[] = ["primary", "cutaway", "texture", "background", "overlay"];
const preferredAssetTypes: PreferredAssetType[] = ["video", "photo", "either"];
const safeZones: SafeZone[] = ["left", "right", "center", "top", "bottom", "open"];

function normalizeString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function normalizeStringArray(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback;
  const strings = value
    .filter((item): item is string => typeof item === "string")
    .map(item => item.trim())
    .filter(Boolean);
  return strings.length ? strings.slice(0, 6) : fallback;
}

function fallbackQueryFromBeat(beat: VisualBeat): string {
  return beat.mediaNeed?.query || beat.visualAction || beat.intent;
}

function fallbackNeedFromBeat(plan: BeatPlan, beat: VisualBeat): PlannedMediaNeed | null {
  const query = fallbackQueryFromBeat(beat).trim();
  if (!query) return null;

  return {
    needId: `${beat.beatId}-media-1`,
    sceneId: plan.sceneId,
    scenePosition: plan.scenePosition,
    beatId: beat.beatId,
    beatPosition: beat.position,
    role: beat.mediaNeed?.role || "primary",
    query,
    alternateQueries: [
      `${query} close up`,
      `${query} with negative space`,
    ],
    mood: beat.mediaNeed?.mood || "focused and polished",
    compositionNeed: beat.mediaNeed?.compositionNeed || beat.composition,
    visualPurpose: beat.intent,
    avoid: beat.mediaNeed?.avoid?.length ? beat.mediaNeed.avoid : ["generic office meeting", "flat laptop stock photo"],
    preferredAssetType: beat.mediaNeed?.role === "texture" || beat.mediaNeed?.role === "overlay" ? "photo" : "video",
    safeZone: "open",
  };
}

function buildFallbackMediaNeeds(input: GenerateMediaNeedsInput): MediaNeedsPlan {
  const needs = input.beatPlans.flatMap(plan =>
    plan.beats
      .map(beat => fallbackNeedFromBeat(plan, beat))
      .filter((need): need is PlannedMediaNeed => Boolean(need))
  );

  return {
    videoTitle: input.videoTitle,
    totalNeeds: needs.length,
    needs,
  };
}

function normalizeNeed(value: unknown, fallback: PlannedMediaNeed): PlannedMediaNeed {
  const record = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const role = mediaRoles.includes(record.role as MediaRole) ? record.role as MediaRole : fallback.role;
  const preferredAssetType = preferredAssetTypes.includes(record.preferredAssetType as PreferredAssetType)
    ? record.preferredAssetType as PreferredAssetType
    : fallback.preferredAssetType;
  const safeZone = safeZones.includes(record.safeZone as SafeZone) ? record.safeZone as SafeZone : fallback.safeZone;

  return {
    needId: normalizeString(record.needId, fallback.needId),
    sceneId: typeof record.sceneId === "number" ? record.sceneId : fallback.sceneId,
    scenePosition: typeof record.scenePosition === "number" ? record.scenePosition : fallback.scenePosition,
    beatId: normalizeString(record.beatId, fallback.beatId),
    beatPosition: typeof record.beatPosition === "number" ? record.beatPosition : fallback.beatPosition,
    role,
    query: normalizeString(record.query, fallback.query),
    alternateQueries: normalizeStringArray(record.alternateQueries, fallback.alternateQueries),
    mood: normalizeString(record.mood, fallback.mood),
    compositionNeed: normalizeString(record.compositionNeed, fallback.compositionNeed),
    visualPurpose: normalizeString(record.visualPurpose, fallback.visualPurpose),
    avoid: normalizeStringArray(record.avoid, fallback.avoid),
    preferredAssetType,
    safeZone,
  };
}

function normalizeMediaNeedsPlan(value: unknown, input: GenerateMediaNeedsInput): MediaNeedsPlan {
  const fallback = buildFallbackMediaNeeds(input);
  const record = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const rawNeeds = Array.isArray(record.needs) ? record.needs : [];
  const normalizedNeeds = fallback.needs.map(fallbackNeed => {
    const match = rawNeeds.find(candidate => {
      if (!candidate || typeof candidate !== "object") return false;
      const candidateRecord = candidate as Record<string, unknown>;
      return candidateRecord.needId === fallbackNeed.needId ||
        (candidateRecord.sceneId === fallbackNeed.sceneId && candidateRecord.beatId === fallbackNeed.beatId);
    });
    return normalizeNeed(match, fallbackNeed);
  });

  return {
    videoTitle: normalizeString(record.videoTitle, input.videoTitle),
    totalNeeds: normalizedNeeds.length,
    needs: normalizedNeeds,
  };
}

async function loadPrompt(): Promise<string> {
  return fs.readFile(PROMPT_PATH, "utf-8");
}

export async function generateMediaNeeds(input: GenerateMediaNeedsInput): Promise<MediaNeedsPlan> {
  const prompt = await loadPrompt();

  try {
    const response = await invokeLLM({
      messages: [
        { role: "system", content: prompt },
        {
          role: "user",
          content: `Create a MediaNeedsPlan for this VideoForge render.

Video title: ${input.videoTitle}

Brand:
${JSON.stringify(input.brand, null, 2)}

VisualStrategy:
${JSON.stringify(input.visualStrategy, null, 2)}

SceneMemory:
${JSON.stringify(input.sceneMemory, null, 2)}

DirectedScenes:
${JSON.stringify(input.directedScenes, null, 2)}

BeatPlans:
${JSON.stringify(input.beatPlans, null, 2)}

Return practical media needs only. Do not select actual media assets.`,
        },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "media_needs_plan",
          strict: true,
          schema: {
            type: "object",
            properties: {
              videoTitle: { type: "string" },
              totalNeeds: { type: "integer" },
              needs: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    needId: { type: "string" },
                    sceneId: { type: "integer" },
                    scenePosition: { type: "integer" },
                    beatId: { type: "string" },
                    beatPosition: { type: "integer" },
                    role: { type: "string", enum: ["primary", "cutaway", "texture", "background", "overlay"] },
                    query: { type: "string" },
                    alternateQueries: {
                      type: "array",
                      items: { type: "string" },
                    },
                    mood: { type: "string" },
                    compositionNeed: { type: "string" },
                    visualPurpose: { type: "string" },
                    avoid: {
                      type: "array",
                      items: { type: "string" },
                    },
                    preferredAssetType: { type: "string", enum: ["video", "photo", "either"] },
                    safeZone: { type: "string", enum: ["left", "right", "center", "top", "bottom", "open"] },
                  },
                  required: [
                    "needId",
                    "sceneId",
                    "scenePosition",
                    "beatId",
                    "beatPosition",
                    "role",
                    "query",
                    "alternateQueries",
                    "mood",
                    "compositionNeed",
                    "visualPurpose",
                    "avoid",
                    "preferredAssetType",
                    "safeZone",
                  ],
                  additionalProperties: false,
                },
              },
            },
            required: ["videoTitle", "totalNeeds", "needs"],
            additionalProperties: false,
          },
        },
      },
    });

    const rawContent = response.choices[0]?.message?.content;
    if (typeof rawContent !== "string" || !rawContent.trim()) {
      return buildFallbackMediaNeeds(input);
    }

    return normalizeMediaNeedsPlan(JSON.parse(rawContent), input);
  } catch (err) {
    console.warn("[mediaNeeds] Generation failed, using fallback media needs:", err);
    return buildFallbackMediaNeeds(input);
  }
}

export async function writeMediaNeedsMetadata(
  jobId: number,
  mediaNeedsPlan: MediaNeedsPlan
): Promise<string> {
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  const outputPath = path.join(OUTPUT_DIR, `job_${jobId}_media_needs.json`);
  await fs.writeFile(outputPath, `${JSON.stringify(mediaNeedsPlan, null, 2)}\n`, "utf-8");
  return outputPath;
}

