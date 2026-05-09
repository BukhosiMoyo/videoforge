/**
 * Normalise a user-entered URL string.
 *
 * - Trims whitespace
 * - If the value is empty, returns an empty string
 * - If the value has no protocol (http:// or https://), prepends https://
 *
 * Use this in onBlur handlers so users can type "google.com" and get
 * "https://google.com" without ever seeing a validation error.
 */
export function normaliseUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}
