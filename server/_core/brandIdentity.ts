export type BrandSocialPlatform =
  | "facebook"
  | "instagram"
  | "linkedin"
  | "tiktok"
  | "youtube"
  | "x"
  | "other";

export type BrandSocialLink = {
  platform: BrandSocialPlatform;
  label?: string;
  url: string;
};

export type BrandIdentity = {
  brandName: string;
  logoUrl?: string;
  websiteUrl?: string;
  socialLinks?: BrandSocialLink[];
  primaryColor?: string;
  secondaryColor?: string;
  backgroundColor?: string;
  ctaText?: string;
  contactPhone?: string;
};

export type OutroPlan = {
  enabled: boolean;
  durationSeconds: number;
  brandName: string;
  logoUrl?: string;
  ctaText: string;
  websiteUrl?: string;
  socialLinks?: {
    platform: string;
    label?: string;
    url: string;
  }[];
  contactPhone?: string;
  visualStyle: "clean" | "bold" | "minimal" | "cinematic";
};

export type OutroMetadata = {
  enabled: boolean;
  logoUsed: boolean;
  brandName: string;
  ctaText: string;
  website?: string;
  contactPhone?: string;
  socialLinksCount: number;
  duration: number;
  fallbackReason?: string | null;
};

const allowedPlatforms = new Set<BrandSocialPlatform>([
  "facebook",
  "instagram",
  "linkedin",
  "tiktok",
  "youtube",
  "x",
  "other",
]);

function nonEmpty(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function normalizeSocialLinks(value: unknown): BrandSocialLink[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): BrandSocialLink[] => {
    if (!item || typeof item !== "object") return [];
    const raw = item as Record<string, unknown>;
    const url = nonEmpty(raw.url);
    if (!url) return [];
    const platform = typeof raw.platform === "string" && allowedPlatforms.has(raw.platform as BrandSocialPlatform)
      ? raw.platform as BrandSocialPlatform
      : "other";
    const label = nonEmpty(raw.label);
    return [{ platform, label, url }];
  });
}

export function createOutroPlan(brandIdentity: BrandIdentity | undefined): OutroPlan | null {
  const brandName = nonEmpty(brandIdentity?.brandName);
  if (!brandName) return null;

  return {
    enabled: true,
    durationSeconds: 4,
    brandName,
    logoUrl: nonEmpty(brandIdentity?.logoUrl),
    ctaText: nonEmpty(brandIdentity?.ctaText) ?? "Ready to grow?",
    websiteUrl: nonEmpty(brandIdentity?.websiteUrl),
    socialLinks: normalizeSocialLinks(brandIdentity?.socialLinks),
    contactPhone: nonEmpty(brandIdentity?.contactPhone),
    visualStyle: "clean",
  };
}
