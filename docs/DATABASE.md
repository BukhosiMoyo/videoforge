# VideoForge Studio — Database Reference

## Overview

VideoForge uses MySQL 8+ (or TiDB, which is MySQL-compatible). The schema is managed by Drizzle ORM. The source of truth is `drizzle/schema.ts` — never edit the database directly without updating that file first.

---

## Local Development: Docker MySQL Setup

If you want to run the database locally without a cloud provider, use Docker.

```bash
pnpm db:start
pnpm db:migrate
```

This uses `docker-compose.yml` and the default local connection string:

```
DATABASE_URL=mysql://root:videoforge@127.0.0.1:3306/videoforge
```

To stop the container:

```bash
pnpm db:stop
```

Manual Docker equivalent:

```bash
# Start a MySQL 8 container
docker run -d \
  --name videoforge-db \
  -e MYSQL_ROOT_PASSWORD=videoforge \
  -e MYSQL_DATABASE=videoforge \
  -p 3306:3306 \
  mysql:8

# Verify it is running
docker ps

# Connect with a MySQL client
mysql -h 127.0.0.1 -P 3306 -u root -p videoforge
```

Set the following in your `.env` file:

```
DATABASE_URL=mysql://root:videoforge@127.0.0.1:3306/videoforge
```

Then run the migrations:

```bash
pnpm drizzle-kit generate
pnpm drizzle-kit migrate
```

To stop and restart the container across sessions:

```bash
docker stop videoforge-db
docker start videoforge-db
```

---

## Table Reference

### `users`

The core authentication table. Populated automatically by the Manus OAuth callback.

| Column | Type | Notes |
|---|---|---|
| `id` | int PK | Auto-increment |
| `openId` | varchar(64) | Manus OAuth identifier, unique |
| `name` | text | Display name |
| `email` | varchar(320) | Email address |
| `loginMethod` | varchar(64) | e.g. "manus" |
| `role` | enum | `user` or `admin`; owner auto-promoted to admin |
| `createdAt` | timestamp | |
| `updatedAt` | timestamp | Auto-updated |
| `lastSignedIn` | timestamp | Updated on each login |

---

### `projects`

One record per website page video project.

| Column | Type | Notes |
|---|---|---|
| `id` | int PK | |
| `userId` | int | Owner |
| `name` | varchar(255) | e.g. "AI Automation Hub" |
| `pageUrl` | varchar(512) | e.g. "https://symaxx.com/ai-automation" |
| `pageSlug` | varchar(128) | e.g. "ai-automation" |
| `brandPrimary` | varchar(16) | Hex colour, default #7C3AED |
| `brandSecondary` | varchar(16) | Hex colour, default #F59E0B |
| `brandBackground` | varchar(16) | Hex colour, default #0F0F1A |
| `tone` | enum | professional / conversational / energetic / educational / authoritative |
| `targetAudience` | text | Free-text description |
| `conversionGoal` | text | What the video should make the viewer do |
| `description` | text | Internal notes |
| `status` | enum | `active` or `archived` |

---

### `scripts`

A script belongs to a project and contains multiple scenes.

| Column | Type | Notes |
|---|---|---|
| `id` | int PK | |
| `projectId` | int | FK → projects |
| `userId` | int | |
| `title` | varchar(255) | e.g. "AI Automation — Draft v1" |
| `status` | enum | draft / enhanced / approved / archived |
| `totalDurationEstimate` | float | Sum of all scene duration estimates (seconds) |

---

### `scenes`

Individual scenes within a script. Ordered by `position`.

| Column | Type | Notes |
|---|---|---|
| `id` | int PK | |
| `scriptId` | int | FK → scripts |
| `position` | int | Sort order (0-indexed) |
| `title` | varchar(255) | Scene label, e.g. "Hook" |
| `narration` | text | The spoken narration text |
| `visualNotes` | text | Director notes for what should appear on screen |
| `durationEstimate` | float | Calculated: charCount / 14.5 (chars per second at 1.2x speed) |
| `charCount` | int | Length of narration text |

---

### `voiceProfiles`

Saved voice configurations per user or project.

| Column | Type | Notes |
|---|---|---|
| `id` | int PK | |
| `userId` | int | |
| `projectId` | int | Optional — null means global default |
| `voiceId` | varchar(64) | Kokoro voice ID, e.g. "am_onyx" |
| `voiceName` | varchar(128) | Display name, e.g. "Onyx (Male, Deep)" |
| `speed` | float | 0.5–2.0, default 1.2 |
| `pitch` | float | 0.5–2.0, default 1.0 |
| `isDefault` | int | 1 = default for this user |

---

### `renderJobs`

Tracks the lifecycle of each video render request.

| Column | Type | Notes |
|---|---|---|
| `id` | int PK | |
| `projectId` | int | |
| `scriptId` | int | |
| `userId` | int | |
| `voiceId` | varchar(64) | Kokoro voice used |
| `voiceSpeed` | float | Speed at time of render |
| `format` | enum | `16:9` / `9:16` / `1:1` |
| `quality` | enum | `draft` / `high` |
| `status` | enum | queued / rendering / complete / failed |
| `progress` | int | 0–100 percentage |
| `errorMessage` | text | Set on failure |
| `outputPath` | text | Local file path of rendered MP4 |
| `durationSeconds` | float | Final video duration |
| `fileSizeMb` | float | Final file size |
| `estimatedCompletionSeconds` | int | Estimated seconds remaining |
| `startedAt` | timestamp | When rendering began |
| `completedAt` | timestamp | When rendering finished |

---

### `videos`

The finished video library.

| Column | Type | Notes |
|---|---|---|
| `id` | int PK | |
| `projectId` | int | |
| `renderJobId` | int | Optional — null for manually imported videos |
| `userId` | int | |
| `title` | varchar(255) | |
| `format` | enum | `16:9` / `9:16` / `1:1` |
| `durationSeconds` | float | |
| `fileSizeMb` | float | |
| `localPath` | text | Absolute path on the local machine |
| `storageKey` | text | S3 key if uploaded to cloud storage |
| `thumbnailStorageKey` | text | S3 key for thumbnail image |
| `voiceId` | varchar(64) | Voice used |
| `pageSlug` | varchar(128) | Which website page this video is for |
| `notes` | text | |

---

### `roadmapPages`

The 10 priority pages for video production.

| Column | Type | Notes |
|---|---|---|
| `id` | int PK | |
| `userId` | int | |
| `priority` | int | 1–10 sort order |
| `pageName` | varchar(255) | e.g. "AI Automation Hub" |
| `pageSlug` | varchar(128) | e.g. "ai-automation" |
| `pageUrl` | varchar(512) | Full URL |
| `projectId` | int | Linked project (once created) |
| `scriptStatus` | enum | none / draft / approved |
| `renderStatus` | enum | none / queued / rendering / complete |
| `videoId` | int | Linked finished video |

---

### `presenterProfiles`

Uploaded presenter media with background configuration.

| Column | Type | Notes |
|---|---|---|
| `id` | int PK | |
| `userId` | int | |
| `projectId` | int | Optional — can be global |
| `name` | varchar(255) | Profile label |
| `mediaType` | enum | `photo` / `video` |
| `originalStorageKey` | text | S3 key of original upload |
| `processedStorageKey` | text | S3 key of background-replaced output |
| `backgroundChoice` | enum | original / office / studio / gradient / custom |
| `customBackgroundKey` | text | S3 key of custom background image |
