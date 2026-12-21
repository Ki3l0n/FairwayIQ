import { NextResponse } from "next/server";
import type { AiFitterReport, FittingAnalysisResult, UnitSystem } from "@/lib/types";

export const runtime = "nodejs";

const TEXT_MODEL = "@cf/mistralai/mistral-small-3.1-24b-instruct";
const MAX_PAYLOAD_CHARS = 40_000;

interface WorkersAiBinding {
  run: (model: string, input: Record<string, unknown>) => Promise<unknown>;
}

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

function extractJsonObjectText(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start >= 0 && end > start) {
    return candidate.slice(start, end + 1);
  }
  return candidate;
}

function normalizeAiReport(raw: unknown): AiFitterReport {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("AI fitter response did not contain a JSON object.");
  }
  const obj = raw as Record<string, unknown>;
  const headline =
    typeof obj.headline === "string" && obj.headline.trim()
      ? obj.headline.trim()
      : "Targeted bag fitting priorities based on your current golf data";

  const rawPriorities = Array.isArray(obj.topPriorities) ? obj.topPriorities : [];
  const topPriorities = rawPriorities
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const p = item as Record<string, unknown>;
      const title = typeof p.title === "string" ? p.title.trim() : "";
      const action = typeof p.action === "string" ? p.action.trim() : "";
      const expectedImpact =
        typeof p.expectedImpact === "string" ? p.expectedImpact.trim() : "";
      if (!title || !action) return null;
      return { title, action, expectedImpact: expectedImpact || "Lower dispersion & cleaner gapping" };
    })
    .filter(
      (x): x is { title: string; action: string; expectedImpact: string } =>
        x !== null,
    )
    .slice(0, 4);

  const fittingBayChecklist = Array.isArray(obj.fittingBayChecklist)
    ? obj.fittingBayChecklist
        .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
        .map((x) => x.trim())
        .slice(0, 6)
    : [];

  const swapStrategy =
    typeof obj.swapStrategy === "string" && obj.swapStrategy.trim()
      ? obj.swapStrategy.trim()
      : "Start by quoting any overlapping or outdriven clubs on Golfbidder or GolfClubs4Cash before ordering replacements.";

  const caveats =
    typeof obj.caveats === "string" && obj.caveats.trim()
      ? obj.caveats.trim()
      : "Alpha/beta analysis — always confirm loft, lie, and shaft feel on a launch monitor before purchasing.";

  return {
    generatedAt: Date.now(),
    headline,
    topPriorities,
    fittingBayChecklist,
    swapStrategy,
    caveats,
  };
}

export async function POST(request: Request) {
  try {
    const rawBody = await request.text();
    if (rawBody.length > MAX_PAYLOAD_CHARS) {
      return NextResponse.json(
        { error: "Fitting payload is too large." },
        { status: 400 },
      );
    }

    const body = JSON.parse(rawBody || "{}") as {
      summary?: FittingAnalysisResult;
      unit?: UnitSystem;
      bagNotes?: string;
    };

    if (!body.summary || !Array.isArray(body.summary.clubSummaries)) {
      return NextResponse.json(
        { error: "Provide a valid fitting analysis summary." },
        { status: 400 },
      );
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

    const unit: UnitSystem = body.unit === "yd" ? "yd" : "m";
    const s = body.summary;
    const distFactor = unit === "yd" ? 1 / 0.9144 : 1;
    const compactClubs = s.clubSummaries.map((c) => ({
      club: c.club,
      source: c.distanceSource,
      dist: `${Math.round(c.effectiveDistanceM * distFactor)}${unit}`,
      rangeShots: c.rangeShotCount,
      spread:
        c.rangeStdDevM !== undefined
          ? `±${Math.round(c.rangeStdDevM * distFactor)}${unit}`
          : undefined,
      side:
        c.rangeSideM !== undefined
          ? `${Math.round(c.rangeSideM * distFactor)}${unit}`
          : undefined,
      onCourseShots: c.onCourseCount,
      missLCR:
        c.missLeftPct !== undefined
          ? `${c.missLeftPct}/${c.missCenterPct}/${c.missRightPct}`
          : undefined,
      gapToNext:
        c.gapToNextM !== undefined
          ? `${Math.round(c.gapToNextM * distFactor)}${unit}`
          : undefined,
      currentModel: [c.bagClub?.brand, c.bagClub?.model].filter(Boolean).join(" ") || undefined,
      flex: c.bagClub?.shaftFlex,
    }));

    const prompt = `You are a certified PGA Master Club Fitter reviewing an amateur golfer's aggregated data. Use ONLY the data provided below and keep all distances in ${unit === "yd" ? "yards (yd)" : "metres (m)"}. Be concrete, concise, and practical (reference exact club names and numbers).

Return ONLY strict JSON matching:
{
  "headline": string,
  "topPriorities": [
    { "title": string, "action": string, "expectedImpact": string }
  ],
  "fittingBayChecklist": [string],
  "swapStrategy": string,
  "caveats": string
}

Data:
${JSON.stringify({
  confidencePct: s.confidencePct,
  handicap: s.inferredHandicap,
  handedness: s.inferredHandedness,
  roundMetrics: s.roundMetrics,
  staticFit: s.staticFit,
  gapAlerts: s.gapAlerts.map((a) => ({ severity: a.severity, title: a.title, detail: a.detail })),
  swingSignals: s.swingSignals,
  clubs: compactClubs,
  userNotes: body.bagNotes?.trim().slice(0, 500) || undefined,
})}`;

    const result = (await ai.run(TEXT_MODEL, {
      messages: [{ role: "user", content: prompt }],
      max_tokens: 1400,
      temperature: 0.2,
    })) as { response?: string };

    const rawText = typeof result?.response === "string" ? result.response : "";
    if (!rawText) {
      return NextResponse.json(
        { error: "Workers AI returned an empty fitting report." },
        { status: 502 },
      );
    }

    const parsed = JSON.parse(extractJsonObjectText(rawText));
    const report = normalizeAiReport(parsed);
    return NextResponse.json({ report });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to generate AI club fitting report.",
      },
      { status: 500 },
    );
  }
}
