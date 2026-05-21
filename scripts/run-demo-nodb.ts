import { generateVisualStrategy, writeVisualStrategyMetadata } from "../server/_core/visualStrategy.js";
import { createEmptySceneMemory, updateSceneMemoryFromPlannedScene } from "../server/_core/sceneMemory.js";
import { generateDirectedScenes, writeDirectedScenesMetadata } from "../server/_core/directedScenes.js";
import { selectMusicForStrategy } from "../server/_core/backgroundMusic.js";
import { writeMusicMetadata } from "../server/_core/musicMetadata.js";
import { generateBeatPlans, writeBeatPlansMetadata } from "../server/_core/beatPlans.js";
import { generateBeatCopyPlans, writeBeatCopyMetadata } from "../server/_core/beatCopy.js";
import { generateMediaNeeds, writeMediaNeedsMetadata } from "../server/_core/mediaNeeds.js";
import { createEmptyMediaSelectionMemory, createMediaSelectionPlanFromNeeds, previewSelectMediaForPlan, writeMediaSelectionPlanMetadata } from "../server/_core/mediaSelectionPlan.js";
import { renderAnimatedVideo, type Scene } from "../server/_core/videoRenderer.js";
import { createRenderTimingMetadata } from "../server/_core/renderTimings.js";
import fs from "fs/promises";
import path from "path";

/**
 * Standalone render demo.
 *
 * This script intentionally bypasses the database: it writes MP4 files and
 * render metadata only. Outputs from this script will not appear in the
 * in-app Video Library because no projects, scripts, renderJobs, or videos
 * rows are created.
 *
 * TODO: add a separate registration script that accepts an explicit user,
 * project, script, and MP4 path, then creates linked renderJob/video rows.
 */

async function runDemo(format: "16:9" | "9:16", jobId: number) {
  const scriptId = 999;
  const projectId = 999;

  const scenes: Scene[] = [
    {
      id: 1001,
      position: 0,
      title: "The Problem",
      narration: "Your team is spending hours on repetitive tasks, losing time that should be spent on growth.",
      visualNotes: "A stressed team working late in an office, surrounded by paperwork and glowing computer screens.",
      durationSeconds: 90 / 14.5,
    },
    {
      id: 1002,
      position: 1,
      title: "The Solution",
      narration: "Introducing our custom AI workflows. We build intelligent systems that handle the heavy lifting automatically.",
      visualNotes: "A clean dashboard on a monitor showing metrics going up, with a professional typing smoothly on a laptop.",
      durationSeconds: 112 / 14.5,
    },
    {
      id: 1003,
      position: 2,
      title: "Human Focus",
      narration: "This isn't about replacing people. It's about empowering your team to focus on what truly matters: your clients.",
      visualNotes: "Two colleagues shaking hands and smiling in a bright, modern meeting room.",
      durationSeconds: 114 / 14.5,
    },
    {
      id: 1004,
      position: 3,
      title: "Outro",
      narration: "Ready to scale your operations? Book a free consultation today at automation.example.com.",
      visualNotes: "A sleek modern smartphone on a desk showing a 'Book Now' button, with a blurred office background.",
      durationSeconds: 92 / 14.5,
    }
  ];

  const projectName = "AI Automation Demo";
  const videoTitle = "AI Automation for Businesses";
  const websiteUrl = "https://automation.example.com";
  const brandPrimary = "#2563eb";
  const brandSecondary = "#4f46e5";
  const projectTone = "professional";
  const targetAudience = "business owners";
  const conversionGoal = "book a consultation";

  let sceneMemory = createEmptySceneMemory();
  const timings = createRenderTimingMetadata(jobId);

  console.log(`\n\n=== Generating Strategy for ${format} ===`);
  const visualStrategy = await generateVisualStrategy({
    projectName,
    videoTitle,
    websiteUrl,
    brandPrimary,
    brandSecondary,
    tone: projectTone,
    targetAudience,
    conversionGoal,
    scenes,
  });
  await writeVisualStrategyMetadata(jobId, visualStrategy);

  console.log("=== Selecting Music ===");
  const backgroundMusic = await selectMusicForStrategy(visualStrategy);
  if (backgroundMusic) {
    await writeMusicMetadata(jobId, {
      enabled: true,
      trackId: backgroundMusic.track.id,
      trackTitle: backgroundMusic.track.title,
      mood: backgroundMusic.track.mood,
      volume: backgroundMusic.volume,
      fadeInSeconds: backgroundMusic.fadeInSeconds,
      fadeOutSeconds: backgroundMusic.fadeOutSeconds,
      loop: backgroundMusic.loop,
      fallbackReason: null,
    });
  }

  console.log("=== Generating Directed Scenes ===");
  const directedScenes = await generateDirectedScenes({
    videoTitle,
    scenes,
    visualStrategy,
    sceneMemory,
    brand: { projectName, brandPrimary, brandSecondary, websiteUrl, tone: projectTone, targetAudience, conversionGoal },
  });
  await writeDirectedScenesMetadata(jobId, directedScenes);

  for (const directedScene of directedScenes) {
    sceneMemory = updateSceneMemoryFromPlannedScene(sceneMemory, {
      sceneId: directedScene.sceneId,
      position: directedScene.position,
      layout: directedScene.layoutIntent,
      coreSubject: directedScene.coreSubject,
      cameraAngle: directedScene.cameraAngle,
      lighting: directedScene.lighting,
    });
  }

  console.log("=== Generating Beat Plans ===");
  const beatPlans = await generateBeatPlans({ scenes, directedScenes, visualStrategy });
  await writeBeatPlansMetadata(jobId, beatPlans);

  console.log("=== Generating Beat Copy Plans ===");
  const beatCopyPlans = await generateBeatCopyPlans({
    scenes,
    beatPlans,
    visualStrategy,
    brand: { projectName, websiteUrl, ctaText: "Book Now", conversionGoal },
  });
  await writeBeatCopyMetadata(jobId, beatCopyPlans);

  console.log("=== Generating Media Needs ===");
  const mediaNeeds = await generateMediaNeeds({
    scenes,
    directedScenes,
    beatPlans,
    visualStrategy,
    sceneMemory,
  });
  await writeMediaNeedsMetadata(jobId, mediaNeeds);

  console.log("=== Selecting Media Assets ===");
  let mediaSelectionMemory = createEmptyMediaSelectionMemory();
  const mediaSelectionPlan = createMediaSelectionPlanFromNeeds(mediaNeeds, mediaSelectionMemory);
  const updatedPlan = await previewSelectMediaForPlan(mediaSelectionPlan, mediaSelectionMemory);
  const selectedMediaAssets = updatedPlan.selectedAssets;
  await writeMediaSelectionPlanMetadata(jobId, updatedPlan);

  console.log(`=== Rendering Video (${format}) ===`);
  const res = await renderAnimatedVideo({
    jobId,
    projectId,
    scriptId,
    scenes,
    voiceId: "alloy",
    voiceSpeed: 1.0,
    format,
    quality: "high", // 60fps
    projectName,
    videoTitle,
    brandPrimary,
    brandSecondary,
    selectedMediaAssets,
    beatPlans,
    beatCopyPlans,
    timings,
    backgroundMusic: backgroundMusic || undefined,
    onProgress: (p, stage, msg) => console.log(`[${format}] ${stage}: ${msg} (${p}%)`),
  });

  return res;
}

async function run() {
  await fs.mkdir(path.join(process.cwd(), "output", "render-metadata"), { recursive: true });

  const res169 = await runDemo("16:9", 2001);
  const res916 = await runDemo("9:16", 2002);

  console.log("\n=== RENDER RESULTS ===");
  console.log(`16:9 MP4: ${res169.outputPath} (${res169.durationSeconds}s, ${res169.fileSizeMb}MB)`);
  console.log(`9:16 MP4: ${res916.outputPath} (${res916.durationSeconds}s, ${res916.fileSizeMb}MB)`);

  try {
    const mm1 = JSON.parse(await fs.readFile(path.join(process.cwd(), "output", "render-metadata", "job_2001_music.json"), "utf-8"));
    const mm2 = JSON.parse(await fs.readFile(path.join(process.cwd(), "output", "render-metadata", "job_2002_music.json"), "utf-8"));
    console.log("\nMusic Selected (16:9):", mm1.trackTitle, "(Enabled:", mm1.enabled, ")");
    console.log("Music Selected (9:16):", mm2.trackTitle, "(Enabled:", mm2.enabled, ")");
  } catch(e) {}

  try {
    const brm1 = JSON.parse(await fs.readFile(path.join(process.cwd(), "output", "render-metadata", "job_2001_beat_rendering.json"), "utf-8"));
    const brm2 = JSON.parse(await fs.readFile(path.join(process.cwd(), "output", "render-metadata", "job_2002_beat_rendering.json"), "utf-8"));
    console.log("\nBeat Handoff Mode (16:9):", brm1.beatHandoffMode);
    console.log("Beat Handoff Mode (9:16):", brm2.beatHandoffMode);
  } catch(e) {}
}

run().catch(console.error).then(() => process.exit(0));
