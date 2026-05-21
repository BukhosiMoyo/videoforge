import "dotenv/config";

import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { User } from "../drizzle/schema";
import { appRouter } from "../server/routers";
import {
  createRenderJob,
  getProjectById,
  getRenderJobById,
  getRenderJobsByProject,
  getRoadmapPagesByProject,
  getScenesByScript,
  getScriptsByProject,
  getUserByOpenId,
  getVideosByProject,
  updateRoadmapPage,
  updateVideo,
} from "../server/db";
import { ENV } from "../server/_core/env";
import { simulateRenderJobProgress } from "../server/_core/renderSimulation";
import type { TrpcContext } from "../server/_core/context";

const PROJECT_ID = 1;
const PROJECT_NAME = "Symaxx Digital";
const FORMAT = "16:9" as const;
const QUALITY = "high" as const;
const DURATION_SECONDS = 95;
const MIN_OUTPUT_SECONDS = 75;
const PROGRESS_FILE = path.resolve("output/batch-renders/symaxx-roadmap-progress.json");

type VoicePlan = {
  voiceId: string;
  voiceName: string;
  voiceSpeed: number;
  musicDirection: string;
};

const DEFAULT_VOICE_PLAN: VoicePlan = {
  voiceId: "coral",
  voiceName: "Coral",
  voiceSpeed: 1.0,
  musicDirection: "warm conversational corporate momentum",
};

const VOICE_PLAN_BY_ROADMAP_ID: Record<number, VoicePlan> = {
  1: { voiceId: "marin", voiceName: "Marin", voiceSpeed: 1.0, musicDirection: "modern tech pulse with confident momentum" },
  2: { voiceId: "coral", voiceName: "Coral", voiceSpeed: 1.0, musicDirection: "upbeat growth-focused business energy" },
  3: { voiceId: "cedar", voiceName: "Cedar", voiceSpeed: 1.0, musicDirection: "clear performance marketing confidence" },
  4: { voiceId: "nova", voiceName: "Nova", voiceSpeed: 1.0, musicDirection: "bright polished website transformation" },
  5: { voiceId: "shimmer", voiceName: "Shimmer", voiceSpeed: 1.0, musicDirection: "social media energy with polished rhythm" },
  6: { voiceId: "sage", voiceName: "Sage", voiceSpeed: 1.0, musicDirection: "calm brand-story credibility" },
  7: { voiceId: "onyx", voiceName: "Onyx", voiceSpeed: 0.98, musicDirection: "measured ROI confidence with premium restraint" },
  8: { voiceId: "coral", voiceName: "Coral", voiceSpeed: 1.0, musicDirection: "smooth relationship marketing warmth" },
  9: { voiceId: "verse", voiceName: "Verse", voiceSpeed: 1.0, musicDirection: "modern AI workflow motion and pace" },
  10: { voiceId: "marin", voiceName: "Marin", voiceSpeed: 1.0, musicDirection: "B2B growth momentum with strategic polish" },
  34: { voiceId: "sage", voiceName: "Sage", voiceSpeed: 1.0, musicDirection: "premium agency overview with confident warmth" },
  35: { voiceId: "coral", voiceName: "Coral", voiceSpeed: 1.0, musicDirection: "clear service-led business momentum" },
  36: { voiceId: "cedar", voiceName: "Cedar", voiceSpeed: 1.0, musicDirection: "search visibility growth with measured confidence" },
  37: { voiceId: "nova", voiceName: "Nova", voiceSpeed: 1.0, musicDirection: "integrated digital marketing energy" },
  38: { voiceId: "onyx", voiceName: "Onyx", voiceSpeed: 0.98, musicDirection: "polished SaaS product-building confidence" },
  39: { voiceId: "shimmer", voiceName: "Shimmer", voiceSpeed: 1.0, musicDirection: "practical use-case clarity with upbeat pacing" },
  40: { voiceId: "verse", voiceName: "Verse", voiceSpeed: 1.0, musicDirection: "diagnostic SEO audit focus and precision" },
  41: { voiceId: "marin", voiceName: "Marin", voiceSpeed: 1.0, musicDirection: "consultative SEO guidance and trust" },
  42: { voiceId: "sage", voiceName: "Sage", voiceSpeed: 1.0, musicDirection: "strategic search roadmap confidence" },
  43: { voiceId: "cedar", voiceName: "Cedar", voiceSpeed: 1.0, musicDirection: "technical performance clarity with modern polish" },
  44: { voiceId: "coral", voiceName: "Coral", voiceSpeed: 1.0, musicDirection: "on-page optimization clarity and momentum" },
  45: { voiceId: "nova", voiceName: "Nova", voiceSpeed: 1.0, musicDirection: "local visibility growth with bright confidence" },
  46: { voiceId: "shimmer", voiceName: "Shimmer", voiceSpeed: 1.0, musicDirection: "content authority and publishing rhythm" },
  47: { voiceId: "onyx", voiceName: "Onyx", voiceSpeed: 0.98, musicDirection: "scalable programmatic growth with restraint" },
  48: { voiceId: "verse", voiceName: "Verse", voiceSpeed: 1.0, musicDirection: "site speed and user experience precision" },
  49: { voiceId: "marin", voiceName: "Marin", voiceSpeed: 1.0, musicDirection: "structured data clarity with confident motion" },
  50: { voiceId: "sage", voiceName: "Sage", voiceSpeed: 1.0, musicDirection: "authority-building trust and steady growth" },
  51: { voiceId: "cedar", voiceName: "Cedar", voiceSpeed: 1.0, musicDirection: "document automation clarity with practical pace" },
  52: { voiceId: "coral", voiceName: "Coral", voiceSpeed: 1.0, musicDirection: "CRM process momentum and relationship focus" },
  53: { voiceId: "nova", voiceName: "Nova", voiceSpeed: 1.0, musicDirection: "workflow efficiency with polished business energy" },
};

type BatchStatus =
  | "pending"
  | "script_created"
  | "render_started"
  | "completed"
  | "failed"
  | "skipped";

type ProgressItem = {
  roadmapItemId: number;
  title: string;
  status: BatchStatus;
  scriptId?: number;
  renderJobId?: number;
  videoId?: number;
  outputMp4Path?: string;
  errorMessage?: string;
  voiceId?: string;
  voiceName?: string;
  voiceSpeed?: number;
  musicDirection?: string;
  jobStatus?: string;
  jobProgress?: number | null;
  currentStage?: string | null;
  stageMessage?: string | null;
  lastHeartbeatAt?: string;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
};

type ProgressFile = {
  projectId: number;
  project: string;
  format: typeof FORMAT;
  quality: typeof QUALITY;
  progressFile: string;
  createdAt: string;
  updatedAt: string;
  items: ProgressItem[];
};

type Args = {
  resume: boolean;
  force: boolean;
  limit?: number;
  startFrom?: number;
  ids?: number[];
  skipIds?: number[];
};

function parseArgs(argv: string[]): Args {
  const args: Args = { resume: false, force: false };
  for (const arg of argv) {
    if (arg === "--resume") args.resume = true;
    else if (arg === "--force") args.force = true;
    else if (arg.startsWith("--limit=")) args.limit = Number(arg.slice("--limit=".length));
    else if (arg.startsWith("--startFrom=")) args.startFrom = Number(arg.slice("--startFrom=".length));
    else if (arg.startsWith("--ids=")) {
      args.ids = arg
        .slice("--ids=".length)
        .split(",")
        .map((value) => Number(value.trim()))
        .filter((value) => Number.isInteger(value) && value > 0);
      if (args.ids.length === 0) throw new Error("--ids must include at least one roadmap item id");
    }
    else if (arg.startsWith("--skipIds=")) {
      args.skipIds = arg
        .slice("--skipIds=".length)
        .split(",")
        .map((value) => Number(value.trim()))
        .filter((value) => Number.isInteger(value) && value > 0);
    }
    else throw new Error(`Unknown flag: ${arg}`);
  }
  if (args.limit !== undefined && (!Number.isInteger(args.limit) || args.limit < 1)) {
    throw new Error("--limit must be a positive integer");
  }
  if (args.startFrom !== undefined && (!Number.isInteger(args.startFrom) || args.startFrom < 1)) {
    throw new Error("--startFrom must be a positive roadmap item id");
  }
  return args;
}

function nowIso() {
  return new Date().toISOString();
}

function createEmptyProgress(): ProgressFile {
  const now = nowIso();
  return {
    projectId: PROJECT_ID,
    project: PROJECT_NAME,
    format: FORMAT,
    quality: QUALITY,
    progressFile: PROGRESS_FILE,
    createdAt: now,
    updatedAt: now,
    items: [],
  };
}

async function readProgress(): Promise<ProgressFile> {
  try {
    const raw = await fs.readFile(PROGRESS_FILE, "utf8");
    const parsed = JSON.parse(raw) as ProgressFile;
    return {
      ...createEmptyProgress(),
      ...parsed,
      items: Array.isArray(parsed.items) ? parsed.items : [],
    };
  } catch (error: any) {
    if (error?.code === "ENOENT") return createEmptyProgress();
    throw error;
  }
}

async function writeProgress(progress: ProgressFile) {
  await fs.mkdir(path.dirname(PROGRESS_FILE), { recursive: true });
  progress.updatedAt = nowIso();
  await fs.writeFile(PROGRESS_FILE, `${JSON.stringify(progress, null, 2)}\n`);
}

function startRenderMonitor(progress: ProgressFile, roadmapItemId: number, renderJobId: number) {
  let writing = false;
  const interval = setInterval(() => {
    if (writing) return;
    writing = true;
    void (async () => {
      try {
        const job = await getRenderJobById(renderJobId);
        const item = progress.items.find((entry) => entry.roadmapItemId === roadmapItemId);
        if (job && item) {
          item.jobStatus = job.status ?? undefined;
          item.jobProgress = job.progress;
          item.currentStage = job.currentStage;
          item.stageMessage = job.stageMessage;
          item.lastHeartbeatAt = nowIso();
          item.updatedAt = item.lastHeartbeatAt;
          await writeProgress(progress);
        }
      } catch (error: any) {
        console.warn(`[monitor] Failed to write heartbeat for job ${renderJobId}: ${error?.message ?? String(error)}`);
      } finally {
        writing = false;
      }
    })();
  }, 15_000);
  return () => clearInterval(interval);
}

function upsertProgressItem(progress: ProgressFile, patch: Partial<ProgressItem> & Pick<ProgressItem, "roadmapItemId" | "title">) {
  const existing = progress.items.find((item) => item.roadmapItemId === patch.roadmapItemId);
  const now = nowIso();
  if (!existing) {
    const item: ProgressItem = {
      roadmapItemId: patch.roadmapItemId,
      title: patch.title,
      status: patch.status ?? "pending",
      createdAt: now,
      updatedAt: now,
      ...patch,
    };
    progress.items.push(item);
    return item;
  }
  Object.assign(existing, patch, { updatedAt: now });
  return existing;
}

function extractInsertId(result: unknown): number {
  const value =
    (result as { insertId?: number })?.insertId ??
    (result as Array<{ insertId?: number }>)?.[0]?.insertId ??
    (result as Array<{ id?: number }>)?.[0]?.id ??
    (result as { id?: number })?.id;
  if (!value) throw new Error("Could not resolve created render job id");
  return value;
}

function titleKey(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function getVoicePlan(roadmapItemId: number): VoicePlan {
  return VOICE_PLAN_BY_ROADMAP_ID[roadmapItemId] ?? DEFAULT_VOICE_PLAN;
}

async function makeCaller(user: User) {
  const ctx: TrpcContext = {
    user,
    req: { protocol: "http", headers: {} } as TrpcContext["req"],
    res: { clearCookie: () => undefined } as unknown as TrpcContext["res"],
  };
  return appRouter.createCaller(ctx);
}

async function getProjectUser(projectUserId: number): Promise<User> {
  const openId = ENV.ownerOpenId || "dev_admin";
  const owner = await getUserByOpenId(openId);
  if (owner?.id === projectUserId) return owner;

  const db = await import("../server/db");
  const database = await db.getDb();
  if (!database) throw new Error("DB not available");
  const { users } = await import("../drizzle/schema");
  const { eq } = await import("drizzle-orm");
  const [projectUser] = await database.select().from(users).where(eq(users.id, projectUserId)).limit(1);
  if (!projectUser) throw new Error(`Project user ${projectUserId} not found`);
  return projectUser;
}

async function findCompletedVideo(roadmapItemId: number, pageName: string, scriptId?: number, knownVideoId?: number) {
  const activeVideos = await getVideosByProject(PROJECT_ID, "active");
  if (knownVideoId) {
    const known = activeVideos.find((video) => video.id === knownVideoId);
    if (known) return known;
  }

  if (scriptId) {
    const jobs = await getRenderJobsByProject(PROJECT_ID);
    const completedJobIds = new Set(
      jobs
        .filter((job) => job.scriptId === scriptId && job.status === "complete" && job.format === FORMAT && job.quality === QUALITY)
        .map((job) => job.id)
    );
    const video = activeVideos.find((item) => item.renderJobId != null && completedJobIds.has(item.renderJobId));
    if (video) return video;
  }

  const key = titleKey(pageName);
  return activeVideos.find((video) => titleKey(video.title).includes(key));
}

async function findExistingScript(pageName: string, progressItem?: ProgressItem) {
  const scripts = await getScriptsByProject(PROJECT_ID);
  if (progressItem?.scriptId) {
    const script = scripts.find((item) => item.id === progressItem.scriptId);
    if (script) return script;
  }

  const key = titleKey(pageName);
  return scripts.find((script) => titleKey(script.title).includes(key) || key.includes(titleKey(script.title)));
}

async function estimateScriptDurationSeconds(scriptId: number) {
  const scenes = await getScenesByScript(scriptId);
  return scenes.reduce((total, scene) => total + (scene.durationEstimate ?? scene.narration.length / 14.5), 0);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const project = await getProjectById(PROJECT_ID);
  if (!project) throw new Error(`Project ${PROJECT_ID} not found`);
  if (project.name !== PROJECT_NAME) {
    console.warn(`Project 1 name is "${project.name}", expected "${PROJECT_NAME}". Continuing because projectId is fixed at 1.`);
  }

  const user = await getProjectUser(project.userId);
  const caller = await makeCaller(user);
  const roadmapItems = (await getRoadmapPagesByProject(PROJECT_ID))
    .filter((item) => item.projectId === PROJECT_ID && item.userId === project.userId)
    .filter((item) => args.startFrom === undefined || item.id >= args.startFrom)
    .filter((item) => !args.ids || args.ids.includes(item.id))
    .filter((item) => !args.skipIds || !args.skipIds.includes(item.id));

  const selectedItems = args.limit ? roadmapItems.slice(0, args.limit) : roadmapItems;
  console.log(`Project target: ${PROJECT_ID} (${project.name})`);
  console.log(`Render target: ${FORMAT} ${QUALITY}`);
  console.log(`Roadmap items to process: ${selectedItems.length}`);
  for (const item of selectedItems) {
    console.log(`- #${item.id}: ${item.pageName}`);
  }

  const progress = args.resume ? await readProgress() : createEmptyProgress();
  let completed = 0;
  let skipped = 0;
  let failed = 0;
  const outputVideos: Array<{ title: string; path: string }> = [];

  for (const page of selectedItems) {
    const progressItem =
      progress.items.find((item) => item.roadmapItemId === page.id) ??
      upsertProgressItem(progress, {
        roadmapItemId: page.id,
        title: page.pageName,
        status: "pending",
      });
    progressItem.title = page.pageName;
    progressItem.updatedAt = nowIso();
    await writeProgress(progress);

    try {
      console.log(`\n[${page.id}] ${page.pageName}`);
      const voicePlan = getVoicePlan(page.id);
      console.log(`Voice: ${voicePlan.voiceName} (${voicePlan.voiceId}) at ${voicePlan.voiceSpeed}x`);
      console.log(`Music direction: ${voicePlan.musicDirection}`);

      if (!args.force && page.renderStatus === "complete" && !page.videoId) {
        upsertProgressItem(progress, {
          roadmapItemId: page.id,
          title: page.pageName,
          status: "skipped",
          voiceId: voicePlan.voiceId,
          voiceName: voicePlan.voiceName,
          voiceSpeed: voicePlan.voiceSpeed,
          musicDirection: voicePlan.musicDirection,
          completedAt: nowIso(),
          errorMessage: undefined,
        });
        await writeProgress(progress);
        skipped += 1;
        console.log("Skipped: marked complete on roadmap without an in-app video.");
        continue;
      }

      if (!args.force && progressItem.renderJobId && progressItem.status === "render_started") {
        const existingJob = await getRenderJobById(progressItem.renderJobId);
        if (existingJob && existingJob.status !== "failed") {
          console.log(`Resuming render job: ${existingJob.id}`);
          if (existingJob.status !== "complete") {
            const stopMonitor = startRenderMonitor(progress, page.id, existingJob.id);
            try {
              await simulateRenderJobProgress(existingJob.id, existingJob.progress ?? 0);
            } finally {
              stopMonitor();
            }
          }
          const resumedJob = await getRenderJobById(existingJob.id);
          if (!resumedJob || resumedJob.status !== "complete" || resumedJob.format !== FORMAT || resumedJob.quality !== QUALITY) {
            throw new Error(resumedJob?.errorMessage || `Render job ${existingJob.id} did not complete`);
          }
          const video = await findCompletedVideo(page.id, page.pageName, progressItem.scriptId, page.videoId ?? progressItem.videoId);
          upsertProgressItem(progress, {
            roadmapItemId: page.id,
            title: page.pageName,
            status: "completed",
            scriptId: progressItem.scriptId,
            renderJobId: resumedJob.id,
            videoId: video?.id,
            outputMp4Path: resumedJob.outputPath ?? video?.localPath ?? undefined,
            voiceId: voicePlan.voiceId,
            voiceName: voicePlan.voiceName,
            voiceSpeed: voicePlan.voiceSpeed,
            musicDirection: voicePlan.musicDirection,
            completedAt: nowIso(),
          });
          await updateRoadmapPage(page.id, {
            renderStatus: "complete",
            videoId: video?.id,
          });
          await writeProgress(progress);
          completed += 1;
          if (resumedJob.outputPath) outputVideos.push({ title: page.pageName, path: resumedJob.outputPath });
          console.log(`Completed: ${resumedJob.outputPath ?? "(no output path)"}`);
          continue;
        }
      }

      const existingCompleted = await findCompletedVideo(page.id, page.pageName, progressItem.scriptId, page.videoId ?? progressItem.videoId);
      if (existingCompleted && !args.force) {
        upsertProgressItem(progress, {
          roadmapItemId: page.id,
          title: page.pageName,
          status: "skipped",
          videoId: existingCompleted.id,
          renderJobId: existingCompleted.renderJobId ?? progressItem.renderJobId,
          outputMp4Path: existingCompleted.localPath ?? existingCompleted.storageKey ?? undefined,
          voiceId: voicePlan.voiceId,
          voiceName: voicePlan.voiceName,
          voiceSpeed: voicePlan.voiceSpeed,
          musicDirection: voicePlan.musicDirection,
          completedAt: nowIso(),
        });
        await writeProgress(progress);
        skipped += 1;
        console.log(`Skipped existing completed video: ${existingCompleted.localPath ?? existingCompleted.storageKey ?? existingCompleted.id}`);
        continue;
      }

      let script = await findExistingScript(page.pageName, progressItem);
      let shouldCreateScript = !script || args.force;
      if (script && !shouldCreateScript) {
        const estimatedDuration = await estimateScriptDurationSeconds(script.id);
        if (estimatedDuration < MIN_OUTPUT_SECONDS) {
          shouldCreateScript = true;
          console.log(`Existing script ${script.id} is too short (${Math.round(estimatedDuration)}s). Creating a longer script.`);
        }
      }

      if (shouldCreateScript) {
        const generated = await caller.scripts.generateForPage({
          projectId: PROJECT_ID,
          roadmapPageId: page.id,
          durationSeconds: DURATION_SECONDS,
          extraInstructions: [
            "Create this as a 16:9 high-quality YouTube desktop export.",
            "Open with a question-style hook in the first line.",
            "Keep the finished video comfortably longer than one minute without rushing the voiceover.",
            "Use 5-7 clear beats with visual notes that change the background or visual pattern at least every 8-12 seconds.",
            "Include specific visual notes for infographics, reports, dashboards, conversion rates, growth charts, lead quality, and performance metrics when relevant.",
            "Avoid repeated stock visuals, generic corporate footage, cash-register scenes, card tricks, and repeated AI illustration motifs.",
            `Use a visual energy that fits this music direction: ${voicePlan.musicDirection}.`,
            "End with a clear website/contact CTA.",
          ].join(" "),
        });
        script = (await getScriptsByProject(PROJECT_ID)).find((item) => item.id === generated.scriptId);
        if (!script) throw new Error(`Generated script ${generated.scriptId} was not found`);
        upsertProgressItem(progress, {
          roadmapItemId: page.id,
          title: page.pageName,
          status: "script_created",
          scriptId: script.id,
          renderJobId: undefined,
          videoId: undefined,
          outputMp4Path: undefined,
          voiceId: voicePlan.voiceId,
          voiceName: voicePlan.voiceName,
          voiceSpeed: voicePlan.voiceSpeed,
          musicDirection: voicePlan.musicDirection,
          completedAt: undefined,
          errorMessage: undefined,
        });
        await updateRoadmapPage(page.id, { scriptStatus: "draft" });
        await writeProgress(progress);
        console.log(`Script created: ${script.id}`);
      } else {
        upsertProgressItem(progress, {
          roadmapItemId: page.id,
          title: page.pageName,
          status: "script_created",
          scriptId: script.id,
          renderJobId: undefined,
          videoId: undefined,
          outputMp4Path: undefined,
          voiceId: voicePlan.voiceId,
          voiceName: voicePlan.voiceName,
          voiceSpeed: voicePlan.voiceSpeed,
          musicDirection: voicePlan.musicDirection,
          completedAt: undefined,
          errorMessage: undefined,
        });
        await writeProgress(progress);
        console.log(`Using script: ${script.id}`);
      }

      const jobResult = await createRenderJob({
        projectId: PROJECT_ID,
        scriptId: script.id,
        userId: user.id,
        voiceId: voicePlan.voiceId,
        voiceSpeed: voicePlan.voiceSpeed,
        format: FORMAT,
        quality: QUALITY,
        theme: "auto",
        avatarEngine: "animated",
        status: "queued",
        currentStage: "queued",
        stageMessage: "Waiting in queue...",
        progress: 0,
        estimatedCompletionSeconds: 180,
      });
      const renderJobId = extractInsertId(jobResult);
      upsertProgressItem(progress, {
        roadmapItemId: page.id,
        title: page.pageName,
        status: "render_started",
        scriptId: script.id,
        renderJobId,
        videoId: undefined,
        outputMp4Path: undefined,
        voiceId: voicePlan.voiceId,
        voiceName: voicePlan.voiceName,
        voiceSpeed: voicePlan.voiceSpeed,
        musicDirection: voicePlan.musicDirection,
        completedAt: undefined,
        errorMessage: undefined,
        jobStatus: "queued",
        jobProgress: 0,
        currentStage: "queued",
        stageMessage: "Waiting in queue...",
        lastHeartbeatAt: nowIso(),
        startedAt: nowIso(),
      });
      await updateRoadmapPage(page.id, { renderStatus: "rendering" });
      await writeProgress(progress);
      console.log(`Render started: ${renderJobId}`);

      const stopMonitor = startRenderMonitor(progress, page.id, renderJobId);
      try {
        await simulateRenderJobProgress(renderJobId, 0);
      } finally {
        stopMonitor();
      }
      const job = await getRenderJobById(renderJobId);
      if (!job || job.status !== "complete" || job.format !== FORMAT || job.quality !== QUALITY) {
        throw new Error(job?.errorMessage || `Render job ${renderJobId} did not complete`);
      }

      const video = await findCompletedVideo(page.id, page.pageName, script.id);
      upsertProgressItem(progress, {
        roadmapItemId: page.id,
        title: page.pageName,
        status: "completed",
        scriptId: script.id,
        renderJobId,
        videoId: video?.id,
        outputMp4Path: job.outputPath ?? video?.localPath ?? undefined,
        voiceId: voicePlan.voiceId,
        voiceName: voicePlan.voiceName,
        voiceSpeed: voicePlan.voiceSpeed,
        musicDirection: voicePlan.musicDirection,
        completedAt: nowIso(),
      });
      await updateRoadmapPage(page.id, {
        renderStatus: "complete",
        videoId: video?.id,
      });
      await writeProgress(progress);
      completed += 1;
      if (job.outputPath) outputVideos.push({ title: page.pageName, path: job.outputPath });
      if (args.force && existingCompleted?.id && video?.id && existingCompleted.id !== video.id) {
        await updateVideo(existingCompleted.id, { status: "archived" });
        console.log(`Archived replaced video: ${existingCompleted.id}`);
      }
      console.log(`Completed: ${job.outputPath ?? "(no output path)"}`);
    } catch (error: any) {
      failed += 1;
      upsertProgressItem(progress, {
        roadmapItemId: page.id,
        title: page.pageName,
        status: "failed",
        errorMessage: error?.message ?? String(error),
      });
      await writeProgress(progress);
      console.error(`Failed: ${error?.message ?? String(error)}`);
    }
  }

  console.log("\nSummary");
  console.log(`Completed: ${completed}`);
  console.log(`Skipped: ${skipped}`);
  console.log(`Failed: ${failed}`);
  console.log("Output videos:");
  for (const video of outputVideos) {
    console.log(`- ${video.title} -> ${video.path}`);
  }
  console.log(`Progress file: ${PROGRESS_FILE}`);

  if (failed > 0) process.exitCode = 1;
}

main()
  .then(() => process.exit(process.exitCode ?? 0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
