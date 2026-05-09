import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  createVideo,
  deleteVideo,
  getVideoById,
  getVideos,
  getVideosByProject,
  updateVideo,
  getScriptById,
  getScenesByScript,
  getRenderJobById,
} from "../db";

export const videosRouter = router({
  list: protectedProcedure.query(({ ctx }) => getVideos(ctx.user.id)),

  listByProject: protectedProcedure
    .input(z.object({ projectId: z.number() }))
    .query(({ input }) => getVideosByProject(input.projectId)),

  get: protectedProcedure
    .input(z.object({ id: z.number() }))
    .query(({ input }) => getVideoById(input.id)),

  // Returns the script + scenes linked to this video via its render job
  getScriptForVideo: protectedProcedure
    .input(z.object({ videoId: z.number() }))
    .query(async ({ input }) => {
      const video = await getVideoById(input.videoId);
      if (!video || !video.renderJobId) return null;

      const job = await getRenderJobById(video.renderJobId);
      if (!job || !job.scriptId) return null;

      const script = await getScriptById(job.scriptId);
      if (!script) return null;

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
      })
    )
    .mutation(({ ctx, input }) =>
      createVideo({ ...input, userId: ctx.user.id })
    ),

  update: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        title: z.string().optional(),
        notes: z.string().optional(),
        thumbnailStorageKey: z.string().optional(),
      })
    )
    .mutation(({ input }) => {
      const { id, ...data } = input;
      return updateVideo(id, data);
    }),

  delete: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(({ input }) => deleteVideo(input.id)),
});
