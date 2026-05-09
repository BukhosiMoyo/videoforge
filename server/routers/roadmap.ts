import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { getRoadmapPages, getRoadmapPagesByProject, getProjectById, updateRoadmapPage, upsertRoadmapPage } from "../db";
import { invokeLLM } from "../_core/llm";
import https from "https";
import http from "http";

const DEFAULT_PAGES = [
  { priority: 1, pageName: "AI Automation Hub",       pageSlug: "ai-automation",                    pageUrl: "https://symaxx.com/ai-automation" },
  { priority: 2, pageName: "Lead Generation",          pageSlug: "digital-marketing/lead-generation", pageUrl: "https://symaxx.com/digital-marketing/lead-generation" },
  { priority: 3, pageName: "Google Ads Management",   pageSlug: "digital-marketing/google-ads",      pageUrl: "https://symaxx.com/digital-marketing/google-ads" },
  { priority: 4, pageName: "Website Design",          pageSlug: "web-design",                        pageUrl: "https://symaxx.com/web-design" },
  { priority: 5, pageName: "Social Media Marketing",  pageSlug: "digital-marketing/social-media",    pageUrl: "https://symaxx.com/digital-marketing/social-media-marketing" },
  { priority: 6, pageName: "About Symaxx",            pageSlug: "about",                             pageUrl: "https://symaxx.com/about" },
  { priority: 7, pageName: "Pricing & ROI",           pageSlug: "pricing",                           pageUrl: "https://symaxx.com/pricing" },
  { priority: 8, pageName: "Email Marketing",         pageSlug: "digital-marketing/email-marketing", pageUrl: "https://symaxx.com/digital-marketing/email-marketing" },
  { priority: 9, pageName: "Custom AI Agents",        pageSlug: "ai-automation/custom-ai-agents",    pageUrl: "https://symaxx.com/ai-automation/custom-ai-agents" },
  { priority: 10, pageName: "B2B Lead Generation",   pageSlug: "digital-marketing/b2b-lead-gen",    pageUrl: "https://symaxx.com/digital-marketing/b2b-lead-generation" },
];

async function fetchSitemapPages(websiteUrl: string): Promise<string[]> {
  try {
    const sitemapUrl = websiteUrl.replace(/\/$/, "") + "/sitemap.xml";
    const xml = await new Promise<string>((resolve, reject) => {
      const client = sitemapUrl.startsWith("https") ? https : http;
      const req = client.get(sitemapUrl, { headers: { "User-Agent": "VideoForge/1.0" } }, (res) => {
        let data = "";
        res.on("data", (chunk: Buffer) => { data += chunk.toString(); });
        res.on("end", () => resolve(data));
      });
      req.on("error", reject);
      req.setTimeout(5000, () => { req.destroy(); reject(new Error("timeout")); });
    });
    const locMatches = xml.match(/<loc>([^<]+)<\/loc>/g) ?? [];
    return locMatches
      .map(m => m.replace(/<\/?loc>/g, "").trim())
      .filter(u => !u.includes(".xml") && !u.includes(".png") && !u.includes(".jpg") && !u.includes(".css"))
      .slice(0, 40);
  } catch {
    return [];
  }
}

export const roadmapRouter = router({
  listByProject: protectedProcedure
    .input(z.object({ projectId: z.number() }))
    .query(({ input }) => getRoadmapPagesByProject(input.projectId)),

  seedForProject: protectedProcedure
    .input(z.object({ projectId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      // Don't re-seed if pages already exist for this project
      const existing = await getRoadmapPagesByProject(input.projectId);
      if (existing.length > 0) return existing;

      const project = await getProjectById(input.projectId);
      const websiteUrl = (project?.websiteUrl ?? "").trim();

      let pages: Array<{ pageName: string; pageSlug: string; pageUrl: string; priority: number }> = [];

      // 1. Try to build from real sitemap
      if (websiteUrl) {
        const sitemapUrls = await fetchSitemapPages(websiteUrl);
        if (sitemapUrls.length > 0) {
          const prompt = `You are a video content strategist. Given these pages from the sitemap of "${project?.name ?? "the website"}" (${websiteUrl}), pick the 10 most important pages for explainer videos and rank them by priority.

Sitemap pages:
${sitemapUrls.map(u => `- ${u}`).join("\n")}

For each selected page return:
- pageName: short human-readable name (max 5 words)
- pageSlug: the path segment after the domain (e.g. /services/seo)
- pageUrl: the full URL
- priority: 1-10 (1 = highest)

Return JSON only.`;
          try {
            const response = await invokeLLM({
              messages: [
                { role: "system", content: "You are a video content strategist. Return only valid JSON." },
                { role: "user", content: prompt },
              ],
              response_format: {
                type: "json_schema",
                json_schema: {
                  name: "roadmap_pages",
                  strict: true,
                  schema: {
                    type: "object",
                    properties: {
                      pages: {
                        type: "array",
                        items: {
                          type: "object",
                          properties: {
                            pageName: { type: "string" },
                            pageSlug: { type: "string" },
                            pageUrl: { type: "string" },
                            priority: { type: "number" },
                          },
                          required: ["pageName", "pageSlug", "pageUrl", "priority"],
                          additionalProperties: false,
                        },
                      },
                    },
                    required: ["pages"],
                    additionalProperties: false,
                  },
                },
              },
            });
            const content = response?.choices?.[0]?.message?.content ?? "{}";
            const parsed = JSON.parse(typeof content === "string" ? content : JSON.stringify(content));
            pages = (parsed.pages ?? []) as typeof pages;
          } catch {
            // Fall through to defaults
          }
        }
      }

      // 2. Fall back to the hardcoded Symaxx defaults if nothing was generated
      if (pages.length === 0) {
        pages = DEFAULT_PAGES.map(p => ({ pageName: p.pageName, pageSlug: p.pageSlug, pageUrl: p.pageUrl, priority: p.priority }));
      }

      // 3. Upsert all pages for this project
      for (const page of pages) {
        await upsertRoadmapPage({ ...page, userId: ctx.user.id, projectId: input.projectId });
      }
      return getRoadmapPagesByProject(input.projectId);
    }),

  list: protectedProcedure.query(async ({ ctx }) => {
    const pages = await getRoadmapPages(ctx.user.id);
    // Seed defaults on first load
    if (pages.length === 0) {
      for (const page of DEFAULT_PAGES) {
        await upsertRoadmapPage({ ...page, userId: ctx.user.id });
      }
      return getRoadmapPages(ctx.user.id);
    }
    return pages;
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
    .mutation(({ input }) => {
      const { id, ...data } = input;
      return updateRoadmapPage(id, data);
    }),
});
