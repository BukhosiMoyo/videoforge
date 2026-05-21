import type { Project, RoadmapPage } from "../../drizzle/schema";
import { getProjectById, getRoadmapPagesByProject } from "../db";
import { TRPCError } from "@trpc/server";

export type ProjectIndustry =
  | "dental"
  | "real_estate"
  | "saas"
  | "ecommerce"
  | "local_service"
  | "professional_services"
  | "agency"
  | "generic";

export type ProjectVideoContext = {
  projectId: number;
  name: string;
  websiteUrl?: string;
  description?: string;
  tone?: string;
  targetAudience?: string;
  conversionGoal?: string;
  brand?: {
    primaryColor?: string;
    secondaryColor?: string;
    backgroundColor?: string;
    ctaText?: string;
    logoUrl?: string;
  };
  roadmapItems?: {
    title: string;
    videoGoal?: string;
    priorityLevel?: string;
  }[];
  inferredIndustry: ProjectIndustry;
  neutralAudienceFallback: string;
  neutralGoalFallback: string;
};

type InferenceInput = {
  name?: string | null;
  websiteUrl?: string | null;
  description?: string | null;
  targetAudience?: string | null;
  conversionGoal?: string | null;
  ctaText?: string | null;
  roadmapText?: string | null;
};

const INDUSTRY_RULES: Array<{
  industry: ProjectIndustry;
  patterns: RegExp[];
}> = [
  {
    industry: "dental",
    patterns: [
      /\bdent(al|ist|istry)\b/i,
      /\borthodont/i,
      /\bteeth|tooth|smile|implant|veneers|braces|hygien/i,
      /\bpatient(s)?\b/i,
    ],
  },
  {
    industry: "real_estate",
    patterns: [
      /\breal estate|realtor|property|properties|listing|home buyers?|home sellers?\b/i,
      /\bmortgage|showing|open house|rental|landlord|tenant\b/i,
    ],
  },
  {
    industry: "saas",
    patterns: [
      /\bsaas|software|platform|app|product-led|onboarding|workflow|dashboard\b/i,
      /\bsubscription|users?|teams?|integrations?|api|developer\b/i,
    ],
  },
  {
    industry: "ecommerce",
    patterns: [
      /\be[- ]?commerce|online store|shopify|woocommerce|cart|checkout\b/i,
      /\bproducts?|orders?|shipping|returns?|retail|merchandise\b/i,
    ],
  },
  {
    industry: "agency",
    patterns: [
      /\bagency|marketing services?|creative studio|client acquisition\b/i,
      /\blead generation|seo|ppc|google ads|social media marketing\b/i,
    ],
  },
  {
    industry: "professional_services",
    patterns: [
      /\baccount(ant|ing)|bookkeeping|tax|legal|law firm|attorney|consulting\b/i,
      /\bfinancial advisor|insurance|advisor|advisory|audit\b/i,
    ],
  },
  {
    industry: "local_service",
    patterns: [
      /\bplumb(er|ing)|electrician|hvac|roofing|landscap(e|ing)|cleaning\b/i,
      /\brepair|installation|contractor|clinic|salon|spa|fitness|gym\b/i,
    ],
  },
];

const INDUSTRY_FALLBACKS: Record<ProjectIndustry, {
  audience: string;
  goal: string;
  guidance: string;
  visualGuidance: string;
  themeBias: string;
}> = {
  dental: {
    audience: "patients evaluating care options",
    goal: "help viewers understand the service and feel confident taking the next step",
    guidance: "Emphasize trust, comfort, patient concerns, treatment clarity, local credibility, and care outcomes. Avoid exaggerated medical claims.",
    visualGuidance: "Use clean clinical environments, welcoming staff, patient comfort, clear treatment explanations, and calm trust-building visuals.",
    themeBias: "Prefer clean, calm, trustworthy visual direction. Minimal or educational themes usually fit best.",
  },
  real_estate: {
    audience: "buyers, sellers, renters, or property investors",
    goal: "help viewers understand the property or service and choose a clear next step",
    guidance: "Emphasize location, property type, lifestyle, buyer or seller needs, credibility, and practical next steps.",
    visualGuidance: "Use property interiors, exteriors, neighborhood lifestyle, agent walkthroughs, maps, and tasteful motion overlays.",
    themeBias: "Prefer cinematic, minimal, or bold themes depending on the property style.",
  },
  saas: {
    audience: "users or teams evaluating a software product",
    goal: "show the product value clearly and guide viewers to the next step",
    guidance: "Emphasize pain points, use cases, onboarding, workflows, integrations, product outcomes, and concise product value.",
    visualGuidance: "Use product UI context, workflow diagrams, team usage, dashboard moments, and simple motion systems.",
    themeBias: "Prefer tech, educational, or minimal themes.",
  },
  ecommerce: {
    audience: "shoppers considering products",
    goal: "help viewers understand the product value and make a confident purchase decision",
    guidance: "Emphasize product benefits, use cases, quality, social proof, delivery/returns confidence, and purchase intent.",
    visualGuidance: "Use product closeups, lifestyle usage, packaging, shopping moments, and clean benefit overlays.",
    themeBias: "Prefer bold, cinematic, or minimal themes based on product positioning.",
  },
  local_service: {
    audience: "local customers looking for a reliable service provider",
    goal: "build trust and make the next step easy",
    guidance: "Emphasize local area, service need, reliability, proof of work, team credibility, and simple next steps.",
    visualGuidance: "Use real service environments, local context, staff at work, before-and-after moments, and approachable visuals.",
    themeBias: "Prefer educational, minimal, or cinematic themes.",
  },
  professional_services: {
    audience: "people or teams evaluating specialist expertise",
    goal: "clarify the service and build confidence in the provider",
    guidance: "Emphasize expertise, clarity, risk reduction, process, outcomes, and practical next steps without sounding generic.",
    visualGuidance: "Use professional environments, documents or dashboards, client conversations, calm motion accents, and credibility cues.",
    themeBias: "Prefer minimal, educational, or cinematic themes.",
  },
  agency: {
    audience: "clients evaluating marketing or creative support",
    goal: "explain the offer and help viewers decide whether to engage",
    guidance: "Only use agency-specific language because the project context indicates an agency. Focus on service clarity, proof, outcomes, and client fit.",
    visualGuidance: "Use strategy sessions, creative review, campaign assets, analytics, client collaboration, and polished brand motion.",
    themeBias: "Agency, bold, tech, or minimal themes can fit depending on the offer.",
  },
  generic: {
    audience: "the intended viewers for this project",
    goal: "help viewers understand the topic and choose a clear next step",
    guidance: "Use neutral commercial language. Do not assume an agency, coaching offer, lead generation service, or B2B consultation funnel unless the project context says so.",
    visualGuidance: "Use grounded project-relevant visuals, clear explanations, tasteful brand motion, and avoid generic office filler.",
    themeBias: "Prefer minimal, educational, or cinematic themes when unsure.",
  },
};

function clean(value?: string | null): string | undefined {
  const trimmed = value?.trim();
  return trimmed || undefined;
}

function compactText(parts: Array<string | null | undefined>): string {
  return parts.map((part) => part?.trim()).filter(Boolean).join("\n");
}

export function inferProjectIndustry(input: InferenceInput): ProjectIndustry {
  const text = compactText([
    input.name,
    input.websiteUrl,
    input.description,
    input.targetAudience,
    input.conversionGoal,
    input.ctaText,
    input.roadmapText,
  ]);
  if (!text) return "generic";

  const scores = INDUSTRY_RULES.map(({ industry, patterns }) => ({
    industry,
    score: patterns.reduce((count, pattern) => count + (pattern.test(text) ? 1 : 0), 0),
  })).filter((item) => item.score > 0);

  if (scores.length === 0) return "generic";
  scores.sort((a, b) => b.score - a.score);
  const [best, second] = scores;
  if (!best) return "generic";

  // Be conservative: require either multiple signals or a clear lead over any
  // competing category. One ambiguous keyword should not define the project.
  if (best.score >= 2 || best.score > (second?.score ?? 0)) {
    return best.industry;
  }
  return "generic";
}

export function buildProjectVideoContextFromRecords(
  project: Project,
  roadmapPages: RoadmapPage[] = []
): ProjectVideoContext {
  const roadmapItems = roadmapPages
    .filter((page) => page.projectId === project.id)
    .slice(0, 12)
    .map((page) => ({
      title: page.pageName,
      videoGoal: clean(page.videoGoal ?? page.notes),
      priorityLevel: clean(page.priorityLevel),
    }));
  const roadmapText = roadmapItems
    .map((item) => [item.title, item.videoGoal, item.priorityLevel].filter(Boolean).join(" "))
    .join("\n");
  const inferredIndustry = inferProjectIndustry({
    name: project.name,
    websiteUrl: project.websiteUrl,
    description: project.description,
    targetAudience: project.targetAudience,
    conversionGoal: project.conversionGoal,
    ctaText: project.ctaText,
    roadmapText,
  });
  const fallback = INDUSTRY_FALLBACKS[inferredIndustry];

  return {
    projectId: project.id,
    name: project.name,
    websiteUrl: clean(project.websiteUrl),
    description: clean(project.description),
    tone: clean(project.tone),
    targetAudience: clean(project.targetAudience),
    conversionGoal: clean(project.conversionGoal),
    brand: {
      primaryColor: clean(project.brandPrimary),
      secondaryColor: clean(project.brandSecondary),
      backgroundColor: clean(project.brandBackground),
      ctaText: clean(project.ctaText),
      logoUrl: clean(project.logoUrl),
    },
    roadmapItems,
    inferredIndustry,
    neutralAudienceFallback: project.targetAudience?.trim() || fallback.audience,
    neutralGoalFallback: project.conversionGoal?.trim() || project.ctaText?.trim() || fallback.goal,
  };
}

export async function buildProjectVideoContext(
  projectId: number,
  userId: number
): Promise<ProjectVideoContext> {
  const project = await getProjectById(projectId);
  if (!project || project.userId !== userId) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Project not found" });
  }
  const roadmapPages = await getRoadmapPagesByProject(projectId);
  const scopedRoadmap = roadmapPages.filter((page) => page.userId === userId && page.projectId === projectId);
  return buildProjectVideoContextFromRecords(project, scopedRoadmap);
}

export function getProjectIndustryGuidance(context: ProjectVideoContext): string {
  return INDUSTRY_FALLBACKS[context.inferredIndustry].guidance;
}

export function getProjectVisualGuidance(context: ProjectVideoContext): string {
  return INDUSTRY_FALLBACKS[context.inferredIndustry].visualGuidance;
}

export function getProjectThemeBias(context: ProjectVideoContext): string {
  return INDUSTRY_FALLBACKS[context.inferredIndustry].themeBias;
}

export function formatProjectContextForPrompt(context: ProjectVideoContext): string {
  const roadmap = context.roadmapItems?.length
    ? context.roadmapItems
      .map((item) => `- ${item.title}${item.videoGoal ? `: ${item.videoGoal}` : ""}${item.priorityLevel ? ` (${item.priorityLevel})` : ""}`)
      .join("\n")
    : "- No confirmed roadmap items yet.";

  return [
    `Project: ${context.name}`,
    `Website: ${context.websiteUrl ?? "(not provided)"}`,
    `Description: ${context.description ?? "(not provided)"}`,
    `Tone: ${context.tone ?? "professional"}`,
    `Inferred industry: ${context.inferredIndustry}`,
    `Target audience: ${context.targetAudience ?? context.neutralAudienceFallback}`,
    `Primary goal: ${context.conversionGoal ?? context.neutralGoalFallback}`,
    context.brand?.ctaText ? `CTA: ${context.brand.ctaText}` : null,
    `Industry guidance: ${getProjectIndustryGuidance(context)}`,
    `Roadmap context:\n${roadmap}`,
  ].filter(Boolean).join("\n");
}
