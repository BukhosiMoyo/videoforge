function isLikelyLogoUrl(value: string): boolean {
  return /logo|brand[-_ ]?mark|(?:^|[\/_.-])mark(?:[\/_.-]|$)|icon/i.test(value) &&
    !/sprite|placeholder|avatar/i.test(value);
}

function looksLikeAssetUrl(value: string): boolean {
  return /^(https?:)?\/\//i.test(value) ||
    value.startsWith("/") ||
    /\.(svg|png|jpe?g|webp|ico)(\?|#|$)/i.test(value);
}

function resolveUrl(value: string, baseUrl: string): string | undefined {
  try {
    return new URL(value, baseUrl).toString();
  } catch {
    return undefined;
  }
}

function attrValue(tag: string, attr: string): string | undefined {
  const match = tag.match(new RegExp(`${attr}\\s*=\\s*["']([^"']+)["']`, "i"));
  return match?.[1]?.trim() || undefined;
}

export async function discoverWebsiteLogoUrl(websiteUrl?: string | null): Promise<string | undefined> {
  if (!websiteUrl) return undefined;

  try {
    const baseUrl = new URL(websiteUrl).toString();
    const response = await fetch(baseUrl, {
      headers: { "User-Agent": "Mozilla/5.0 VideoForge/1.0" },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return undefined;

    const html = await response.text();
    const tags = html.match(/<(meta|link|img)\b[^>]*>/gi) ?? [];
    const candidates: string[] = [];

    const jsonLogoRegex = /"logo"\s*:\s*"([^"]+)"/gi;
    let jsonLogoMatch: RegExpExecArray | null;
    while ((jsonLogoMatch = jsonLogoRegex.exec(html))) {
      if (jsonLogoMatch[1] && looksLikeAssetUrl(jsonLogoMatch[1])) candidates.push(jsonLogoMatch[1]);
    }

    for (const tag of tags) {
      const property = attrValue(tag, "property") || attrValue(tag, "name");
      const rel = attrValue(tag, "rel");
      const alt = attrValue(tag, "alt");
      const href = attrValue(tag, "href");
      const src = attrValue(tag, "src");
      const content = attrValue(tag, "content");

      if (/og:logo|twitter:logo/i.test(property || "") && content && looksLikeAssetUrl(content)) candidates.push(content);
      if (/apple-touch-icon|mask-icon|shortcut icon|\bicon\b/i.test(rel || "") && href) candidates.push(href);
      if (src && (isLikelyLogoUrl(src) || isLikelyLogoUrl(alt || ""))) candidates.push(src);
      if (content && looksLikeAssetUrl(content) && isLikelyLogoUrl(content)) candidates.push(content);
    }

    for (const candidate of candidates) {
      const resolved = resolveUrl(candidate, baseUrl);
      if (resolved) return resolved;
    }
  } catch {
    return undefined;
  }

  return undefined;
}
