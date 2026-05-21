import { createProject, createScript, createScene, createRenderJob, getRenderJobById } from "../server/db";
import { simulateRenderJobProgress } from "../server/_core/renderSimulation";
import fs from "fs/promises";
import path from "path";

async function run() {
  const userId = 1;

  console.log("Creating project and script...");
  const project = await createProject({
    userId,
    name: "AI Automation Demo",
    description: "AI Automation for Businesses",
  });

  const script = await createScript({
    projectId: project.id,
    userId,
    title: "AI Automation Workflows",
  });

  const scenes = [
    {
      scriptId: script.id,
      position: 0,
      title: "The Problem",
      narration: "Your team is spending hours on repetitive tasks, losing time that should be spent on growth and strategy.",
      visualNotes: "A stressed team working late in an office, surrounded by paperwork and glowing computer screens.",
    },
    {
      scriptId: script.id,
      position: 1,
      title: "The Solution",
      narration: "Introducing our custom AI workflows. We build intelligent systems that handle the heavy lifting automatically.",
      visualNotes: "A clean dashboard on a monitor showing metrics going up, with a professional typing smoothly on a laptop.",
    },
    {
      scriptId: script.id,
      position: 2,
      title: "Human Focus",
      narration: "This isn't about replacing people. It's about empowering your team to focus on what truly matters: your clients.",
      visualNotes: "Two colleagues shaking hands and smiling in a bright, modern meeting room.",
    },
    {
      scriptId: script.id,
      position: 3,
      title: "Outro",
      narration: "Ready to scale your operations? Book a free consultation today at automation.example.com.",
      visualNotes: "A sleek modern smartphone on a desk showing a 'Book Now' button, with a blurred office background.",
    }
  ];

  for (const s of scenes) {
    const charCount = s.narration.length;
    await createScene({
      ...s,
      charCount,
      durationEstimate: charCount / 14.5,
    });
  }

  console.log("Queueing Render Jobs (16:9 and 9:16)...");
  const job169 = await createRenderJob({
    projectId: project.id,
    scriptId: script.id,
    userId,
    status: "queued",
    format: "16:9",
    quality: "high", // 60fps high quality
    voiceId: "alloy",
    voiceSpeed: 1.0,
  });

  const job916 = await createRenderJob({
    projectId: project.id,
    scriptId: script.id,
    userId,
    status: "queued",
    format: "9:16",
    quality: "high", // 60fps high quality
    voiceId: "alloy",
    voiceSpeed: 1.0,
  });

  console.log(`Starting 16:9 render (Job ${job169.id})...`);
  await simulateRenderJobProgress(job169.id);
  console.log(`Starting 9:16 render (Job ${job916.id})...`);
  await simulateRenderJobProgress(job916.id);

  console.log("Renders complete. Fetching metadata...");

  const j1 = await getRenderJobById(job169.id);
  const j2 = await getRenderJobById(job916.id);

  console.log("\n=== RENDER RESULTS ===");
  console.log(`16:9 MP4: ${j1?.resultVideoPath}`);
  console.log(`9:16 MP4: ${j2?.resultVideoPath}`);

  // Fetch beat rendering metadata
  try {
    const brm1 = JSON.parse(await fs.readFile(path.join(process.cwd(), "output", "render-metadata", `job_${job169.id}_beat_rendering.json`), "utf-8"));
    const brm2 = JSON.parse(await fs.readFile(path.join(process.cwd(), "output", "render-metadata", `job_${job916.id}_beat_rendering.json`), "utf-8"));
    console.log("\nBeat Metadata (16:9):", brm1);
    console.log("Beat Metadata (9:16):", brm2);
  } catch(e) {
    console.log("Could not find beat metadata", e);
  }

  // Fetch music metadata
  try {
    const mm1 = JSON.parse(await fs.readFile(path.join(process.cwd(), "output", "render-metadata", `job_${job169.id}_music.json`), "utf-8"));
    const mm2 = JSON.parse(await fs.readFile(path.join(process.cwd(), "output", "render-metadata", `job_${job916.id}_music.json`), "utf-8"));
    console.log("\nMusic Metadata (16:9):", mm1);
    console.log("Music Metadata (9:16):", mm2);
  } catch(e) {
    console.log("Could not find music metadata", e);
  }
}

run().catch(console.error).then(() => process.exit(0));
