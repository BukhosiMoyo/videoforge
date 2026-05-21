import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  createScript,
  createScene,
  deleteScene,
  getScenesByScript,
  getScriptsByProject,
  getRoadmapPagesByProject,
  updateRoadmapPage,
  updateScene,
  updateScript,
} from "../db";
import { invokeLLM } from "../_core/llm";
import { TRPCError } from "@trpc/server";
import {
  requireProjectAccess,
  requireSceneAccess,
  requireScriptAccess,
} from "../_core/access";
import {
  buildProjectVideoContext,
  formatProjectContextForPrompt,
  getProjectIndustryGuidance,
} from "../_core/projectContext";

const NATURAL_MARKETING_VIDEO_RULES = `
Video style rules:
- Write for a realistic marketing video, not a slide deck or PowerPoint.
- The viewer must never hear or see production labels like "scene one", "scene 1", "slide", "chapter", or "section".
- Scene titles are internal planning handles only. Make them short content beats, not labels.
- Narration must sound like a confident brand narrator speaking naturally.
- Educate first and sell second. Be helpful, grounded, and specific; avoid hype, gimmicks, jokes, and filler.
- Visual notes must describe real footage, product/action shots, subtle motion, and supporting graphics. Do not ask for visible scene numbers, title cards, or script labels.
`.trim();

function scriptSystemPrompt(contextBlock?: string) {
  return `You are a professional commercial video script writer.
Write scripts that fit the specific project context. Educate first and sell second. Tone is confident, helpful, and never pushy.
Return valid JSON only. Each scene's narration is what the presenter actually says — write it as natural spoken English, not bullet points.

${contextBlock ? `Project context:\n${contextBlock}\n\n` : ""}${NATURAL_MARKETING_VIDEO_RULES}`;
}

export const scriptsRouter = router({
  listByProject: protectedProcedure
    .input(z.object({ projectId: z.number() }))
    .query(async ({ ctx, input }) => {
      await requireProjectAccess(input.projectId, ctx.user.id);
      const projectScripts = await getScriptsByProject(input.projectId);
      return projectScripts.filter((script) => script.userId === ctx.user.id);
    }),

  get: protectedProcedure
    .input(z.object({ id: z.number() }))
    .query(({ ctx, input }) => requireScriptAccess(input.id, ctx.user.id)),

  create: protectedProcedure
    .input(
      z.object({
        projectId: z.number(),
        title: z.string().min(1).max(255),
      })
    )
    .mutation(async ({ ctx, input }) => {
      await requireProjectAccess(input.projectId, ctx.user.id);
      return createScript({ ...input, userId: ctx.user.id });
    }),

  update: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        title: z.string().optional(),
        status: z.enum(["draft", "enhanced", "approved", "archived"]).optional(),
        totalDurationEstimate: z.number().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      await requireScriptAccess(input.id, ctx.user.id);
      const { id, ...data } = input;
      return updateScript(id, data);
    }),

  // ── Scenes ──────────────────────────────────────────────────────────────────

  getScenes: protectedProcedure
    .input(z.object({ scriptId: z.number() }))
    .query(async ({ ctx, input }) => {
      await requireScriptAccess(input.scriptId, ctx.user.id);
      return getScenesByScript(input.scriptId);
    }),

  addScene: protectedProcedure
    .input(
      z.object({
        scriptId: z.number(),
        position: z.number(),
        title: z.string().optional(),
        narration: z.string().min(1),
        visualNotes: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      await requireScriptAccess(input.scriptId, ctx.user.id);
      const charCount = input.narration.length;
      const durationEstimate = charCount / 14.5;
      return createScene({ ...input, charCount, durationEstimate });
    }),

  updateScene: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        title: z.string().optional(),
        narration: z.string().optional(),
        visualNotes: z.string().optional(),
        position: z.number().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      await requireSceneAccess(input.id, ctx.user.id);
      const { id, ...data } = input;
      const updates: Record<string, unknown> = { ...data };
      if (data.narration) {
        updates.charCount = data.narration.length;
        updates.durationEstimate = data.narration.length / 14.5;
      }
      return updateScene(id, updates as Parameters<typeof updateScene>[1]);
    }),

  deleteScene: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      await requireSceneAccess(input.id, ctx.user.id);
      return deleteScene(input.id);
    }),

  // ── AI Generation ───────────────────────────────────────────────────────────

  generateScript: protectedProcedure
    .input(
      z.object({
        projectId: z.number().optional(),
        projectName: z.string(),
        pageUrl: z.string().optional(),
        tone: z.string().optional(),
        targetAudience: z.string().optional(),
        conversionGoal: z.string().optional(),
        durationTarget: z.number().default(180),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const projectContext = input.projectId
        ? await buildProjectVideoContext(input.projectId, ctx.user.id)
        : null;
      const contextBlock = projectContext
        ? formatProjectContextForPrompt(projectContext)
        : [
          `Project: ${input.projectName}`,
          input.pageUrl ? `Page URL: ${input.pageUrl}` : null,
          `Tone: ${input.tone || "professional"}`,
          `Target audience: ${input.targetAudience || "the intended viewers for this project"}`,
          `Primary goal: ${input.conversionGoal || "help viewers understand the topic and choose a clear next step"}`,
          "Industry guidance: Use neutral commercial language and do not assume an agency or lead-generation funnel unless the project details say so.",
        ].filter(Boolean).join("\n");
      const systemPrompt = scriptSystemPrompt(contextBlock);

      const userPrompt = `Write a ${input.durationTarget}-second video script for a page called "${input.projectName}".
${input.pageUrl ? `Page URL: ${input.pageUrl}` : ""}
Use the project context above for audience, goal, industry, tone, and visual direction.
Do not assume an agency, coaching offer, lead-generation service, or consultation funnel unless the project context explicitly indicates that.

Return a JSON object with this exact structure:
{
  "title": "Script title",
  "scenes": [
    {
      "position": 0,
      "title": "Internal beat name",
      "narration": "The spoken narration text",
      "visualNotes": "Realistic visual direction; no visible scene labels"
    }
  ]
}`;

      const response = await invokeLLM({
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "video_script",
            strict: true,
            schema: {
              type: "object",
              properties: {
                title: { type: "string" },
                scenes: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      position: { type: "integer" },
                      title: { type: "string" },
                      narration: { type: "string" },
                      visualNotes: { type: "string" },
                    },
                    required: ["position", "title", "narration", "visualNotes"],
                    additionalProperties: false,
                  },
                },
              },
              required: ["title", "scenes"],
              additionalProperties: false,
            },
          },
        },
      });

      const rawContent = response.choices[0]?.message?.content;
      const content = typeof rawContent === "string" ? rawContent : null;
      if (!content) throw new Error("No response from LLM");
      return JSON.parse(content) as { title: string; scenes: Array<{ position: number; title: string; narration: string; visualNotes: string }> };
    }),

  // Generate a complete script (with scenes) from a roadmap page in a single call.
  // This is the "one-click write script" entry point used from the Roadmap page.
  generateForPage: protectedProcedure
    .input(
      z.object({
        projectId: z.number(),
        roadmapPageId: z.number(),
        durationSeconds: z.number().min(15).max(600).default(60),
        extraInstructions: z.string().max(2000).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const project = await requireProjectAccess(input.projectId, ctx.user.id);
      const projectContext = await buildProjectVideoContext(input.projectId, ctx.user.id);

      const allPages = await getRoadmapPagesByProject(input.projectId);
      const page = allPages.find((p) => p.id === input.roadmapPageId && p.userId === ctx.user.id);
      if (!page) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Roadmap page not found" });
      }

      // Roughly: 2.4 words/sec spoken, ~14.5 chars/word average
      const targetWords = Math.round(input.durationSeconds * 2.4);
      const sceneCount = Math.max(3, Math.min(8, Math.round(input.durationSeconds / 15)));

      const systemPrompt = scriptSystemPrompt(formatProjectContextForPrompt(projectContext));

      const userPrompt = `Write a video script for the page "${page.pageName}" of ${project.name}.

Page URL: ${page.pageUrl ?? "(no url)"}
Roadmap video goal: ${page.videoGoal ?? "(not specified)"}
Roadmap audience: ${page.audience ?? "(not specified)"}
Roadmap priority: ${page.priorityLevel ?? "(not specified)"}
Why this video exists: ${page.reason ?? page.notes ?? "(not specified)"}

Video target duration: ${input.durationSeconds} seconds (~${targetWords} spoken words total)
Number of video beats: ${sceneCount}
${input.extraInstructions ? `\nExtra instructions from the user: ${input.extraInstructions}\n` : ""}

Use the project context and roadmap details above. ${getProjectIndustryGuidance(projectContext)}
Do not assume an agency, coaching offer, lead-generation service, or consultation funnel unless the project context explicitly indicates that.
Open with a direct question or problem hook. Keep the narration natural and unrushed. Make visual notes specific enough for the renderer to vary backgrounds, infographics, dashboards, reports, people, product/action shots, and CTA moments across the video.

Return JSON with this exact structure:
{
  "title": "Concise script title",
  "scenes": [
    {
      "position": 0,
      "title": "Internal beat name",
      "narration": "What the presenter actually says",
      "visualNotes": "Realistic visual direction; no visible scene labels"
    }
  ]
}`;

      const response = await invokeLLM({
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "video_script",
            strict: true,
            schema: {
              type: "object",
              properties: {
                title: { type: "string" },
                scenes: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      position: { type: "integer" },
                      title: { type: "string" },
                      narration: { type: "string" },
                      visualNotes: { type: "string" },
                    },
                    required: ["position", "title", "narration", "visualNotes"],
                    additionalProperties: false,
                  },
                },
              },
              required: ["title", "scenes"],
              additionalProperties: false,
            },
          },
        },
      });

      const rawContent = response.choices[0]?.message?.content;
      const content = typeof rawContent === "string" ? rawContent : null;
      if (!content) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Empty AI response" });
      }
      const parsed = JSON.parse(content) as {
        title: string;
        scenes: Array<{ position: number; title: string; narration: string; visualNotes: string }>;
      };

      // Persist: create script row, then create scenes, then update roadmap page
      const script = await createScript({
        projectId: input.projectId,
        userId: ctx.user.id,
        title: parsed.title || `${page.pageName} — ${input.durationSeconds}s script`,
      });

      let totalDuration = 0;
      for (const scene of parsed.scenes) {
        const charCount = scene.narration.length;
        const durationEstimate = charCount / 14.5;
        totalDuration += durationEstimate;
        await createScene({
          scriptId: script.id,
          position: scene.position,
          title: scene.title,
          narration: scene.narration,
          visualNotes: scene.visualNotes,
          charCount,
          durationEstimate,
        });
      }

      await updateScript(script.id, { totalDurationEstimate: totalDuration });
      await updateRoadmapPage(page.id, { scriptStatus: "draft" });

      return { scriptId: script.id, sceneCount: parsed.scenes.length, durationEstimate: totalDuration };
    }),

  enhanceScript: protectedProcedure
    .input(
      z.object({
        scenes: z.array(
          z.object({
            position: z.number(),
            title: z.string(),
            narration: z.string(),
            visualNotes: z.string().optional(),
          })
        ),
        projectId: z.number().optional(),
        tone: z.string().optional(),
        targetAudience: z.string().optional(),
        conversionGoal: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const scriptText = input.scenes
        .map(s => `Beat ${s.position + 1} — ${s.title}:\n${s.narration}`)
        .join("\n\n");
      const projectContext = input.projectId
        ? await buildProjectVideoContext(input.projectId, ctx.user.id)
        : null;
      const contextBlock = projectContext
        ? formatProjectContextForPrompt(projectContext)
        : [
          `Tone: ${input.tone || "professional"}`,
          `Audience: ${input.targetAudience || "the intended viewers for this project"}`,
          `Goal: ${input.conversionGoal || "help viewers understand the topic and choose a clear next step"}`,
          "Industry guidance: Use neutral commercial language and do not assume an agency or lead-generation funnel unless the script or project details say so.",
        ].join("\n");

      const response = await invokeLLM({
        messages: [
          {
            role: "system",
            content: `You are an expert video script editor. Improve the given script for better engagement, clarity, and conversion.
Keep the same structure and scene count. Make the narration more natural, energetic, and persuasive without being salesy.
Return valid JSON only.

Project context:
${contextBlock}

${NATURAL_MARKETING_VIDEO_RULES}`,
          },
          {
            role: "user",
            content: `Enhance this script:
Use the project context for tone, audience, goal, and industry.
Do not assume an agency, coaching offer, lead-generation service, or consultation funnel unless the project context explicitly indicates that.

${scriptText}

Return JSON with the same structure: { "scenes": [{ "position": 0, "title": "...", "narration": "...", "visualNotes": "..." }] }`,
          },
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "enhanced_script",
            strict: true,
            schema: {
              type: "object",
              properties: {
                scenes: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      position: { type: "integer" },
                      title: { type: "string" },
                      narration: { type: "string" },
                      visualNotes: { type: "string" },
                    },
                    required: ["position", "title", "narration", "visualNotes"],
                    additionalProperties: false,
                  },
                },
              },
              required: ["scenes"],
              additionalProperties: false,
            },
          },
        },
      });

      const rawContent = response.choices[0]?.message?.content;
      const content = typeof rawContent === "string" ? rawContent : null;
      if (!content) throw new Error("No response from LLM");
      return JSON.parse(content) as { scenes: Array<{ position: number; title: string; narration: string; visualNotes: string }> };
    }),

  // Generate and persist a script from a free-form idea (scratch path in the Create Video wizard).
  generateFromIdea: protectedProcedure
    .input(
      z.object({
        projectId: z.number(),
        videoTitle: z.string().min(1),
        videoIdea: z.string().optional(),
        durationSeconds: z.number().min(15).max(600).default(60),
        extraInstructions: z.string().max(2000).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      await requireProjectAccess(input.projectId, ctx.user.id);
      const projectContext = await buildProjectVideoContext(input.projectId, ctx.user.id);
      const targetWords = Math.round(input.durationSeconds * 2.4);
      const sceneCount = Math.max(3, Math.min(8, Math.round(input.durationSeconds / 15)));

      const systemPrompt = scriptSystemPrompt(formatProjectContextForPrompt(projectContext));

      const userPrompt = `Write a video script for the following idea.

Video title: "${input.videoTitle}"
${input.videoIdea ? `Idea / brief: ${input.videoIdea}` : ""}
Target duration: ${input.durationSeconds} seconds (~${targetWords} spoken words total)
Number of video beats: ${sceneCount}
${input.extraInstructions ? `\nExtra instructions: ${input.extraInstructions}\n` : ""}

Use the project context above for audience, goal, industry, tone, and visual direction. ${getProjectIndustryGuidance(projectContext)}
Do not assume an agency, coaching offer, lead-generation service, or consultation funnel unless the project context explicitly indicates that.

Return JSON with this exact structure:
{
  "title": "Concise script title",
  "scenes": [
    {
      "position": 0,
      "title": "Internal beat name",
      "narration": "What the presenter actually says",
      "visualNotes": "Realistic visual direction; no visible scene labels"
    }
  ]
}`;

      const response = await invokeLLM({
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "video_script",
            strict: true,
            schema: {
              type: "object",
              properties: {
                title: { type: "string" },
                scenes: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      position: { type: "integer" },
                      title: { type: "string" },
                      narration: { type: "string" },
                      visualNotes: { type: "string" },
                    },
                    required: ["position", "title", "narration", "visualNotes"],
                    additionalProperties: false,
                  },
                },
              },
              required: ["title", "scenes"],
              additionalProperties: false,
            },
          },
        },
      });

      const rawContent2 = response.choices[0]?.message?.content;
      const content2 = typeof rawContent2 === "string" ? rawContent2 : null;
      if (!content2) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Empty AI response" });

      const parsed = JSON.parse(content2) as {
        title: string;
        scenes: Array<{ position: number; title: string; narration: string; visualNotes: string }>;
      };

      // Persist script + scenes
      const script = await createScript({
        projectId: input.projectId,
        userId: ctx.user.id,
        title: parsed.title || input.videoTitle,
      });

      let totalDuration = 0;
      for (const scene of parsed.scenes) {
        const charCount = scene.narration.length;
        const durationEstimate = charCount / 14.5;
        totalDuration += durationEstimate;
        await createScene({
          scriptId: script.id,
          position: scene.position,
          title: scene.title,
          narration: scene.narration,
          visualNotes: scene.visualNotes,
          charCount,
          durationEstimate,
        });
      }

      await updateScript(script.id, { totalDurationEstimate: totalDuration });

      return { scriptId: script.id, sceneCount: parsed.scenes.length, durationEstimate: totalDuration };
    }),
});
