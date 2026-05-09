import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  createPresenterProfile,
  getPresenterProfiles,
  updatePresenterProfile,
} from "../db";

export const presenterRouter = router({
  list: protectedProcedure.query(({ ctx }) => getPresenterProfiles(ctx.user.id)),

  create: protectedProcedure
    .input(
      z.object({
        name: z.string().min(1).max(255),
        mediaType: z.enum(["photo", "video"]).default("photo"),
        originalStorageKey: z.string().optional(),
        backgroundChoice: z
          .enum(["original", "office", "studio", "gradient", "custom"])
          .default("original"),
        customBackgroundKey: z.string().optional(),
        projectId: z.number().optional(),
      })
    )
    .mutation(({ ctx, input }) =>
      createPresenterProfile({ ...input, userId: ctx.user.id })
    ),

  update: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        name: z.string().optional(),
        backgroundChoice: z
          .enum(["original", "office", "studio", "gradient", "custom"])
          .optional(),
        processedStorageKey: z.string().optional(),
        customBackgroundKey: z.string().optional(),
      })
    )
    .mutation(({ input }) => {
      const { id, ...data } = input;
      return updatePresenterProfile(id, data);
    }),
});
