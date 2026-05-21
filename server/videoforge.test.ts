import { describe, expect, it, vi, beforeEach } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

vi.mock("./_core/llm", () => ({
  invokeLLM: vi.fn().mockResolvedValue({
    choices: [
      {
        message: {
          content: JSON.stringify({
            suggestions: [
              {
                title: "Homepage Intro",
                pageUrl: "https://example.com/",
                videoGoal: "Introduce the company",
                audience: "Prospects",
                priority: "high",
                recommendedFormats: ["16:9", "9:16"],
                reason: "High intent landing page",
              },
              {
                title: "SEO Service Video",
                pageUrl: "https://example.com/seo",
                videoGoal: "Explain the SEO offer",
                audience: "Marketing leads",
                priority: "medium",
                recommendedFormats: ["16:9"],
                reason: "Core service page",
              },
            ],
          }),
        },
      },
    ],
  }),
}));

// ─── Mock DB helpers ──────────────────────────────────────────────────────────

vi.mock("./db", () => ({
  upsertUser: vi.fn(),
  getUserByOpenId: vi.fn(),
  // Projects
  getProjects: vi.fn().mockResolvedValue([]),
  getProjectById: vi.fn().mockResolvedValue(undefined),
  createProject: vi.fn().mockResolvedValue({ insertId: 1 }),
  updateProject: vi.fn().mockResolvedValue(undefined),
  deleteProject: vi.fn().mockResolvedValue(undefined),
  // Scripts
  getScriptsByProject: vi.fn().mockResolvedValue([]),
  getScriptById: vi.fn().mockResolvedValue(undefined),
  createScript: vi.fn().mockResolvedValue({ insertId: 10 }),
  updateScript: vi.fn().mockResolvedValue(undefined),
  // Scenes
  getScenesByScript: vi.fn().mockResolvedValue([]),
  getSceneById: vi.fn().mockResolvedValue(undefined),
  createScene: vi.fn().mockResolvedValue({ insertId: 20 }),
  updateScene: vi.fn().mockResolvedValue(undefined),
  deleteScene: vi.fn().mockResolvedValue(undefined),
  // Voices
  getVoiceProfiles: vi.fn().mockResolvedValue([]),
  getVoiceProfilesForProject: vi.fn().mockResolvedValue([]),
  createVoiceProfile: vi.fn().mockResolvedValue(undefined),
  // Render Jobs
  getRenderJobs: vi.fn().mockResolvedValue([]),
  getRenderJobById: vi.fn().mockResolvedValue(undefined),
  createRenderJob: vi.fn().mockResolvedValue({ insertId: 30 }),
  updateRenderJob: vi.fn().mockResolvedValue(undefined),
  // Project Media Assets
  getProjectMediaAssetsByProject: vi.fn().mockResolvedValue([]),
  getProjectMediaAssetById: vi.fn().mockResolvedValue(undefined),
  getProjectMediaAssetsByIds: vi.fn().mockResolvedValue([]),
  createProjectMediaAsset: vi.fn().mockResolvedValue(undefined),
  deleteProjectMediaAsset: vi.fn().mockResolvedValue(undefined),
  // Videos
  getVideos: vi.fn().mockResolvedValue([]),
  getVideosByProject: vi.fn().mockResolvedValue([]),
  getVideoById: vi.fn().mockResolvedValue(undefined),
  createVideo: vi.fn().mockResolvedValue({ insertId: 40 }),
  updateVideo: vi.fn().mockResolvedValue(undefined),
  deleteVideo: vi.fn().mockResolvedValue(undefined),
  archiveVideosByProject: vi.fn().mockResolvedValue(undefined),
  // Roadmap
  getRoadmapPages: vi.fn().mockResolvedValue([]),
  getRoadmapPagesByProject: vi.fn().mockResolvedValue([]),
  getRoadmapPageById: vi.fn().mockResolvedValue(undefined),
  upsertRoadmapPage: vi.fn().mockResolvedValue(undefined),
  createRoadmapPage: vi.fn().mockImplementation(async (data) => ({ id: 100, ...data, createdAt: new Date(), updatedAt: new Date() })),
  updateRoadmapPage: vi.fn().mockResolvedValue(undefined),
  // Presenter
  getPresenterProfiles: vi.fn().mockResolvedValue([]),
  createPresenterProfile: vi.fn().mockResolvedValue({ insertId: 50 }),
  updatePresenterProfile: vi.fn().mockResolvedValue(undefined),
}));

// ─── Test context factory ─────────────────────────────────────────────────────

function makeCtx(overrides: Partial<TrpcContext> = {}): TrpcContext {
  return {
    user: {
      id: 1,
      openId: "test-user",
      email: "test@symaxx.com",
      name: "Test User",
      loginMethod: "manus",
      role: "user",
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {
      clearCookie: vi.fn(),
    } as unknown as TrpcContext["res"],
    ...overrides,
  };
}

beforeEach(async () => {
  const { getProjectById, getScriptById } = await import("./db");
  vi.mocked(getProjectById).mockResolvedValue({
    id: 1,
    userId: 1,
    name: "Test Project",
    websiteUrl: null,
    logoUrl: null,
    socialLinks: null,
    ctaText: null,
    pageUrl: null,
    pageSlug: null,
    localFolderPath: null,
    brandPrimary: null,
    brandSecondary: null,
    brandBackground: null,
    tone: "professional",
    targetAudience: null,
    conversionGoal: null,
    description: null,
    musicMood: null,
    defaultFormats: null,
    defaultRenderQuality: null,
    status: "active",
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  vi.mocked(getScriptById).mockResolvedValue({
    id: 10,
    projectId: 1,
    userId: 1,
    title: "Test Script",
    status: "draft",
    totalDurationEstimate: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
});

// ─── Auth ─────────────────────────────────────────────────────────────────────

describe("auth.me", () => {
  it("returns the current user when authenticated", async () => {
    const ctx = makeCtx();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.auth.me();
    expect(result).toMatchObject({ id: 1, email: "test@symaxx.com" });
  });

  it("returns null when not authenticated", async () => {
    const ctx = makeCtx({ user: null });
    const caller = appRouter.createCaller(ctx);
    const result = await caller.auth.me();
    expect(result).toBeNull();
  });
});

// ─── Projects ─────────────────────────────────────────────────────────────────

describe("projects.list", () => {
  it("returns an empty array when no projects exist", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const result = await caller.projects.list();
    expect(Array.isArray(result)).toBe(true);
    expect(result).toHaveLength(0);
  });
});

describe("projects.create", () => {
  it("creates a project with required fields", async () => {
    const { createProject } = await import("./db");
    const caller = appRouter.createCaller(makeCtx());
    await caller.projects.create({
      name: "AI Automation Hub",
      pageSlug: "ai-automation",
    });
    expect(createProject).toHaveBeenCalledWith(
      expect.objectContaining({ name: "AI Automation Hub", userId: 1 })
    );
  });

  it("rejects empty project name", async () => {
    const caller = appRouter.createCaller(makeCtx());
    await expect(caller.projects.create({ name: "" })).rejects.toThrow();
  });
});

describe("projects.getVideoContext", () => {
  it("returns project-aware context for the current user's project", async () => {
    const { getProjectById } = await import("./db");
    vi.mocked(getProjectById).mockResolvedValueOnce({
      id: 1,
      userId: 1,
      name: "Bright Smile Dental",
      websiteUrl: "https://brightsmile.example",
      logoUrl: null,
      socialLinks: null,
      ctaText: "Schedule a visit",
      pageUrl: null,
      pageSlug: null,
      localFolderPath: null,
      brandPrimary: "#2F80ED",
      brandSecondary: null,
      brandBackground: null,
      tone: "calm",
      targetAudience: "families and patients",
      conversionGoal: "help patients understand treatment options",
      description: "A dental practice focused on patient education.",
      musicMood: null,
      defaultFormats: null,
      defaultRenderQuality: null,
      status: "active",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const caller = appRouter.createCaller(makeCtx());
    const result = await caller.projects.getVideoContext({ projectId: 1 });

    expect(result).toMatchObject({
      name: "Bright Smile Dental",
      inferredIndustry: "dental",
      targetAudience: "families and patients",
      conversionGoal: "help patients understand treatment options",
      brand: { primaryColor: "#2F80ED", ctaText: "Schedule a visit" },
    });
  });
});

// ─── Scripts ──────────────────────────────────────────────────────────────────

describe("scripts.listByProject", () => {
  it("returns scripts for a given project", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const result = await caller.scripts.listByProject({ projectId: 1 });
    expect(Array.isArray(result)).toBe(true);
  });
});

describe("scripts.create", () => {
  it("creates a script with title and projectId", async () => {
    const { createScript } = await import("./db");
    const caller = appRouter.createCaller(makeCtx());
    await caller.scripts.create({ projectId: 1, title: "Test Script" });
    expect(createScript).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 1, title: "Test Script", userId: 1 })
    );
  });
});

describe("scripts.generateForPage", () => {
  it("throws NOT_FOUND when project missing", async () => {
    const { getProjectById } = await import("./db");
    vi.mocked(getProjectById).mockResolvedValueOnce(undefined);
    const caller = appRouter.createCaller(makeCtx());
    await expect(
      caller.scripts.generateForPage({
        projectId: 999,
        roadmapPageId: 1,
        durationSeconds: 60,
      })
    ).rejects.toThrow(/Project not found/);
  });

  it("throws NOT_FOUND when roadmap page missing", async () => {
    const { getProjectById, getRoadmapPagesByProject } = await import("./db");
    vi.mocked(getProjectById).mockResolvedValueOnce({
      id: 1,
      userId: 1,
      name: "P",
      websiteUrl: null,
      pageUrl: null,
      pageSlug: null,
      localFolderPath: null,
      brandPrimary: null,
      brandSecondary: null,
      brandBackground: null,
      tone: "professional",
      targetAudience: null,
      conversionGoal: null,
      description: null,
      status: "active",
      createdAt: new Date(),
      updatedAt: new Date(),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    vi.mocked(getRoadmapPagesByProject).mockResolvedValueOnce([]);
    const caller = appRouter.createCaller(makeCtx());
    await expect(
      caller.scripts.generateForPage({
        projectId: 1,
        roadmapPageId: 99,
        durationSeconds: 60,
      })
    ).rejects.toThrow(/Roadmap page not found/);
  });

  it("rejects out-of-range durationSeconds", async () => {
    const caller = appRouter.createCaller(makeCtx());
    await expect(
      caller.scripts.generateForPage({
        projectId: 1,
        roadmapPageId: 1,
        durationSeconds: 5,
      })
    ).rejects.toThrow();
    await expect(
      caller.scripts.generateForPage({
        projectId: 1,
        roadmapPageId: 1,
        durationSeconds: 9999,
      })
    ).rejects.toThrow();
  });
});

// ─── Render Jobs ──────────────────────────────────────────────────────────────

describe("renderJobs.list", () => {
  it("returns an empty array when no jobs exist", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const result = await caller.renderJobs.list();
    expect(Array.isArray(result)).toBe(true);
  });
});

describe("renderJobs.create", () => {
  it("creates a render job with required fields", async () => {
    const { createRenderJob } = await import("./db");
    const caller = appRouter.createCaller(makeCtx());
    await caller.renderJobs.create({
      projectId: 1,
      scriptId: 10,
      format: "16:9",
      quality: "draft",
    });
    expect(createRenderJob).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 1,
        scriptId: 10,
        format: "16:9",
        quality: "draft",
        voiceId: "coral",
        voiceSpeed: 1,
        status: "queued",
        userId: 1,
      })
    );
  });

  it("rejects invalid format values", async () => {
    const caller = appRouter.createCaller(makeCtx());
    await expect(
      caller.renderJobs.create({
        projectId: 1,
        scriptId: 10,
        format: "4:3" as "16:9",
        quality: "draft",
      })
    ).rejects.toThrow();
  });
});

describe("renderJobs.retry", () => {
  it("clones a failed job as a fresh queued job", async () => {
    const { getRenderJobById, createRenderJob } = await import("./db");
    vi.mocked(getRenderJobById).mockResolvedValueOnce({
      id: 5,
      userId: 1,
      projectId: 1,
      scriptId: 10,
      voiceId: "am_onyx",
      voiceSpeed: 1.2,
      format: "16:9",
      quality: "draft",
      status: "failed",
      progress: 0,
      errorMessage: "Timeout",
      outputPath: null,
      outputStorageKey: null,
      durationSeconds: null,
      fileSizeMb: null,
      estimatedCompletionSeconds: 180,
      startedAt: null,
      completedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const caller = appRouter.createCaller(makeCtx());
    await caller.renderJobs.retry({ id: 5 });
    expect(createRenderJob).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 1,
        scriptId: 10,
        status: "queued",
        progress: 0,
        userId: 1,
      })
    );
  });

  it("rejects retry when job is not failed", async () => {
    const { getRenderJobById } = await import("./db");
    vi.mocked(getRenderJobById).mockResolvedValueOnce({
      id: 6,
      userId: 1,
      projectId: 1,
      scriptId: 10,
      voiceId: null,
      voiceSpeed: 1.2,
      format: "16:9",
      quality: "draft",
      status: "complete",
      progress: 100,
      errorMessage: null,
      outputPath: null,
      outputStorageKey: null,
      durationSeconds: null,
      fileSizeMb: null,
      estimatedCompletionSeconds: 180,
      startedAt: null,
      completedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const caller = appRouter.createCaller(makeCtx());
    await expect(caller.renderJobs.retry({ id: 6 })).rejects.toThrow("Only failed jobs can be retried");
  });

  it("rejects retry when job belongs to a different user", async () => {
    const { getRenderJobById } = await import("./db");
    vi.mocked(getRenderJobById).mockResolvedValueOnce({
      id: 7,
      userId: 99,
      projectId: 1,
      scriptId: 10,
      voiceId: null,
      voiceSpeed: 1.2,
      format: "16:9",
      quality: "draft",
      status: "failed",
      progress: 0,
      errorMessage: "err",
      outputPath: null,
      outputStorageKey: null,
      durationSeconds: null,
      fileSizeMb: null,
      estimatedCompletionSeconds: 180,
      startedAt: null,
      completedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const caller = appRouter.createCaller(makeCtx());
    await expect(caller.renderJobs.retry({ id: 7 })).rejects.toThrow("Not your job");
  });
});

// ─── Videos ───────────────────────────────────────────────────────────────────

describe("videos.list", () => {
  it("returns an empty array when no videos exist", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const result = await caller.videos.list();
    expect(Array.isArray(result)).toBe(true);
  });
});

describe("videos.create", () => {
  it("creates a video entry with localPath", async () => {
    const { createVideo } = await import("./db");
    const caller = appRouter.createCaller(makeCtx());
    await caller.videos.create({
      projectId: 1,
      title: "AI Automation Hub — Draft",
      format: "16:9",
      durationSeconds: 103,
      fileSizeMb: 7.4,
      localPath: "/Users/maxx/Projects/symaxx-ai-automation-video/draft.mp4",
      pageSlug: "ai-automation",
    });
    expect(createVideo).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "AI Automation Hub — Draft",
        localPath: "/Users/maxx/Projects/symaxx-ai-automation-video/draft.mp4",
        userId: 1,
      })
    );
  });
});

// ─── Roadmap ──────────────────────────────────────────────────────────────────

describe("roadmap.list", () => {
  it("does not auto-seed default pages when empty", async () => {
    const { getRoadmapPages, upsertRoadmapPage } = await import("./db");
    vi.mocked(upsertRoadmapPage).mockClear();
    vi.mocked(getRoadmapPages).mockResolvedValueOnce([]);

    const caller = appRouter.createCaller(makeCtx());
    const result = await caller.roadmap.list();

    expect(upsertRoadmapPage).not.toHaveBeenCalled();
    expect(result).toEqual([]);
  });
});

describe("roadmap.listByProject", () => {
  it("returns an empty project roadmap without seeding defaults", async () => {
    const { getRoadmapPagesByProject, upsertRoadmapPage } = await import("./db");
    vi.mocked(upsertRoadmapPage).mockClear();
    vi.mocked(getRoadmapPagesByProject).mockResolvedValueOnce([]);

    const caller = appRouter.createCaller(makeCtx());
    const result = await caller.roadmap.listByProject({ projectId: 1 });

    expect(upsertRoadmapPage).not.toHaveBeenCalled();
    expect(result).toEqual([]);
  });

  it("rejects cross-project access", async () => {
    const { getProjectById } = await import("./db");
    vi.mocked(getProjectById).mockResolvedValueOnce({
      id: 2,
      userId: 99,
      name: "Other Project",
      websiteUrl: null,
      logoUrl: null,
      socialLinks: null,
      ctaText: null,
      pageUrl: null,
      pageSlug: null,
      localFolderPath: null,
      brandPrimary: null,
      brandSecondary: null,
      brandBackground: null,
      tone: "professional",
      targetAudience: null,
      conversionGoal: null,
      description: null,
      musicMood: null,
      defaultFormats: null,
      defaultRenderQuality: null,
      status: "active",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const caller = appRouter.createCaller(makeCtx());
    await expect(caller.roadmap.listByProject({ projectId: 2 })).rejects.toThrow();
  });
});

describe("roadmap builder", () => {
  const suggestion = {
    title: "Homepage Intro",
    pageUrl: "https://example.com/",
    videoGoal: "Introduce the company",
    audience: "Prospects",
    priority: "high" as const,
    recommendedFormats: ["16:9" as const],
    reason: "High intent page",
    selected: true,
  };

  it("returns idea suggestions without writing roadmap rows", async () => {
    const { createRoadmapPage } = await import("./db");
    vi.mocked(createRoadmapPage).mockClear();

    const caller = appRouter.createCaller(makeCtx());
    const result = await caller.roadmap.suggestFromIdeas({
      projectId: 1,
      ideasText: "Homepage intro video\nSEO service video",
    });

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ title: "Homepage Intro", selected: true });
    expect(createRoadmapPage).not.toHaveBeenCalled();
  });

  it("creates roadmap rows for selected suggestions only", async () => {
    const { createRoadmapPage } = await import("./db");
    vi.mocked(createRoadmapPage).mockClear();

    const caller = appRouter.createCaller(makeCtx());
    await caller.roadmap.createFromSuggestions({
      projectId: 1,
      source: "website",
      suggestions: [
        suggestion,
        { ...suggestion, title: "Skipped", selected: false },
      ],
    });

    expect(createRoadmapPage).toHaveBeenCalledTimes(1);
    expect(createRoadmapPage).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 1,
        userId: 1,
        pageName: "Homepage Intro",
        priority: 1,
        videoGoal: "Introduce the company",
        priorityLevel: "high",
        recommendedFormats: ["16:9"],
        source: "website",
      })
    );
  });

  it("preserves pasted ideas as the ideas source", async () => {
    const { createRoadmapPage } = await import("./db");
    vi.mocked(createRoadmapPage).mockClear();

    const caller = appRouter.createCaller(makeCtx());
    await caller.roadmap.createFromSuggestions({
      projectId: 1,
      source: "ideas",
      suggestions: [suggestion],
    });

    expect(createRoadmapPage).toHaveBeenCalledWith(
      expect.objectContaining({ source: "ideas" })
    );
  });

  it("creates a scoped manual roadmap item", async () => {
    const { createRoadmapPage } = await import("./db");
    vi.mocked(createRoadmapPage).mockClear();

    const caller = appRouter.createCaller(makeCtx());
    await caller.roadmap.createManualItem({
      projectId: 1,
      item: { ...suggestion, pageUrl: undefined },
      scriptStatus: "draft",
    });

    expect(createRoadmapPage).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 1,
        userId: 1,
        pageName: "Homepage Intro",
        pageSlug: "homepage-intro",
        source: "manual",
        scriptStatus: "draft",
      })
    );
  });

  it("rejects unsafe website URLs", async () => {
    const { createRoadmapPage } = await import("./db");
    vi.mocked(createRoadmapPage).mockClear();

    const caller = appRouter.createCaller(makeCtx());
    await expect(caller.roadmap.suggestFromWebsite({
      projectId: 1,
      websiteUrl: "http://localhost:3000",
    })).rejects.toThrow();
    expect(createRoadmapPage).not.toHaveBeenCalled();
  });
});

// ─── Seed ─────────────────────────────────────────────────────────────────────

describe("seed.importAiAutomationDraft", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("skips seeding if AI Automation video already exists", async () => {
    const { getVideos } = await import("./db");
    vi.mocked(getVideos).mockResolvedValueOnce([
      {
        id: 1,
        userId: 1,
        projectId: 1,
        renderJobId: null,
        title: "AI Automation Hub — Draft",
        format: "16:9",
        durationSeconds: 103,
        fileSizeMb: 7.4,
        localPath: "/Users/maxx/Projects/symaxx-ai-automation-video/draft.mp4",
        storageKey: null,
        thumbnailStorageKey: null,
        voiceId: "am_onyx",
        pageSlug: "ai-automation",
        notes: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    const caller = appRouter.createCaller(makeCtx());
    const result = await caller.seed.importAiAutomationDraft();
    expect(result.seeded).toBe(false);
  });

  it("seeds the AI Automation project and video when library is empty", async () => {
    const { getVideos, getProjects, createProject, createVideo } = await import("./db");
    vi.mocked(getVideos).mockResolvedValueOnce([]);
    vi.mocked(getProjects)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: 99,
          userId: 1,
          name: "AI Automation Hub",
          pageSlug: "ai-automation",
          pageUrl: "https://symaxx.com/ai-automation",
          brandPrimary: "#7C3AED",
          brandSecondary: "#F59E0B",
          brandBackground: "#0F0F1A",
          tone: "professional",
          targetAudience: null,
          conversionGoal: null,
          description: null,
          status: "active",
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ]);

    const caller = appRouter.createCaller(makeCtx());
    const result = await caller.seed.importAiAutomationDraft();

    expect(createProject).toHaveBeenCalledWith(
      expect.objectContaining({ name: "AI Automation Hub", pageSlug: "ai-automation" })
    );
    expect(createVideo).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "AI Automation Hub — Draft",
        localPath: "/Users/maxx/Projects/symaxx-ai-automation-video/draft.mp4",
        durationSeconds: 103,
      })
    );
    expect(result.seeded).toBe(true);
  });
});

// ─── Presenter ────────────────────────────────────────────────────────────────

describe("presenter.list", () => {
  it("returns an empty array when no profiles exist", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const result = await caller.presenter.list();
    expect(Array.isArray(result)).toBe(true);
  });
});

describe("presenter.create", () => {
  it("creates a presenter profile with a name", async () => {
    const { createPresenterProfile } = await import("./db");
    const caller = appRouter.createCaller(makeCtx());
    await caller.presenter.create({
      name: "Maxx — Professional Headshot",
      backgroundChoice: "office",
    });
    expect(createPresenterProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Maxx — Professional Headshot",
        backgroundChoice: "office",
        userId: 1,
      })
    );
  });
});
