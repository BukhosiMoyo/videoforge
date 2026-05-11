import { TRPCError } from "@trpc/server";
import { protectedProcedure, router } from "../_core/trpc";
import { createProject, createScript, createVideo, getProjects, getVideos } from "../db";

/**
 * Seed router — one-time data import helpers.
 * Used to import the existing AI Automation draft.mp4 into the library.
 */
export const seedRouter = router({
  /**
   * Import the AI Automation Hub draft video as the first library entry.
   * Idempotent — skips if a video with the same pageSlug already exists.
   */
  importAiAutomationDraft: protectedProcedure.mutation(async ({ ctx }) => {
    const seedEnabled =
      process.env.NODE_ENV === "test" ||
      process.env.VIDEOFORGE_ENABLE_DEMO_SEED === "true";
    if (!seedEnabled) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Seed route is disabled" });
    }

    const userId = ctx.user.id;

    // Check if already seeded
    const existing = await getVideos(userId);
    if (existing.some(v => v.pageSlug === "ai-automation")) {
      return { seeded: false, message: "AI Automation video already exists in library" };
    }

    // Create or reuse the AI Automation project
    let projects = await getProjects(userId);
    let project = projects.find(p => p.pageSlug === "ai-automation");

    if (!project) {
      await createProject({
        userId,
        name: "AI Automation Hub",
        pageSlug: "ai-automation",
        pageUrl: "https://symaxx.com/ai-automation",
        brandPrimary: "#7C3AED",
        brandSecondary: "#F59E0B",
        brandBackground: "#0F0F1A",
        tone: "professional",
        targetAudience: "South African business owners and operations managers",
        conversionGoal: "Book a free AI automation audit",
        description: "Explains Symaxx AI automation services — chatbots, CRM automation, document processing — and converts visitors to consultation bookings.",
      });
      projects = await getProjects(userId);
      project = projects.find(p => p.pageSlug === "ai-automation");
    }

    if (!project) throw new Error("Failed to create project");

    // Create a matching script record
    await createScript({
      projectId: project.id,
      userId,
      title: "AI Automation Hub — Draft Script",
      status: "approved",
      totalDurationEstimate: 103,
    });

    // Register the rendered draft.mp4 in the video library
    // localPath points to the file on the user's machine
    await createVideo({
      projectId: project.id,
      userId,
      title: "AI Automation Hub — Draft",
      format: "16:9",
      durationSeconds: 103,
      fileSizeMb: 7.4,
      localPath: "/Users/maxx/Projects/symaxx-ai-automation-video/draft.mp4",
      pageSlug: "ai-automation",
      voiceId: "am_onyx",
      notes: "Draft render at standard quality. Narrated by Kokoro am_onyx at 1.2x speed. Ready for final high-quality render when approved.",
    });

    return { seeded: true, message: "AI Automation Hub video imported successfully" };
  }),
});
