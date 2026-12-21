import { NextResponse } from "next/server";
import { GolfKitClient, GolfKitError } from "@/golfkit";
import { maskGolfKitKey, resolveGolfKitApiKey } from "@/lib/golfkit-byok";
import { golfKitErrorResponse } from "@/lib/golfkit-server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const resolved = resolveGolfKitApiKey(request, process.env.GOLFKIT_API_KEY);
    if (!resolved) {
      throw new GolfKitError({
        status: 401,
        code: "api_key_required",
        message: "Enter a valid GolfKit API key (starting with gk_live_).",
      });
    }

    const client = new GolfKitClient({
      apiKey: resolved.apiKey,
      baseUrl: process.env.GOLFKIT_BASE_URL,
    });

    // Free ($0.00) authenticated endpoint check
    await client.callTool("list_feedback", {});

    return NextResponse.json({
      ok: true,
      source: resolved.source,
      maskedKey: maskGolfKitKey(resolved.apiKey),
    });
  } catch (error) {
    return golfKitErrorResponse(error);
  }
}
