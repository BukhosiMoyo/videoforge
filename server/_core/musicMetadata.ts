import * as path from "path";
import * as fs from "fs/promises";

const METADATA_DIR = path.resolve(process.cwd(), "output", "render-metadata");

export interface MusicMetadata {
  enabled: boolean;
  trackId?: string;
  trackTitle?: string;
  mood?: string;
  volume?: number;
  fadeInSeconds?: number;
  fadeOutSeconds?: number;
  loop?: boolean;
  fallbackReason?: string | null;
}

export async function writeMusicMetadata(jobId: number | string, data: MusicMetadata): Promise<string> {
  await fs.mkdir(METADATA_DIR, { recursive: true });
  const outputPath = path.join(METADATA_DIR, `job_${jobId}_music.json`);
  await fs.writeFile(outputPath, JSON.stringify(data, null, 2));
  return outputPath;
}
