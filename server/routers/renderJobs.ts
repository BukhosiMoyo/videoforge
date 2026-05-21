import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  createRenderJob,
  getRenderJobById,
  getRenderJobs,
  getRenderJobsByProject,
  updateRenderJob,
} from "../db";
import { simulateRenderJobProgress } from "../_core/renderSimulation";
import {
  requireProjectAccess,
  requireRenderJobAccess,
  requireScriptAccess,
} from "../_core/access";

export const renderJobsRouter = router({
  list: protectedProcedure.query(({ ctx }) => getRenderJobs(ctx.user.id)),

  listByProject: protectedProcedure
    .input(z.object({ projectId: z.number() }))
    .query(async ({ ctx, input }) => {
      await requireProjectAccess(input.projectId, ctx.user.id);
      const projectJobs = await getRenderJobsByProject(input.projectId);
      return projectJobs.filter((job) => job.userId === ctx.user.id);
    }),

  get: protectedProcedure
    .input(z.object({ id: z.number() }))
    .query(({ ctx, input }) => requireRenderJobAccess(input.id, ctx.user.id)),

  create: protectedProcedure
    .input(
      z.object({
        projectId: z.number(),
        scriptId: z.number(),
        voiceId: z.string().optional(),
        voiceSpeed: z.number().min(0.5).max(2.0).default(1.0),
        format: z.enum(["16:9", "9:16", "1:1"]).default("16:9"),
        quality: z.enum(["preview", "draft", "high"]).default("high"),
        presenterId: z.number().optional(),
        avatarEngine: z.enum(["animated", "sadtalker", "heygen"]).default("animated"),
        theme: z.enum(["agency", "tech", "cinematic", "bold", "educational", "neon", "minimal", "auto"]).default("auto"),
        websiteUrl: z.string().url().optional().or(z.literal("")),
        localMediaAssetIds: z.array(z.number()).max(50).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      await requireProjectAccess(input.projectId, ctx.user.id);
      await requireScriptAccess(input.scriptId, ctx.user.id, input.projectId);

      const result = await createRenderJob({
        ...input,
        voiceId: input.voiceId || "coral",
        voiceSpeed: input.voiceSpeed ?? 1.0,
        quality: input.quality,
        websiteUrl: input.websiteUrl || undefined,
        localMediaAssetIds: input.localMediaAssetIds?.length ? input.localMediaAssetIds : undefined,
        userId: ctx.user.id,
        status: "queued",
        currentStage: "queued",
        stageMessage: "Waiting in queue...",
        progress: 0,
        estimatedCompletionSeconds: 180,
      });
      
      const insertId = (result as unknown as { insertId: number }[])[0]?.insertId
        ?? (result as unknown as { insertId: number }).insertId;
        
      if (insertId) {
        simulateRenderJobProgress(insertId, 0);
      }
      return result;
    }),

  createBatch: protectedProcedure
    .input(
      z.object({
        projectId: z.number(),
        scriptId: z.number(),
        voiceId: z.string().optional(),
        voiceSpeed: z.number().min(0.5).max(2.0).default(1.0),
        formats: z.array(z.enum(["16:9", "9:16", "1:1"])).min(1).max(3),
        quality: z.enum(["preview", "draft", "high"]).default("high"),
        presenterId: z.number().optional(),
        avatarEngine: z.enum(["animated", "sadtalker", "heygen"]).default("animated"),
        theme: z.enum(["agency", "tech", "cinematic", "bold", "educational", "neon", "minimal", "auto"]).default("auto"),
        websiteUrl: z.string().url().optional().or(z.literal("")),
        localMediaAssetIds: z.array(z.number()).max(50).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      await requireProjectAccess(input.projectId, ctx.user.id);
      await requireScriptAccess(input.scriptId, ctx.user.id, input.projectId);

      const { formats, ...shared } = input;
      const jobIds: number[] = [];

      for (const format of formats) {
        const result = await createRenderJob({
          ...shared,
          format,
          voiceId: shared.voiceId || "coral",
          voiceSpeed: shared.voiceSpeed ?? 1.0,
          quality: shared.quality,
          websiteUrl: shared.websiteUrl || undefined,
          localMediaAssetIds: shared.localMediaAssetIds?.length ? shared.localMediaAssetIds : undefined,
          userId: ctx.user.id,
          status: "queued",
          currentStage: "queued",
          stageMessage: "Waiting in queue...",
          progress: 0,
          estimatedCompletionSeconds: 180,
        });

        const insertId = (result as unknown as { insertId: number }[])[0]?.insertId
          ?? (result as unknown as { insertId: number }).insertId;

        if (insertId) {
          jobIds.push(insertId);
          simulateRenderJobProgress(insertId, 0);
        }
      }

      return { jobIds, count: jobIds.length };
    }),

  updateProgress: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        progress: z.number().min(0).max(100),
        status: z.enum(["queued", "rendering", "complete", "failed"]).optional(),
        errorMessage: z.string().optional(),
        outputPath: z.string().optional(),
        durationSeconds: z.number().optional(),
        fileSizeMb: z.number().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      await requireRenderJobAccess(input.id, ctx.user.id);
      const { id, ...data } = input;
      const updates: Record<string, unknown> = { ...data };
      if (data.status === "rendering" && !updates.startedAt) {
        updates.startedAt = new Date();
      }
      if (data.status === "complete" || data.status === "failed") {
        updates.completedAt = new Date();
      }
      return updateRenderJob(id, updates as Parameters<typeof updateRenderJob>[1]);
    }),

  cancel: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      await requireRenderJobAccess(input.id, ctx.user.id);
      return updateRenderJob(input.id, { status: "failed", errorMessage: "Cancelled by user" });
    }),

  retry: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const original = await getRenderJobById(input.id);
      if (!original) throw new TRPCError({ code: "NOT_FOUND", message: "Render job not found" });
      if (original.userId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN", message: "Not your job" });
      if (original.status !== "failed") throw new TRPCError({ code: "BAD_REQUEST", message: "Only failed jobs can be retried" });
      if (!original.projectId) throw new TRPCError({ code: "BAD_REQUEST", message: "Job has no associated project" });
      // Clone the failed job as a fresh queued job — resets all execution state
      const result = await createRenderJob({
        projectId: original.projectId,
        scriptId: original.scriptId,
        userId: ctx.user.id,
        voiceId: original.voiceId ?? "coral",
        voiceSpeed: original.voiceSpeed ?? 1.0,
        format: (original.format ?? "16:9") as "16:9" | "9:16" | "1:1",
        quality: (original.quality ?? "high") as "preview" | "draft" | "high",
        localMediaAssetIds: original.localMediaAssetIds ?? undefined,
        status: "queued",
        currentStage: "queued",
        stageMessage: "Waiting in queue...",
        progress: 0,
        estimatedCompletionSeconds: 180,
      });
      
      const insertId = (result as unknown as { insertId: number }[])[0]?.insertId
        ?? (result as unknown as { insertId: number }).insertId;
        
      if (insertId) {
        simulateRenderJobProgress(insertId, 0);
      }
      return result;
    }),
});
