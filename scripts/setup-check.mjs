#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const envPath = path.join(root, ".env");

const requiredEnv = [
  "DATABASE_URL",
  "JWT_SECRET",
  "VITE_APP_ID",
  "OWNER_OPEN_ID",
];

const optionalFeatureEnv = [
  "OPENAI_API",
  "OPENAI_API_KEY",
  "BUILT_IN_FORGE_API_URL",
  "BUILT_IN_FORGE_API_KEY",
  "PEXELS_API_KEY",
  "UNSPLASH_ACCESS_KEY",
  "FREEPIK_API_KEY",
  "HEYGEN_API_KEY",
];

function run(command, args = []) {
  return spawnSync(command, args, {
    encoding: "utf8",
    shell: process.platform === "win32",
  });
}

function commandVersion(command, args = ["--version"]) {
  const result = run(command, args);
  if (result.status !== 0) return null;
  return (result.stdout || result.stderr).trim().split(/\r?\n/)[0] ?? "";
}

function readEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const raw = fs.readFileSync(filePath, "utf8");
  const env = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match) continue;
    env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
  return env;
}

function printCheck(ok, label, detail = "") {
  const status = ok ? "[ok]" : "[missing]";
  console.log(`${status} ${label}${detail ? ` - ${detail}` : ""}`);
}

function printWarn(label, detail = "") {
  console.log(`[warn] ${label}${detail ? ` - ${detail}` : ""}`);
}

async function canConnectToDatabase(databaseUrl) {
  if (!databaseUrl) return false;
  try {
    const mysql = await import("mysql2/promise");
    const createConnection = mysql.createConnection ?? mysql.default?.createConnection;
    const connection = await createConnection(databaseUrl);
    await connection.end();
    return true;
  } catch {
    return false;
  }
}

let failed = false;
console.log("VideoForge setup check\n");

const nodeMajor = Number(process.versions.node.split(".")[0]);
printCheck(nodeMajor >= 22, "Node.js 22+", process.version);
if (nodeMajor < 22) failed = true;

const pnpmVersion = commandVersion("pnpm");
printCheck(Boolean(pnpmVersion), "pnpm", pnpmVersion ?? "install with: corepack enable");
if (!pnpmVersion) failed = true;

const dockerVersion = commandVersion("docker");
printCheck(Boolean(dockerVersion), "Docker", dockerVersion ?? "needed for the local MySQL database");

const ffmpegVersion = commandVersion("ffmpeg", ["-version"]);
printCheck(Boolean(ffmpegVersion), "ffmpeg", ffmpegVersion ?? "needed for video rendering");

const env = readEnvFile(envPath);
printCheck(fs.existsSync(envPath), ".env", fs.existsSync(envPath) ? envPath : "run: pnpm setup:local");
if (!fs.existsSync(envPath)) failed = true;

for (const key of requiredEnv) {
  const value = env[key];
  const ok = Boolean(value) && !value.startsWith("change-me");
  printCheck(ok, key);
  if (!ok) failed = true;
}

const databaseOk = await canConnectToDatabase(env.DATABASE_URL);
if (databaseOk) {
  printCheck(true, "Database connection", "connected");
} else {
  printWarn("Database connection", "not connected; run: pnpm db:start");
}

const hasAiKey = optionalFeatureEnv.some((key) => Boolean(env[key]));
printCheck(hasAiKey, "AI/media API keys", hasAiKey ? "at least one configured" : "optional, but AI features need keys");

if (failed) {
  console.log("\nSetup is incomplete.");
  process.exit(1);
}

console.log("\nSetup basics are ready.");
