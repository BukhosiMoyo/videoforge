import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { invokeLLM } from "./llm.js";
import type { SceneMemory } from "./sceneMemory.js";
import type { VisualStrategy } from "./visualStrategy.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROMPT_PATH = path.join(__dirname, "../prompts/video/directed-scenes.md");
const OUTPUT_DIR = path.resolve(process.cwd(), "output", "render-metadata");

export type DirectedScene = {
  sceneId: number;
  position: number;
  purpose: string;
  emotion: string;
  narration: string;
  durationSeconds: number | null;
  layoutIntent: string;
  mediaStrategy: string;
  motionStyle: string;
  visualPattern: string;
  avoidRepeating: string[];
  memoryUpdate: {
    layoutIntent: string;
    mediaQuery?: string;
    motionStyle: string;
    visualPattern: string;
    summary: string;
  };
};

export type GenerateDirectedScenesInput = {
  videoTitle: string;
  scenes: {
    id: number;
    position: number;
    title: string;
    narration: string;
    visualNotes?: string | null;
    durationSeconds?: number | null;
  }[];
  visualStrategy: VisualStrategy;
  sceneMemory: SceneMemory;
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

function normalizeString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function normalizeStringArray(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback;
  const strings = value
    .filter((item): item is string => typeof item === "string")
    .map(item => item.trim())
    .filter(Boolean);
  return strings.length ? strings.slice(0, 8) : fallback;
}

function normalizeDirectedScene(value: unknown, inputScene: GenerateDirectedScenesInput["scenes"][number]): DirectedScene {
  const record = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const memoryUpdate = record.memoryUpdate && typeof record.memoryUpdate === "object"
    ? record.memoryUpdate as Record<string, unknown>
    : {};

  const layoutIntent = normalizeString(
    record.layoutIntent,
    "asymmetrical branded composition that avoids a centered slide layout"
  );
  const motionStyle = normalizeString(
    record.motionStyle,
    "subtle CSS-friendly push-in with layered reveal motion"
  );
  const visualPattern = normalizeString(
    record.visualPattern,
    "branded narrative composition"
  );
  const mediaStrategy = normalizeString(
    record.mediaStrategy,
    inputScene.visualNotes || "use specific, non-generic business context that supports the narration"
  );

  return {
    sceneId: typeof record.sceneId === "number" ? record.sceneId : inputScene.id,
    position: typeof record.position === "number" ? record.position : inputScene.position,
    purpose: normalizeString(
      record.purpose,
      `Advance the video's argument through ${inputScene.title}.`
    ),
    emotion: normalizeString(record.emotion, "confident clarity"),
    narration: inputScene.narration,
    durationSeconds: typeof record.durationSeconds === "number"
      ? record.durationSeconds
      : inputScene.durationSeconds ?? null,
    layoutIntent,
    mediaStrategy,
    motionStyle,
    visualPattern,
    avoidRepeating: normalizeStringArray(record.avoidRepeating, [
      "centered title over full-screen stock image",
      "generic office footage",
      "simple fade-only motion",
    ]),
    memoryUpdate: {
      layoutIntent: normalizeString(memoryUpdate.layoutIntent, layoutIntent),
      mediaQuery: typeof memoryUpdate.mediaQuery === "string" && memoryUpdate.mediaQuery.trim()
        ? memoryUpdate.mediaQuery.trim()
        : undefined,
      motionStyle: normalizeString(memoryUpdate.motionStyle, motionStyle),
      visualPattern: normalizeString(memoryUpdate.visualPattern, visualPattern),
      summary: normalizeString(
        memoryUpdate.summary,
        `${layoutIntent}; ${mediaStrategy}; ${motionStyle}`
      ),
    },
  };
}

function buildFallbackDirectedScenes(input: GenerateDirectedScenesInput): DirectedScene[] {
  return input.scenes.map(scene => normalizeDirectedScene({}, scene));
}

async function loadPrompt(): Promise<string> {
  return fs.readFile(PROMPT_PATH, "utf-8");
}

export async function generateDirectedScenes(input: GenerateDirectedScenesInput): Promise<DirectedScene[]> {
  const prompt = await loadPrompt();

  try {
    const response = await invokeLLM({
      messages: [
        { role: "system", content: prompt },
        {
          role: "user",
          content: `Create directed scene planning objects for this VideoForge render.

Video title: ${input.videoTitle}

Brand:
${JSON.stringify(input.brand, null, 2)}

VisualStrategy:
${JSON.stringify(input.visualStrategy, null, 2)}

Current SceneMemory:
${JSON.stringify(input.sceneMemory, null, 2)}

Script scenes:
${JSON.stringify(input.scenes, null, 2)}

Return one DirectedScene for every script scene. Keep narration unchanged.`,
        },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "directed_scenes",
          strict: true,
          schema: {
            type: "object",
            properties: {
              scenes: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    sceneId: { type: "integer" },
                    position: { type: "integer" },
                    purpose: { type: "string" },
                    emotion: { type: "string" },
                    narration: { type: "string" },
                    durationSeconds: { type: ["number", "null"] },
                    layoutIntent: { type: "string" },
                    mediaStrategy: { type: "string" },
                    motionStyle: { type: "string" },
                    visualPattern: { type: "string" },
                    avoidRepeating: {
                      type: "array",
                      items: { type: "string" },
                    },
                    memoryUpdate: {
                      type: "object",
                      properties: {
                        layoutIntent: { type: "string" },
                        mediaQuery: { type: "string" },
                        motionStyle: { type: "string" },
                        visualPattern: { type: "string" },
                        summary: { type: "string" },
                      },
                      required: [
                        "layoutIntent",
                        "mediaQuery",
                        "motionStyle",
                        "visualPattern",
                        "summary",
                      ],
                      additionalProperties: false,
                    },
                  },
                  required: [
                    "sceneId",
                    "position",
                    "purpose",
                    "emotion",
                    "narration",
                    "durationSeconds",
                    "layoutIntent",
                    "mediaStrategy",
                    "motionStyle",
                    "visualPattern",
                    "avoidRepeating",
                    "memoryUpdate",
                  ],
                  additionalProperties: false,
                },
              },
            },
            required: ["scenes"],
            additionalProperties: false,
          },
        },
      },
    });

    const rawContent = response.choices[0]?.message?.content;
    if (typeof rawContent !== "string" || !rawContent.trim()) {
      return buildFallbackDirectedScenes(input);
    }

    const parsed = JSON.parse(rawContent) as { scenes?: unknown[] };
    if (!Array.isArray(parsed.scenes)) return buildFallbackDirectedScenes(input);

    return input.scenes.map(scene => {
      const match = parsed.scenes?.find(candidate => {
        if (!candidate || typeof candidate !== "object") return false;
        const record = candidate as Record<string, unknown>;
        return record.sceneId === scene.id || record.position === scene.position;
      });
      return normalizeDirectedScene(match, scene);
    });
  } catch (err) {
    console.warn("[directedScenes] Generation failed, using fallback directed scenes:", err);
    return buildFallbackDirectedScenes(input);
  }
}

export async function writeDirectedScenesMetadata(
  jobId: number,
  directedScenes: DirectedScene[]
): Promise<string> {
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  const outputPath = path.join(OUTPUT_DIR, `job_${jobId}_directed_scenes.json`);
  await fs.writeFile(outputPath, `${JSON.stringify(directedScenes, null, 2)}\n`, "utf-8");
  return outputPath;
}

