/**
 * sceneHtmlGenerator.ts
 *
 * Uses GPT-4.1 to generate unique, cinematic HTML/CSS/JS for each video scene.
 * Reads theme prompts from server/prompts/ and applies brand colors, website palette,
 * animated Noto emojis, and SVG icons to produce slides that look nothing like
 * a generic PowerPoint presentation.
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { invokeLLM } from "./llm.js";
import type { ProjectVideoContext } from "./projectContext.js";
import { formatProjectContextForPrompt, getProjectThemeBias } from "./projectContext.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROMPTS_DIR = path.join(__dirname, "../prompts");

export type VideoTheme =
  | "agency"
  | "tech"
  | "cinematic"
  | "bold"
  | "educational"
  | "neon"
  | "minimal"
  | "auto";

export interface BrandColors {
  primary: string;
  secondary?: string;
  background?: string;
  text?: string;
  accent?: string;
}

export interface SceneHtmlInput {
  sceneIndex: number;
  totalScenes: number;
  title: string;
  narration: string;
  visualNotes?: string;
  durationSeconds: number;
  theme: VideoTheme;
  brandColors: BrandColors;
  projectName: string;
  videoTitle: string;
  websiteUrl?: string;
  extractedPalette?: string[]; // hex colors extracted from website
  canvasWidth?: number;
  canvasHeight?: number;
}

// ─── Load theme prompt ────────────────────────────────────────────────────────

function loadThemePrompt(theme: VideoTheme): string {
  const themeName = theme === "auto" ? "minimal" : theme;
  const promptPath = path.join(PROMPTS_DIR, `${themeName}.md`);
  if (fs.existsSync(promptPath)) {
    return fs.readFileSync(promptPath, "utf-8");
  }
  const fallbackPath = path.join(PROMPTS_DIR, "minimal.md");
  if (fs.existsSync(fallbackPath)) {
    return fs.readFileSync(fallbackPath, "utf-8");
  }
  return "";
}

// ─── Auto-select theme based on content ──────────────────────────────────────

export async function autoSelectTheme(
  videoTitle: string,
  narration: string,
  projectName: string,
  projectContext?: ProjectVideoContext
): Promise<VideoTheme> {
  const themes: VideoTheme[] = [
    "agency",
    "tech",
    "cinematic",
    "bold",
    "educational",
    "neon",
    "minimal",
  ];

  const contextBlock = projectContext
    ? formatProjectContextForPrompt(projectContext)
    : `Project: ${projectName}\nIndustry guidance: Use neutral visual assumptions. Do not choose agency unless the project is clearly an agency.`;
  const themeBias = projectContext
    ? getProjectThemeBias(projectContext)
    : "Prefer minimal, educational, or cinematic themes when unsure.";

  const response = await invokeLLM({
    messages: [
      {
        role: "system",
        content: `You are a creative director. Given a video title and script excerpt, choose the single best visual theme from this list: ${themes.join(", ")}. 
        
        Respond with ONLY the theme name, nothing else.
        
        Theme guide:
        - agency: professional services, marketing, business growth, B2B
        - tech: software, SaaS, AI, developer tools, data
        - cinematic: brand stories, documentaries, emotional narratives
        - bold: consumer brands, Gen-Z, social media, lifestyle
        - educational: explainers, tutorials, how-to, step-by-step
        - neon: crypto, gaming, Web3, futuristic tech, nightlife
        - minimal: luxury, architecture, design, high-end consulting

        ${themeBias}
        Do not choose agency unless the project context explicitly indicates an agency or marketing-services business.`,
      },
      {
        role: "user",
        content: `${contextBlock}\nVideo title: ${videoTitle}\nScript excerpt: ${narration.substring(0, 300)}`,
      },
    ],
  });

  const rawChosen = response.choices?.[0]?.message?.content;
  const chosen = (typeof rawChosen === "string" ? rawChosen.trim().toLowerCase() : "") as VideoTheme;
  if (chosen === "agency" && projectContext?.inferredIndustry !== "agency") {
    return "minimal";
  }
  return themes.includes(chosen) ? chosen : "minimal";
}

// ─── Extract website colors ───────────────────────────────────────────────────

export async function extractWebsiteColors(url: string): Promise<string[]> {
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 VideoForge/1.0" },
      signal: AbortSignal.timeout(8000),
    });
    const html = await response.text();

    // Extract hex colors from CSS and inline styles
    const hexRegex = /#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g;
    const matches = html.match(hexRegex) || [];

    // Filter out near-white, near-black, and duplicates
    const unique = Array.from(new Set(matches)).filter((c) => {
      const hex = c.replace("#", "");
      const r = parseInt(hex.substring(0, 2), 16);
      const g = parseInt(hex.substring(2, 4), 16);
      const b = parseInt(hex.substring(4, 6), 16);
      const brightness = (r * 299 + g * 587 + b * 114) / 1000;
      return brightness > 30 && brightness < 220; // not too dark or too light
    });

    // Return top 5 most interesting colors
    return unique.slice(0, 5);
  } catch {
    return [];
  }
}

// ─── Main HTML generator ──────────────────────────────────────────────────────

export async function generateSceneHtml(input: SceneHtmlInput): Promise<string> {
  const themePrompt = loadThemePrompt(input.theme);
  const canvasWidth = input.canvasWidth ?? 1920;
  const canvasHeight = input.canvasHeight ?? 1080;

  const brandColorBlock = `
Brand Colors:
- Primary: ${input.brandColors.primary}
- Secondary: ${input.brandColors.secondary || "auto-derive from primary"}
- Background: ${input.brandColors.background || "use theme default"}
- Text: ${input.brandColors.text || "use theme default"}
${input.extractedPalette?.length ? `- Website palette: ${input.extractedPalette.join(", ")}` : ""}
`.trim();

  const systemPrompt = `You are a world-class motion designer and HTML/CSS/JS expert. Your task is to generate a single, complete, self-contained HTML file that will be rendered as a full-screen 1920x1080 video slide.

${themePrompt}

## Technical Requirements (MUST follow exactly)
- Output ONLY valid HTML — no markdown, no code fences, no explanations
- The HTML must be fully self-contained: all CSS in <style>, all JS in <script>, no external files
- External resources allowed: Google Fonts CDN, Noto Emoji CDN (https://fonts.gstatic.com/s/e/notoemoji/latest/{CODE}/512.webp)
- Canvas size: exactly ${canvasWidth}x${canvasHeight}px. Set: html, body { width: ${canvasWidth}px; height: ${canvasHeight}px; overflow: hidden; margin: 0; padding: 0; }
- The slide duration is ${input.durationSeconds} seconds. Use CSS variable: :root { --duration: ${input.durationSeconds}s; }
- All animations must complete within the slide duration
- Use CSS @keyframes for all animations — no JavaScript animation libraries
- The slide must look PERFECT at exactly ${canvasWidth}x${canvasHeight} — test all font sizes and positions for this exact resolution
- Keep meaningful visuals visible for the entire duration. Do not animate the whole slide, all text, or all illustrations to opacity:0, display:none, visibility:hidden, or off-canvas at the end.
- Every scene must contain at least one visible illustration, diagram, icon cluster, chart, abstract system graphic, or animated visual metaphor in addition to text.
- Never show production labels such as "Scene 1", "Scene 1 of 4", "slide", "chapter", "section", or any numbering that makes the video feel like a script.
- Do NOT use any images that require a network request other than Google Fonts and Noto Emoji CDN
- Inline any SVG icons directly in the HTML

## Content to Display
Video: "${input.videoTitle}"
Project: "${input.projectName}"

Narration (what the voiceover says — design the slide to visually support this):
"${input.narration}"

Visual direction (optional art direction notes):
"${input.visualNotes || "Use your creative judgment based on the theme"}"

${brandColorBlock}

## Creative Brief
Generate a UNIQUE slide that:
1. Visually represents the narration content — not just text on a background
2. Uses the theme's animation style and layout archetypes
3. Incorporates at least one animated Noto Emoji relevant to the content
4. Uses the brand's primary color as the dominant accent
5. Feels ALIVE — nothing is completely static
6. Would make a viewer stop scrolling if they saw it on social media

${input.sceneIndex === 0 ? "This is the OPENING scene — make it dramatic and attention-grabbing." : ""}
${input.sceneIndex === input.totalScenes - 1 ? "This is the CLOSING scene — make it memorable with a strong call-to-action feel." : ""}
${input.sceneIndex > 0 && input.sceneIndex < input.totalScenes - 1 ? "This is a middle scene — keep the energy up and vary the layout from a typical slide." : ""}`;

  const response = await invokeLLM({
    messages: [
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: `Generate the complete HTML for scene ${input.sceneIndex + 1}: "${input.title}". Output ONLY the HTML, starting with <!DOCTYPE html>.`,
      },
    ],
    maxTokens: 4000,
  });

  const rawHtml = response.choices?.[0]?.message?.content;
  let html = (typeof rawHtml === "string" ? rawHtml.trim() : "") || "";

  // Strip any markdown code fences if GPT wrapped the output
  html = html.replace(/^```html\s*/i, "").replace(/^```\s*/i, "").replace(/```\s*$/i, "").trim();

  // Ensure it starts with DOCTYPE
  if (!html.startsWith("<!DOCTYPE")) {
    html = "<!DOCTYPE html>\n" + html;
  }

  return html;
}

// ─── Batch generator for all scenes ──────────────────────────────────────────

export interface BatchSceneInput {
  scenes: Array<{
    title: string;
    narration: string;
    visualNotes?: string;
    durationSeconds: number;
  }>;
  theme: VideoTheme;
  brandColors: BrandColors;
  projectName: string;
  videoTitle: string;
  websiteUrl?: string;
  projectContext?: ProjectVideoContext;
  canvasWidth?: number;
  canvasHeight?: number;
}

export async function generateAllSceneHtml(
  input: BatchSceneInput
): Promise<string[]> {
  // Auto-select theme if needed
  let resolvedTheme = input.theme;
  if (resolvedTheme === "auto") {
    const combinedNarration = input.scenes.map((s) => s.narration).join(" ");
    resolvedTheme = await autoSelectTheme(
      input.videoTitle,
      combinedNarration,
      input.projectName,
      input.projectContext
    );
    console.log(`[SceneGenerator] Auto-selected theme: ${resolvedTheme}`);
  }

  // Extract website colors if URL provided
  let extractedPalette: string[] = [];
  if (input.websiteUrl) {
    extractedPalette = await extractWebsiteColors(input.websiteUrl);
    console.log(
      `[SceneGenerator] Extracted ${extractedPalette.length} colors from ${input.websiteUrl}`
    );
  }

  // Generate HTML for each scene (sequentially to avoid rate limits)
  const htmlSlides: string[] = [];
  for (let i = 0; i < input.scenes.length; i++) {
    const scene = input.scenes[i];
    console.log(
      `[SceneGenerator] Generating HTML for scene ${i + 1}/${input.scenes.length}: "${scene.title}"`
    );

    const html = await generateSceneHtml({
      sceneIndex: i,
      totalScenes: input.scenes.length,
      title: scene.title,
      narration: scene.narration,
      visualNotes: scene.visualNotes,
      durationSeconds: scene.durationSeconds,
      theme: resolvedTheme,
      brandColors: input.brandColors,
      projectName: input.projectName,
      videoTitle: input.videoTitle,
      websiteUrl: input.websiteUrl,
      extractedPalette,
      canvasWidth: input.canvasWidth,
      canvasHeight: input.canvasHeight,
    });

    htmlSlides.push(html);
  }

  return htmlSlides;
}
