import { describe, expect, it, vi, beforeEach } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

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
  // Videos
  getVideos: vi.fn().mockResolvedValue([]),
  getVideosByProject: vi.fn().mockResolvedValue([]),
  getVideoById: vi.fn().mockResolvedValue(undefined),
  createVideo: vi.fn().mockResolvedValue({ insertId: 40 }),
  updateVideo: vi.fn().mockResolvedValue(undefined),
  deleteVideo: vi.fn().mockResolvedValue(undefined),
  // Roadmap
  getRoadmapPages: vi.fn().mockResolvedValue([]),
  getRoadmapPagesByProject: vi.fn().mockResolvedValue([]),
  upsertRoadmapPage: vi.fn().mockResolvedValue(undefined),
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
        quality: "high",
        voiceId: "am_liam",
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
  it("auto-seeds 10 default pages when empty", async () => {
    const { getRoadmapPages, upsertRoadmapPage } = await import("./db");
    // First call returns empty, second call returns seeded data
    vi.mocked(getRoadmapPages)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(
        Array.from({ length: 10 }, (_, i) => ({
          id: i + 1,
          userId: 1,
          priority: i + 1,
          pageName: `Page ${i + 1}`,
          pageSlug: `page-${i + 1}`,
          pageUrl: null,
          scriptStatus: "none" as const,
          renderStatus: "none" as const,
          videoId: null,
          projectId: null,
          notes: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        }))
      );

    const caller = appRouter.createCaller(makeCtx());
    const result = await caller.roadmap.list();

    expect(upsertRoadmapPage).toHaveBeenCalledTimes(10);
    expect(result).toHaveLength(10);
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
