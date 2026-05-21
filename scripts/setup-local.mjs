#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const envPath = path.join(root, ".env");
const envExamplePath = path.join(root, ".env.example");

function run(command, args = [], options = {}) {
  console.log(`\n$ ${[command, ...args].join(" ")}`);
  return spawnSync(command, args, {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
    ...options,
  });
}

function commandExists(command) {
  const result = spawnSync(command, ["--version"], {
    cwd: root,
    stdio: "ignore",
    shell: process.platform === "win32",
  });
  return result.status === 0;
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

function ensureEnvFile() {
  if (fs.existsSync(envPath)) {
    console.log(".env already exists; leaving it unchanged.");
    return;
  }

  if (!fs.existsSync(envExamplePath)) {
    throw new Error(".env.example is missing.");
  }

  const secret = crypto.randomBytes(32).toString("hex");
  const envTemplate = fs
    .readFileSync(envExamplePath, "utf8")
    .replace("JWT_SECRET=change-me-generate-a-long-random-value", `JWT_SECRET=${secret}`);

  fs.writeFileSync(envPath, envTemplate, "utf8");
  console.log("Created .env from .env.example.");
}

function ensureOutputDirs() {
  for (const dir of [
    "output",
    "output/audio",
    "output/batch-renders",
    "output/frames",
    "output/presenters",
    "output/project-logos",
    "output/project-media",
    "output/render-metadata",
    "output/temp",
    "output/videos",
  ]) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
  }
  console.log("Created local output folders.");
}

async function waitForDatabase(databaseUrl) {
  let mysql;
  try {
    mysql = await import("mysql2/promise");
  } catch {
    console.log("Dependencies are not installed yet; skipping database migration.");
    return false;
  }

  const createConnection = mysql.createConnection ?? mysql.default?.createConnection;
  if (!createConnection) return false;

  for (let attempt = 1; attempt <= 30; attempt += 1) {
    try {
      const connection = await createConnection(databaseUrl);
      await connection.end();
      return true;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }

  console.log("Database did not become ready in time; migrations were skipped.");
  return false;
}

async function main() {
  ensureEnvFile();
  ensureOutputDirs();

  if (commandExists("docker")) {
    run("docker", ["compose", "up", "-d", "db"]);
  } else {
    console.log("Docker was not found; start MySQL manually before running migrations.");
  }

  const env = readEnvFile(envPath);
  if (env.DATABASE_URL && fs.existsSync(path.join(root, "node_modules"))) {
    const ready = await waitForDatabase(env.DATABASE_URL);
    if (ready) {
      const migrate = run("pnpm", ["db:migrate"]);
      if (migrate.status !== 0) process.exit(migrate.status ?? 1);
    }
  } else if (!fs.existsSync(path.join(root, "node_modules"))) {
    console.log("Run pnpm install, then run pnpm setup:local again to migrate the database.");
  }

  console.log("\nLocal setup step complete.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
