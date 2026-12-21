import type { TrackManSession, TrackManShot } from "../types.ts";

const YARDS_TO_METRES = 0.9144;

export interface TrackManScreenshotClubRow {
  id: string;
  badge?: string;
  label: string;
  brand?: string;
  club: string;
  shots: number;
  avgDistance: number;
  variation?: number;
  unit: "yd" | "m";
  metric: "total" | "carry";
  avgCarryM: number;
  avgTotalM?: number;
  variationM?: number;
}

export interface TrackManScreenshotExtraction {
  facility?: string;
  date?: string;
  metric: "total" | "carry";
  normalized?: boolean;
  unit: "yd" | "m";
  clubs: TrackManScreenshotClubRow[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Parses both European decimal commas ("223,9 yds", "±49,3 yds") and dot decimals ("197.1").
 */
export function parseLocaleNumber(val: unknown): number | undefined {
  if (typeof val === "number" && Number.isFinite(val)) return Math.abs(val);
  if (typeof val !== "string") return undefined;

  const cleaned = val
    .trim()
    .replace(/[±+\-\s]/g, "")
    .replace(/[^0-9.,]/g, "");
  if (!cleaned) return undefined;

  // If both comma and dot exist, whichever comes last is the decimal separator
  let normalized = cleaned;
  if (cleaned.includes(",") && cleaned.includes(".")) {
    if (cleaned.lastIndexOf(",") > cleaned.lastIndexOf(".")) {
      normalized = cleaned.replace(/\./g, "").replace(",", ".");
    } else {
      normalized = cleaned.replace(/,/g, "");
    }
  } else if (cleaned.includes(",")) {
    const parts = cleaned.split(",");
    if (parts.length === 2 && parts[1].length <= 2) {
      normalized = `${parts[0]}.${parts[1]}`;
    } else {
      normalized = cleaned.replace(/,/g, "");
    }
  }

  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function resolveTrackManClub(badge?: string, label?: string): string {
  const b = (badge ?? "").trim();
  const bLow = b.toLowerCase();

  if (bLow === "dr" || bLow === "d" || bLow === "1w" || bLow === "driver") {
    return "Driver";
  }
  const woodBadge = bLow.match(/^([2-9]|1[0-1])w$/);
  if (woodBadge) return `${woodBadge[1]} Wood`;

  const hybridBadge = bLow.match(/^([2-9])h$/);
  if (hybridBadge) return `${hybridBadge[1]} Hybrid`;

  const ironBadge = bLow.match(/^([1-9])i$/);
  if (ironBadge) return `${ironBadge[1]} Iron`;

  if (bLow === "pw" || bLow === "p") return "PW";
  if (bLow === "gw" || bLow === "aw" || bLow === "g" || bLow === "50" || bLow === "52") {
    return "GW";
  }
  if (bLow === "sw" || bLow === "s" || bLow === "54" || bLow === "56") return "SW";
  if (bLow === "lw" || bLow === "l" || bLow === "58" || bLow === "60") return "LW";
  if (bLow === "pt" || bLow === "putter") return "Putter";

  const l = (label ?? "").trim();
  const lLow = l.toLowerCase();
  if (lLow.includes("driver") || lLow.includes("smoke")) return "Driver";
  if (lLow.includes("3 wood") || lLow.includes("3-wood")) return "3 Wood";
  if (lLow.includes("5 wood") || lLow.includes("5-wood")) return "5 Wood";
  if (lLow.includes("7 wood") || lLow.includes("7-wood")) return "7 Wood";
  if (lLow.includes("pitching")) return "PW";
  if (lLow.includes("gap") || lLow.includes("approach")) return "GW";
  if (lLow.includes("sand")) return "SW";
  if (lLow.includes("lob")) return "LW";
  if (lLow.includes("putter")) return "Putter";

  const ironLabel = lLow.match(/\b([2-9])\s*(?:i|iron)\b/);
  if (ironLabel) return `${ironLabel[1]} Iron`;

  const hybridLabel = lLow.match(/\b([2-9])\s*(?:h|hy|hybrid)\b/);
  if (hybridLabel) return `${hybridLabel[1]} Hybrid`;

  const woodLabel = lLow.match(/\b([3579])\s*(?:w|wood)\b/);
  if (woodLabel) return `${woodLabel[1]} Wood`;

  return l || b || "Unknown Club";
}

export function estimateCarryFromTotal(club: string, totalM: number): number {
  const low = club.toLowerCase();
  let factor = 0.94;
  if (low === "driver") factor = 0.9;
  else if (low.includes("wood") || low.includes("hybrid")) factor = 0.92;
  else if (/^[2-6]\s+iron/.test(low)) factor = 0.94;
  else if (/^[7-9]\s+iron/.test(low)) factor = 0.96;
  else if (["pw", "gw", "sw", "lw"].includes(low) || low.includes("wedge")) {
    factor = 0.98;
  }
  return Number((totalM * factor).toFixed(1));
}

export function recomputeClubRowDistances(
  row: TrackManScreenshotClubRow,
  metric: "total" | "carry",
): TrackManScreenshotClubRow {
  const distM =
    row.unit === "yd" ? row.avgDistance * YARDS_TO_METRES : row.avgDistance;
  const variationM =
    row.variation !== undefined
      ? Number(
          (row.unit === "yd" ? row.variation * YARDS_TO_METRES : row.variation).toFixed(1),
        )
      : undefined;

  if (metric === "carry") {
    return {
      ...row,
      metric,
      avgCarryM: Number(distM.toFixed(1)),
      avgTotalM: undefined,
      variationM,
    };
  }

  const totalM = Number(distM.toFixed(1));
  return {
    ...row,
    metric,
    avgTotalM: totalM,
    avgCarryM: estimateCarryFromTotal(row.club, totalM),
    variationM,
  };
}

export function getClubRowDisplayValues(
  row: TrackManScreenshotClubRow,
  displayUnit: "m" | "yd",
): { avgDistance: number; variation?: number } {
  if (row.unit === displayUnit) {
    return { avgDistance: row.avgDistance, variation: row.variation };
  }

  const primaryM =
    row.metric === "carry" ? row.avgCarryM : (row.avgTotalM ?? row.avgCarryM);
  const avgDistance =
    displayUnit === "yd" ? primaryM / YARDS_TO_METRES : primaryM;
  const variation =
    row.variationM !== undefined
      ? Number(
          (displayUnit === "yd"
            ? row.variationM / YARDS_TO_METRES
            : row.variationM
          ).toFixed(1),
        )
      : undefined;

  return {
    avgDistance: Number(avgDistance.toFixed(1)),
    variation,
  };
}

export function updateClubRowInUnit(
  row: TrackManScreenshotClubRow,
  metric: "total" | "carry",
  displayUnit: "m" | "yd",
  patch: Partial<
    Pick<TrackManScreenshotClubRow, "club" | "shots" | "avgDistance" | "variation">
  >,
): TrackManScreenshotClubRow {
  if (!("avgDistance" in patch) && !("variation" in patch)) {
    return recomputeClubRowDistances({ ...row, ...patch }, metric);
  }

  const current = getClubRowDisplayValues(row, displayUnit);
  const updated: TrackManScreenshotClubRow = {
    ...row,
    club: patch.club ?? row.club,
    shots: patch.shots ?? row.shots,
    avgDistance:
      "avgDistance" in patch ? (patch.avgDistance ?? 0) : current.avgDistance,
    variation: "variation" in patch ? patch.variation : current.variation,
    unit: displayUnit,
  };
  return recomputeClubRowDistances(updated, metric);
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

export function parseVisionJsonResponse(
  rawText: string,
): TrackManScreenshotExtraction {
  const jsonText = extractJsonObjectText(rawText);
  const parsed: unknown = JSON.parse(jsonText);

  if (!isRecord(parsed)) {
    throw new Error("Vision response did not contain a JSON object.");
  }

  const metricRaw =
    typeof parsed.metric === "string" ? parsed.metric.toLowerCase() : "total";
  const metric: "total" | "carry" = metricRaw.includes("carry") ? "carry" : "total";

  const unitRaw =
    typeof parsed.unit === "string" ? parsed.unit.toLowerCase() : "yd";
  const unit: "yd" | "m" =
    unitRaw === "m" || unitRaw.includes("met") ? "m" : "yd";

  const facility =
    typeof parsed.facility === "string" && parsed.facility.trim().length > 0
      ? parsed.facility.trim()
      : undefined;
  const date =
    typeof parsed.date === "string" && parsed.date.trim().length > 0
      ? parsed.date.trim()
      : undefined;
  const normalized =
    typeof parsed.normalized === "boolean" ? parsed.normalized : undefined;

  const rawClubs = Array.isArray(parsed.clubs) ? parsed.clubs : [];
  const clubs: TrackManScreenshotClubRow[] = [];

  rawClubs.forEach((item, idx) => {
    if (!isRecord(item)) return;
    const badge =
      typeof item.badge === "string" ? item.badge.trim() : undefined;
    const label =
      typeof item.label === "string"
        ? item.label.trim()
        : typeof item.name === "string"
          ? item.name.trim()
          : "";
    const brand =
      typeof item.brand === "string" && item.brand.trim().length > 0
        ? item.brand.trim()
        : undefined;

    const avgDistance = parseLocaleNumber(
      item.avgDistance ?? item.averageDistance ?? item.distance ?? item.avg,
    );
    if (avgDistance === undefined || avgDistance <= 0) return;

    const shotsParsed = parseLocaleNumber(item.shots ?? item.shotCount ?? item.count);
    const shots = shotsParsed !== undefined && shotsParsed >= 1 ? Math.round(shotsParsed) : 1;

    const variation = parseLocaleNumber(item.variation ?? item.stdDev ?? item.spread);
    const rowUnitRaw =
      typeof item.unit === "string" ? item.unit.toLowerCase() : unit;
    const rowUnit: "yd" | "m" =
      rowUnitRaw === "m" || rowUnitRaw.includes("met") ? "m" : "yd";

    const club = resolveTrackManClub(badge, label);
    const baseRow: TrackManScreenshotClubRow = {
      id: `tm_ocr_${idx}_${club.replace(/\s+/g, "_").toLowerCase()}_${Math.round(avgDistance * 10)}`,
      badge,
      label: label || club,
      brand,
      club,
      shots,
      avgDistance: Number(avgDistance.toFixed(1)),
      variation: variation !== undefined ? Number(variation.toFixed(1)) : undefined,
      unit: rowUnit,
      metric,
      avgCarryM: 0,
    };

    clubs.push(recomputeClubRowDistances(baseRow, metric));
  });

  return {
    facility,
    date,
    metric,
    normalized,
    unit,
    clubs,
  };
}

export function mergeScreenshotExtractions(
  extractions: TrackManScreenshotExtraction[],
): TrackManScreenshotExtraction & { duplicatesRemoved: number } {
  let facility: string | undefined;
  let date: string | undefined;
  let metric: "total" | "carry" = "total";
  let normalized: boolean | undefined;
  let unit: "yd" | "m" = "yd";
  const mergedClubs: TrackManScreenshotClubRow[] = [];
  let duplicatesRemoved = 0;

  for (const ext of extractions) {
    if (!facility && ext.facility) facility = ext.facility;
    if (!date && ext.date) date = ext.date;
    if (normalized === undefined && ext.normalized !== undefined) {
      normalized = ext.normalized;
    }
    if (ext.clubs.length > 0) {
      metric = ext.metric;
      unit = ext.unit;
    }

    for (const row of ext.clubs) {
      const isDuplicate = mergedClubs.some(
        (existing) =>
          existing.club.toLowerCase() === row.club.toLowerCase() &&
          existing.shots === row.shots &&
          Math.abs(existing.avgDistance - row.avgDistance) <= 0.25,
      );
      if (isDuplicate) {
        duplicatesRemoved += 1;
        continue;
      }
      mergedClubs.push({
        ...row,
        id: `tm_ocr_${mergedClubs.length}_${row.club.replace(/\s+/g, "_").toLowerCase()}`,
      });
    }
  }

  return {
    facility,
    date,
    metric,
    normalized,
    unit,
    clubs: mergedClubs,
    duplicatesRemoved,
  };
}

export function screenshotExtractionToSession(
  extraction: TrackManScreenshotExtraction,
  sessionNameOverride?: string,
): TrackManSession {
  const now = Date.now();
  let sessionTs = now;
  if (extraction.date) {
    const parsed = Date.parse(extraction.date);
    if (!Number.isNaN(parsed)) {
      sessionTs = parsed;
    }
  }

  const shots: TrackManShot[] = [];
  let shotCursor = 0;

  for (const row of extraction.clubs) {
    const count = Math.max(1, Math.min(50, Math.round(row.shots || 1)));
    for (let i = 0; i < count; i++) {
      shots.push({
        id: `tm_scr_${now}_${shotCursor}`,
        timestamp: sessionTs + shotCursor * 20_000,
        club: row.club,
        carryM: Number(row.avgCarryM.toFixed(1)),
        totalM: row.avgTotalM !== undefined ? Number(row.avgTotalM.toFixed(1)) : undefined,
      });
      shotCursor += 1;
    }
  }

  const defaultName = [
    extraction.facility || "TrackMan Range Session",
    extraction.date || new Date(sessionTs).toLocaleDateString(),
  ]
    .filter(Boolean)
    .join(" · ");

  return {
    id: `tm_screenshot_${now}`,
    name: sessionNameOverride?.trim() || defaultName,
    importedAt: now,
    shots,
  };
}
