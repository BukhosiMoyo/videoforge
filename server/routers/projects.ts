import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { invokeLLM } from "../_core/llm";
import {
  createProject,
  deleteProject,
  getProjectById,
  getProjects,
  updateProject,
} from "../db";
import {
  buildProjectVideoContext,
  formatProjectContextForPrompt,
} from "../_core/projectContext";
import { fetchSitemapUrls } from "../_core/roadmapBuilder";

const socialLinkSchema = z.object({
  platform: z.enum(["facebook", "instagram", "linkedin", "tiktok", "youtube", "x", "other"]),
  label: z.string().optional(),
  url: z.string().min(1),
});

export const projectsRouter = router({
  list: protectedProcedure.query(({ ctx }) => getProjects(ctx.user.id)),

  get: protectedProcedure
    .input(z.object({ id: z.number() }))
    .query(({ input }) => getProjectById(input.id)),

  getVideoContext: protectedProcedure
    .input(z.object({ projectId: z.number() }))
    .query(({ ctx, input }) => buildProjectVideoContext(input.projectId, ctx.user.id)),

  create: protectedProcedure
    .input(
      z.object({
        name: z.string().min(1).max(255),
        websiteUrl: z.string().optional().transform(v => v?.trim() || undefined),
        logoUrl: z.string().optional().transform(v => v?.trim() || undefined),
        socialLinks: z.array(socialLinkSchema).optional(),
        ctaText: z.string().max(255).optional().transform(v => v?.trim() || undefined),
        localFolderPath: z.string().optional(),
        pageUrl: z.string().optional(),
        pageSlug: z.string().optional(),
        brandPrimary: z.string().optional(),
        brandSecondary: z.string().optional(),
        brandBackground: z.string().optional(),
        tone: z
          .enum(["professional", "conversational", "energetic", "educational", "authoritative"])
          .optional(),
        targetAudience: z.string().optional(),
        conversionGoal: z.string().optional(),
        description: z.string().optional(),
        musicMood: z.enum(["cinematic", "uplifting", "corporate", "motivational", "tech", "minimal"]).optional(),
        defaultFormats: z.array(z.string()).optional(),
        defaultRenderQuality: z.enum(["preview", "draft", "high"]).optional(),
      })
    )
    .mutation(({ ctx, input }) =>
      createProject({ ...input, userId: ctx.user.id })
    ),

  update: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        name: z.string().min(1).max(255).optional(),
        websiteUrl: z.string().optional().transform(v => v?.trim() || undefined),
        logoUrl: z.string().optional().transform(v => v?.trim() || undefined),
        socialLinks: z.array(socialLinkSchema).optional(),
        ctaText: z.string().max(255).optional().transform(v => v?.trim() || undefined),
        localFolderPath: z.string().optional(),
        pageUrl: z.string().optional(),
        pageSlug: z.string().optional(),
        brandPrimary: z.string().optional(),
        brandSecondary: z.string().optional(),
        brandBackground: z.string().optional(),
        tone: z
          .enum(["professional", "conversational", "energetic", "educational", "authoritative"])
          .optional(),
        targetAudience: z.string().optional(),
        conversionGoal: z.string().optional(),
        description: z.string().optional(),
        musicMood: z.enum(["cinematic", "uplifting", "corporate", "motivational", "tech", "minimal"]).optional(),
        defaultFormats: z.array(z.string()).optional(),
        defaultRenderQuality: z.enum(["preview", "draft", "high"]).optional(),
        status: z.enum(["active", "archived"]).optional(),
      })
    )
    .mutation(({ input }) => {
      const { id, ...data } = input;
      return updateProject(id, data);
    }),

  delete: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(({ input }) => deleteProject(input.id)),

  generateDescription: protectedProcedure
    .input(z.object({ name: z.string().min(1) }))
    .mutation(async ({ input }) => {
      const response = await invokeLLM({
        messages: [
          {
            role: "system",
            content:
              "You are a concise copywriter. Write a single short project description (2–3 sentences, max 60 words) for a video production project. Describe what the brand does, who they serve, and what kind of videos will be produced. Return plain text only — no markdown, no quotes, no labels.",
          },
          {
            role: "user",
            content: `Project name: "${input.name}". Write the description now.`,
          },
        ],
      });
      const text = response?.choices?.[0]?.message?.content ?? "";
      return { description: typeof text === "string" ? text.trim() : "" };
    }),

  suggestVideoIdeas: protectedProcedure
    .input(z.object({ projectId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const projectContext = await buildProjectVideoContext(input.projectId, ctx.user.id);

      let sitemapPages: string[] = [];
      if (projectContext.websiteUrl) {
        sitemapPages = await fetchSitemapUrls(projectContext.websiteUrl).catch(() => []);
      }

      const sitemapContext = sitemapPages.length > 0
        ? `\n\nActual pages found in sitemap:\n${sitemapPages.map(u => `- ${u}`).join("\n")}`
        : "";

      const prompt = `You are a video content strategist. Suggest video ideas for the current project using only the project context below.

${formatProjectContextForPrompt(projectContext)}${sitemapContext}

Suggest 6 high-priority website pages or topics that would benefit most from a short commercial video. Prioritise sitemap pages if available. For each suggestion, provide:
- page: the URL path (e.g. /services/seo)
- title: a compelling video title (max 10 words)
- hook: a one-sentence hook that opens the video (max 20 words)

Do not assume an agency, coaching offer, lead-generation service, or consultation funnel unless the project context explicitly indicates that.
Return a JSON object with a suggestions array only, no markdown.`;

      const response = await invokeLLM({
        messages: [
          { role: "system", content: "You are a video content strategist. Return only valid JSON." },
          { role: "user", content: prompt },
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "video_suggestions",
            strict: true,
            schema: {
              type: "object",
              properties: {
                suggestions: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      page: { type: "string" },
                      title: { type: "string" },
                      hook: { type: "string" },
                    },
                    required: ["page", "title", "hook"],
                    additionalProperties: false,
                  },
                },
              },
              required: ["suggestions"],
              additionalProperties: false,
            },
          },
        },
      });

      const content = response?.choices?.[0]?.message?.content ?? "{}";
      const parsed = JSON.parse(typeof content === "string" ? content : JSON.stringify(content));
      return (parsed.suggestions ?? []) as Array<{ page: string; title: string; hook: string }>;
    }),
});
