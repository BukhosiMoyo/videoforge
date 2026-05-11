import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { invokeLLM } from "./llm.js";
import type { ProjectVideoContext } from "./projectContext.js";
import {
  formatProjectContextForPrompt,
  getProjectThemeBias,
  getProjectVisualGuidance,
} from "./projectContext.js";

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
  projectContext?: ProjectVideoContext;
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
  const context = input.projectContext;
  const audienceFallback = input.targetAudience || context?.neutralAudienceFallback || "the intended viewers for this project";
  const goalFallback = input.conversionGoal || context?.neutralGoalFallback || "help viewers understand the topic and choose a clear next step";
  const visualFallback = context
    ? [getProjectVisualGuidance(context), "branded motion accents", "clear supporting overlays"]
    : ["project-relevant real-world context", "branded motion accents", "clear supporting overlays"];

  return {
    videoArc: typeof record.videoArc === "string" && record.videoArc.trim()
      ? record.videoArc.trim()
      : `Guide ${audienceFallback} from context to a clear next step.`,
    pacing,
    visualLanguage: normalizeStringArray(record.visualLanguage, visualFallback),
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
      : audienceFallback,
    conversionGoal: typeof record.conversionGoal === "string" && record.conversionGoal.trim()
      ? record.conversionGoal.trim()
      : goalFallback,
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
  const contextBlock = input.projectContext
    ? formatProjectContextForPrompt(input.projectContext)
    : [
      `Project: ${input.projectName || "VideoForge project"}`,
      `Website: ${input.websiteUrl || "(none)"}`,
      `Brand tone: ${input.tone || "professional"}`,
      `Target audience: ${input.targetAudience || "the intended viewers for this project"}`,
      `Primary goal: ${input.conversionGoal || "help viewers understand the topic and choose a clear next step"}`,
      "Industry guidance: Use neutral commercial language. Do not assume an agency, lead-generation funnel, or consultation model unless project details support it.",
    ].join("\n");
  const visualGuidance = input.projectContext
    ? getProjectVisualGuidance(input.projectContext)
    : "Use grounded project-relevant visuals, clear explanations, and tasteful brand motion.";
  const themeBias = input.projectContext
    ? getProjectThemeBias(input.projectContext)
    : "Prefer minimal, educational, or cinematic themes when unsure.";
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

${contextBlock}

Video title: ${input.videoTitle}
Website: ${input.websiteUrl || "(none)"}
Brand primary: ${input.brandPrimary || "(not set)"}
Brand secondary: ${input.brandSecondary || "(not set)"}
Visual guidance: ${visualGuidance}
Theme bias: ${themeBias}
Do not use agency, lead-generation, or consultation-funnel assumptions unless the project context explicitly supports them.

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
