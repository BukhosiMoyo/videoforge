import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { invokeLLM } from "./llm.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROMPT_PATH = path.join(__dirname, "../prompts/video/visual-strategy.md");
const OUTPUT_DIR = path.resolve(process.cwd(), "output", "render-metadata");

export type VisualStrategy = {
  videoArc: string;
  pacing: "calm" | "balanced" | "high-energy";
  visualLanguage: string[];
  avoid: string[];
  brandTone: string;
  targetAudience: string;
  conversionGoal: string;
  introStyle?: string;
  outroStyle?: string;
};

export type VisualStrategySceneInput = {
  position: number;
  title: string;
  narration: string;
  visualNotes?: string | null;
  durationSeconds?: number | null;
};

export type GenerateVisualStrategyInput = {
  projectName?: string;
  videoTitle: string;
  websiteUrl?: string;
  brandPrimary?: string;
  brandSecondary?: string;
  tone?: string | null;
  targetAudience?: string | null;
  conversionGoal?: string | null;
  scenes: VisualStrategySceneInput[];
};

function normalizeStringArray(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback;
  const strings = value
    .filter((item): item is string => typeof item === "string")
    .map(item => item.trim())
    .filter(Boolean);
  return strings.length ? strings.slice(0, 8) : fallback;
}

function normalizeVisualStrategy(value: unknown, input: GenerateVisualStrategyInput): VisualStrategy {
  const record = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const pacing = record.pacing === "calm" || record.pacing === "high-energy" ? record.pacing : "balanced";

  return {
    videoArc: typeof record.videoArc === "string" && record.videoArc.trim()
      ? record.videoArc.trim()
      : `Guide ${input.targetAudience || "the audience"} from problem awareness to a clear next step.`,
    pacing,
    visualLanguage: normalizeStringArray(record.visualLanguage, [
      "real business context",
      "branded motion accents",
      "clear UI-inspired overlays",
    ]),
    avoid: normalizeStringArray(record.avoid, [
      "slide-deck layouts",
      "repeated stock-office imagery",
      "visible production labels",
    ]),
    brandTone: typeof record.brandTone === "string" && record.brandTone.trim()
      ? record.brandTone.trim()
      : input.tone || "professional",
    targetAudience: typeof record.targetAudience === "string" && record.targetAudience.trim()
      ? record.targetAudience.trim()
      : input.targetAudience || "business owners and decision makers",
    conversionGoal: typeof record.conversionGoal === "string" && record.conversionGoal.trim()
      ? record.conversionGoal.trim()
      : input.conversionGoal || "book a consultation",
    introStyle: typeof record.introStyle === "string" && record.introStyle.trim()
      ? record.introStyle.trim()
      : undefined,
    outroStyle: typeof record.outroStyle === "string" && record.outroStyle.trim()
      ? record.outroStyle.trim()
      : undefined,
  };
}

function buildFallbackVisualStrategy(input: GenerateVisualStrategyInput): VisualStrategy {
  return normalizeVisualStrategy({}, input);
}

async function loadPrompt(): Promise<string> {
  return fs.readFile(PROMPT_PATH, "utf-8");
}

export async function generateVisualStrategy(input: GenerateVisualStrategyInput): Promise<VisualStrategy> {
  const prompt = await loadPrompt();
  const sceneBrief = input.scenes
    .map(scene => [
      `Beat ${scene.position + 1}: ${scene.title}`,
      `Narration: ${scene.narration}`,
      scene.visualNotes ? `Visual notes: ${scene.visualNotes}` : null,
      scene.durationSeconds ? `Estimated duration: ${scene.durationSeconds.toFixed(1)}s` : null,
    ].filter(Boolean).join("\n"))
    .join("\n\n");

  try {
    const response = await invokeLLM({
      messages: [
        { role: "system", content: prompt },
        {
          role: "user",
          content: `Create a VisualStrategy for this VideoForge render.

Project: ${input.projectName || "VideoForge project"}
Video title: ${input.videoTitle}
Website: ${input.websiteUrl || "(none)"}
Brand primary: ${input.brandPrimary || "(not set)"}
Brand secondary: ${input.brandSecondary || "(not set)"}
Brand tone: ${input.tone || "professional"}
Target audience: ${input.targetAudience || "business owners and decision makers"}
Conversion goal: ${input.conversionGoal || "book a consultation"}

Script scenes:

${sceneBrief}`,
        },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "visual_strategy",
          strict: true,
          schema: {
            type: "object",
            properties: {
              videoArc: { type: "string" },
              pacing: { type: "string", enum: ["calm", "balanced", "high-energy"] },
              visualLanguage: {
                type: "array",
                items: { type: "string" },
              },
              avoid: {
                type: "array",
                items: { type: "string" },
              },
              brandTone: { type: "string" },
              targetAudience: { type: "string" },
              conversionGoal: { type: "string" },
              introStyle: { type: "string" },
              outroStyle: { type: "string" },
            },
            required: [
              "videoArc",
              "pacing",
              "visualLanguage",
              "avoid",
              "brandTone",
              "targetAudience",
              "conversionGoal",
              "introStyle",
              "outroStyle",
            ],
            additionalProperties: false,
          },
        },
      },
    });

    const rawContent = response.choices[0]?.message?.content;
    if (typeof rawContent !== "string" || !rawContent.trim()) {
      return buildFallbackVisualStrategy(input);
    }

    return normalizeVisualStrategy(JSON.parse(rawContent), input);
  } catch (err) {
    console.warn("[visualStrategy] Generation failed, using fallback strategy:", err);
    return buildFallbackVisualStrategy(input);
  }
}

export async function writeVisualStrategyMetadata(
  jobId: number,
  strategy: VisualStrategy
): Promise<string> {
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  const outputPath = path.join(OUTPUT_DIR, `job_${jobId}_visual_strategy.json`);
  await fs.writeFile(outputPath, `${JSON.stringify(strategy, null, 2)}\n`, "utf-8");
  return outputPath;
}

