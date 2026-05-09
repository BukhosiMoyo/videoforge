import "dotenv/config";
import express from "express";
import { createServer } from "http";
import net from "net";
import path from "path";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { registerStorageProxy } from "./storageProxy";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";
import { resumeRenderSimulations, backfillMissingVideos } from "./renderSimulation";
import { getProjectById, getVideoById, updatePresenterProfile, updateProject } from "../db";
import fs from "fs";
import multer from "multer";

// ── Multer: presenter image upload ───────────────────────────────────────────
const PRESENTER_DIR = path.join(process.env.HOME || "", "Projects", "videoforge", "output", "presenters");
fs.mkdirSync(PRESENTER_DIR, { recursive: true });
const presenterStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, PRESENTER_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || ".jpg";
    cb(null, `presenter_${Date.now()}${ext}`);
  },
});
const presenterUpload = multer({ storage: presenterStorage, limits: { fileSize: 50 * 1024 * 1024 } });

// ── Multer: project logo upload ─────────────────────────────────────────────
const PROJECT_LOGO_DIR = path.join(process.env.HOME || "", "Projects", "videoforge", "output", "project-logos");
fs.mkdirSync(PROJECT_LOGO_DIR, { recursive: true });
const projectLogoStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, PROJECT_LOGO_DIR),
  filename: (req, file, cb) => {
    const id = path.basename(req.params.id ?? "project");
    const ext = path.extname(file.originalname) || ".png";
    cb(null, `project_${id}_logo_${Date.now()}${ext}`);
  },
});
const projectLogoUpload = multer({ storage: projectLogoStorage, limits: { fileSize: 10 * 1024 * 1024 } });

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.listen(port, () => {
      server.close(() => resolve(true));
    });
    server.on("error", () => resolve(false));
  });
}

async function findAvailablePort(startPort: number = 3000): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

async function startServer() {
  const app = express();
  const server = createServer(app);
  // Configure body parser with larger size limit for file uploads
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  registerStorageProxy(app);
  registerOAuthRoutes(app);

  // ── Presenter image upload route ──────────────────────────────────────────────
  app.post("/api/presenters/:id/upload", presenterUpload.single("image"), async (req, res) => {
    const id = parseInt(req.params.id ?? "", 10);
    if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
    if (!req.file) { res.status(400).json({ error: "No file uploaded" }); return; }
    const localImagePath = req.file.path;
    try {
      await updatePresenterProfile(id, { localImagePath });
      res.json({ success: true, localImagePath });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // ── Presenter image serve route ──────────────────────────────────────────────
  app.get("/api/presenters/:id/image", async (_req, res) => {
    const id = parseInt(_req.params.id ?? "", 10);
    if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
    const { getPresenterProfileById } = await import("../db");
    const profile = await getPresenterProfileById(id).catch(() => undefined);
    if (!profile?.localImagePath || !fs.existsSync(profile.localImagePath)) {
      res.status(404).json({ error: "No image available" }); return;
    }
    const ext = path.extname(profile.localImagePath).toLowerCase();
    const mime = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
    res.setHeader("Content-Type", mime);
    fs.createReadStream(profile.localImagePath).pipe(res);
  });

  // ── Project logo upload route ───────────────────────────────────────────────
  app.post("/api/projects/:id/logo", projectLogoUpload.single("logo"), async (req, res) => {
    const id = parseInt(req.params.id ?? "", 10);
    if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
    if (!req.file) { res.status(400).json({ error: "No file uploaded" }); return; }
    try {
      await updateProject(id, { logoUrl: req.file.path });
      res.json({ success: true, logoUrl: req.file.path });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // ── Project logo serve route ────────────────────────────────────────────────
  app.get("/api/projects/:id/logo", async (req, res) => {
    const id = parseInt(req.params.id ?? "", 10);
    if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
    const project = await getProjectById(id).catch(() => undefined);
    if (!project?.logoUrl) {
      res.status(404).json({ error: "No logo available" });
      return;
    }
    if (/^https?:\/\//i.test(project.logoUrl)) {
      res.redirect(project.logoUrl);
      return;
    }
    if (!fs.existsSync(project.logoUrl)) {
      res.status(404).json({ error: "Logo file not found" });
      return;
    }
    const ext = path.extname(project.logoUrl).toLowerCase();
    const mime = ext === ".svg" ? "image/svg+xml" : ext === ".webp" ? "image/webp" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "image/png";
    res.setHeader("Content-Type", mime);
    fs.createReadStream(project.logoUrl).pipe(res);
  });

  // ── Video streaming route (supports range requests for seeking) ──────────────
  app.get("/api/videos/stream/:id", async (req, res) => {
    const id = parseInt(req.params.id ?? "", 10);
    if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }

    const video = await getVideoById(id).catch(() => undefined);
    if (!video) { res.status(404).json({ error: "Video not found" }); return; }

    const filePath = video.localPath ?? null;
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: "No video file available for this record" });
      return;
    }

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    const range = req.headers.range;

    if (range) {
      const parts = range.replace(/bytes=/, "").split("-");
      const start = parseInt(parts[0] ?? "0", 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      const chunkSize = end - start + 1;
      const fileStream = fs.createReadStream(filePath, { start, end });
      res.writeHead(206, {
        "Content-Range": `bytes ${start}-${end}/${fileSize}`,
        "Accept-Ranges": "bytes",
        "Content-Length": chunkSize,
        "Content-Type": "video/mp4",
      });
      fileStream.pipe(res);
    } else {
      res.writeHead(200, {
        "Content-Length": fileSize,
        "Content-Type": "video/mp4",
        "Accept-Ranges": "bytes",
      });
      fs.createReadStream(filePath).pipe(res);
    }
  });

  // ── Video download route ─────────────────────────────────────────────────────
  app.get("/api/videos/download/:id", async (req, res) => {
    const id = parseInt(req.params.id ?? "", 10);
    if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }

    const video = await getVideoById(id).catch(() => undefined);
    if (!video) { res.status(404).json({ error: "Video not found" }); return; }

    const filePath = video.localPath ?? null;
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: "No video file available for this record" });
      return;
    }

    const safeName = (video.title ?? `video-${id}`).replace(/[^a-zA-Z0-9\-_ ]/g, "_");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}.mp4"`);
    res.setHeader("Content-Type", "video/mp4");
    fs.createReadStream(filePath).pipe(res);
  });

  app.get("/api/voices/preview/:filename", async (req, res) => {
    const safeName = path.basename(req.params.filename ?? "");
    if (!safeName.endsWith(".mp3")) {
      res.status(400).json({ error: "Invalid preview file" });
      return;
    }
    const filePath = path.join(process.cwd(), "output", "voice-previews", safeName);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: "Preview not found" });
      return;
    }
    res.setHeader("Content-Type", "audio/mpeg");
    fs.createReadStream(filePath).pipe(res);
  });
  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const preferredPort = parseInt(process.env.PORT || "3000");
  const port = await findAvailablePort(preferredPort);

  if (port !== preferredPort) {
    console.log(`Port ${preferredPort} is busy, using port ${port} instead`);
  }

  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
    resumeRenderSimulations().catch(console.error);
    backfillMissingVideos().catch(console.error);
  });
}

startServer().catch(console.error);
