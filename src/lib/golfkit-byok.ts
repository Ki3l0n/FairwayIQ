export const GOLFKIT_KEY_HEADER = "x-golfkit-api-key";

const PLACEHOLDER_KEYS = new Set([
  "gk_live_your_key_here",
  "REPLACE_WITH_GOLFKIT_API_KEY",
]);

export function isValidGolfKitKey(key: string | undefined | null): boolean {
  if (!key) return false;
  const trimmed = key.trim();
  if (trimmed.length < 12) return false;
  if (/\s/.test(trimmed)) return false;
  if (PLACEHOLDER_KEYS.has(trimmed)) return false;
  return true;
}

export function resolveGolfKitApiKey(
  request?: Request,
  envApiKey?: string,
): { apiKey: string; source: "header" | "env" } | null {
  const headerKey = request?.headers.get(GOLFKIT_KEY_HEADER);
  if (isValidGolfKitKey(headerKey)) {
    return { apiKey: headerKey!.trim(), source: "header" };
  }
  if (isValidGolfKitKey(envApiKey)) {
    return { apiKey: envApiKey!.trim(), source: "env" };
  }
  return null;
}

export function maskGolfKitKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 8) return "••••";
  const prefix = trimmed.startsWith("gk_live_")
    ? "gk_live_"
    : trimmed.startsWith("gk_test_")
      ? "gk_test_"
      : trimmed.slice(0, 4);
  return `${prefix}••••${trimmed.slice(-4)}`;
}
