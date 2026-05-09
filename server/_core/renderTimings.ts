import fs from "fs/promises";
import path from "path";

const OUTPUT_DIR = path.resolve(process.cwd(), "output", "render-metadata");

export type RenderSceneTiming = {
  sceneId: number;
  durationSeconds?: number;
  ttsMs: number;
  mediaMs: number;
  posterFrameExtractionMs: number;
  htmlGenerationMs: number;
  frameCaptureMs: number;
  screenshotCount: number;
  ffmpegMs: number;
};

export type RenderTimingMetadata = {
  jobId: number;
  startedAt: string;
  totalMs: number;
  visualStrategyMs: number;
  directedScenesMs: number;
  beatPlansMs: number;
  mediaNeedsMs: number;
  mediaSelectionPreviewMs: number;
  beatCopyMs: number;
  llmPlanningMs: number;
  ttsMs: number;
  mediaMs: number;
  posterFrameExtractionMs: number;
  htmlGenerationMs: number;
  frameCaptureMs: number;
  screenshotCount: number;
  ffmpegMs: number;
  finalConcatMs: number;
  metadataWritingMs: number;
  scenes: RenderSceneTiming[];
  renderConfig: {
    fps?: number;
    format?: "16:9" | "9:16" | "1:1";
    width?: number;
    height?: number;
    frameCaptureMode: "sequential-puppeteer-screenshots";
    browserLifecycle: "new-browser-per-scene";
    ffmpegPreset?: string;
    useMediaSelectionPlan?: boolean;
    useBeatRendering?: boolean;
    useBrandedOutro?: boolean;
  };
  notes: string[];
};

export function createRenderTimingMetadata(jobId: number): RenderTimingMetadata {
  return {
    jobId,
    startedAt: new Date().toISOString(),
    totalMs: 0,
    visualStrategyMs: 0,
    directedScenesMs: 0,
    beatPlansMs: 0,
    mediaNeedsMs: 0,
    mediaSelectionPreviewMs: 0,
    beatCopyMs: 0,
    llmPlanningMs: 0,
    ttsMs: 0,
    mediaMs: 0,
    posterFrameExtractionMs: 0,
    htmlGenerationMs: 0,
    frameCaptureMs: 0,
    screenshotCount: 0,
    ffmpegMs: 0,
    finalConcatMs: 0,
    metadataWritingMs: 0,
    scenes: [],
    renderConfig: {
      frameCaptureMode: "sequential-puppeteer-screenshots",
      browserLifecycle: "new-browser-per-scene",
    },
    notes: [],
  };
}

export function nowMs(): number {
  return Number(process.hrtime.bigint() / BigInt(1000000));
}

export function elapsedMs(startMs: number): number {
  return Math.max(0, nowMs() - startMs);
}

export function getOrCreateSceneTiming(metadata: RenderTimingMetadata, sceneId: number): RenderSceneTiming {
  let timing = metadata.scenes.find(scene => scene.sceneId === sceneId);
  if (!timing) {
    timing = {
      sceneId,
      ttsMs: 0,
      mediaMs: 0,
      posterFrameExtractionMs: 0,
      htmlGenerationMs: 0,
      frameCaptureMs: 0,
      screenshotCount: 0,
      ffmpegMs: 0,
    };
    metadata.scenes.push(timing);
  }
  return timing;
}

export async function writeRenderTimingMetadata(metadata: RenderTimingMetadata): Promise<string> {
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  const outputPath = path.join(OUTPUT_DIR, `job_${metadata.jobId}_timings.json`);
  const start = nowMs();
  await fs.writeFile(outputPath, `${JSON.stringify(metadata, null, 2)}\n`, "utf-8");
  metadata.metadataWritingMs += elapsedMs(start);
  await fs.writeFile(outputPath, `${JSON.stringify(metadata, null, 2)}\n`, "utf-8");
  return outputPath;
}
