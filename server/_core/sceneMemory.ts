import fs from "fs/promises";
import path from "path";

const OUTPUT_DIR = path.resolve(process.cwd(), "output", "render-metadata");

export type SceneMemorySummary = {
  sceneId: number;
  position: number;
  layout: string;
  media: string;
  motion: string;
  dominantColors: string[];
  summary: string;
};

export type SceneMemory = {
  usedLayoutIntents: string[];
  usedMediaQueries: string[];
  usedMediaProviderIds: string[];
  usedMotionStyles: string[];
  usedVisualPatterns: string[];
  sceneSummaries: SceneMemorySummary[];
};

export type SceneMemoryUpdate = Partial<{
  layoutIntent: string;
  mediaQuery: string;
  mediaProviderId: string;
  motionStyle: string;
  visualPattern: string;
  sceneSummary: SceneMemorySummary;
}>;

function addUnique(target: string[], value?: string): void {
  const normalized = value?.trim();
  if (!normalized || target.includes(normalized)) return;
  target.push(normalized);
}

export function createEmptySceneMemory(): SceneMemory {
  return {
    usedLayoutIntents: [],
    usedMediaQueries: [],
    usedMediaProviderIds: [],
    usedMotionStyles: [],
    usedVisualPatterns: [],
    sceneSummaries: [],
  };
}

export function updateSceneMemory(memory: SceneMemory, update: SceneMemoryUpdate): SceneMemory {
  addUnique(memory.usedLayoutIntents, update.layoutIntent);
  addUnique(memory.usedMediaQueries, update.mediaQuery);
  addUnique(memory.usedMediaProviderIds, update.mediaProviderId);
  addUnique(memory.usedMotionStyles, update.motionStyle);
  addUnique(memory.usedVisualPatterns, update.visualPattern);

  if (update.sceneSummary) {
    const index = memory.sceneSummaries.findIndex(
      summary => summary.sceneId === update.sceneSummary?.sceneId
    );
    if (index >= 0) {
      memory.sceneSummaries[index] = update.sceneSummary;
    } else {
      memory.sceneSummaries.push(update.sceneSummary);
    }
    memory.sceneSummaries.sort((a, b) => a.position - b.position);
  }

  return memory;
}

export function updateSceneMemoryFromPlannedScene(
  memory: SceneMemory,
  summary: SceneMemorySummary,
  update: Omit<SceneMemoryUpdate, "sceneSummary"> = {}
): SceneMemory {
  return updateSceneMemory(memory, { ...update, sceneSummary: summary });
}

export function updateSceneMemoryFromRenderedScene(
  memory: SceneMemory,
  summary: SceneMemorySummary,
  update: Omit<SceneMemoryUpdate, "sceneSummary"> = {}
): SceneMemory {
  return updateSceneMemory(memory, { ...update, sceneSummary: summary });
}

export async function writeSceneMemoryMetadata(
  jobId: number,
  memory: SceneMemory
): Promise<string> {
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  const outputPath = path.join(OUTPUT_DIR, `job_${jobId}_scene_memory.json`);
  await fs.writeFile(outputPath, `${JSON.stringify(memory, null, 2)}\n`, "utf-8");
  return outputPath;
}

