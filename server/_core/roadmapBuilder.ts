import dns from "dns/promises";
import http from "http";
import https from "https";
import net from "net";
import type { RoadmapSuggestion } from "@shared/roadmap";
import { invokeLLM } from "./llm";
import type { ProjectVideoContext } from "./projectContext";
import { formatProjectContextForPrompt } from "./projectContext";

const MAX_SITEMAP_BYTES = 512 * 1024;
const SITEMAP_TIMEOUT_MS = 5000;
const PRIVATE_HOSTNAMES = new Set(["localhost", "localhost.localdomain"]);

export type RoadmapSuggestionSource = "website" | "ideas" | "manual";

export function slugFromTitle(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/https?:\/\//g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 128);
  return slug || "roadmap-item";
}

export function slugFromPageUrlOrTitle(pageUrl: string | undefined, title: string): string {
  if (pageUrl) {
    try {
      const url = normalizeWebsiteUrl(pageUrl);
      const pathSlug = slugFromTitle(url.pathname.replace(/^\/+/, "") || "homepage");
      if (pathSlug) return pathSlug;
    } catch {
      // Fall back to title below.
    }
  }
  return slugFromTitle(title);
}

export function normalizeIdeaLines(ideasText: string): string[] {
  return ideasText
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter(Boolean)
    .slice(0, 50);
}

function decodeXmlText(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'");
}

function isPageUrl(value: string): boolean {
  return !/\.(xml|png|jpe?g|gif|webp|css|js|pdf|zip)(\?|#|$)/i.test(value);
}

export function normalizeComparableUrl(rawUrl: string): string {
  const url = normalizeWebsiteUrl(rawUrl);
  url.hash = "";
  url.search = "";
  url.pathname = url.pathname.replace(/\/+$/, "") || "/";
  return url.toString().toLowerCase();
}

export function parseSitemapXml(xml: string): string[] {
  if (Buffer.byteLength(xml, "utf8") > MAX_SITEMAP_BYTES) {
    throw new Error("Sitemap file is too large");
  }

  const matches = Array.from(xml.matchAll(/<loc\b[^>]*>([\s\S]*?)<\/loc>/gi));
  const urls = matches
    .map((match) => decodeXmlText(match[1] ?? "").trim())
    .filter((value) => value.length > 0)
    .filter(isPageUrl);

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const url of urls) {
    try {
      const comparable = normalizeComparableUrl(url);
      if (seen.has(comparable)) continue;
      seen.add(comparable);
      unique.push(normalizeWebsiteUrl(url).toString());
    } catch {
      // Sitemaps should use absolute URLs; ignore malformed entries.
    }
  }
  return unique.slice(0, 80);
}

function isPrivateIp(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) {
    const parts = address.split(".").map(Number);
    const [a, b] = parts;
    return (
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      address === "0.0.0.0"
    );
  }
  if (family === 6) {
    const normalized = address.toLowerCase();
    return (
      normalized === "::1" ||
      normalized === "::" ||
      normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      normalized.startsWith("fe80:")
    );
  }
  return false;
}

export function normalizeWebsiteUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed) throw new Error("Website URL is required");
  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  const url = new URL(withProtocol);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http and https URLs are supported");
  }
  if (url.username || url.password) {
    throw new Error("Website URL must not include credentials");
  }
  const hostname = url.hostname.toLowerCase();
  if (PRIVATE_HOSTNAMES.has(hostname) || hostname.endsWith(".localhost")) {
    throw new Error("Localhost URLs are not allowed");
  }
  if (net.isIP(hostname) && isPrivateIp(hostname)) {
    throw new Error("Private IP URLs are not allowed");
  }
  return url;
}

async function assertPublicHostname(url: URL) {
  if (net.isIP(url.hostname)) return;
  const addresses = await dns.lookup(url.hostname, { all: true });
  if (addresses.length === 0 || addresses.some((entry) => isPrivateIp(entry.address))) {
    throw new Error("Website URL resolved to a private address");
  }
}

export async function fetchSitemapUrls(rawUrl: string): Promise<string[]> {
  const baseUrl = normalizeWebsiteUrl(rawUrl);
  await assertPublicHostname(baseUrl);

  const sitemapUrl = new URL("/sitemap.xml", baseUrl);
  const client = sitemapUrl.protocol === "https:" ? https : http;
  const xml = await new Promise<string>((resolve, reject) => {
    const req = client.get(
      sitemapUrl,
      { headers: { "User-Agent": "VideoForge/1.0" }, timeout: SITEMAP_TIMEOUT_MS },
      (res) => {
        const contentType = res.headers["content-type"] ?? "";
        if (res.statusCode && res.statusCode >= 400) {
          res.resume();
          reject(new Error("Sitemap not found"));
          return;
        }
        if (Array.isArray(contentType) ? false : contentType && !contentType.includes("xml") && !contentType.includes("text")) {
          res.resume();
          reject(new Error("Unexpected sitemap content type"));
          return;
        }
        let size = 0;
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_SITEMAP_BYTES) {
            req.destroy(new Error("Sitemap response too large"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      }
    );
    req.on("timeout", () => req.destroy(new Error("Sitemap request timed out")));
    req.on("error", reject);
  }).catch(() => "");

  if (!xml) return [baseUrl.toString()];

  const urls = parseSitemapXml(xml).slice(0, 40);
  return urls.length > 0 ? urls : [baseUrl.toString()];
}

function roadmapSuggestionJsonSchema() {
  return {
    type: "object",
    properties: {
      suggestions: {
        type: "array",
        minItems: 5,
        maxItems: 10,
        items: {
          type: "object",
          properties: {
            title: { type: "string" },
            pageUrl: { type: "string" },
            videoGoal: { type: "string" },
            audience: { type: "string" },
            priority: { type: "string", enum: ["high", "medium", "low"] },
            recommendedFormats: {
              type: "array",
              items: { type: "string", enum: ["16:9", "9:16", "1:1"] },
            },
            reason: { type: "string" },
          },
          required: ["title", "pageUrl", "videoGoal", "audience", "priority", "recommendedFormats", "reason"],
          additionalProperties: false,
        },
      },
    },
    required: ["suggestions"],
    additionalProperties: false,
  };
}

function normalizeSuggestions(value: unknown): RoadmapSuggestion[] {
  const suggestions = Array.isArray((value as { suggestions?: unknown })?.suggestions)
    ? (value as { suggestions: unknown[] }).suggestions
    : [];
  return suggestions.slice(0, 10).map((item) => {
    const suggestion = item as Partial<RoadmapSuggestion>;
    return {
      title: String(suggestion.title ?? "Untitled video").slice(0, 255),
      pageUrl: suggestion.pageUrl ? String(suggestion.pageUrl).slice(0, 512) : undefined,
      videoGoal: String(suggestion.videoGoal ?? "Create a useful marketing video").slice(0, 2000),
      audience: suggestion.audience ? String(suggestion.audience).slice(0, 1000) : undefined,
      priority: suggestion.priority === "medium" || suggestion.priority === "low" ? suggestion.priority : "high",
      recommendedFormats: Array.isArray(suggestion.recommendedFormats) && suggestion.recommendedFormats.length > 0
        ? suggestion.recommendedFormats.filter((format) => format === "16:9" || format === "9:16" || format === "1:1").slice(0, 3)
        : ["16:9"],
      reason: String(suggestion.reason ?? "Relevant to the project roadmap").slice(0, 2000),
      selected: true,
    };
  });
}

export async function generateWebsiteRoadmapSuggestions(input: {
  projectName: string;
  websiteUrl: string;
  pageUrls: string[];
  targetAudience?: string | null;
  conversionGoal?: string | null;
  tone?: string | null;
  projectContext?: ProjectVideoContext;
}): Promise<RoadmapSuggestion[]> {
  const contextBlock = input.projectContext
    ? formatProjectContextForPrompt(input.projectContext)
    : [
      `Project: ${input.projectName}`,
      `Website: ${input.websiteUrl}`,
      `Tone: ${input.tone ?? "professional"}`,
      `Audience: ${input.targetAudience ?? "the intended viewers for this project"}`,
      `Goal: ${input.conversionGoal ?? "help viewers understand the topic and choose a clear next step"}`,
      "Industry guidance: Use neutral commercial language. Do not assume a specific business category unless the project details support it.",
    ].join("\n");
  const response = await invokeLLM({
    messages: [
      { role: "system", content: "You are a senior video content strategist. Return only valid JSON." },
      {
        role: "user",
        content: `Create 5 to 10 video roadmap suggestions for this project.

${contextBlock}

Candidate pages:
${input.pageUrls.map((url) => `- ${url}`).join("\n")}

For each suggestion, include a concise title, pageUrl, videoGoal, audience, priority, recommendedFormats, and reason.
Do not use agency, lead-generation, or consultation-funnel assumptions unless the project context explicitly supports them.`,
      },
    ],
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "roadmap_suggestions",
        strict: true,
        schema: roadmapSuggestionJsonSchema(),
      },
    },
  });
  const content = response.choices[0]?.message?.content ?? "{}";
  const parsed = JSON.parse(typeof content === "string" ? content : JSON.stringify(content));
  return normalizeSuggestions(parsed);
}

export async function generateIdeaRoadmapSuggestions(input: {
  projectName: string;
  ideas: string[];
  targetAudience?: string | null;
  conversionGoal?: string | null;
  tone?: string | null;
  projectContext?: ProjectVideoContext;
}): Promise<RoadmapSuggestion[]> {
  const contextBlock = input.projectContext
    ? formatProjectContextForPrompt(input.projectContext)
    : [
      `Project: ${input.projectName}`,
      `Tone: ${input.tone ?? "professional"}`,
      `Audience: ${input.targetAudience ?? "the intended viewers for this project"}`,
      `Goal: ${input.conversionGoal ?? "help viewers understand the topic and choose a clear next step"}`,
      "Industry guidance: Use neutral commercial language. Do not assume a specific business category unless the project details support it.",
    ].join("\n");
  const response = await invokeLLM({
    messages: [
      { role: "system", content: "You are a senior video content strategist. Return only valid JSON." },
      {
        role: "user",
        content: `Turn these pasted video ideas into 5 to 10 structured roadmap suggestions for this project.

${contextBlock}

Ideas:
${input.ideas.map((idea) => `- ${idea}`).join("\n")}

Group duplicates, improve unclear titles, rank priorities, and recommend export formats.
Do not use agency, lead-generation, or consultation-funnel assumptions unless the project context explicitly supports them.`,
      },
    ],
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "roadmap_suggestions",
        strict: true,
        schema: roadmapSuggestionJsonSchema(),
      },
    },
  });
  const content = response.choices[0]?.message?.content ?? "{}";
  const parsed = JSON.parse(typeof content === "string" ? content : JSON.stringify(content));
  return normalizeSuggestions(parsed);
}
