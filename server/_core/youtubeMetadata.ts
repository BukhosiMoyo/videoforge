import type { Scene, Video } from "../../drizzle/schema";
import { getRenderJobById, getScenesByScript, updateVideo } from "../db";
import { formatProjectContextForPrompt, type ProjectVideoContext } from "./projectContext";
import { invokeLLM } from "./llm";

export type YoutubeMetadata = {
  youtubeTitle: string;
  youtubeDescription: string;
};

function cleanLine(value: unknown, fallback: string, maxLength: number) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return (text || fallback).slice(0, maxLength).trim();
}

function cleanDescription(value: unknown, fallback: string) {
  const text = String(value ?? "").replace(/\n{3,}/g, "\n\n").trim();
  return (text || fallback).slice(0, 4_000).trim();
}

function sceneSummary(scenes: Scene[]) {
  if (scenes.length === 0) return "No script scenes available.";
  return scenes
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((scene) => [
      `Scene ${scene.position + 1}: ${scene.title || "Untitled"}`,
      scene.narration,
      scene.visualNotes ? `Visual notes: ${scene.visualNotes}` : null,
    ].filter(Boolean).join("\n"))
    .join("\n\n");
}

function fallbackMetadata(video: Video, context: ProjectVideoContext, scenes: Scene[]): YoutubeMetadata {
  const baseTitle = cleanLine(video.title, `${context.name} Video`, 90);
  const title = baseTitle.toLowerCase().includes(context.name.toLowerCase())
    ? baseTitle
    : `${baseTitle} | ${context.name}`;
  const firstScene = scenes.slice().sort((a, b) => a.position - b.position)[0];
  const audience = context.targetAudience || context.neutralAudienceFallback;
  const goal = context.conversionGoal || context.neutralGoalFallback;
  const website = context.websiteUrl || context.brand?.ctaText || "";
  const description = [
    `${title}`,
    "",
    firstScene?.narration
      ? firstScene.narration.replace(/\s+/g, " ").slice(0, 280).trim()
      : `${context.name} shares a focused video for ${audience}.`,
    "",
    `This video is built for ${audience} and focuses on ${goal}.`,
    website ? `Visit: ${website}` : null,
    "",
    `#${context.name.replace(/[^a-zA-Z0-9]+/g, "")} #DigitalMarketing #BusinessGrowth`,
  ].filter(Boolean).join("\n");
  return {
    youtubeTitle: cleanLine(title, baseTitle, 100),
    youtubeDescription: cleanDescription(description, description),
  };
}

function parseMetadata(content: string, video: Video, context: ProjectVideoContext, scenes: Scene[]) {
  try {
    const parsed = JSON.parse(content) as Partial<YoutubeMetadata>;
    const fallback = fallbackMetadata(video, context, scenes);
    return {
      youtubeTitle: cleanLine(parsed.youtubeTitle, fallback.youtubeTitle, 100),
      youtubeDescription: cleanDescription(parsed.youtubeDescription, fallback.youtubeDescription),
    };
  } catch {
    return fallbackMetadata(video, context, scenes);
  }
}

export async function generateYoutubeMetadataForVideo(
  video: Video,
  context: ProjectVideoContext
): Promise<YoutubeMetadata> {
  const job = video.renderJobId ? await getRenderJobById(video.renderJobId) : null;
  const scenes = job?.scriptId ? await getScenesByScript(job.scriptId) : [];
  const fallback = fallbackMetadata(video, context, scenes);

  try {
    const result = await invokeLLM({
      messages: [
        {
          role: "system",
          content: [
            "You write YouTube SEO titles and descriptions for business videos.",
            "Return JSON only.",
            "Title: max 100 characters, clear search intent, no clickbait.",
            "Description: 2 to 4 short paragraphs, include relevant service keywords, a CTA, website/contact if provided, and 3 to 5 hashtags.",
            "Do not invent exact statistics, testimonials, or guarantees.",
          ].join("\n"),
        },
        {
          role: "user",
          content: [
            formatProjectContextForPrompt(context),
            "",
            `Current video library title: ${video.title}`,
            `Format: ${video.format ?? "16:9"}`,
            video.durationSeconds ? `Duration: ${Math.round(video.durationSeconds)} seconds` : null,
            "",
            "Script scenes:",
            sceneSummary(scenes),
          ].filter(Boolean).join("\n"),
        },
      ],
      maxTokens: 1200,
      responseFormat: {
        type: "json_schema",
        json_schema: {
          name: "youtube_metadata",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              youtubeTitle: { type: "string" },
              youtubeDescription: { type: "string" },
            },
            required: ["youtubeTitle", "youtubeDescription"],
          },
        },
      },
    });
    const content = result.choices[0]?.message.content;
    return parseMetadata(typeof content === "string" ? content : "", video, context, scenes);
  } catch (error) {
    console.warn("[youtubeMetadata] Generation failed, using fallback:", error);
    return fallback;
  }
}

export async function ensureYoutubeMetadataForVideo(
  video: Video,
  context: ProjectVideoContext,
  force = false
): Promise<YoutubeMetadata> {
  if (!force && video.youtubeTitle && video.youtubeDescription) {
    return {
      youtubeTitle: video.youtubeTitle,
      youtubeDescription: video.youtubeDescription,
    };
  }

  const metadata = await generateYoutubeMetadataForVideo(video, context);
  await updateVideo(video.id, metadata);
  return metadata;
}

export function youtubeMetadataText(metadata: YoutubeMetadata) {
  return [
    "YouTube Title",
    metadata.youtubeTitle,
    "",
    "YouTube Description",
    metadata.youtubeDescription,
    "",
  ].join("\n");
}
