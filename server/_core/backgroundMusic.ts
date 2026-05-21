import * as path from "path";
import * as fs from "fs/promises";
import type { VisualStrategy } from "./visualStrategy.js";

export type Mood = "cinematic" | "uplifting" | "corporate" | "motivational" | "tech" | "minimal";

export interface MusicTrack {
  id: string;
  title: string;
  mood: Mood;
  localPath: string;
  durationSeconds?: number;
}

export interface BackgroundMusicPlan {
  track: MusicTrack;
  volume: number;
  fadeInSeconds: number; // 1.5
  fadeOutSeconds: number; // 2
  loop: boolean;
}

const PUBLIC_MUSIC_DIR = path.resolve(process.cwd(), "public", "assets", "music");

export const LOCAL_MUSIC_LIBRARY: MusicTrack[] = [
  { id: "m_cinematic_01", title: "Cinematic Atmosphere", mood: "cinematic", localPath: path.join(PUBLIC_MUSIC_DIR, "cinematic.mp3") },
  { id: "m_uplifting_01", title: "Uplifting Corporate", mood: "uplifting", localPath: path.join(PUBLIC_MUSIC_DIR, "uplifting.mp3") },
  { id: "m_corporate_01", title: "Corporate Presentation", mood: "corporate", localPath: path.join(PUBLIC_MUSIC_DIR, "corporate.mp3") },
  { id: "m_motivational_01", title: "Motivational Success", mood: "motivational", localPath: path.join(PUBLIC_MUSIC_DIR, "motivational.mp3") },
  { id: "m_tech_01", title: "Tech Pulse", mood: "tech", localPath: path.join(PUBLIC_MUSIC_DIR, "tech.mp3") },
  { id: "m_minimal_01", title: "Minimal Ambient", mood: "minimal", localPath: path.join(PUBLIC_MUSIC_DIR, "minimal.mp3") },
];

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = ((hash << 5) - hash + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

export async function selectMusicForStrategy(strategy: VisualStrategy, seedText = ""): Promise<BackgroundMusicPlan | null> {
  const tone = strategy.brandTone?.toLowerCase() || "";
  const visual = strategy.visualLanguage?.join(" ").toLowerCase() || "";
  const text = `${tone} ${visual}`;

  let selectedMood: Mood = "corporate";

  if (text.includes("cinematic") || text.includes("epic") || text.includes("dramatic") || text.includes("intense")) {
    selectedMood = "cinematic";
  } else if (text.includes("uplift") || text.includes("energetic") || text.includes("happy") || text.includes("cheerful") || text.includes("upbeat")) {
    selectedMood = "uplifting";
  } else if (text.includes("motivat") || text.includes("inspire") || text.includes("success") || text.includes("drive") || text.includes("empower")) {
    selectedMood = "motivational";
  } else if (text.includes("tech") || text.includes("digital") || text.includes("future") || text.includes("data") || text.includes("smart") || text.includes("ai")) {
    selectedMood = "tech";
  } else if (text.includes("minimal") || text.includes("ambient") || text.includes("calm") || text.includes("subtle") || text.includes("clean")) {
    selectedMood = "minimal";
  }

  const preferredTracks = LOCAL_MUSIC_LIBRARY.filter(t => t.mood === selectedMood);
  const seed = hashString(`${selectedMood}:${seedText}:${strategy.brandTone ?? ""}:${strategy.visualLanguage?.join("|") ?? ""}`);
  let candidates = preferredTracks.length > 0 ? preferredTracks : LOCAL_MUSIC_LIBRARY;

  if (preferredTracks.length <= 1 && LOCAL_MUSIC_LIBRARY.length > 1) {
    const alternate = LOCAL_MUSIC_LIBRARY[seed % LOCAL_MUSIC_LIBRARY.length];
    candidates = alternate ? [alternate] : candidates;
  }

  const track = candidates[seed % candidates.length] ?? LOCAL_MUSIC_LIBRARY[0];

  // Validate the file exists, if not, skip background music gracefully
  try {
    await fs.access(track.localPath);
  } catch (err) {
    console.warn(`[backgroundMusic] Selected track ${track.localPath} not found. Background music will be skipped.`);
    return null;
  }

  return {
    track,
    volume: 0.08,
    fadeInSeconds: 1.5,
    fadeOutSeconds: 2.0,
    loop: true,
  };
}
