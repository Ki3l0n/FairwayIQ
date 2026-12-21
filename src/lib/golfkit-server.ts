import { NextResponse } from "next/server";
import {
  getRequiredAttributions,
  GolfKitClient,
  GolfKitError,
  type GolfKitTerms,
} from "../golfkit";

export function getGolfKitClient(): GolfKitClient {
  return new GolfKitClient({
    apiKey: process.env.GOLFKIT_API_KEY,
    baseUrl: process.env.GOLFKIT_BASE_URL,
  });
}

export function collectAttributions(
  termsList: (GolfKitTerms | undefined)[],
  elevationAttributions: (string | undefined)[] = [],
): string[] {
  const seen = new Set<string>();
  for (const terms of termsList) {
    for (const attr of getRequiredAttributions(terms)) {
      seen.add(attr);
    }
  }
  for (const el of elevationAttributions) {
    if (el && el.trim().length > 0) {
      seen.add(el.trim());
    }
  }
  return Array.from(seen);
}

export function golfKitErrorResponse(error: unknown): NextResponse {
  if (error instanceof GolfKitError) {
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
          charged: error.charged,
          refunded: error.refunded,
          requestId: error.requestId,
          retryAfterSeconds: error.retryAfterSeconds,
        },
      },
      { status: error.status >= 400 && error.status < 600 ? error.status : 500 },
    );
  }

  const message =
    error instanceof Error ? error.message : "Unexpected GolfKit server error.";
  const status = message.includes("GOLFKIT_API_KEY") ? 500 : 500;
  return NextResponse.json(
    {
      error: {
        code: "server_error",
        message,
      },
    },
    { status },
  );
}
