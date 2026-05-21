import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  createVideo,
  deleteVideo,
  archiveVideosByProject,
  getVideos,
  getVideosByProject,
  updateVideo,
  getScriptById,
  getScenesByScript,
  getRenderJobById,
} from "../db";
import {
  requireProjectAccess,
  requireRenderJobAccess,
  requireVideoAccess,
} from "../_core/access";
import { buildProjectVideoContext } from "../_core/projectContext";
import { ensureYoutubeMetadataForVideo } from "../_core/youtubeMetadata";

export const videosRouter = router({
  list: protectedProcedure
    .input(z.object({ status: z.enum(["active", "archived"]).optional() }).optional())
    .query(({ ctx, input }) => getVideos(ctx.user.id, input?.status ?? "active")),

  listByProject: protectedProcedure
    .input(z.object({ projectId: z.number(), status: z.enum(["active", "archived"]).optional() }))
    .query(async ({ ctx, input }) => {
      await requireProjectAccess(input.projectId, ctx.user.id);
      const projectVideos = await getVideosByProject(input.projectId, input.status ?? "active");
      return projectVideos.filter((video) => video.userId === ctx.user.id);
    }),

  get: protectedProcedure
    .input(z.object({ id: z.number() }))
    .query(({ ctx, input }) => requireVideoAccess(input.id, ctx.user.id)),

  // Returns the script + scenes linked to this video via its render job
  getScriptForVideo: protectedProcedure
    .input(z.object({ videoId: z.number() }))
    .query(async ({ ctx, input }) => {
      const video = await requireVideoAccess(input.videoId, ctx.user.id);
      if (!video.renderJobId) return null;

      const job = await getRenderJobById(video.renderJobId);
      if (!job || job.userId !== ctx.user.id || !job.scriptId) return null;

      const script = await getScriptById(job.scriptId);
      if (!script || script.userId !== ctx.user.id || script.projectId !== video.projectId) return null;

      const scenes = await getScenesByScript(script.id);
      return { script, scenes };
    }),

  create: protectedProcedure
    .input(
      z.object({
        projectId: z.number(),
        renderJobId: z.number().optional(),
        title: z.string().min(1).max(255),
        format: z.enum(["16:9", "9:16", "1:1"]).default("16:9"),
        durationSeconds: z.number().optional(),
        fileSizeMb: z.number().optional(),
        localPath: z.string().optional(),
        storageKey: z.string().optional(),
        thumbnailStorageKey: z.string().optional(),
        voiceId: z.string().optional(),
        pageSlug: z.string().optional(),
        notes: z.string().optional(),
        youtubeTitle: z.string().optional(),
        youtubeDescription: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      await requireProjectAccess(input.projectId, ctx.user.id);
      if (input.renderJobId) {
        await requireRenderJobAccess(input.renderJobId, ctx.user.id, input.projectId);
      }
      return createVideo({ ...input, userId: ctx.user.id });
    }),

  update: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        title: z.string().optional(),
        notes: z.string().optional(),
        thumbnailStorageKey: z.string().optional(),
        youtubeTitle: z.string().optional(),
        youtubeDescription: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      await requireVideoAccess(input.id, ctx.user.id);
      const { id, ...data } = input;
      return updateVideo(id, data);
    }),

  generateYoutubeMetadata: protectedProcedure
    .input(z.object({ videoId: z.number(), force: z.boolean().optional() }))
    .mutation(async ({ ctx, input }) => {
      const video = await requireVideoAccess(input.videoId, ctx.user.id);
      const context = await buildProjectVideoContext(video.projectId, ctx.user.id);
      return ensureYoutubeMetadataForVideo(video, context, input.force ?? false);
    }),

  archive: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      await requireVideoAccess(input.id, ctx.user.id);
      return updateVideo(input.id, { status: "archived" });
    }),

  restore: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      await requireVideoAccess(input.id, ctx.user.id);
      return updateVideo(input.id, { status: "active" });
    }),

  archiveAllByProject: protectedProcedure
    .input(z.object({ projectId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      await requireProjectAccess(input.projectId, ctx.user.id);
      return archiveVideosByProject(input.projectId, ctx.user.id);
    }),

  delete: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      await requireVideoAccess(input.id, ctx.user.id);
      return deleteVideo(input.id);
    }),
});
