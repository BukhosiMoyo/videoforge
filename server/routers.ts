import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router } from "./_core/trpc";
import { projectsRouter } from "./routers/projects";
import { scriptsRouter } from "./routers/scripts";
import { voicesRouter } from "./routers/voices";
import { renderJobsRouter } from "./routers/renderJobs";
import { videosRouter } from "./routers/videos";
import { roadmapRouter } from "./routers/roadmap";
import { presenterRouter } from "./routers/presenter";
import { seedRouter } from "./routers/seed";
import { batchRendersRouter } from "./routers/batchRenders";
import { mediaAssetsRouter } from "./routers/mediaAssets";

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),

  // Feature routers
  projects: projectsRouter,
  scripts: scriptsRouter,
  voices: voicesRouter,
  renderJobs: renderJobsRouter,
  videos: videosRouter,
  roadmap: roadmapRouter,
  presenter: presenterRouter,
  seed: seedRouter,
  batchRenders: batchRendersRouter,
  mediaAssets: mediaAssetsRouter,
});

export type AppRouter = typeof appRouter;
