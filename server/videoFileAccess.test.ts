import fs from "fs";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  authorizeVideoFileRequest,
  resolveSafeVideoFilePath,
} from "./_core/videoFileAccess";

vi.mock("./_core/sdk", () => ({
  sdk: {
    authenticateRequest: vi.fn(),
  },
}));

vi.mock("./db", () => ({
  getProjectById: vi.fn(),
  getVideoById: vi.fn(),
}));

const videoDir = path.resolve(process.cwd(), "output", "videos");
const testVideoPath = path.join(videoDir, "video_access_test.mp4");

beforeEach(async () => {
  await fs.promises.mkdir(videoDir, { recursive: true });
  await fs.promises.writeFile(testVideoPath, "test");
});

afterEach(async () => {
  vi.clearAllMocks();
  await fs.promises.rm(testVideoPath, { force: true });
});

describe("resolveSafeVideoFilePath", () => {
  it("allows mp4 files inside output/videos", () => {
    expect(resolveSafeVideoFilePath(testVideoPath)).toBe(testVideoPath);
  });

  it("rejects files outside output/videos", () => {
    expect(resolveSafeVideoFilePath("/tmp/not-a-videoforge-render.mp4")).toBeNull();
  });

  it("rejects non-mp4 files", async () => {
    const txtPath = path.join(videoDir, "not-video.txt");
    await fs.promises.writeFile(txtPath, "test");
    try {
      expect(resolveSafeVideoFilePath(txtPath)).toBeNull();
    } finally {
      await fs.promises.rm(txtPath, { force: true });
    }
  });
});

describe("authorizeVideoFileRequest", () => {
  it("returns 401 when unauthenticated", async () => {
    const { sdk } = await import("./_core/sdk");
    vi.mocked(sdk.authenticateRequest).mockRejectedValueOnce(new Error("no session"));

    const result = await authorizeVideoFileRequest({} as any, 1);

    expect(result).toEqual({ ok: false, status: 401, error: "Unauthenticated" });
  });

  it("returns 403 when the video's project belongs to another user", async () => {
    const { sdk } = await import("./_core/sdk");
    const { getProjectById, getVideoById } = await import("./db");
    vi.mocked(sdk.authenticateRequest).mockResolvedValueOnce({ id: 1 } as any);
    vi.mocked(getVideoById).mockResolvedValueOnce({
      id: 10,
      projectId: 2,
      userId: 1,
      title: "Video",
      localPath: testVideoPath,
    } as any);
    vi.mocked(getProjectById).mockResolvedValueOnce({ id: 2, userId: 99 } as any);

    const result = await authorizeVideoFileRequest({} as any, 10);

    expect(result).toEqual({ ok: false, status: 403, error: "Forbidden" });
  });

  it("authorizes an owned video with a safe local file", async () => {
    const { sdk } = await import("./_core/sdk");
    const { getProjectById, getVideoById } = await import("./db");
    vi.mocked(sdk.authenticateRequest).mockResolvedValueOnce({ id: 1 } as any);
    vi.mocked(getVideoById).mockResolvedValueOnce({
      id: 10,
      projectId: 2,
      userId: 1,
      title: "Owned Video",
      localPath: testVideoPath,
    } as any);
    vi.mocked(getProjectById).mockResolvedValueOnce({ id: 2, userId: 1 } as any);

    const result = await authorizeVideoFileRequest({} as any, 10);

    expect(result).toEqual({ ok: true, filePath: testVideoPath, title: "Owned Video" });
  });
});
