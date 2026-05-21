import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { createRoadmapPage, getRoadmapPages, getRoadmapPagesByProject, getVideosByProject, updateRoadmapPage } from "../db";
import {
  requireProjectAccess,
  requireRoadmapPageAccess,
} from "../_core/access";
import { TRPCError } from "@trpc/server";
import { roadmapSuggestionSchema, type RoadmapSuggestion } from "@shared/roadmap";
import {
  fetchSitemapUrls,
  generateIdeaRoadmapSuggestions,
  generateWebsiteRoadmapSuggestions,
  normalizeComparableUrl,
  normalizeIdeaLines,
  normalizeWebsiteUrl,
  parseSitemapXml,
  slugFromPageUrlOrTitle,
} from "../_core/roadmapBuilder";
import { buildProjectVideoContext } from "../_core/projectContext";

const MAX_UPLOADED_SITEMAP_XML_LENGTH = 512 * 1024;

const suggestionInput = roadmapSuggestionSchema.extend({
  pageUrl: z.string().max(512).optional().transform((value) => value?.trim() || undefined),
  audience: z.string().max(1000).optional().transform((value) => value?.trim() || undefined),
});

function mapSuggestionToRoadmapRow(
  suggestion: RoadmapSuggestion,
  params: {
    projectId: number;
    userId: number;
    priority: number;
    source: "website" | "ideas" | "manual";
    scriptStatus?: "none" | "draft" | "approved";
  }
) {
  return {
    userId: params.userId,
    projectId: params.projectId,
    priority: params.priority,
    pageName: suggestion.title.trim(),
    pageSlug: slugFromPageUrlOrTitle(suggestion.pageUrl, suggestion.title),
    pageUrl: suggestion.pageUrl?.trim() || null,
    videoGoal: suggestion.videoGoal.trim(),
    audience: suggestion.audience?.trim() || null,
    priorityLevel: suggestion.priority,
    recommendedFormats: suggestion.recommendedFormats,
    source: params.source,
    reason: suggestion.reason.trim(),
    scriptStatus: params.scriptStatus,
  };
}

export const roadmapRouter = router({
  listByProject: protectedProcedure
    .input(z.object({ projectId: z.number() }))
    .query(async ({ ctx, input }) => {
      await requireProjectAccess(input.projectId, ctx.user.id);
      const [pages, videos] = await Promise.all([
        getRoadmapPagesByProject(input.projectId),
        getVideosByProject(input.projectId, "active"),
      ]);
      const scopedVideos = videos.filter((video) => video.userId === ctx.user.id && video.projectId === input.projectId);
      const videosById = new Map(scopedVideos.map((video) => [video.id, video]));
      const videosBySlug = new Map(
        scopedVideos
          .filter((video) => video.pageSlug)
          .map((video) => [video.pageSlug, video])
      );
      return pages
        .filter((page) => page.userId === ctx.user.id && page.projectId === input.projectId)
        .map((page) => ({
          ...page,
          video: page.videoId
            ? videosById.get(page.videoId) ?? null
            : page.pageSlug
              ? videosBySlug.get(page.pageSlug) ?? null
              : null,
        }));
    }),

  seedForProject: protectedProcedure
    .input(z.object({ projectId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      await requireProjectAccess(input.projectId, ctx.user.id);
      const existing = await getRoadmapPagesByProject(input.projectId);
      const scopedExisting = existing.filter((page) => page.userId === ctx.user.id && page.projectId === input.projectId);
      return scopedExisting;
    }),

  suggestFromWebsite: protectedProcedure
    .input(z.object({ projectId: z.number(), websiteUrl: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      const project = await requireProjectAccess(input.projectId, ctx.user.id);
      const projectContext = await buildProjectVideoContext(input.projectId, ctx.user.id);
      const websiteUrl = input.websiteUrl?.trim() || project.websiteUrl?.trim();
      if (!websiteUrl) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Website URL is required" });
      }
      const normalizedUrl = normalizeWebsiteUrl(websiteUrl).toString();
      const pageUrls = await fetchSitemapUrls(normalizedUrl);
      return generateWebsiteRoadmapSuggestions({
        projectName: project.name,
        websiteUrl: normalizedUrl,
        pageUrls,
        targetAudience: project.targetAudience,
        conversionGoal: project.conversionGoal,
        tone: project.tone,
        projectContext,
      });
    }),

  suggestFromSitemapUpload: protectedProcedure
    .input(z.object({
      projectId: z.number(),
      sitemapXml: z.string().min(1).max(MAX_UPLOADED_SITEMAP_XML_LENGTH),
      websiteUrl: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const project = await requireProjectAccess(input.projectId, ctx.user.id);
      const pageUrls = parseSitemapXml(input.sitemapXml);
      if (pageUrls.length === 0) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "No page URLs found in sitemap" });
      }

      const existing = await getRoadmapPagesByProject(input.projectId);
      const existingUrls = new Set(
        existing
          .filter((page) => page.userId === ctx.user.id && page.projectId === input.projectId && page.pageUrl)
          .flatMap((page) => {
            try {
              return [normalizeComparableUrl(page.pageUrl as string)];
            } catch {
              return [];
            }
          })
      );
      const newPageUrls = pageUrls
        .filter((url) => !existingUrls.has(normalizeComparableUrl(url)))
        .slice(0, 40);

      if (newPageUrls.length === 0) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "No new sitemap pages found" });
      }

      const projectContext = await buildProjectVideoContext(input.projectId, ctx.user.id);
      const websiteUrl = input.websiteUrl?.trim() || project.websiteUrl?.trim() || pageUrls[0];
      const normalizedUrl = normalizeWebsiteUrl(websiteUrl).toString();
      return generateWebsiteRoadmapSuggestions({
        projectName: project.name,
        websiteUrl: normalizedUrl,
        pageUrls: newPageUrls,
        targetAudience: project.targetAudience,
        conversionGoal: project.conversionGoal,
        tone: project.tone,
        projectContext,
      });
    }),

  suggestFromIdeas: protectedProcedure
    .input(z.object({ projectId: z.number(), ideasText: z.string().min(1).max(10000) }))
    .mutation(async ({ ctx, input }) => {
      const project = await requireProjectAccess(input.projectId, ctx.user.id);
      const projectContext = await buildProjectVideoContext(input.projectId, ctx.user.id);
      const ideas = normalizeIdeaLines(input.ideasText);
      if (ideas.length === 0) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Ideas are required" });
      }
      return generateIdeaRoadmapSuggestions({
        projectName: project.name,
        ideas,
        targetAudience: project.targetAudience,
        conversionGoal: project.conversionGoal,
        tone: project.tone,
        projectContext,
      });
    }),

  createFromSuggestions: protectedProcedure
    .input(z.object({
      projectId: z.number(),
      source: z.enum(["website", "ideas"]),
      suggestions: z.array(suggestionInput).min(1).max(20),
    }))
    .mutation(async ({ ctx, input }) => {
      await requireProjectAccess(input.projectId, ctx.user.id);
      const selected = input.suggestions.filter((suggestion) => suggestion.selected);
      if (selected.length === 0) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Select at least one roadmap item" });
      }
      const existing = await getRoadmapPagesByProject(input.projectId);
      const created = [];
      for (let index = 0; index < selected.length; index += 1) {
        const suggestion = selected[index];
        created.push(await createRoadmapPage(mapSuggestionToRoadmapRow(suggestion, {
          projectId: input.projectId,
          userId: ctx.user.id,
          priority: existing.length + index + 1,
          source: input.source,
        })));
      }
      return created;
    }),

  createManualItem: protectedProcedure
    .input(z.object({
      projectId: z.number(),
      item: suggestionInput,
      scriptStatus: z.enum(["none", "draft", "approved"]).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      await requireProjectAccess(input.projectId, ctx.user.id);
      const existing = await getRoadmapPagesByProject(input.projectId);
      return createRoadmapPage(mapSuggestionToRoadmapRow(
        { ...input.item, selected: true },
        {
          projectId: input.projectId,
          userId: ctx.user.id,
          priority: existing.length + 1,
          source: "manual",
          scriptStatus: input.scriptStatus ?? "none",
        }
      ));
    }),

  list: protectedProcedure.query(async ({ ctx }) => {
    return getRoadmapPages(ctx.user.id);
  }),

  update: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        scriptStatus: z.enum(["none", "draft", "approved"]).optional(),
        renderStatus: z.enum(["none", "queued", "rendering", "complete"]).optional(),
        videoId: z.number().optional(),
        projectId: z.number().optional(),
        notes: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const page = await requireRoadmapPageAccess(input.id, ctx.user.id, input.projectId);
      if (page.projectId == null) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Roadmap item is not project scoped" });
      }
      await requireProjectAccess(page.projectId, ctx.user.id);
      const { id, ...data } = input;
      return updateRoadmapPage(id, data);
    }),
});
