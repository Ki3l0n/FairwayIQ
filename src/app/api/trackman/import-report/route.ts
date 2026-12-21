import { NextResponse } from "next/server";
import { normalizeTrackManPayload } from "@/lib/importers/trackman";

export const runtime = "nodejs";

const ALLOWED_HOST_SUFFIXES = [
  "trackmangolf.com",
  "mytrackman.com",
];

function isAllowedTrackManUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    const allowed = ALLOWED_HOST_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`),
    );
    return allowed ? parsed : null;
  } catch {
    return null;
  }
}

function extractEmbeddedJson(html: string): unknown | null {
  // Look for __NEXT_DATA__, window.__INITIAL_STATE__, or inline StrokeGroups JSON
  const nextDataMatch = html.match(
    /<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i,
  );
  if (nextDataMatch?.[1]) {
    try {
      return JSON.parse(nextDataMatch[1]);
    } catch {
      // continue
    }
  }

  const sgIdx = html.indexOf('"StrokeGroups"');
  if (sgIdx > 0) {
    const start = html.lastIndexOf("{", sgIdx);
    if (start >= 0) {
      let depth = 0;
      for (let i = start; i < Math.min(html.length, start + 500_000); i++) {
        if (html[i] === "{") depth++;
        else if (html[i] === "}") {
          depth--;
          if (depth === 0) {
            try {
              return JSON.parse(html.slice(start, i + 1));
            } catch {
              break;
            }
          }
        }
      }
    }
  }

  return null;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      url?: string;
      csvText?: string;
      jsonPayload?: unknown;
    };

    // 1. Direct CSV import
    if (typeof body.csvText === "string" && body.csvText.trim().length > 0) {
      const normalized = normalizeTrackManPayload(body.csvText);
      if (normalized.shots.length === 0) {
        return NextResponse.json(
          {
            error: "No valid TrackMan shots found in CSV text.",
            hint: "Ensure the CSV includes Club and Carry columns (from TrackMan Performance Studio export).",
          },
          { status: 422 },
        );
      }
      return NextResponse.json(normalized);
    }

    // 2. Direct JSON import
    if (body.jsonPayload !== undefined) {
      const normalized = normalizeTrackManPayload(body.jsonPayload);
      if (normalized.shots.length === 0) {
        return NextResponse.json(
          {
            error: "No valid TrackMan shots found in JSON payload.",
          },
          { status: 422 },
        );
      }
      return NextResponse.json(normalized);
    }

    // 3. Shared TrackMan Report URL fetch (allowlisted HTTPS only)
    if (typeof body.url !== "string" || body.url.trim().length === 0) {
      return NextResponse.json(
        { error: "Provide a TrackMan share report URL, csvText, or jsonPayload." },
        { status: 400 },
      );
    }

    const safeUrl = isAllowedTrackManUrl(body.url);
    if (!safeUrl) {
      return NextResponse.json(
        {
          error:
            "URL must be an https:// link on trackmangolf.com or mytrackman.com.",
        },
        { status: 400 },
      );
    }

    const response = await fetch(safeUrl.toString(), {
      method: "GET",
      headers: {
        Accept: "application/json, text/html;q=0.9",
        "User-Agent": "FairwayIQ/1.0",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(12_000),
    });

    if (!response.ok) {
      return NextResponse.json(
        {
          error: `TrackMan returned HTTP ${response.status} for that link.`,
          hint: "TrackMan shared links may require authentication or expire. Export CSV/JSON from TrackMan Performance Studio or paste shot data in the CSV/JSON tab.",
        },
        { status: 422 },
      );
    }

    const contentType = response.headers.get("content-type") ?? "";
    const text = await response.text();

    if (contentType.includes("application/json") || text.trim().startsWith("{")) {
      const parsed = JSON.parse(text);
      const normalized = normalizeTrackManPayload(parsed);
      if (normalized.shots.length > 0) {
        return NextResponse.json({
          ...normalized,
          sourceUrl: safeUrl.toString(),
        });
      }
    }

    const embedded = extractEmbeddedJson(text);
    if (embedded) {
      const normalized = normalizeTrackManPayload(embedded);
      if (normalized.shots.length > 0) {
        return NextResponse.json({
          ...normalized,
          sourceUrl: safeUrl.toString(),
        });
      }
    }

    // TrackMan portal returns a JS-rendered shell or auth gate
    return NextResponse.json(
      {
        error:
          "TrackMan's web portal returned a JavaScript/login page with no embedded shot JSON.",
        hint: "Use the CSV/JSON tab to paste your TrackMan Performance Studio export (or load the sample session to test Range vs. Course and video timestamp sync immediately).",
      },
      { status: 422 },
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to import TrackMan report.";
    return NextResponse.json(
      {
        error: message,
        hint: "Try importing a CSV/JSON export from the CSV/JSON tab.",
      },
      { status: 422 },
    );
  }
}
