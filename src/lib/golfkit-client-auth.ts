const STORAGE_KEY = "fairwayiq_golfkit_api_key";
const ONBOARDING_DONE_KEY = "fairwayiq_onboarding_done";
export const GOLFKIT_KEY_HEADER = "x-golfkit-api-key";

export function getStoredGolfKitKey(): string {
  if (typeof window === "undefined") return "";
  try {
    return (localStorage.getItem(STORAGE_KEY) ?? "").trim();
  } catch {
    return "";
  }
}

export function setStoredGolfKitKey(key: string): void {
  if (typeof window === "undefined") return;
  try {
    const trimmed = key.trim();
    if (trimmed) localStorage.setItem(STORAGE_KEY, trimmed);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {}
}

export function clearStoredGolfKitKey(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {}
}

export function hasCompletedOnboarding(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(ONBOARDING_DONE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setCompletedOnboarding(done: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (done) localStorage.setItem(ONBOARDING_DONE_KEY, "1");
    else localStorage.removeItem(ONBOARDING_DONE_KEY);
  } catch {}
}

export async function golfKitFetch(
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body && typeof init.body === "string") {
    headers.set("Content-Type", "application/json");
  }
  const userKey = getStoredGolfKitKey();
  if (userKey && !headers.has(GOLFKIT_KEY_HEADER)) {
    headers.set(GOLFKIT_KEY_HEADER, userKey);
  }
  return fetch(url, { ...init, headers });
}
