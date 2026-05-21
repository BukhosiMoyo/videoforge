import { execFile } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { getRoadmapPagesByProject } from "../db";
import { requireProjectAccess } from "../_core/access";

const execFileAsync = promisify(execFile);
const SYMAXX_PROJECT_ID = 1;
const WATCHDOG_SESSION = "videoforge-symaxx-watchdog";
const WORKSPACE_DIR = process.cwd();
const PROGRESS_FILE = path.join(WORKSPACE_DIR, "output/batch-renders/symaxx-roadmap-progress.json");
const WATCHDOG_SCRIPT = path.join(WORKSPACE_DIR, "scripts/run-symaxx-roadmap-watchdog.sh");

type ProgressItem = {
  roadmapItemId: number;
  title: string;
  status: "pending" | "script_created" | "render_started" | "completed" | "failed" | "skipped";
  scriptId?: number;
  renderJobId?: number;
  videoId?: number;
  outputMp4Path?: string;
  errorMessage?: string;
  jobStatus?: string;
  jobProgress?: number | null;
  currentStage?: string | null;
  stageMessage?: string | null;
  lastHeartbeatAt?: string;
  updatedAt?: string;
};

type ProgressFile = {
  projectId: number;
  project: string;
  format: "16:9";
  quality: "high";
  updatedAt?: string;
  items?: ProgressItem[];
};

async function readProgressFile() {
  try {
    const raw = await fs.readFile(PROGRESS_FILE, "utf8");
    return JSON.parse(raw) as ProgressFile;
  } catch (error: any) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

async function isWatchdogRunning() {
  if (process.platform === "win32") return false;
  try {
    const { stdout } = await execFileAsync("screen", ["-ls"]);
    return stdout.includes(WATCHDOG_SESSION);
  } catch (error: any) {
    const output = `${error?.stdout ?? ""}\n${error?.stderr ?? ""}`;
    return output.includes(WATCHDOG_SESSION);
  }
}

async function startWatchdog() {
  if (process.platform === "win32") {
    throw new Error("Batch watchdog scripts require bash and screen.");
  }
  await execFileAsync("screen", [
    "-dmS",
    WATCHDOG_SESSION,
    "bash",
    "-lc",
    WATCHDOG_SCRIPT,
  ]);
}

export const batchRendersRouter = router({
  symaxxRoadmapStatus: protectedProcedure
    .input(z.object({ projectId: z.number() }))
    .query(async ({ ctx, input }) => {
      await requireProjectAccess(input.projectId, ctx.user.id);
      if (input.projectId !== SYMAXX_PROJECT_ID) {
        return {
          enabled: false,
          running: false,
          total: 0,
          completed: 0,
          failed: 0,
          skipped: 0,
          percent: 0,
          items: [],
          current: null,
          updatedAt: null,
        };
      }
      if (process.platform === "win32") {
        return {
          enabled: false,
          running: false,
          total: 0,
          completed: 0,
          failed: 0,
          skipped: 0,
          percent: 0,
          items: [],
          current: null,
          updatedAt: null,
        };
      }

      const [progress, roadmapPages, running] = await Promise.all([
        readProgressFile(),
        getRoadmapPagesByProject(input.projectId),
        isWatchdogRunning(),
      ]);
      const items = progress?.items ?? [];
      const total = roadmapPages.filter((page) => page.projectId === input.projectId && page.userId === ctx.user.id).length;
      const completed = items.filter((item) => item.status === "completed").length;
      const skipped = items.filter((item) => item.status === "skipped").length;
      const failed = items.filter((item) => item.status === "failed").length;
      const done = completed + skipped;
      const current = [...items].reverse().find((item) => item.status === "render_started" || item.status === "script_created") ?? null;

      return {
        enabled: true,
        running,
        total,
        completed,
        failed,
        skipped,
        percent: total > 0 ? Math.round((done / total) * 100) : 0,
        items,
        current,
        updatedAt: progress?.updatedAt ?? null,
      };
    }),

  startSymaxxRoadmap: protectedProcedure
    .input(z.object({ projectId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      await requireProjectAccess(input.projectId, ctx.user.id);
      if (input.projectId !== SYMAXX_PROJECT_ID) {
        throw new Error("Batch rendering is only configured for project 1.");
      }
      if (process.platform === "win32") {
        throw new Error("Batch watchdog scripts require bash and screen.");
      }
      const running = await isWatchdogRunning();
      if (!running) await startWatchdog();
      return { running: true };
    }),
});
