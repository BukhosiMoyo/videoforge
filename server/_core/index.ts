import "dotenv/config";
import express from "express";
import { createServer } from "http";
import net from "net";
import path from "path";
import os from "os";
import { execFile } from "child_process";
import { promisify } from "util";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { registerStorageProxy } from "./storageProxy";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";
import { resumeRenderSimulations, backfillMissingVideos } from "./renderSimulation";
import {
  createProjectMediaAsset,
  getProjectById,
  getProjectMediaAssetById,
  getVideosByProject,
  updatePresenterProfile,
  updateProject,
} from "../db";
import { authorizeVideoFileRequest, resolveSafeVideoFilePath } from "./videoFileAccess";
import { buildProjectVideoContext } from "./projectContext";
import { ensureYoutubeMetadataForVideo, youtubeMetadataText } from "./youtubeMetadata";
import { sdk } from "./sdk";
import fs from "fs";
import multer from "multer";

const execFileAsync = promisify(execFile);
const OUTPUT_DIR = path.resolve(process.cwd(), "output");

// ── Multer: presenter image upload ───────────────────────────────────────────
const PRESENTER_DIR = path.join(OUTPUT_DIR, "presenters");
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
const PROJECT_LOGO_DIR = path.join(OUTPUT_DIR, "project-logos");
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

// ── Multer: project local media upload ──────────────────────────────────────
const PROJECT_MEDIA_DIR = path.join(OUTPUT_DIR, "project-media");
fs.mkdirSync(PROJECT_MEDIA_DIR, { recursive: true });
const projectMediaStorage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const id = path.basename(req.params.id ?? "project");
    const dir = path.join(PROJECT_MEDIA_DIR, `project_${id}`);
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || (file.mimetype.startsWith("video/") ? ".mp4" : ".jpg");
    const base = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 64) || "media";
    cb(null, `${base}_${Date.now()}${ext}`);
  },
});
const projectMediaUpload = multer({
  storage: projectMediaStorage,
  limits: { fileSize: 500 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith("image/") || file.mimetype.startsWith("video/")) {
      cb(null, true);
      return;
    }
    cb(new Error("Only image and video files are supported"));
  },
});

function contentTypeForPath(filePath: string, fallback = "application/octet-stream") {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  if (ext === ".svg") return "image/svg+xml";
  if (ext === ".mov") return "video/quicktime";
  if (ext === ".webm") return "video/webm";
  if (ext === ".mp4" || ext === ".m4v") return "video/mp4";
  return fallback;
}

function safeExportName(value: string, fallback = "video") {
  return (value || fallback)
    .replace(/[^a-zA-Z0-9\-_ ]+/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 96) || fallback;
}

async function linkOrCopyFile(source: string, target: string) {
  try {
    await fs.promises.link(source, target);
  } catch {
    await fs.promises.copyFile(source, target);
  }
}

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

  // ── Project local media upload route ───────────────────────────────────────
  app.post("/api/projects/:id/media", projectMediaUpload.array("media", 20), async (req, res) => {
    const id = parseInt(req.params.id ?? "", 10);
    if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
    const project = await getProjectById(id).catch(() => undefined);
    if (!project) { res.status(404).json({ error: "Project not found" }); return; }

    const files = Array.isArray(req.files) ? req.files : [];
    if (files.length === 0) { res.status(400).json({ error: "No files uploaded" }); return; }

    try {
      const assets = [];
      for (const file of files) {
        const asset = await createProjectMediaAsset({
          projectId: project.id,
          userId: project.userId,
          type: file.mimetype.startsWith("video/") ? "video" : "image",
          originalName: file.originalname,
          mimeType: file.mimetype,
          localPath: file.path,
          fileSizeMb: Number((file.size / (1024 * 1024)).toFixed(2)),
        });
        assets.push(asset);
      }
      res.json({ success: true, assets });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // ── Project local media preview/stream route ───────────────────────────────
  app.get("/api/project-media/:id/file", async (req, res) => {
    const id = parseInt(req.params.id ?? "", 10);
    if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
    const asset = await getProjectMediaAssetById(id).catch(() => undefined);
    if (!asset?.localPath || !fs.existsSync(asset.localPath)) {
      res.status(404).json({ error: "Media file not found" });
      return;
    }

    const stat = fs.statSync(asset.localPath);
    const fileSize = stat.size;
    const contentType = asset.mimeType || contentTypeForPath(asset.localPath);
    const range = req.headers.range;

    if (range && contentType.startsWith("video/")) {
      const parts = range.replace(/bytes=/, "").split("-");
      const start = parseInt(parts[0] ?? "0", 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      const chunkSize = end - start + 1;
      const fileStream = fs.createReadStream(asset.localPath, { start, end });
      res.writeHead(206, {
        "Content-Range": `bytes ${start}-${end}/${fileSize}`,
        "Accept-Ranges": "bytes",
        "Content-Length": chunkSize,
        "Content-Type": contentType,
      });
      fileStream.pipe(res);
      return;
    }

    res.writeHead(200, {
      "Content-Length": fileSize,
      "Content-Type": contentType,
      "Accept-Ranges": contentType.startsWith("video/") ? "bytes" : "none",
    });
    fs.createReadStream(asset.localPath).pipe(res);
  });

  // ── Video streaming route (supports range requests for seeking) ──────────────
  app.get("/api/videos/stream/:id", async (req, res) => {
    const id = parseInt(req.params.id ?? "", 10);
    if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }

    const access = await authorizeVideoFileRequest(req, id);
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const filePath = access.filePath;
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

    const access = await authorizeVideoFileRequest(req, id);
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const safeName = access.title.replace(/[^a-zA-Z0-9\-_ ]/g, "_");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}.mp4"`);
    res.setHeader("Content-Type", "video/mp4");
    fs.createReadStream(access.filePath).pipe(res);
  });

  app.get("/api/videos/project/:projectId/youtube-export.zip", async (req, res) => {
    const projectId = parseInt(req.params.projectId ?? "", 10);
    if (isNaN(projectId)) { res.status(400).json({ error: "Invalid project id" }); return; }

    let user;
    try {
      user = await sdk.authenticateRequest(req);
    } catch {
      res.status(401).json({ error: "Unauthenticated" });
      return;
    }

    const project = await getProjectById(projectId);
    if (!project || project.userId !== user.id) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const status = req.query.status === "archived" ? "archived" : "active";
    const videos = (await getVideosByProject(projectId, status)).filter((video) => video.userId === user.id);
    const videosWithFiles = videos
      .map((video) => ({ video, filePath: resolveSafeVideoFilePath(video.localPath) }))
      .filter((entry): entry is { video: typeof videos[number]; filePath: string } => Boolean(entry.filePath));

    if (videosWithFiles.length === 0) {
      res.status(404).json({ error: "No local MP4 files available for export" });
      return;
    }

    const exportRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), `videoforge-youtube-${projectId}-`));
    const stagingDir = path.join(exportRoot, "package");
    const zipPath = path.join(exportRoot, `${safeExportName(project.name, "project")}-youtube-export.zip`);

    try {
      await fs.promises.mkdir(stagingDir, { recursive: true });
      const context = await buildProjectVideoContext(projectId, user.id);

      for (let index = 0; index < videosWithFiles.length; index += 1) {
        const { video, filePath } = videosWithFiles[index];
        const prefix = String(index + 1).padStart(2, "0");
        const folderName = `${prefix} - ${safeExportName(video.youtubeTitle || video.title, `video-${video.id}`)}`;
        const folderPath = path.join(stagingDir, folderName);
        await fs.promises.mkdir(folderPath, { recursive: true });

        const metadata = await ensureYoutubeMetadataForVideo(video, context);
        await fs.promises.writeFile(
          path.join(folderPath, "youtube-title-description.txt"),
          youtubeMetadataText(metadata),
          "utf8"
        );
        await linkOrCopyFile(filePath, path.join(folderPath, `${safeExportName(metadata.youtubeTitle, `video-${video.id}`)}.mp4`));
      }

      await execFileAsync("zip", ["-qr", zipPath, "."], { cwd: stagingDir });
      const downloadName = `${safeExportName(project.name, "project")}-${status}-youtube-export.zip`;
      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        void fs.promises.rm(exportRoot, { recursive: true, force: true });
      };
      res.on("finish", cleanup);
      res.on("close", cleanup);
      res.download(zipPath, downloadName, (error) => {
        if (error && !res.headersSent) {
          res.status(500).json({ error: "Export download failed" });
        }
        cleanup();
      });
    } catch (error) {
      await fs.promises.rm(exportRoot, { recursive: true, force: true });
      console.error("[youtubeExport] Failed:", error);
      res.status(500).json({ error: "YouTube export failed" });
    }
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
    if (process.env.DISABLE_RENDER_RESUME !== "1") {
      resumeRenderSimulations().catch(console.error);
    }
    backfillMissingVideos().catch(console.error);
  });
}

startServer().catch(console.error);
