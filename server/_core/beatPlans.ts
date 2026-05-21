import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { invokeLLM } from "./llm.js";
import type { DirectedScene } from "./directedScenes.js";
import type { SceneMemory } from "./sceneMemory.js";
import type { VisualStrategy } from "./visualStrategy.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROMPT_PATH = path.join(__dirname, "../prompts/video/beat-planner.md");
const OUTPUT_DIR = path.resolve(process.cwd(), "output", "render-metadata");

export type VisualBeat = {
  beatId: string;
  sceneId: number;
  position: number;
  startPercent: number;
  endPercent: number;
  intent: string;
  visualAction: string;
  composition: string;
  motion: string;
  mediaNeed?: {
    role: "primary" | "cutaway" | "texture" | "background" | "overlay";
    query: string;
    mood: string;
    compositionNeed: string;
    avoid: string[];
  };
  overlayIdeas: {
    type: "text" | "ui_card" | "chart" | "icon" | "comment_bubble" | "cta" | "shape" | "none";
    description: string;
  }[];
};

export type BeatPlan = {
  sceneId: number;
  scenePosition: number;
  scenePurpose: string;
  totalBeats: number;
  beats: VisualBeat[];
};

export type GenerateBeatPlansInput = {
  videoTitle: string;
  visualStrategy: VisualStrategy;
  sceneMemory: SceneMemory;
  directedScenes: DirectedScene[];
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

type OverlayType = VisualBeat["overlayIdeas"][number]["type"];
type MediaRole = NonNullable<VisualBeat["mediaNeed"]>["role"];

const overlayTypes: OverlayType[] = ["text", "ui_card", "chart", "icon", "comment_bubble", "cta", "shape", "none"];
const mediaRoles: MediaRole[] = ["primary", "cutaway", "texture", "background", "overlay"];

function normalizeString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function normalizeNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function normalizeStringArray(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback;
  const strings = value
    .filter((item): item is string => typeof item === "string")
    .map(item => item.trim())
    .filter(Boolean);
  return strings.length ? strings.slice(0, 8) : fallback;
}

function normalizeOverlayIdeas(value: unknown): VisualBeat["overlayIdeas"] {
  if (!Array.isArray(value)) {
    return [{ type: "ui_card", description: "Small branded support card tied to the scene intent." }];
  }

  const overlays = value
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .map(item => {
      const type = overlayTypes.includes(item.type as OverlayType) ? item.type as OverlayType : "ui_card";
      return {
        type,
        description: normalizeString(item.description, "Subtle branded overlay that supports the visual action."),
      };
    })
    .filter(item => item.description);

  return overlays.length ? overlays.slice(0, 4) : [{ type: "none", description: "No overlay needed for this beat." }];
}

function normalizeMediaNeed(value: unknown): VisualBeat["mediaNeed"] | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const role = mediaRoles.includes(record.role as MediaRole) ? record.role as MediaRole : "primary";
  const query = normalizeString(record.query, "");
  if (!query) return undefined;

  return {
    role,
    query,
    mood: normalizeString(record.mood, "focused and polished"),
    compositionNeed: normalizeString(record.compositionNeed, "clean composition with space for overlays"),
    avoid: normalizeStringArray(record.avoid, ["generic office meeting", "flat laptop stock photo"]),
  };
}

function fallbackBeatsForScene(scene: DirectedScene): VisualBeat[] {
  return [
    {
      beatId: `${scene.sceneId}-beat-1`,
      sceneId: scene.sceneId,
      position: 0,
      startPercent: 0,
      endPercent: 45,
      intent: scene.purpose,
      visualAction: `Establish the scene using ${scene.mediaStrategy}.`,
      composition: scene.layoutIntent,
      motion: scene.motionStyle,
      mediaNeed: {
        role: "primary",
        query: scene.memoryUpdate.mediaQuery || scene.mediaStrategy,
        mood: scene.emotion,
        compositionNeed: scene.layoutIntent,
        avoid: scene.avoidRepeating,
      },
      overlayIdeas: [
        {
          type: "ui_card",
          description: "Small branded card that reinforces the scene's core idea.",
        },
      ],
    },
    {
      beatId: `${scene.sceneId}-beat-2`,
      sceneId: scene.sceneId,
      position: 1,
      startPercent: 45,
      endPercent: 100,
      intent: `Move the viewer from ${scene.emotion} toward the next idea.`,
      visualAction: "Shift focus with a clear branded reveal that advances the narration.",
      composition: `Variation on ${scene.layoutIntent} with a changed focal point.`,
      motion: `Continuation of ${scene.motionStyle} with a stronger reveal finish.`,
      overlayIdeas: [
        {
          type: "shape",
          description: "Branded accent shape that guides the eye into the next scene.",
        },
      ],
    },
  ];
}

function normalizeBeats(value: unknown, scene: DirectedScene): VisualBeat[] {
  if (!Array.isArray(value)) return fallbackBeatsForScene(scene);

  const beats = value
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .slice(0, 5)
    .map((item, index) => {
      const fallbackStart = Math.round((index / Math.max(1, value.length)) * 100);
      const fallbackEnd = Math.round(((index + 1) / Math.max(1, value.length)) * 100);
      return {
        beatId: normalizeString(item.beatId, `${scene.sceneId}-beat-${index + 1}`),
        sceneId: typeof item.sceneId === "number" ? item.sceneId : scene.sceneId,
        position: typeof item.position === "number" ? item.position : index,
        startPercent: clampPercent(normalizeNumber(item.startPercent, fallbackStart)),
        endPercent: clampPercent(normalizeNumber(item.endPercent, fallbackEnd)),
        intent: normalizeString(item.intent, scene.purpose),
        visualAction: normalizeString(item.visualAction, `Advance the scene through ${scene.mediaStrategy}.`),
        composition: normalizeString(item.composition, scene.layoutIntent),
        motion: normalizeString(item.motion, scene.motionStyle),
        mediaNeed: normalizeMediaNeed(item.mediaNeed),
        overlayIdeas: normalizeOverlayIdeas(item.overlayIdeas),
      };
    });

  if (beats.length < 2) return fallbackBeatsForScene(scene);

  beats.sort((a, b) => a.position - b.position);
  beats[0].startPercent = 0;
  beats[beats.length - 1].endPercent = 100;
  for (let i = 1; i < beats.length; i++) {
    beats[i].startPercent = beats[i - 1].endPercent;
    if (beats[i].endPercent <= beats[i].startPercent) {
      beats[i].endPercent = i === beats.length - 1 ? 100 : clampPercent(beats[i].startPercent + 20);
    }
  }

  return beats;
}

function normalizeBeatPlan(value: unknown, scene: DirectedScene): BeatPlan {
  const record = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const beats = normalizeBeats(record.beats, scene);
  return {
    sceneId: typeof record.sceneId === "number" ? record.sceneId : scene.sceneId,
    scenePosition: typeof record.scenePosition === "number" ? record.scenePosition : scene.position,
    scenePurpose: normalizeString(record.scenePurpose, scene.purpose),
    totalBeats: beats.length,
    beats,
  };
}

function buildFallbackBeatPlans(input: GenerateBeatPlansInput): BeatPlan[] {
  return input.directedScenes.map(scene => normalizeBeatPlan({}, scene));
}

async function loadPrompt(): Promise<string> {
  return fs.readFile(PROMPT_PATH, "utf-8");
}

export async function generateBeatPlans(input: GenerateBeatPlansInput): Promise<BeatPlan[]> {
  const prompt = await loadPrompt();

  try {
    const response = await invokeLLM({
      messages: [
        { role: "system", content: prompt },
        {
          role: "user",
          content: `Create beat plans for this VideoForge render.

Video title: ${input.videoTitle}

Brand:
${JSON.stringify(input.brand, null, 2)}

VisualStrategy:
${JSON.stringify(input.visualStrategy, null, 2)}

SceneMemory:
${JSON.stringify(input.sceneMemory, null, 2)}

DirectedScenes:
${JSON.stringify(input.directedScenes, null, 2)}

Return one BeatPlan for every DirectedScene.`,
        },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "beat_plans",
          strict: true,
          schema: {
            type: "object",
            properties: {
              plans: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    sceneId: { type: "integer" },
                    scenePosition: { type: "integer" },
                    scenePurpose: { type: "string" },
                    totalBeats: { type: "integer" },
                    beats: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          beatId: { type: "string" },
                          sceneId: { type: "integer" },
                          position: { type: "integer" },
                          startPercent: { type: "number" },
                          endPercent: { type: "number" },
                          intent: { type: "string" },
                          visualAction: { type: "string" },
                          composition: { type: "string" },
                          motion: { type: "string" },
                          mediaNeed: {
                            type: ["object", "null"],
                            properties: {
                              role: { type: "string", enum: ["primary", "cutaway", "texture", "background", "overlay"] },
                              query: { type: "string" },
                              mood: { type: "string" },
                              compositionNeed: { type: "string" },
                              avoid: {
                                type: "array",
                                items: { type: "string" },
                              },
                            },
                            required: ["role", "query", "mood", "compositionNeed", "avoid"],
                            additionalProperties: false,
                          },
                          overlayIdeas: {
                            type: "array",
                            items: {
                              type: "object",
                              properties: {
                                type: { type: "string", enum: ["text", "ui_card", "chart", "icon", "comment_bubble", "cta", "shape", "none"] },
                                description: { type: "string" },
                              },
                              required: ["type", "description"],
                              additionalProperties: false,
                            },
                          },
                        },
                        required: [
                          "beatId",
                          "sceneId",
                          "position",
                          "startPercent",
                          "endPercent",
                          "intent",
                          "visualAction",
                          "composition",
                          "motion",
                          "mediaNeed",
                          "overlayIdeas",
                        ],
                        additionalProperties: false,
                      },
                    },
                  },
                  required: ["sceneId", "scenePosition", "scenePurpose", "totalBeats", "beats"],
                  additionalProperties: false,
                },
              },
            },
            required: ["plans"],
            additionalProperties: false,
          },
        },
      },
      maxTokens: 12000,
    });

    const rawContent = response.choices[0]?.message?.content;
    if (typeof rawContent !== "string" || !rawContent.trim()) {
      return buildFallbackBeatPlans(input);
    }

    const parsed = JSON.parse(rawContent) as { plans?: unknown[] };
    if (!Array.isArray(parsed.plans)) return buildFallbackBeatPlans(input);

    return input.directedScenes.map(scene => {
      const match = parsed.plans?.find(candidate => {
        if (!candidate || typeof candidate !== "object") return false;
        const record = candidate as Record<string, unknown>;
        return record.sceneId === scene.sceneId || record.scenePosition === scene.position;
      });
      return normalizeBeatPlan(match, scene);
    });
  } catch (err) {
    console.warn("[beatPlans] Generation failed, using fallback beat plans:", err);
    return buildFallbackBeatPlans(input);
  }
}

export async function writeBeatPlansMetadata(
  jobId: number,
  beatPlans: BeatPlan[]
): Promise<string> {
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  const outputPath = path.join(OUTPUT_DIR, `job_${jobId}_beat_plans.json`);
  await fs.writeFile(outputPath, `${JSON.stringify(beatPlans, null, 2)}\n`, "utf-8");
  return outputPath;
}
