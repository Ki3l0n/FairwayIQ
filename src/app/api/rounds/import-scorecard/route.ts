import { NextResponse } from "next/server";
import {
  mergeScorecardExtractions,
  parseScorecardVisionJson,
  type ScorecardOcrExtraction,
} from "@/lib/importers/scorecard-ocr";

export const runtime = "nodejs";

const VISION_MODEL = "@cf/mistralai/mistral-small-3.1-24b-instruct";
const MAX_IMAGES = 4;
const MAX_DATA_URL_CHARS = 5_500_000;

interface WorkersAiBinding {
  run: (model: string, input: Record<string, unknown>) => Promise<unknown>;
}

const SCORECARD_PROMPT = `Extract golf scorecard results from this image (which may be a photo of a handwritten physical paper scorecard OR a mobile screenshot from apps like 18Birdies, Garmin Golf, Golf Ireland, GHIN, Arccos, Shot Scope, Golfshot, TheGrint, or Hole19).

Return STRICT JSON ONLY (no markdown, no explanation).

Rules:
- Read "courseName", "date" (if shown), "teeName" (if shown), and "playerName" (if multiple player rows appear on a paper card, extract the first clearly filled row or the highlighted user row).
- Extract every visible hole from 1 to 18:
  - "hole": integer 1..18
  - "par": integer 3..6 (use 4 if unreadable)
  - "score": gross strokes integer 1..15 (ignore circled/squared styling; if the app shows relative-to-par like "+1", convert to gross = par + 1)
  - "putts": integer 0..10 if shown, else null
  - "fir": "hit" | "left" | "right" | "na" | null (interpret checkmark/center arrow as "hit", left arrow/"L" as "left", right arrow/"R" as "right", par 3s as "na")
  - "gir": true | false | null
- Also populate "totalScore", "totalPar", and "totalPutts" if visible in summary/OUT/IN/TOT boxes (especially useful if individual holes are partially obscured).

Return ONLY valid JSON matching:
{
  "courseName": string | null,
  "date": string | null,
  "teeName": string | null,
  "playerName": string | null,
  "totalScore": number | null,
  "totalPar": number | null,
  "totalPutts": number | null,
  "holes": [
    {
      "hole": number,
      "par": number,
      "score": number,
      "putts": number | null,
      "fir": "hit" | "left" | "right" | "na" | null,
      "gir": boolean | null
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
        { error: "Provide at least 1 scorecard image as a base64 data URL." },
        { status: 400 },
      );
    }

    if (body.images.length > MAX_IMAGES) {
      return NextResponse.json(
        { error: `Maximum ${MAX_IMAGES} scorecard images per scan.` },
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
          { error: "Each image must be a valid base64 data:image/* URL." },
          { status: 400 },
        );
      }
      if (img.length > MAX_DATA_URL_CHARS) {
        return NextResponse.json(
          { error: "One of the images exceeds the 4 MB limit." },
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

    const extractions: ScorecardOcrExtraction[] = [];
    const errors: string[] = [];

    for (let i = 0; i < images.length; i++) {
      const dataUrl = images[i];
      try {
        const result = (await ai.run(VISION_MODEL, {
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: SCORECARD_PROMPT },
                { type: "image_url", image_url: { url: dataUrl } },
              ],
            },
          ],
          max_tokens: 1800,
          temperature: 0.1,
        })) as { response?: string };

        const rawText = typeof result?.response === "string" ? result.response : "";
        if (!rawText) {
          errors.push(`Image ${i + 1}: empty model response.`);
          continue;
        }
        const parsed = parseScorecardVisionJson(rawText);
        if (parsed.holes.length === 0 && !parsed.totalScore) {
          errors.push(`Image ${i + 1}: no readable hole scores found.`);
        }
        extractions.push(parsed);
      } catch (err) {
        errors.push(
          `Image ${i + 1}: ${err instanceof Error ? err.message : "extraction failed"}`,
        );
      }
    }

    const merged = mergeScorecardExtractions(extractions);
    if (merged.holes.length === 0 && !merged.totalScore) {
      return NextResponse.json(
        {
          error:
            errors.length > 0
              ? errors.join(" ")
              : "Could not detect any readable scorecard holes or totals in the uploaded image(s).",
          hint: "Try cropping closely to the scorecard rows in good lighting, or upload separate Front 9 and Back 9 photos.",
        },
        { status: 422 },
      );
    }

    return NextResponse.json({
      ...merged,
      imagesProcessed: images.length,
      warnings: errors.length > 0 ? errors : undefined,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to read scorecard image(s).",
      },
      { status: 500 },
    );
  }
}
