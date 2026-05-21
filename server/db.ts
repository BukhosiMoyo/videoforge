import { eq, desc, and, isNull, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import {
  InsertUser, users,
  projects, InsertProject,
  scripts, InsertScript,
  scenes, InsertScene,
  voiceProfiles, InsertVoiceProfile,
  renderJobs, InsertRenderJob,
  videos, InsertVideo,
  projectMediaAssets, InsertProjectMediaAsset,
  roadmapPages, InsertRoadmapPage,
  presenterProfiles, InsertPresenterProfile,
} from "../drizzle/schema";
import { ENV } from './_core/env';

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

// ─── Users ────────────────────────────────────────────────────────────────────

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required for upsert");
  const db = await getDb();
  if (!db) return;
  const values: InsertUser = { openId: user.openId };
  const updateSet: Record<string, unknown> = {};
  const textFields = ["name", "email", "loginMethod"] as const;
  textFields.forEach((field) => {
    const value = user[field];
    if (value === undefined) return;
    const normalized = value ?? null;
    values[field] = normalized;
    updateSet[field] = normalized;
  });
  if (user.lastSignedIn !== undefined) { values.lastSignedIn = user.lastSignedIn; updateSet.lastSignedIn = user.lastSignedIn; }
  if (user.role !== undefined) { values.role = user.role; updateSet.role = user.role; }
  else if (user.openId === ENV.ownerOpenId) { values.role = 'admin'; updateSet.role = 'admin'; }
  if (!values.lastSignedIn) values.lastSignedIn = new Date();
  if (Object.keys(updateSet).length === 0) updateSet.lastSignedIn = new Date();
  await db.insert(users).values(values).onDuplicateKeyUpdate({ set: updateSet });
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

// ─── Projects ─────────────────────────────────────────────────────────────────

export async function getProjects(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(projects).where(and(eq(projects.userId, userId), eq(projects.status, 'active'))).orderBy(desc(projects.createdAt));
}

export async function getProjectById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(projects).where(eq(projects.id, id)).limit(1);
  return result[0];
}

export async function createProject(data: InsertProject) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  const result = await db.insert(projects).values(data);
  return result;
}

export async function updateProject(id: number, data: Partial<InsertProject>) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  await db.update(projects).set(data).where(eq(projects.id, id));
}

export async function deleteProject(id: number) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  await db.update(projects).set({ status: 'archived' }).where(eq(projects.id, id));
}

// ─── Scripts ──────────────────────────────────────────────────────────────────

export async function getScriptsByProject(projectId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(scripts).where(eq(scripts.projectId, projectId)).orderBy(desc(scripts.createdAt));
}

export async function getScriptById(id: number) {
  const db = await getDb();
  if (!db) return null;
  const result = await db.select().from(scripts).where(eq(scripts.id, id)).limit(1);
  return result[0] ?? null;
}

export async function createScript(data: InsertScript) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  const [result] = await db.insert(scripts).values(data).$returningId();
  const newId = (result as { id: number }).id;
  const [created] = await db.select().from(scripts).where(eq(scripts.id, newId)).limit(1);
  return created;
}

export async function updateScript(id: number, data: Partial<InsertScript>) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  await db.update(scripts).set(data).where(eq(scripts.id, id));
}

// ─── Scenes ───────────────────────────────────────────────────────────────────

export async function getScenesByScript(scriptId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(scenes).where(eq(scenes.scriptId, scriptId)).orderBy(scenes.position);
}

export async function getSceneById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(scenes).where(eq(scenes.id, id)).limit(1);
  return result[0];
}

export async function createScene(data: InsertScene) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  const result = await db.insert(scenes).values(data);
  // Return the inserted scene with its auto-incremented id so callers can
  // merge the real id back into local state and avoid duplicate inserts.
  const insertId = (result as unknown as { insertId: number }[])[0]?.insertId
    ?? (result as unknown as { insertId: number }).insertId;
  return { ...data, id: insertId } as InsertScene & { id: number };
}

export async function updateScene(id: number, data: Partial<InsertScene>) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  await db.update(scenes).set(data).where(eq(scenes.id, id));
}

export async function deleteScene(id: number) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  await db.delete(scenes).where(eq(scenes.id, id));
}

// ─── Voice Profiles ───────────────────────────────────────────────────────────

export async function getVoiceProfiles(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(voiceProfiles).where(eq(voiceProfiles.userId, userId)).orderBy(desc(voiceProfiles.createdAt));
}

export async function createVoiceProfile(data: InsertVoiceProfile) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  if (data.isDefault === 1) {
    const projectScope = data.projectId == null
      ? isNull(voiceProfiles.projectId)
      : eq(voiceProfiles.projectId, data.projectId);
    await db
      .update(voiceProfiles)
      .set({ isDefault: 0 })
      .where(and(eq(voiceProfiles.userId, data.userId), projectScope));
  }
  await db.insert(voiceProfiles).values(data);
}

export async function getVoiceProfilesForProject(userId: number, projectId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(voiceProfiles)
    .where(and(eq(voiceProfiles.userId, userId), eq(voiceProfiles.projectId, projectId)))
    .orderBy(desc(voiceProfiles.createdAt));
}

// ─── Render Jobs ──────────────────────────────────────────────────────────────

export async function getRenderJobsByProject(projectId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(renderJobs).where(eq(renderJobs.projectId, projectId)).orderBy(desc(renderJobs.createdAt));
}

export async function getRenderJobs(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(renderJobs).where(eq(renderJobs.userId, userId)).orderBy(desc(renderJobs.createdAt));
}

export async function getRenderJobById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(renderJobs).where(eq(renderJobs.id, id)).limit(1);
  return result[0];
}

export async function createRenderJob(data: InsertRenderJob) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  const result = await db.insert(renderJobs).values(data);
  return result;
}

export async function updateRenderJob(id: number, data: Partial<InsertRenderJob>) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  await db.update(renderJobs).set(data).where(eq(renderJobs.id, id));
}

// ─── Project Media Assets ────────────────────────────────────────────────────

export async function getProjectMediaAssetsByProject(projectId: number, userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(projectMediaAssets)
    .where(and(eq(projectMediaAssets.projectId, projectId), eq(projectMediaAssets.userId, userId)))
    .orderBy(desc(projectMediaAssets.createdAt));
}

export async function getProjectMediaAssetById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(projectMediaAssets).where(eq(projectMediaAssets.id, id)).limit(1);
  return result[0];
}

export async function getProjectMediaAssetsByIds(ids: number[], userId: number, projectId?: number) {
  const db = await getDb();
  if (!db || ids.length === 0) return [];
  return db
    .select()
    .from(projectMediaAssets)
    .where(and(
      inArray(projectMediaAssets.id, ids),
      eq(projectMediaAssets.userId, userId),
      ...(projectId == null ? [] : [eq(projectMediaAssets.projectId, projectId)])
    ))
    .orderBy(desc(projectMediaAssets.createdAt));
}

export async function createProjectMediaAsset(data: InsertProjectMediaAsset) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  const [result] = await db.insert(projectMediaAssets).values(data);
  const insertId = (result as any).insertId as number;
  const [created] = await db.select().from(projectMediaAssets).where(eq(projectMediaAssets.id, insertId)).limit(1);
  return created;
}

export async function deleteProjectMediaAsset(id: number) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  await db.delete(projectMediaAssets).where(eq(projectMediaAssets.id, id));
}

// ─── Videos ───────────────────────────────────────────────────────────────────

export async function getVideos(userId: number, status: "active" | "archived" = "active") {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(videos).where(and(eq(videos.userId, userId), eq(videos.status, status))).orderBy(desc(videos.createdAt));
}

export async function getVideoById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(videos).where(eq(videos.id, id)).limit(1);
  return result[0];
}

export async function getVideosByProject(projectId: number, status: "active" | "archived" = "active") {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(videos).where(and(eq(videos.projectId, projectId), eq(videos.status, status))).orderBy(desc(videos.createdAt));
}

export async function createVideo(data: InsertVideo) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  const result = await db.insert(videos).values(data);
  return result;
}

export async function updateVideo(id: number, data: Partial<InsertVideo>) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  await db.update(videos).set(data).where(eq(videos.id, id));
}

export async function deleteVideo(id: number) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  await db.delete(videos).where(eq(videos.id, id));
}

export async function archiveVideosByProject(projectId: number, userId: number) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  await db
    .update(videos)
    .set({ status: "archived" })
    .where(and(eq(videos.projectId, projectId), eq(videos.userId, userId), eq(videos.status, "active")));
}

// ─── Roadmap Pages ────────────────────────────────────────────────────────────

export async function getRoadmapPagesByProject(projectId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(roadmapPages).where(eq(roadmapPages.projectId, projectId)).orderBy(roadmapPages.priority);
}

export async function getRoadmapPages(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(roadmapPages)
    .where(and(eq(roadmapPages.userId, userId), isNull(roadmapPages.projectId)))
    .orderBy(roadmapPages.priority);
}

export async function getRoadmapPageById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(roadmapPages).where(eq(roadmapPages.id, id)).limit(1);
  return result[0];
}

export async function upsertRoadmapPage(data: InsertRoadmapPage) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  await db.insert(roadmapPages).values(data).onDuplicateKeyUpdate({ set: data });
}

export async function createRoadmapPage(data: InsertRoadmapPage) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  const [result] = await db.insert(roadmapPages).values(data).$returningId();
  const newId = (result as { id: number }).id;
  const [created] = await db.select().from(roadmapPages).where(eq(roadmapPages.id, newId)).limit(1);
  return created;
}

export async function updateRoadmapPage(id: number, data: Partial<InsertRoadmapPage>) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  await db.update(roadmapPages).set(data).where(eq(roadmapPages.id, id));
}

// ─── Presenter Profiles ───────────────────────────────────────────────────────

export async function getPresenterProfiles(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(presenterProfiles).where(eq(presenterProfiles.userId, userId)).orderBy(desc(presenterProfiles.createdAt));
}

export async function createPresenterProfile(data: InsertPresenterProfile) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  const [result] = await db.insert(presenterProfiles).values(data);
  const insertId = (result as any).insertId as number;
  const [created] = await db.select().from(presenterProfiles).where(eq(presenterProfiles.id, insertId)).limit(1);
  return created;
}

export async function updatePresenterProfile(id: number, data: Partial<InsertPresenterProfile>) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  await db.update(presenterProfiles).set(data).where(eq(presenterProfiles.id, id));
}

export async function getPresenterProfileById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(presenterProfiles).where(eq(presenterProfiles.id, id)).limit(1);
  return result[0];
}
