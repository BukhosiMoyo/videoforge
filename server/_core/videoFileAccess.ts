import fs from "fs";
import path from "path";
import type { Request } from "express";
import { getProjectById, getVideoById } from "../db";
import { sdk } from "./sdk";

const VIDEO_OUTPUT_DIR = path.resolve(process.cwd(), "output", "videos");

export type VideoFileAccessResult =
  | { ok: true; filePath: string; title: string }
  | { ok: false; status: 401 | 403 | 404; error: string };

export function resolveSafeVideoFilePath(localPath: string | null | undefined): string | null {
  if (!localPath || localPath.includes("\0")) return null;

  const resolvedPath = path.resolve(localPath);
  const relativeToOutput = path.relative(VIDEO_OUTPUT_DIR, resolvedPath);
  if (relativeToOutput.startsWith("..") || path.isAbsolute(relativeToOutput)) {
    return null;
  }
  if (path.extname(resolvedPath).toLowerCase() !== ".mp4") {
    return null;
  }

  try {
    const stat = fs.statSync(resolvedPath);
    if (!stat.isFile()) return null;
  } catch {
    return null;
  }

  return resolvedPath;
}

export async function authorizeVideoFileRequest(
  req: Request,
  videoId: number
): Promise<VideoFileAccessResult> {
  let user;
  try {
    user = await sdk.authenticateRequest(req);
  } catch {
    return { ok: false, status: 401, error: "Unauthenticated" };
  }

  const video = await getVideoById(videoId).catch(() => undefined);
  if (!video) {
    return { ok: false, status: 404, error: "Video not found" };
  }

  const project = await getProjectById(video.projectId).catch(() => undefined);
  if (!project || project.userId !== user.id) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  const filePath = resolveSafeVideoFilePath(video.localPath);
  if (!filePath) {
    return { ok: false, status: 404, error: "No video file available for this record" };
  }

  return { ok: true, filePath, title: video.title ?? `video-${video.id}` };
}
