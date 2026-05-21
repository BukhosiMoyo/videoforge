import fs from "fs/promises";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  deleteProjectMediaAsset,
  getProjectMediaAssetById,
  getProjectMediaAssetsByProject,
} from "../db";
import { requireProjectAccess } from "../_core/access";
import { TRPCError } from "@trpc/server";

export const mediaAssetsRouter = router({
  listByProject: protectedProcedure
    .input(z.object({ projectId: z.number() }))
    .query(async ({ ctx, input }) => {
      await requireProjectAccess(input.projectId, ctx.user.id);
      return getProjectMediaAssetsByProject(input.projectId, ctx.user.id);
    }),

  delete: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const asset = await getProjectMediaAssetById(input.id);
      if (!asset) throw new TRPCError({ code: "NOT_FOUND", message: "Media asset not found" });
      if (asset.userId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN", message: "Not your media asset" });
      await deleteProjectMediaAsset(input.id);
      await fs.unlink(asset.localPath).catch(() => undefined);
      if (asset.posterPath) await fs.unlink(asset.posterPath).catch(() => undefined);
      return { success: true };
    }),
});
