import "dotenv/config";

import { execFile as execFileCb } from "child_process";
import path from "path";
import { promisify } from "util";
import { getProjectById, getScenesByScript, getScriptById, getScriptsByProject } from "../server/db.js";
import { discoverWebsiteLogoUrl } from "../server/_core/websiteBrandAssets.js";
import { renderSceneMotionPreviews, type Scene } from "../server/_core/videoRenderer.js";

const execFile = promisify(execFileCb);

function argValue(name: string): string | undefined {
  const prefix = `--${name}=`;
  const inline = process.argv.find((arg) => arg.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function intArg(name: string, fallback: number): number {
  const value = argValue(name);
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function boolArg(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

async function extractMidpointFrames(clips: Array<{ path: string }>, outputDir: string, secondsPerScene: number): Promise<string[]> {
  const frames: string[] = [];
  for (let i = 0; i < clips.length; i++) {
    const framePath = path.join(outputDir, `frame_${String(i + 1).padStart(2, "0")}.jpg`);
    await execFile("ffmpeg", [
      "-y",
      "-ss", String(Math.max(0.5, secondsPerScene / 2)),
      "-i", clips[i].path,
      "-frames:v", "1",
      "-q:v", "2",
      framePath,
    ]);
    frames.push(framePath);
  }
  return frames;
}

async function createSheet(framePaths: string[], outputPath: string) {
  if (framePaths.length === 0) return;
  const fs = await import("fs/promises");
  const listPath = path.join(path.dirname(outputPath), "frames.txt");
  await fs.writeFile(listPath, framePaths.map((framePath) => `file '${framePath.replaceAll("'", "'\\''")}'`).join("\n"));
  await execFile("ffmpeg", [
    "-y",
    "-f", "concat",
    "-safe", "0",
    "-i", listPath,
    "-filter_complex", `scale=480:-1,tile=${Math.min(framePaths.length, 5)}x${Math.ceil(framePaths.length / 5)}`,
    "-frames:v", "1",
    "-update", "1",
    outputPath,
  ]);
}

async function resolveScriptId(projectId: number): Promise<number> {
  const explicit = argValue("script");
  if (explicit) return Number(explicit);

  const scripts = await getScriptsByProject(projectId);
  const socialScripts = scripts.filter((script) => /social media/i.test(script.title));
  return (socialScripts[0] ?? scripts[0])?.id;
}

async function main() {
  const projectId = intArg("project", 1);
  const secondsPerScene = intArg("seconds", 5);
  const maxScenes = intArg("scenes", 5);
  const project = await getProjectById(projectId);
  if (!project) throw new Error(`Project ${projectId} not found`);

  const scriptId = await resolveScriptId(projectId);
  if (!scriptId) throw new Error(`No scripts found for project ${projectId}`);

  const script = await getScriptById(scriptId);
  if (!script) throw new Error(`Script ${scriptId} not found`);

  const rawScenes = await getScenesByScript(scriptId);
  if (rawScenes.length === 0) throw new Error(`Script ${scriptId} has no scenes`);

  const scenes: Scene[] = rawScenes.map((scene) => ({
    id: scene.id,
    title: scene.title || "Untitled Scene",
    narration: scene.narration,
    visualNotes: scene.visualNotes,
    position: scene.position,
    durationSeconds: secondsPerScene,
  }));

  const outputDir = path.resolve(argValue("out") ?? `output/previews/layout_${scriptId}_${Date.now()}`);
  const logoUrl = project.logoUrl ?? await discoverWebsiteLogoUrl(project.websiteUrl).catch(() => undefined);
  const result = await renderSceneMotionPreviews({
    scenes,
    format: "16:9",
    outputDir,
    projectName: project.name,
    brandPrimary: project.brandPrimary ?? undefined,
    brandSecondary: project.brandSecondary ?? undefined,
    logoUrl,
    websiteUrl: project.websiteUrl ?? undefined,
    secondsPerScene,
    maxScenes,
    useStockMedia: boolArg("media"),
    combineClips: boolArg("combined"),
    onProgress: (message) => console.log(`[layout-preview] ${message}`),
  });

  const frames = await extractMidpointFrames(result.clips, outputDir, secondsPerScene);
  const sheetPath = path.join(outputDir, "sheet.jpg");
  await createSheet(frames, sheetPath);

  console.log(JSON.stringify({
    projectId,
    scriptId,
    title: script.title,
    secondsPerScene,
    outputDir,
    combinedPath: result.combinedPath,
    sheetPath,
    frames,
    logoUrl,
    clips: result.clips,
  }, null, 2));
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
