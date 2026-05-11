import { TRPCError } from "@trpc/server";
import {
  getProjectById,
  getRenderJobById,
  getRoadmapPageById,
  getSceneById,
  getScriptById,
  getVideoById,
} from "../db";

export async function requireProjectAccess(projectId: number, userId: number) {
  const project = await getProjectById(projectId);
  if (!project || project.userId !== userId) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Project not found" });
  }
  return project;
}

export async function requireScriptAccess(scriptId: number, userId: number, projectId?: number) {
  const script = await getScriptById(scriptId);
  if (!script || script.userId !== userId) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Script not found" });
  }
  if (projectId !== undefined && script.projectId !== projectId) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Script does not belong to project" });
  }
  return script;
}

export async function requireSceneAccess(sceneId: number, userId: number) {
  const scene = await getSceneById(sceneId);
  if (!scene) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Scene not found" });
  }
  await requireScriptAccess(scene.scriptId, userId);
  return scene;
}

export async function requireVideoAccess(videoId: number, userId: number, projectId?: number) {
  const video = await getVideoById(videoId);
  if (!video || video.userId !== userId) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Video not found" });
  }
  if (projectId !== undefined && video.projectId !== projectId) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Video does not belong to project" });
  }
  return video;
}

export async function requireRenderJobAccess(jobId: number, userId: number, projectId?: number) {
  const job = await getRenderJobById(jobId);
  if (!job || job.userId !== userId) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Render job not found" });
  }
  if (projectId !== undefined && job.projectId !== projectId) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Render job does not belong to project" });
  }
  return job;
}

export async function requireRoadmapPageAccess(pageId: number, userId: number, projectId?: number) {
  const page = await getRoadmapPageById(pageId);
  if (!page || page.userId !== userId) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Roadmap item not found" });
  }
  if (projectId !== undefined && page.projectId !== projectId) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Roadmap item not found" });
  }
  return page;
}
