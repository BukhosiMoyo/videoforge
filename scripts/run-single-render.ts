import "dotenv/config";
import { createRenderJob, getScriptsByProject } from "../server/db";
import { simulateRenderJobProgress } from "../server/_core/renderSimulation";
import * as fs from "fs/promises";
import * as path from "path";
import { fileURLToPath } from "url";
import { execSync } from "child_process";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function main() {
  console.log("Starting Single Export Validation Test...");

  const scripts = await getScriptsByProject(1);
  if (!scripts.length) {
    console.error("No scripts found for project 1");
    process.exit(1);
  }
  const scriptId = scripts[0].id;

  console.log(`Using script ID ${scriptId} for Project 1`);

  const jobResult: any = await createRenderJob({
    projectId: 1,
    scriptId: scriptId,
    userId: 1, 
    voiceId: "am_liam",
    voiceSpeed: 1.0,
    format: "16:9",
    quality: "draft",
    theme: "auto",
    avatarEngine: "animated",
    status: "queued",
    currentStage: "queued",
    stageMessage: "Waiting in queue...",
    progress: 0,
    estimatedCompletionSeconds: 180,
  });
  
  const jobId = jobResult[0]?.insertId ?? jobResult.insertId;
  console.log(`Created Render Job ID: ${jobId}`);

  console.log(`Simulating render job progress sequentially...`);
  
  const startTime = Date.now();
  await simulateRenderJobProgress(jobId, 0);
  const durationMs = Date.now() - startTime;
  console.log(`Job ${jobId} complete! Duration: ${durationMs / 1000}s`);

  try {
    const videosDir = path.join(__dirname, `../output/videos`);
    
    const files = await fs.readdir(videosDir);
    const videoFile = files.find(f => f.startsWith(`video_${jobId}_`) && f.endsWith('.mp4'));
    
    if (videoFile) {
      const videoPath = path.join(videosDir, videoFile);
      const contactSheetPath = path.join(videosDir, `video_${jobId}_contact_sheet.jpg`);
      console.log(`Generating contact sheet for ${videoFile}...`);
      
      execSync(`ffmpeg -y -i "${videoPath}" -vf "select='not(mod(n,100))',scale=640:-1,tile=3x3" -frames:v 1 -q:v 2 "${contactSheetPath}"`, { stdio: 'inherit' });
      console.log(`Contact sheet saved to ${contactSheetPath}`);
    } else {
      console.log(`Video file for job ${jobId} not found.`);
    }
  } catch (err) {
    console.error(`Failed to process job ${jobId} results:`, err);
  }
}

main().catch(console.error);
