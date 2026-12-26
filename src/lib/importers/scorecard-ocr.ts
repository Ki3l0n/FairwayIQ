import type { ImportedRound, ImportedRoundHole } from "../types.ts";

export interface ScorecardOcrHole {
  hole: number;
  par: number;
  score: number;
  putts?: number;
  fir?: "hit" | "left" | "right" | "na";
  gir?: boolean;
}

export interface ScorecardOcrExtraction {
  courseName?: string;
  date?: string;
  teeName?: string;
  playerName?: string;
  holes: ScorecardOcrHole[];
  totalScore?: number;
  totalPar?: number;
  totalPutts?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toInt(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.round(value);
  }
  if (typeof value === "string") {
    const cleaned = value.trim().replace(/[^0-9-]/g, "");
    if (!cleaned) return undefined;
    const parsed = Number.parseInt(cleaned, 10);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function parseFirValue(raw: unknown): ScorecardOcrHole["fir"] {
  if (raw === true) return "hit";
  if (raw === false) return "na";
  if (typeof raw !== "string") return undefined;
  const s = raw.trim().toLowerCase();
  if (!s || s === "-" || s === "—") return undefined;
  if (s === "hit" || s === "fairway" || s === "✓" || s === "✔" || s === "y" || s === "yes" || s === "center") {
    return "hit";
  }
  if (s === "left" || s === "l" || s === "←" || s === "<") return "left";
  if (s === "right" || s === "r" || s === "→" || s === ">") return "right";
  if (s === "na" || s === "n/a") return "na";
  return undefined;
}

function parseGirValue(raw: unknown): boolean | undefined {
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "string") {
    const s = raw.trim().toLowerCase();
    if (s === "true" || s === "y" || s === "yes" || s === "✓" || s === "✔" || s === "hit") {
      return true;
    }
    if (s === "false" || s === "n" || s === "no" || s === "x" || s === "✗" || s === "miss") {
      return false;
    }
  }
  return undefined;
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

function holeRichnessScore(hole: ScorecardOcrHole): number {
  let score = 0;
  if (hole.putts !== undefined) score += 1;
  if (hole.fir !== undefined) score += 1;
  if (hole.gir !== undefined) score += 1;
  return score;
}

export function parseScorecardVisionJson(rawText: string): ScorecardOcrExtraction {
  const parsed: unknown = JSON.parse(extractJsonObjectText(rawText));
  if (!isRecord(parsed)) {
    throw new Error("Vision response did not contain a JSON object.");
  }

  const courseName =
    typeof parsed.courseName === "string" && parsed.courseName.trim()
      ? parsed.courseName.trim()
      : undefined;
  const date =
    typeof parsed.date === "string" && parsed.date.trim()
      ? parsed.date.trim()
      : undefined;
  const teeName =
    typeof parsed.teeName === "string" && parsed.teeName.trim()
      ? parsed.teeName.trim()
      : undefined;
  const playerName =
    typeof parsed.playerName === "string" && parsed.playerName.trim()
      ? parsed.playerName.trim()
      : undefined;

  const rawHoles = Array.isArray(parsed.holes) ? parsed.holes : [];
  const holesByNum = new Map<number, ScorecardOcrHole>();

  rawHoles.forEach((item, idx) => {
    if (!isRecord(item)) return;
    const holeNum = toInt(item.hole ?? item.number ?? item.holeNumber) ?? idx + 1;
    if (holeNum < 1 || holeNum > 18) return;

    const score = toInt(item.score ?? item.strokes ?? item.gross);
    if (score === undefined || score < 1 || score > 15) return;

    const parRaw = toInt(item.par);
    const par = parRaw !== undefined && parRaw >= 3 && parRaw <= 6 ? parRaw : 4;

    const puttsRaw = toInt(item.putts);
    const putts =
      puttsRaw !== undefined && puttsRaw >= 0 && puttsRaw <= 10
        ? puttsRaw
        : undefined;

    const fir = parseFirValue(item.fir ?? item.fairway);
    const explicitGir = parseGirValue(item.gir);
    const gir =
      explicitGir !== undefined
        ? explicitGir
        : putts !== undefined
          ? score - putts <= par - 2
          : undefined;

    const normalized: ScorecardOcrHole = {
      hole: holeNum,
      par,
      score,
      ...(putts !== undefined ? { putts } : {}),
      ...(fir !== undefined ? { fir: par === 3 ? "na" : fir } : {}),
      ...(gir !== undefined ? { gir } : {}),
    };

    const existing = holesByNum.get(holeNum);
    if (!existing || holeRichnessScore(normalized) >= holeRichnessScore(existing)) {
      holesByNum.set(holeNum, normalized);
    }
  });

  const holes = Array.from(holesByNum.values()).sort((a, b) => a.hole - b.hole);
  const totalScoreRaw = toInt(parsed.totalScore ?? parsed.total ?? parsed.grossTotal);
  const totalParRaw = toInt(parsed.totalPar ?? parsed.coursePar);
  const totalPuttsRaw = toInt(parsed.totalPutts);

  return {
    courseName,
    date,
    teeName,
    playerName,
    holes,
    totalScore: totalScoreRaw && totalScoreRaw > 0 ? totalScoreRaw : undefined,
    totalPar: totalParRaw && totalParRaw > 0 ? totalParRaw : undefined,
    totalPutts: totalPuttsRaw !== undefined && totalPuttsRaw >= 0 ? totalPuttsRaw : undefined,
  };
}

export function mergeScorecardExtractions(
  extractions: ScorecardOcrExtraction[],
): ScorecardOcrExtraction & { duplicatesMerged: number } {
  let courseName: string | undefined;
  let date: string | undefined;
  let teeName: string | undefined;
  let playerName: string | undefined;
  let fallbackTotalScore: number | undefined;
  let fallbackTotalPar: number | undefined;
  let fallbackTotalPutts: number | undefined;

  const holesByNum = new Map<number, ScorecardOcrHole>();
  let duplicatesMerged = 0;

  for (const ext of extractions) {
    if (!courseName && ext.courseName) courseName = ext.courseName;
    if (!date && ext.date) date = ext.date;
    if (!teeName && ext.teeName) teeName = ext.teeName;
    if (!playerName && ext.playerName) playerName = ext.playerName;
    if (fallbackTotalScore === undefined && ext.totalScore !== undefined) {
      fallbackTotalScore = ext.totalScore;
    }
    if (fallbackTotalPar === undefined && ext.totalPar !== undefined) {
      fallbackTotalPar = ext.totalPar;
    }
    if (fallbackTotalPutts === undefined && ext.totalPutts !== undefined) {
      fallbackTotalPutts = ext.totalPutts;
    }

    for (const h of ext.holes) {
      const existing = holesByNum.get(h.hole);
      if (existing) {
        duplicatesMerged += 1;
        if (holeRichnessScore(h) > holeRichnessScore(existing)) {
          holesByNum.set(h.hole, h);
        }
      } else {
        holesByNum.set(h.hole, h);
      }
    }
  }

  const holes = Array.from(holesByNum.values()).sort((a, b) => a.hole - b.hole);
  return {
    courseName,
    date,
    teeName,
    playerName,
    holes,
    totalScore:
      holes.length > 0
        ? holes.reduce((sum, h) => sum + h.score, 0)
        : fallbackTotalScore,
    totalPar:
      holes.length > 0
        ? holes.reduce((sum, h) => sum + h.par, 0)
        : fallbackTotalPar,
    totalPutts: holes.some((h) => h.putts !== undefined)
      ? holes.reduce((sum, h) => sum + (h.putts ?? 0), 0)
      : fallbackTotalPutts,
    duplicatesMerged,
  };
}

export function scorecardExtractionToRound(
  extraction: ScorecardOcrExtraction,
  overrides?: { courseName?: string; date?: string },
): ImportedRound {
  const now = Date.now();
  const dateText = overrides?.date?.trim() || extraction.date?.trim() || "";
  const parsedDate = dateText ? Date.parse(dateText) : Number.NaN;
  const playedAt = !Number.isNaN(parsedDate) ? parsedDate : now;

  const holes: ImportedRoundHole[] = [...extraction.holes]
    .sort((a, b) => a.hole - b.hole)
    .map((h) => ({
      hole: h.hole,
      par: h.par,
      score: h.score,
      ...(h.putts !== undefined ? { putts: h.putts } : {}),
      ...(h.fir !== undefined ? { fir: h.fir } : {}),
      ...(h.gir !== undefined ? { gir: h.gir } : {}),
    }));

  const totalScore =
    holes.length > 0
      ? holes.reduce((sum, h) => sum + h.score, 0)
      : (extraction.totalScore ?? 0);
  const totalPar =
    holes.length > 0
      ? holes.reduce((sum, h) => sum + h.par, 0)
      : (extraction.totalPar ?? 72);
  const totalPutts = holes.some((h) => h.putts !== undefined)
    ? holes.reduce((sum, h) => sum + (h.putts ?? 0), 0)
    : extraction.totalPutts;

  let firHit = 0;
  let firTotal = 0;
  let girHit = 0;
  let girTotal = 0;
  for (const h of holes) {
    if (h.par > 3 && h.fir && h.fir !== "na") {
      firTotal += 1;
      if (h.fir === "hit") firHit += 1;
    }
    if (h.gir !== undefined) {
      girTotal += 1;
      if (h.gir) girHit += 1;
    }
  }

  return {
    id: `ocr_round_${now}_${Math.random().toString(36).slice(2, 6)}`,
    source: "scorecard_ocr",
    courseName:
      overrides?.courseName?.trim() ||
      extraction.courseName?.trim() ||
      "Scanned Scorecard",
    playedAt,
    totalScore,
    totalPar,
    ...(totalPutts !== undefined ? { totalPutts } : {}),
    holesPlayed: holes.length || (totalScore > 0 ? 18 : 0),
    ...(firTotal > 0 ? { firHit, firTotal } : {}),
    ...(girTotal > 0 ? { girHit, girTotal } : {}),
    holes,
  };
}
