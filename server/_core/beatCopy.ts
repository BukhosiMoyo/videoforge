import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { invokeLLM } from "./llm.js";
import type { BeatPlan } from "./beatPlans.js";
import type { VisualStrategy } from "./visualStrategy.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROMPT_PATH = path.join(__dirname, "../prompts/video/beat-copy.md");
const OUTPUT_DIR = path.resolve(process.cwd(), "output", "render-metadata");

export type BeatCopy = {
  beatId: string;
  headline?: string;
  supportText?: string;
  statLabel?: string;
  ctaText?: string;
  commentBubble?: string;
  uiLabel?: string;
  tagText?: string;
};

export type BeatCopyPlan = {
  sceneId: number;
  beatCopies: BeatCopy[];
};

export type GenerateBeatCopyPlansInput = {
  videoTitle: string;
  visualStrategy: VisualStrategy;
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

const fieldNames: Array<keyof Omit<BeatCopy, "beatId">> = [
  "headline",
  "supportText",
  "statLabel",
  "ctaText",
  "commentBubble",
  "uiLabel",
  "tagText",
];

function cleanCopy(value: unknown, fallback = ""): string | undefined {
  if (typeof value !== "string") return fallback || undefined;
  const cleaned = value
    .replace(/\b(scene|slide|chapter|section|beat)\s*\d*\b/gi, "")
    .replace(/\b(create|show|display|use|animate|overlay|layout|composition|foreground|background|reveal)\b/gi, "")
    .replace(/[:;()[\]{}"“”]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const words = cleaned.split(" ").filter(Boolean).slice(0, 8);
  const text = words.join(" ").trim();
  if (!text) return fallback || undefined;
  return text;
}

function fallbackCopyForBeat(beatId: string, index: number): BeatCopy {
  const variants: BeatCopy[] = [
    {
      beatId,
      headline: "Stay visible.",
      supportText: "Consistent content keeps momentum.",
      uiLabel: "Content rhythm",
      tagText: "Visible",
    },
    {
      beatId,
      headline: "Move with purpose.",
      supportText: "Every post has a job.",
      statLabel: "Momentum",
      tagText: "Focused",
    },
    {
      beatId,
      headline: "Turn attention into action.",
      commentBubble: "This feels relevant.",
      uiLabel: "Engagement",
      tagText: "Human",
    },
    {
      beatId,
      headline: "Book the next step.",
      ctaText: "Book a consultation",
      supportText: "Clear path. Real outcomes.",
      tagText: "Next",
    },
  ];
  return variants[index % variants.length] ?? variants[0];
}

function normalizeBeatCopy(value: unknown, beatId: string, index: number): BeatCopy {
  const fallback = fallbackCopyForBeat(beatId, index);
  const record = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const copy: BeatCopy = {
    beatId: cleanCopy(record.beatId, beatId) ?? beatId,
  };

  for (const field of fieldNames) {
    const cleaned = cleanCopy(record[field], fallback[field]);
    if (cleaned) copy[field] = cleaned;
  }

  if (!copy.headline) copy.headline = fallback.headline;
  return copy;
}

function buildFallbackBeatCopyPlans(beatPlans: BeatPlan[]): BeatCopyPlan[] {
  return beatPlans.map(plan => ({
    sceneId: plan.sceneId,
    beatCopies: plan.beats.map((beat, index) => fallbackCopyForBeat(beat.beatId, index)),
  }));
}

async function loadPrompt(): Promise<string> {
  return fs.readFile(PROMPT_PATH, "utf-8");
}

export async function generateBeatCopyPlans(input: GenerateBeatCopyPlansInput): Promise<BeatCopyPlan[]> {
  const prompt = await loadPrompt();

  try {
    const response = await invokeLLM({
      messages: [
        { role: "system", content: prompt },
        {
          role: "user",
          content: `Create polished overlay copy for this VideoForge render.

Video title: ${input.videoTitle}

Brand:
${JSON.stringify(input.brand, null, 2)}

VisualStrategy:
${JSON.stringify(input.visualStrategy, null, 2)}

BeatPlans:
${JSON.stringify(input.beatPlans, null, 2)}

Return one BeatCopyPlan for every BeatPlan. Do not rewrite narration.`,
        },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "beat_copy_plans",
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
                    beatCopies: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          beatId: { type: "string" },
                          headline: { type: ["string", "null"] },
                          supportText: { type: ["string", "null"] },
                          statLabel: { type: ["string", "null"] },
                          ctaText: { type: ["string", "null"] },
                          commentBubble: { type: ["string", "null"] },
                          uiLabel: { type: ["string", "null"] },
                          tagText: { type: ["string", "null"] },
                        },
                        required: [
                          "beatId",
                          "headline",
                          "supportText",
                          "statLabel",
                          "ctaText",
                          "commentBubble",
                          "uiLabel",
                          "tagText",
                        ],
                        additionalProperties: false,
                      },
                    },
                  },
                  required: ["sceneId", "beatCopies"],
                  additionalProperties: false,
                },
              },
            },
            required: ["plans"],
            additionalProperties: false,
          },
        },
      },
    });

    const rawContent = response.choices[0]?.message?.content;
    if (typeof rawContent !== "string" || !rawContent.trim()) {
      return buildFallbackBeatCopyPlans(input.beatPlans);
    }

    const parsed = JSON.parse(rawContent) as { plans?: unknown[] };
    if (!Array.isArray(parsed.plans)) return buildFallbackBeatCopyPlans(input.beatPlans);

    return input.beatPlans.map(plan => {
      const match = parsed.plans?.find(candidate => {
        if (!candidate || typeof candidate !== "object") return false;
        return (candidate as Record<string, unknown>).sceneId === plan.sceneId;
      }) as Record<string, unknown> | undefined;

      const copies = Array.isArray(match?.beatCopies) ? match.beatCopies : [];
      return {
        sceneId: plan.sceneId,
        beatCopies: plan.beats.map((beat, index) => {
          const copy = copies.find(candidate => {
            if (!candidate || typeof candidate !== "object") return false;
            return (candidate as Record<string, unknown>).beatId === beat.beatId;
          });
          return normalizeBeatCopy(copy, beat.beatId, index);
        }),
      };
    });
  } catch (err) {
    console.warn("[beatCopy] Generation failed, using fallback beat copy:", err);
    return buildFallbackBeatCopyPlans(input.beatPlans);
  }
}

export async function writeBeatCopyMetadata(
  jobId: number,
  beatCopyPlans: BeatCopyPlan[]
): Promise<string> {
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  const outputPath = path.join(OUTPUT_DIR, `job_${jobId}_beat_copy.json`);
  await fs.writeFile(outputPath, `${JSON.stringify(beatCopyPlans, null, 2)}\n`, "utf-8");
  return outputPath;
}
