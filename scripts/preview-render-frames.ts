import "dotenv/config";

import { execFile as execFileCb } from "child_process";
import path from "path";
import { promisify } from "util";
import { getProjectById, getScenesByScript, getScriptById, getScriptsByProject } from "../server/db.js";
import { renderScenePreviewFrames, type Scene } from "../server/_core/videoRenderer.js";

const execFile = promisify(execFileCb);

function argValue(name: string): string | undefined {
  const prefix = `--${name}=`;
  const inline = process.argv.find((arg) => arg.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function intArg(name: string, fallback?: number): number | undefined {
  const value = argValue(name);
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

async function createSheet(framePaths: string[], outputPath: string) {
  if (framePaths.length === 0) return;
  const listPath = path.join(path.dirname(outputPath), "frames.txt");
  const fs = await import("fs/promises");
  await fs.writeFile(listPath, framePaths.map((framePath) => `file '${framePath.replaceAll("'", "'\\''")}'`).join("\n"));
  await execFile("ffmpeg", [
    "-y",
    "-f", "concat",
    "-safe", "0",
    "-i", listPath,
    "-filter_complex", `tile=${Math.min(framePaths.length, 4)}x${Math.ceil(framePaths.length / 4)}`,
    "-frames:v", "1",
    "-update", "1",
    outputPath,
  ]).catch((err) => {
    console.warn(`[preview] Could not create contact sheet: ${err.message}`);
  });
}

async function main() {
  const projectId = intArg("project", 1) ?? 1;
  let scriptId = intArg("script");

  const project = await getProjectById(projectId);
  if (!project) throw new Error(`Project ${projectId} not found`);

  if (!scriptId) {
    const scripts = await getScriptsByProject(projectId);
    const socialScript = scripts.find((script) => /social media/i.test(script.title));
    scriptId = socialScript?.id ?? scripts[0]?.id;
  }
  if (!scriptId) throw new Error(`No scripts found for project ${projectId}`);

  const script = await getScriptById(scriptId);
  if (!script) throw new Error(`Script ${scriptId} not found`);

  const rawScenes = await getScenesByScript(scriptId);
  if (rawScenes.length === 0) throw new Error(`Script ${scriptId} has no scenes`);

  const scenes: Scene[] = rawScenes.map((scene) => ({
    id: scene.id,
    title: scene.title,
    narration: scene.narration,
    visualNotes: scene.visualNotes,
    position: scene.position,
    durationSeconds: scene.durationSeconds,
  }));

  const outputDir = path.resolve(argValue("out") ?? `output/previews/script_${scriptId}_${Date.now()}`);
  const results = await renderScenePreviewFrames({
    scenes,
    format: "16:9",
    outputDir,
    projectName: project.name,
    brandPrimary: project.brandPrimary ?? undefined,
    brandSecondary: project.brandSecondary ?? undefined,
    onProgress: (message) => console.log(`[preview] ${message}`),
  });

  const sheetPath = path.join(outputDir, "sheet.png");
  await createSheet(results.map((result) => result.path), sheetPath);

  console.log(JSON.stringify({
    projectId,
    scriptId,
    title: script.title,
    outputDir,
    sheetPath,
    scenes: results,
  }, null, 2));
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
