import { NextResponse } from "next/server";
import {
  mergeScreenshotExtractions,
  parseVisionJsonResponse,
  type TrackManScreenshotExtraction,
} from "@/lib/importers/trackman-screenshot";

export const runtime = "nodejs";

const VISION_MODEL = "@cf/mistralai/mistral-small-3.1-24b-instruct";
const MAX_IMAGES = 6;
const MAX_DATA_URL_CHARS = 5_500_000; // ~4 MB binary image

interface WorkersAiBinding {
  run: (model: string, input: Record<string, unknown>) => Promise<unknown>;
}

const EXTRACTION_PROMPT = `Extract ALL visible TrackMan Golf range club summary cards from this mobile app screenshot as strict JSON only (no markdown, no explanation).

Rules:
- Read the header for "facility" (e.g. "Pebble Beach Golf Academy") and "date" (e.g. "Dec 4, 2026").
- Read the filter pills: "metric" is "total" if "Total" is shown, or "carry" if "Carry" is shown; "normalized" is true if "Normalized" is shown.
- Detect "unit": "yd" if distances say "yds"/"yd", else "m" if "m".
- For EVERY visible club card (even the top/bottom ones if their club name, shot count, and distance are readable; skip partially clipped cards missing distance):
  - "badge": the exact text inside the colored circle icon (e.g. "Dr", "3w", "5i", "6i", "8i", "PW", "SW").
  - "label": the bold club title next to the badge (e.g. "Smoke AI maxD", "Paradym", "5 Iron", "Pitching Wedge").
  - "brand": brand subtitle before the bullet dot if shown (e.g. "Callaway").
  - "shots": integer shot count before "shots".
  - "avgDistance": number after "Average distance". IMPORTANT: convert European decimal commas to dots! Example: "223,9 yds" -> 223.9, "197,1 yds" -> 197.1.
  - "variation": positive number after "Variation" (ignore the "±" sign, convert comma to dot). Example: "±49,3 yds" -> 49.3.

Return ONLY valid JSON matching:
{
  "facility": string | null,
  "date": string | null,
  "metric": "total" | "carry",
  "normalized": boolean,
  "unit": "yd" | "m",
  "clubs": [
    {
      "badge": string,
      "label": string,
      "brand": string | null,
      "shots": number,
      "avgDistance": number,
      "variation": number | null,
      "unit": "yd" | "m"
    }
  ]
}`;

async function getWorkersAi(): Promise<WorkersAiBinding | undefined> {
  try {
    const modName = "cloudflare:workers";
    const mod = (await import(/* webpackIgnore: true */ modName)) as {
      env?: { AI?: WorkersAiBinding };
    };
    return mod.env?.AI;
  } catch {
    return undefined;
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      images?: unknown;
    };

    if (!Array.isArray(body.images) || body.images.length === 0) {
      return NextResponse.json(
        { error: "Provide at least 1 screenshot image as a base64 data URL." },
        { status: 400 },
      );
    }

    if (body.images.length > MAX_IMAGES) {
      return NextResponse.json(
        { error: `Maximum ${MAX_IMAGES} screenshots per batch.` },
        { status: 400 },
      );
    }

    const images: string[] = [];
    for (const img of body.images) {
      if (
        typeof img !== "string" ||
        !img.startsWith("data:image/") ||
        !img.includes(";base64,")
      ) {
        return NextResponse.json(
          { error: "Each screenshot must be a valid base64 data:image/* URL." },
          { status: 400 },
        );
      }
      if (img.length > MAX_DATA_URL_CHARS) {
        return NextResponse.json(
          { error: "One of the screenshots exceeds the 4 MB limit." },
          { status: 400 },
        );
      }
      images.push(img);
    }

    const ai = await getWorkersAi();
    if (!ai) {
      return NextResponse.json(
        {
          error:
            "Cloudflare Workers AI binding (env.AI) is not available in this local runtime.",
          hint: "Run with `npm run dev:vinext` or use the deployed FairwayIQ Cloudflare Workers app.",
        },
        { status: 503 },
      );
    }

    const extractions: TrackManScreenshotExtraction[] = [];
    const errors: string[] = [];

    for (let i = 0; i < images.length; i++) {
      const dataUrl = images[i];
      try {
        const result = (await ai.run(VISION_MODEL, {
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: EXTRACTION_PROMPT },
                { type: "image_url", image_url: { url: dataUrl } },
              ],
            },
          ],
          max_tokens: 1600,
          temperature: 0.1,
        })) as { response?: string };

        const rawText = typeof result?.response === "string" ? result.response : "";
        if (!rawText) {
          errors.push(`Screenshot ${i + 1}: empty model response.`);
          continue;
        }
        const parsed = parseVisionJsonResponse(rawText);
        if (parsed.clubs.length === 0) {
          errors.push(`Screenshot ${i + 1}: no club cards detected.`);
        }
        extractions.push(parsed);
      } catch (err) {
        errors.push(
          `Screenshot ${i + 1}: ${err instanceof Error ? err.message : "extraction failed"}`,
        );
      }
    }

    const merged = mergeScreenshotExtractions(extractions);
    if (merged.clubs.length === 0) {
      return NextResponse.json(
        {
          error:
            errors.length > 0
              ? errors.join(" ")
              : "Could not detect any TrackMan club cards in the uploaded screenshot(s).",
          hint: "Make sure the screenshot clearly shows the club name, shot count, and Average distance.",
        },
        { status: 422 },
      );
    }

    return NextResponse.json({
      ...merged,
      screenshotsProcessed: images.length,
      warnings: errors.length > 0 ? errors : undefined,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to process TrackMan screenshot(s).",
      },
      { status: 500 },
    );
  }
}
