import { NextResponse } from "next/server";
import { isValidGolfKitKey } from "@/lib/golfkit-byok";

export const runtime = "nodejs";

async function hasWorkersAiBinding(): Promise<boolean> {
  try {
    const modName = "cloudflare:workers";
    const mod = (await import(/* webpackIgnore: true */ modName)) as {
      env?: { AI?: unknown };
    };
    return Boolean(mod.env?.AI);
  } catch {
    return false;
  }
}

export async function GET() {
  const serverKeyConfigured = isValidGolfKitKey(process.env.GOLFKIT_API_KEY);
  const workersAiAvailable = await hasWorkersAiBinding();
  return NextResponse.json({
    serverKeyConfigured,
    mode: serverKeyConfigured ? "server" : "byok",
    workersAiAvailable,
  });
}
