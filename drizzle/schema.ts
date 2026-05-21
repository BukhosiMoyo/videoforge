import {
  int,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  varchar,
  json,
  float,
} from "drizzle-orm/mysql-core";

export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

// ─── Projects ────────────────────────────────────────────────────────────────

export type BrandSocialPlatform = "facebook" | "instagram" | "linkedin" | "tiktok" | "youtube" | "x" | "other";

export type BrandSocialLink = {
  platform: BrandSocialPlatform;
  label?: string;
  url: string;
};

export const projects = mysqlTable("projects", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  websiteUrl: varchar("websiteUrl", { length: 512 }),
  logoUrl: text("logoUrl"),
  socialLinks: json("socialLinks").$type<BrandSocialLink[]>(),
  ctaText: varchar("ctaText", { length: 255 }),
  pageUrl: varchar("pageUrl", { length: 512 }),
  pageSlug: varchar("pageSlug", { length: 128 }),
  localFolderPath: varchar("localFolderPath", { length: 1024 }),
  brandPrimary: varchar("brandPrimary", { length: 16 }).default("#7C3AED"),
  brandSecondary: varchar("brandSecondary", { length: 16 }).default("#F59E0B"),
  brandBackground: varchar("brandBackground", { length: 16 }).default("#0F0F1A"),
  tone: mysqlEnum("tone", ["professional", "conversational", "energetic", "educational", "authoritative"]).default("professional"),
  targetAudience: text("targetAudience"),
  conversionGoal: text("conversionGoal"),
  description: text("description"),
  musicMood: mysqlEnum("musicMood", ["cinematic", "uplifting", "corporate", "motivational", "tech", "minimal"]).default("corporate"),
  defaultFormats: json("defaultFormats").$type<string[]>().default(["16:9", "9:16"]),
  defaultRenderQuality: mysqlEnum("defaultRenderQuality", ["preview", "draft", "high"]).default("draft"),
  status: mysqlEnum("status", ["active", "archived"]).default("active"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Project = typeof projects.$inferSelect;
export type InsertProject = typeof projects.$inferInsert;

// ─── Scripts ─────────────────────────────────────────────────────────────────

export const scripts = mysqlTable("scripts", {
  id: int("id").autoincrement().primaryKey(),
  projectId: int("projectId").notNull(),
  userId: int("userId").notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  status: mysqlEnum("status", ["draft", "enhanced", "approved", "archived"]).default("draft"),
  totalDurationEstimate: float("totalDurationEstimate").default(0),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Script = typeof scripts.$inferSelect;
export type InsertScript = typeof scripts.$inferInsert;

// ─── Scenes ──────────────────────────────────────────────────────────────────

export const scenes = mysqlTable("scenes", {
  id: int("id").autoincrement().primaryKey(),
  scriptId: int("scriptId").notNull(),
  position: int("position").notNull().default(0),
  title: varchar("title", { length: 255 }),
  narration: text("narration").notNull(),
  visualNotes: text("visualNotes"),
  durationEstimate: float("durationEstimate").default(0),
  charCount: int("charCount").default(0),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Scene = typeof scenes.$inferSelect;
export type InsertScene = typeof scenes.$inferInsert;

// ─── Voices ──────────────────────────────────────────────────────────────────

export const voiceProfiles = mysqlTable("voiceProfiles", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  projectId: int("projectId"),
  voiceId: varchar("voiceId", { length: 64 }).notNull(),
  voiceName: varchar("voiceName", { length: 128 }).notNull(),
  speed: float("speed").default(1.2),
  pitch: float("pitch").default(1.0),
  isDefault: int("isDefault").default(0),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type VoiceProfile = typeof voiceProfiles.$inferSelect;
export type InsertVoiceProfile = typeof voiceProfiles.$inferInsert;

// ─── Render Jobs ─────────────────────────────────────────────────────────────

export const renderJobs = mysqlTable("renderJobs", {
  id: int("id").autoincrement().primaryKey(),
  projectId: int("projectId").notNull(),
  scriptId: int("scriptId").notNull(),
  userId: int("userId").notNull(),
  voiceId: varchar("voiceId", { length: 64 }),
  voiceSpeed: float("voiceSpeed").default(1.2),
  format: mysqlEnum("format", ["16:9", "9:16", "1:1"]).default("16:9"),
  quality: mysqlEnum("quality", ["preview", "draft", "high"]).default("draft"),
  status: mysqlEnum("status", ["queued", "rendering", "complete", "failed"]).default("queued"),
  progress: int("progress").default(0),
  currentStage: mysqlEnum("currentStage", ["queued", "analyzing", "synthesizing_voice", "rendering_scenes", "encoding", "finalizing", "complete"]).default("queued"),
  stageMessage: varchar("stageMessage", { length: 255 }),
  errorMessage: text("errorMessage"),
  outputPath: text("outputPath"),
  outputStorageKey: text("outputStorageKey"),
  durationSeconds: float("durationSeconds"),
  fileSizeMb: float("fileSizeMb"),
   estimatedCompletionSeconds: int("estimatedCompletionSeconds"),
  startedAt: timestamp("startedAt"),
  completedAt: timestamp("completedAt"),
  // Presenter / avatar engine
  presenterId: int("presenterId"),
  avatarEngine: mysqlEnum("avatarEngine", ["animated", "sadtalker", "heygen"]).default("animated"),
  heygenVideoId: varchar("heygenVideoId", { length: 128 }),
  // Visual theme and branding
  theme: mysqlEnum("theme", ["agency", "tech", "cinematic", "bold", "educational", "neon", "minimal", "auto"]).default("auto"),
  websiteUrl: varchar("websiteUrl", { length: 512 }),
  localMediaAssetIds: json("localMediaAssetIds").$type<number[]>(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type RenderJob = typeof renderJobs.$inferSelect;
export type InsertRenderJob = typeof renderJobs.$inferInsert;

// ─── Project Media Assets ───────────────────────────────────────────────────

export const projectMediaAssets = mysqlTable("projectMediaAssets", {
  id: int("id").autoincrement().primaryKey(),
  projectId: int("projectId").notNull(),
  userId: int("userId").notNull(),
  type: mysqlEnum("type", ["image", "video"]).notNull(),
  originalName: varchar("originalName", { length: 255 }).notNull(),
  mimeType: varchar("mimeType", { length: 128 }),
  localPath: text("localPath").notNull(),
  posterPath: text("posterPath"),
  fileSizeMb: float("fileSizeMb"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type ProjectMediaAsset = typeof projectMediaAssets.$inferSelect;
export type InsertProjectMediaAsset = typeof projectMediaAssets.$inferInsert;

// ─── Videos ──────────────────────────────────────────────────────────────────

export const videos = mysqlTable("videos", {
  id: int("id").autoincrement().primaryKey(),
  projectId: int("projectId").notNull(),
  renderJobId: int("renderJobId"),
  userId: int("userId").notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  format: mysqlEnum("format", ["16:9", "9:16", "1:1"]).default("16:9"),
  durationSeconds: float("durationSeconds"),
  fileSizeMb: float("fileSizeMb"),
  localPath: text("localPath"),
  storageKey: text("storageKey"),
  thumbnailStorageKey: text("thumbnailStorageKey"),
  voiceId: varchar("voiceId", { length: 64 }),
  pageSlug: varchar("pageSlug", { length: 128 }),
  notes: text("notes"),
  youtubeTitle: varchar("youtubeTitle", { length: 255 }),
  youtubeDescription: text("youtubeDescription"),
  status: mysqlEnum("status", ["active", "archived"]).default("active"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Video = typeof videos.$inferSelect;
export type InsertVideo = typeof videos.$inferInsert;

// ─── Roadmap Pages ───────────────────────────────────────────────────────────

export type RoadmapRecommendedFormat = "16:9" | "9:16" | "1:1";

export const roadmapPages = mysqlTable("roadmapPages", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  priority: int("priority").notNull(),
  pageName: varchar("pageName", { length: 255 }).notNull(),
  pageSlug: varchar("pageSlug", { length: 128 }).notNull(),
  pageUrl: varchar("pageUrl", { length: 512 }),
  projectId: int("projectId"),
  scriptStatus: mysqlEnum("scriptStatus", ["none", "draft", "approved"]).default("none"),
  renderStatus: mysqlEnum("renderStatus", ["none", "queued", "rendering", "complete"]).default("none"),
  videoId: int("videoId"),
  videoGoal: text("videoGoal"),
  audience: text("audience"),
  priorityLevel: mysqlEnum("priorityLevel", ["high", "medium", "low"]),
  recommendedFormats: json("recommendedFormats").$type<RoadmapRecommendedFormat[]>(),
  source: mysqlEnum("source", ["website", "ideas", "manual"]),
  reason: text("reason"),
  notes: text("notes"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type RoadmapPage = typeof roadmapPages.$inferSelect;
export type InsertRoadmapPage = typeof roadmapPages.$inferInsert;

// ─── Presenter Profiles ──────────────────────────────────────────────────────

export const presenterProfiles = mysqlTable("presenterProfiles", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  projectId: int("projectId"),
  name: varchar("name", { length: 255 }).notNull(),
  mediaType: mysqlEnum("mediaType", ["photo", "video"]).default("photo"),
  originalStorageKey: text("originalStorageKey"),
  processedStorageKey: text("processedStorageKey"),
  backgroundChoice: mysqlEnum("backgroundChoice", ["original", "office", "studio", "gradient", "custom"]).default("original"),
  customBackgroundKey: text("customBackgroundKey"),
  localImagePath: text("localImagePath"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type PresenterProfile = typeof presenterProfiles.$inferSelect;
export type InsertPresenterProfile = typeof presenterProfiles.$inferInsert;
