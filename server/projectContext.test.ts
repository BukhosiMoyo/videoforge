import { describe, expect, it } from "vitest";
import type { Project, RoadmapPage } from "../drizzle/schema";
import {
  buildProjectVideoContextFromRecords,
  formatProjectContextForPrompt,
  inferProjectIndustry,
} from "./_core/projectContext";

function project(overrides: Partial<Project>): Project {
  return {
    id: 1,
    userId: 1,
    name: "Amonia",
    websiteUrl: null,
    logoUrl: null,
    socialLinks: null,
    ctaText: null,
    pageUrl: null,
    pageSlug: null,
    localFolderPath: null,
    brandPrimary: "#7C3AED",
    brandSecondary: "#F59E0B",
    brandBackground: "#0F0F1A",
    tone: "professional",
    targetAudience: null,
    conversionGoal: null,
    description: null,
    musicMood: "corporate",
    defaultFormats: ["16:9", "9:16"],
    defaultRenderQuality: "draft",
    status: "active",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function roadmap(overrides: Partial<RoadmapPage>): RoadmapPage {
  return {
    id: 1,
    userId: 1,
    projectId: 1,
    priority: 1,
    pageName: "Homepage",
    pageSlug: "homepage",
    pageUrl: null,
    scriptStatus: "none",
    renderStatus: "none",
    videoId: null,
    videoGoal: null,
    audience: null,
    priorityLevel: null,
    recommendedFormats: null,
    source: null,
    reason: null,
    notes: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe("project context", () => {
  it("keeps sparse projects generic", () => {
    const context = buildProjectVideoContextFromRecords(project({ name: "Amonia" }));
    expect(context.inferredIndustry).toBe("generic");
    expect(context.neutralAudienceFallback).toBe("the intended viewers for this project");
    expect(context.neutralGoalFallback).toBe("help viewers understand the topic and choose a clear next step");
  });

  it("infers dental context from multiple project signals", () => {
    const context = buildProjectVideoContextFromRecords(project({
      name: "Bright Smile Dental",
      description: "Family dentist offering implants, braces, and hygienist care for nervous patients.",
    }));
    expect(context.inferredIndustry).toBe("dental");
    expect(formatProjectContextForPrompt(context)).toContain("patients evaluating care options");
  });

  it("infers SaaS context from product and roadmap signals", () => {
    const context = buildProjectVideoContextFromRecords(
      project({
        name: "FlowDesk",
        description: "A SaaS onboarding platform for teams with dashboards and integrations.",
      }),
      [
        roadmap({
          pageName: "Workflow onboarding",
          videoGoal: "Show new users how the product dashboard helps teams finish setup.",
          priorityLevel: "high",
        }),
      ]
    );
    expect(context.inferredIndustry).toBe("saas");
    expect(formatProjectContextForPrompt(context)).toContain("Workflow onboarding");
  });

  it("keeps competing weak signals generic", () => {
    expect(inferProjectIndustry({ name: "Property Dashboard" })).toBe("generic");
    expect(inferProjectIndustry({ name: "Amonia" })).toBe("generic");
  });
});
