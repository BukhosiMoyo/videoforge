/**
 * Render Pipeline Controller
 * 
 * Manages render jobs: triggers real video rendering (animated HTML or presenter mode),
 * updates progress in the database, and creates video library entries on completion.
 */

import { inArray, eq } from "drizzle-orm";
import { renderJobs, videos, type ProjectMediaAsset } from "../../drizzle/schema";
import {
  updateRenderJob,
  createVideo,
  getRenderJobById,
  getScriptById,
  getScenesByScript,
  getRoadmapPagesByProject,
  updateRoadmapPage,
  getDb,
} from "../db";
import { renderAnimatedVideo, renderPresenterVideo, type RenderOptions, type Scene } from "./videoRenderer";
import type { VideoTheme } from "./sceneHtmlGenerator";
import { generateVisualStrategy, writeVisualStrategyMetadata, type VisualStrategy } from "./visualStrategy.js";
import {
  createEmptySceneMemory,
  updateSceneMemoryFromPlannedScene,
  writeSceneMemoryMetadata,
  type SceneMemory,
} from "./sceneMemory.js";
import { generateDirectedScenes, writeDirectedScenesMetadata } from "./directedScenes.js";
import { selectMusicForStrategy, type BackgroundMusicPlan } from "./backgroundMusic.js";
import { writeMusicMetadata } from "./musicMetadata.js";
import { generateBeatPlans, writeBeatPlansMetadata, type BeatPlan } from "./beatPlans.js";
import { generateBeatCopyPlans, writeBeatCopyMetadata, type BeatCopyPlan } from "./beatCopy.js";
import { generateMediaNeeds, writeMediaNeedsMetadata } from "./mediaNeeds.js";
import { buildProjectVideoContext, type ProjectVideoContext } from "./projectContext.js";
import {
  createEmptyMediaSelectionMemory,
  createMediaSelectionPlanFromNeeds,
  previewSelectMediaForPlan,
  type SelectedMediaAsset,
  writeMediaSelectionPlanMetadata,
} from "./mediaSelectionPlan.js";
import { normalizeSocialLinks, type BrandIdentity } from "./brandIdentity.js";
import { discoverWebsiteLogoUrl } from "./websiteBrandAssets.js";
import {
  createRenderTimingMetadata,
  elapsedMs,
  nowMs,
  writeRenderTimingMetadata,
  type RenderTimingMetadata,
} from "./renderTimings.js";
import { getStockMediaTiming, resetStockMediaTiming } from "./stockMedia.js";

// Track active renders to avoid duplicate processing
const activeRenders = new Set<number>();

function normalizeLocalMediaAssetIds(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value
    .map(item => typeof item === "number" ? item : Number.parseInt(String(item), 10))
    .filter((item, index, all) => Number.isFinite(item) && item > 0 && all.indexOf(item) === index);
}

function buildLocalSelectedMediaAssets(scenes: Scene[], assets: ProjectMediaAsset[]): SelectedMediaAsset[] {
  if (assets.length === 0) return [];
  return scenes.map((scene, index) => {
    const asset = assets[index % assets.length];
    return {
      needId: `local-${asset.id}-scene-${scene.id}`,
      sceneId: scene.id,
      role: "primary",
      provider: "local",
      providerId: String(asset.id),
      type: asset.type === "video" ? "video" : "photo",
      query: asset.originalName,
      localPath: asset.localPath,
      posterPath: asset.posterPath ?? undefined,
      sourceUrl: `local://project-media/${asset.id}`,
      photographer: "Local upload",
      attribution: "Local media",
      safeZone: "center",
      compositionNeed: "Use as the primary scene media without covering aligned text.",
      score: 100,
      scoreReasons: ["Selected local project media"],
    };
  });
}

/**
 * Start the real render pipeline for a job.
 * This replaces the old simulation with actual video generation.
 */
export async function simulateRenderJobProgress(jobId: number, startProgress: number = 0): Promise<void> {
  if (activeRenders.has(jobId)) return;
  activeRenders.add(jobId);

  try {
    const job = await getRenderJobById(jobId);
    if (!job) {
      console.error(`[render] Job ${jobId} not found`);
      activeRenders.delete(jobId);
      return;
    }

    // Mark as rendering
    await updateRenderJob(jobId, {
      status: "rendering",
      progress: 5,
      currentStage: "analyzing",
      stageMessage: "Preparing render pipeline...",
      startedAt: job.startedAt || new Date(),
    });

    // Get script and scenes
    const script = await getScriptById(job.scriptId);
    if (!script) {
      await updateRenderJob(jobId, {
        status: "failed",
        errorMessage: "Script not found",
        currentStage: "queued",
        stageMessage: "Failed: script not found",
      });
      activeRenders.delete(jobId);
      return;
    }

    const rawScenes = await getScenesByScript(job.scriptId);
    if (!rawScenes || rawScenes.length === 0) {
      await updateRenderJob(jobId, {
        status: "failed",
        errorMessage: "No scenes found in script",
        currentStage: "queued",
        stageMessage: "Failed: no scenes in script",
      });
      activeRenders.delete(jobId);
      return;
    }

    const scenes: Scene[] = rawScenes.map(s => ({
      id: s.id,
      title: s.title || "Untitled Scene",
      narration: s.narration,
      visualNotes: s.visualNotes,
      position: s.position,
      durationSeconds: s.durationEstimate,
    }));

    // Get project info for branding
    let projectName: string | undefined;
    let brandPrimary: string | undefined;
    let brandSecondary: string | undefined;
    let brandBackground: string | undefined;
    let brandIdentity: BrandIdentity | undefined;
    let presenterImagePath: string | null = null;
    let videoTitle: string | undefined;
    let theme: VideoTheme = "auto";
    let websiteUrl: string | undefined;
    let projectTone: string | null | undefined;
    let targetAudience: string | null | undefined;
    let conversionGoal: string | null | undefined;
    let projectContext: ProjectVideoContext | undefined;
    let visualStrategy: VisualStrategy | null = null;
    let sceneMemory: SceneMemory = createEmptySceneMemory();
    let localSelectedMediaAssetsForRender: SelectedMediaAsset[] = [];
    let selectedMediaAssetsForRender: SelectedMediaAsset[] = [];
    let beatPlansForRender: BeatPlan[] = [];
    let beatCopyPlansForRender: BeatCopyPlan[] = [];
    const timings: RenderTimingMetadata = createRenderTimingMetadata(job.id);

    try {
      const { getProjectById } = await import("../db");
      const project = await getProjectById(job.projectId);
      if (project) {
        projectContext = await buildProjectVideoContext(job.projectId, job.userId).catch(() => undefined);
        projectName = project.name;
        brandPrimary = project.brandPrimary ?? undefined;
        brandSecondary = project.brandSecondary ?? undefined;
        brandBackground = project.brandBackground ?? undefined;
        websiteUrl = (project as any).websiteUrl ?? undefined;
        projectTone = project.tone;
        targetAudience = project.targetAudience;
        conversionGoal = project.conversionGoal;
        const logoUrl = project.logoUrl ?? await discoverWebsiteLogoUrl(project.websiteUrl).catch(() => undefined);
        brandIdentity = {
          brandName: project.name,
          logoUrl: logoUrl ?? undefined,
          websiteUrl: project.websiteUrl ?? undefined,
          socialLinks: normalizeSocialLinks(project.socialLinks),
          primaryColor: project.brandPrimary ?? undefined,
          secondaryColor: project.brandSecondary ?? undefined,
          backgroundColor: project.brandBackground ?? undefined,
          ctaText: project.ctaText ?? undefined,
          contactPhone: project.name.toLowerCase().includes("symaxx") ? "+27 68 580 6084" : undefined,
        };
      }
    } catch (_) { /* best effort */ }

    // Resolve theme and videoTitle
    videoTitle = script.title || `Video #${job.id}`;
    theme = ((job as any).theme as VideoTheme) || "auto";
    if ((job as any).websiteUrl) websiteUrl = (job as any).websiteUrl;

    try {
      const localMediaAssetIds = normalizeLocalMediaAssetIds(job.localMediaAssetIds);
      if (localMediaAssetIds.length > 0) {
        const { getProjectMediaAssetsByIds } = await import("../db");
        const localAssets = await getProjectMediaAssetsByIds(localMediaAssetIds, job.userId, job.projectId);
        localSelectedMediaAssetsForRender = buildLocalSelectedMediaAssets(scenes, localAssets);
        selectedMediaAssetsForRender = localSelectedMediaAssetsForRender;
        if (localSelectedMediaAssetsForRender.length > 0) {
          console.log(`[localMedia] Job ${job.id} using ${localAssets.length} selected local media asset(s).`);
        }
      }
    } catch (err) {
      console.warn(`[localMedia] Job ${job.id} local media selection skipped:`, err);
    }

    try {
      const metadataStart = nowMs();
      const sceneMemoryPath = await writeSceneMemoryMetadata(job.id, sceneMemory);
      timings.metadataWritingMs += elapsedMs(metadataStart);
      console.log(`[sceneMemory] Job ${job.id} initialized: ${JSON.stringify(sceneMemory)}`);
      console.log(`[sceneMemory] Job ${job.id} metadata written to ${sceneMemoryPath}`);
    } catch (err) {
      console.warn(`[sceneMemory] Job ${job.id} metadata skipped:`, err);
    }

    try {
      const visualStrategyStart = nowMs();
      visualStrategy = await generateVisualStrategy({
        projectName,
        videoTitle,
        websiteUrl,
        brandPrimary,
        brandSecondary,
        tone: projectTone,
        targetAudience,
        conversionGoal,
        scenes,
        projectContext,
      });
      timings.visualStrategyMs += elapsedMs(visualStrategyStart);
      timings.llmPlanningMs += timings.visualStrategyMs;
      const metadataStart = nowMs();
      const visualStrategyPath = await writeVisualStrategyMetadata(job.id, visualStrategy);
      timings.metadataWritingMs += elapsedMs(metadataStart);
      console.log(`[visualStrategy] Job ${job.id} strategy: ${JSON.stringify(visualStrategy)}`);
      console.log(`[visualStrategy] Job ${job.id} metadata written to ${visualStrategyPath}`);
    } catch (err) {
      console.warn(`[visualStrategy] Job ${job.id} strategy metadata skipped:`, err);
    }

    let backgroundMusic: BackgroundMusicPlan | null = null;
    if (visualStrategy) {
      try {
        const musicStart = nowMs();
        backgroundMusic = await selectMusicForStrategy(visualStrategy, `${job.projectId}:${job.id}:${script.title ?? ""}`);
        const metadataStart = nowMs();
        const musicMetadataPath = await writeMusicMetadata(job.id, {
          enabled: !!backgroundMusic,
          trackId: backgroundMusic?.track.id,
          trackTitle: backgroundMusic?.track.title,
          mood: backgroundMusic?.track.mood,
          volume: backgroundMusic?.volume,
          fadeInSeconds: backgroundMusic?.fadeInSeconds,
          fadeOutSeconds: backgroundMusic?.fadeOutSeconds,
          loop: backgroundMusic?.loop,
          fallbackReason: backgroundMusic ? null : "No suitable track found or missing file.",
        });
        timings.metadataWritingMs += elapsedMs(metadataStart);
        console.log(`[music] Job ${job.id} selected track: ${backgroundMusic?.track.title || "None"}`);
        console.log(`[music] Job ${job.id} metadata written to ${musicMetadataPath}`);
      } catch (err) {
        console.warn(`[music] Job ${job.id} selection skipped:`, err);
      }

      try {
        const directedScenesStart = nowMs();
        const directedScenes = await generateDirectedScenes({
          videoTitle,
          scenes,
          visualStrategy,
          sceneMemory,
          brand: {
            projectName,
            brandPrimary,
            brandSecondary,
            websiteUrl,
            tone: projectTone ?? undefined,
            targetAudience: targetAudience ?? undefined,
            conversionGoal: conversionGoal ?? undefined,
          },
        });
        timings.directedScenesMs += elapsedMs(directedScenesStart);
        timings.llmPlanningMs += timings.directedScenesMs;
        const directedMetadataStart = nowMs();
        const directedScenesPath = await writeDirectedScenesMetadata(job.id, directedScenes);
        timings.metadataWritingMs += elapsedMs(directedMetadataStart);
        for (const directedScene of directedScenes) {
          sceneMemory = updateSceneMemoryFromPlannedScene(
            sceneMemory,
            {
              sceneId: directedScene.sceneId,
              position: directedScene.position,
              layout: directedScene.layoutIntent,
              media: directedScene.mediaStrategy,
              motion: directedScene.motionStyle,
              dominantColors: [brandPrimary, brandSecondary].filter((color): color is string => Boolean(color)),
              summary: directedScene.memoryUpdate.summary,
            },
            {
              layoutIntent: directedScene.memoryUpdate.layoutIntent,
              mediaQuery: directedScene.memoryUpdate.mediaQuery,
              motionStyle: directedScene.memoryUpdate.motionStyle,
              visualPattern: directedScene.memoryUpdate.visualPattern,
            }
          );
        }
        const sceneMemoryMetadataStart = nowMs();
        const updatedSceneMemoryPath = await writeSceneMemoryMetadata(job.id, sceneMemory);
        timings.metadataWritingMs += elapsedMs(sceneMemoryMetadataStart);
        console.log(`[directedScenes] Job ${job.id} metadata written to ${directedScenesPath}`);
        console.log(`[sceneMemory] Job ${job.id} updated metadata written to ${updatedSceneMemoryPath}`);

        try {
          const beatPlansStart = nowMs();
          const beatPlans = await generateBeatPlans({
            videoTitle,
            visualStrategy,
            sceneMemory,
            directedScenes,
            brand: {
              projectName,
              brandPrimary,
              brandSecondary,
              websiteUrl,
              tone: projectTone ?? undefined,
              targetAudience: targetAudience ?? undefined,
              conversionGoal: conversionGoal ?? undefined,
            },
          });
          timings.beatPlansMs += elapsedMs(beatPlansStart);
          timings.llmPlanningMs += timings.beatPlansMs;
          const beatPlansMetadataStart = nowMs();
          const beatPlansPath = await writeBeatPlansMetadata(job.id, beatPlans);
          timings.metadataWritingMs += elapsedMs(beatPlansMetadataStart);
          beatPlansForRender = beatPlans;
          console.log(`[beatPlans] Job ${job.id} metadata written to ${beatPlansPath}`);

          try {
            const beatCopyStart = nowMs();
            const beatCopyPlans = await generateBeatCopyPlans({
              videoTitle,
              visualStrategy,
              beatPlans,
              brand: {
                projectName,
                brandPrimary,
                brandSecondary,
                websiteUrl,
                tone: projectTone ?? undefined,
                targetAudience: targetAudience ?? undefined,
                conversionGoal: conversionGoal ?? undefined,
              },
            });
            timings.beatCopyMs += elapsedMs(beatCopyStart);
            timings.llmPlanningMs += timings.beatCopyMs;
            beatCopyPlansForRender = beatCopyPlans;
            const beatCopyMetadataStart = nowMs();
            const beatCopyPath = await writeBeatCopyMetadata(job.id, beatCopyPlans);
            timings.metadataWritingMs += elapsedMs(beatCopyMetadataStart);
            console.log(`[beatCopy] Job ${job.id} metadata written to ${beatCopyPath}`);
          } catch (err) {
            console.warn(`[beatCopy] Job ${job.id} metadata skipped:`, err);
          }

          try {
            const mediaNeedsStart = nowMs();
            const mediaNeedsPlan = await generateMediaNeeds({
              videoTitle,
              visualStrategy,
              sceneMemory,
              directedScenes,
              beatPlans,
              brand: {
                projectName,
                brandPrimary,
                brandSecondary,
                websiteUrl,
                tone: projectTone ?? undefined,
                targetAudience: targetAudience ?? undefined,
                conversionGoal: conversionGoal ?? undefined,
              },
            });
            timings.mediaNeedsMs += elapsedMs(mediaNeedsStart);
            timings.llmPlanningMs += timings.mediaNeedsMs;
            const mediaNeedsMetadataStart = nowMs();
            const mediaNeedsPath = await writeMediaNeedsMetadata(job.id, mediaNeedsPlan);
            timings.metadataWritingMs += elapsedMs(mediaNeedsMetadataStart);
            console.log(`[mediaNeeds] Job ${job.id} metadata written to ${mediaNeedsPath}`);

            try {
              const mediaSelectionPlan = createMediaSelectionPlanFromNeeds(
                mediaNeedsPlan,
                createEmptyMediaSelectionMemory()
              );
              resetStockMediaTiming();
              const previewStart = nowMs();
              const previewMediaSelectionPlan = await previewSelectMediaForPlan(mediaSelectionPlan, {
                format: (job.format || "16:9") as "16:9" | "9:16" | "1:1",
                maxNeedsPerScene: 2,
              });
              const previewStockTiming = getStockMediaTiming();
              timings.mediaSelectionPreviewMs += elapsedMs(previewStart);
              timings.mediaMs += timings.mediaSelectionPreviewMs;
              timings.posterFrameExtractionMs += previewStockTiming.posterFrameExtractionMs;
              const localSceneIds = new Set(localSelectedMediaAssetsForRender.map(asset => asset.sceneId));
              selectedMediaAssetsForRender = [
                ...localSelectedMediaAssetsForRender,
                ...previewMediaSelectionPlan.selectedAssets.filter(asset => !localSceneIds.has(asset.sceneId)),
              ];
              const mediaSelectionMetadataStart = nowMs();
              const mediaSelectionPath = await writeMediaSelectionPlanMetadata(job.id, previewMediaSelectionPlan);
              timings.metadataWritingMs += elapsedMs(mediaSelectionMetadataStart);
              console.log(`[mediaSelectionPlan] Job ${job.id} metadata written to ${mediaSelectionPath}`);
            } catch (err) {
              console.warn(`[mediaSelectionPlan] Job ${job.id} metadata skipped:`, err);
            }
          } catch (err) {
            console.warn(`[mediaNeeds] Job ${job.id} metadata skipped:`, err);
          }
        } catch (err) {
          console.warn(`[beatPlans] Job ${job.id} metadata skipped:`, err);
        }
      } catch (err) {
        console.warn(`[directedScenes] Job ${job.id} metadata skipped:`, err);
      }
    }

    // Get presenter image if applicable
    if (job.presenterId) {
      try {
        const { getPresenterProfileById } = await import("../db");
        const presenter = await getPresenterProfileById(job.presenterId);
        if (presenter?.localImagePath) presenterImagePath = presenter.localImagePath;
      } catch (_) { /* best effort */ }
    }

    // Build render options
    const renderOptions: RenderOptions = {
      jobId: job.id,
      projectId: job.projectId,
      scriptId: job.scriptId,
      scenes,
      voiceId: job.voiceId || "coral",
      voiceSpeed: job.voiceSpeed || 1.0,
      format: (job.format || "16:9") as "16:9" | "9:16" | "1:1",
      quality: (job.quality || "high") as "preview" | "draft" | "high",
      presenterImagePath,
      projectName,
      videoTitle,
      brandPrimary,
      brandSecondary,
      brandBackground,
      brandIdentity,
      theme,
      websiteUrl,
      selectedMediaAssets: selectedMediaAssetsForRender,
      beatPlans: beatPlansForRender,
      beatCopyPlans: beatCopyPlansForRender,
      timings,
      backgroundMusic: backgroundMusic || undefined,
      projectContext,
      onProgress: async (progress: number, stage: string, message: string) => {
        const stageMap: Record<string, string> = {
          synthesizing_voice: "synthesizing_voice",
          rendering_scenes: "rendering_scenes",
          encoding: "encoding",
          finalizing: "finalizing",
          complete: "complete",
        };
        const isRendererComplete = stage === "complete" || progress >= 100;
        const currentStage = isRendererComplete ? "finalizing" : stageMap[stage] || "rendering_scenes";
        try {
          await updateRenderJob(jobId, {
            progress: isRendererComplete ? 99 : Math.min(progress, 99),
            currentStage: currentStage as any,
            stageMessage: isRendererComplete ? "Creating video library entry..." : message,
          });
        } catch (_) { /* non-critical */ }
      },
    };

    // Execute the render
    console.log(`[render] Starting real render for job ${jobId} (${scenes.length} scenes, voice: ${renderOptions.voiceId})`);
    
    let result;
    if (presenterImagePath) {
      result = await renderPresenterVideo(renderOptions);
    } else {
      result = await renderAnimatedVideo(renderOptions);
    }

    // Create video library entry before the UI can show 100%.
    await createVideo({
      projectId: job.projectId,
      renderJobId: job.id,
      userId: job.userId,
      title: script.title || `Video #${job.id}`,
      format: (job.format ?? "16:9") as "16:9" | "9:16" | "1:1",
      durationSeconds: result.durationSeconds,
      fileSizeMb: result.fileSizeMb,
      localPath: result.outputPath,
      voiceId: job.voiceId ?? undefined,
    });

    // Mark job complete with output path only after the video record exists.
    await updateRenderJob(jobId, {
      status: "complete",
      progress: 100,
      currentStage: "complete",
      stageMessage: "Render complete!",
      completedAt: new Date(),
      outputPath: result.outputPath,
      durationSeconds: result.durationSeconds,
      fileSizeMb: result.fileSizeMb,
    });

    // Update roadmap page status if applicable
    try {
      const pages = await getRoadmapPagesByProject(job.projectId);
      if (script) {
        const matchedPage = pages.find(
          (p) => p.pageName && script.title && script.title.toLowerCase().includes(p.pageName.toLowerCase())
        );
        if (matchedPage) {
          await updateRoadmapPage(matchedPage.id, { renderStatus: "complete" });
        }
      }
    } catch (_) { /* roadmap update is best-effort */ }

    console.log(`[render] Job ${jobId} completed: ${result.outputPath} (${result.durationSeconds}s, ${result.fileSizeMb}MB)`);

  } catch (err: any) {
    console.error(`[render] Job ${jobId} failed:`, err);
    await updateRenderJob(jobId, {
      status: "failed",
      errorMessage: err.message || "Unknown render error",
      currentStage: "queued",
      stageMessage: `Failed: ${err.message || "Unknown error"}`,
    }).catch(() => {});
  } finally {
    activeRenders.delete(jobId);
  }
}

/**
 * Resume any queued or in-progress render jobs on server startup.
 */
export async function resumeRenderSimulations(): Promise<void> {
  const db = await getDb();
  if (!db) return;

  const activeJobs = await db
    .select()
    .from(renderJobs)
    .where(inArray(renderJobs.status, ["queued", "rendering"]));

  for (const job of activeJobs) {
    console.log(`[render] Resuming job ${job.id} (status: ${job.status}, progress: ${job.progress}%)`);
    // Start each job with a small delay to avoid overwhelming the system
    setTimeout(() => simulateRenderJobProgress(job.id, job.progress ?? 0), 2000);
  }
}

/**
 * Backfill: for every completed render job that has no corresponding video record,
 * create one. Called once at server startup.
 */
export async function backfillMissingVideos(): Promise<void> {
  const db = await getDb();
  if (!db) return;

  try {
    const completedJobs = await db
      .select()
      .from(renderJobs)
      .where(eq(renderJobs.status, "complete"));

    for (const job of completedJobs) {
      const existing = await db
        .select({ id: videos.id })
        .from(videos)
        .where(eq(videos.renderJobId, job.id))
        .limit(1);

      if (existing.length > 0) continue;

      let videoTitle = `Rendered Video #${job.id}`;
      try {
        const script = await getScriptById(job.scriptId);
        if (script?.title) videoTitle = script.title;
      } catch (_) { /* ignore */ }

      await createVideo({
        projectId: job.projectId,
        renderJobId: job.id,
        userId: job.userId,
        title: videoTitle,
        format: (job.format ?? "16:9") as "16:9" | "9:16" | "1:1",
        durationSeconds: job.durationSeconds ?? 60,
        fileSizeMb: job.fileSizeMb ?? 5,
        localPath: job.outputPath ?? undefined,
        voiceId: job.voiceId ?? undefined,
      });

      console.log(`[backfill] Created missing video record for job #${job.id}: "${videoTitle}"`);
    }
  } catch (err) {
    console.error("[backfill] Error:", err);
  }
}
