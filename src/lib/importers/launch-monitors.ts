import type { TrackManShot } from "../types.ts";

const YARDS_TO_METRES = 0.9144;
const MPH_TO_MPS = 0.44704;
const KMH_TO_MPS = 1 / 3.6;

export type LaunchMonitorSource =
  | "Garmin Approach R10"
  | "Rapsodo MLM2PRO"
  | "FlightScope Mevo+"
  | "Foresight / SkyTrak"
  | "TrackMan"
  | "Launch Monitor CSV";

function detectDelimiter(headerLine: string): "," | ";" | "\t" {
  const counts: Record<"," | ";" | "\t", number> = {
    ",": (headerLine.match(/,/g) ?? []).length,
    ";": (headerLine.match(/;/g) ?? []).length,
    "\t": (headerLine.match(/\t/g) ?? []).length,
  };
  if (counts[";"] > counts[","] && counts[";"] >= counts["\t"]) return ";";
  if (counts["\t"] > counts[","] && counts["\t"] > counts[";"]) return "\t";
  return ",";
}

function parseDelimitedLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * Parses numbers with either dot ("162.4") or European comma ("162,4") decimals,
 * preserving negative signs and interpreting trailing L/R direction flags separately.
 */
function parseSignedNum(raw: unknown): number | undefined {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw !== "string") return undefined;

  const trimmed = raw.trim();
  if (!trimmed || trimmed === "-" || trimmed === "—") return undefined;

  const isNeg = trimmed.startsWith("-") || /\b(?:l|left)\b$/i.test(trimmed) || /\d\s*l$/i.test(trimmed);
  const cleaned = trimmed.replace(/[^0-9.,]/g, "");
  if (!cleaned) return undefined;

  let normalized = cleaned;
  if (cleaned.includes(",") && cleaned.includes(".")) {
    if (cleaned.lastIndexOf(",") > cleaned.lastIndexOf(".")) {
      normalized = cleaned.replace(/\./g, "").replace(",", ".");
    } else {
      normalized = cleaned.replace(/,/g, "");
    }
  } else if (cleaned.includes(",")) {
    const parts = cleaned.split(",");
    if (parts.length === 2 && parts[1].length <= 3) {
      normalized = `${parts[0]}.${parts[1]}`;
    } else {
      normalized = cleaned.replace(/,/g, "");
    }
  }

  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed)) return undefined;
  return isNeg ? -Math.abs(parsed) : Math.abs(parsed);
}

function parseTimestampMs(raw: unknown, fallbackMs: number): number {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw < 10_000_000_000 ? raw * 1000 : raw;
  }
  if (typeof raw === "string" && raw.trim().length > 0) {
    const parsed = Date.parse(raw.trim());
    if (!Number.isNaN(parsed)) return parsed;
  }
  return fallbackMs;
}

export function normalizeClubName(raw: string): string {
  const s = raw.trim();
  if (!s) return "Unknown Club";
  const low = s.toLowerCase().replace(/[-_]+/g, " ").trim();

  if (low === "dr" || low === "d" || low === "1w" || low === "1 wood" || low.includes("driver")) {
    return "Driver";
  }
  const wood = low.match(/^([2-9]|11)\s*(?:w|wood)$/);
  if (wood) return `${wood[1]} Wood`;

  const hybrid = low.match(/^([2-9])\s*(?:h|hy|hyb|hybrid|rescue)$/);
  if (hybrid) return `${hybrid[1]} Hybrid`;

  const iron = low.match(/^([1-9])\s*(?:i|iron)$/);
  if (iron) return `${iron[1]} Iron`;

  if (low === "pw" || low === "p" || low.includes("pitching")) return "PW";
  if (low === "gw" || low === "aw" || low === "g" || low === "a" || low.includes("gap") || low.includes("approach") || /^(?:48|50|52)\s*°?/.test(low)) {
    return "GW";
  }
  if (low === "sw" || low === "s" || low.includes("sand") || /^(?:54|56)\s*°?/.test(low)) {
    return "SW";
  }
  if (low === "lw" || low === "l" || low.includes("lob") || /^(?:58|60|62)\s*°?/.test(low)) {
    return "LW";
  }
  if (low === "pt" || low.includes("putter")) return "Putter";

  return s;
}

export function detectLaunchMonitorSource(headers: string[]): LaunchMonitorSource {
  const joined = headers.map((h) => h.toLowerCase()).join(" | ");
  if (
    joined.includes("carry deviation distance") ||
    joined.includes("spin rate type") ||
    joined.includes("air density")
  ) {
    return "Garmin Approach R10";
  }
  if (joined.includes("side carry") || (joined.includes("club brand") && joined.includes("club model"))) {
    return "Rapsodo MLM2PRO";
  }
  if (joined.includes("launch v") || joined.includes("aoa") || joined.includes("spin axis")) {
    if (joined.includes("club path") || joined.includes("smash")) {
      return joined.includes("attack angle") ? "Garmin Approach R10" : "FlightScope Mevo+";
    }
    return "FlightScope Mevo+";
  }
  if (joined.includes("vla") || joined.includes("back spin") || joined.includes("offline")) {
    return "Foresight / SkyTrak";
  }
  if (joined.includes("club path") && joined.includes("face angle") && joined.includes("dynamic loft")) {
    return "TrackMan";
  }
  if (joined.includes("club speed") && joined.includes("carry")) {
    return "TrackMan";
  }
  return "Launch Monitor CSV";
}

function makeId(prefix: string, idx: number): string {
  return `${prefix}_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 7)}`;
}

export function parseLaunchMonitorCsv(
  csvText: string,
  options?: { unitOverride?: "auto" | "yd" | "m"; fallbackUnit?: "yd" | "m" },
): {
  source: LaunchMonitorSource;
  shots: TrackManShot[];
  detectedUnit: "yd" | "m";
} {
  const unitOverride = options?.unitOverride ?? "auto";
  const fallbackUnit = options?.fallbackUnit ?? "yd";

  const lines = csvText
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return { source: "Launch Monitor CSV", shots: [], detectedUnit: fallbackUnit };
  }

  const headerIndex = lines.findIndex((line) => {
    const low = line.toLowerCase();
    const hasClub = low.includes("club") || low.includes("stick");
    const hasMetric =
      low.includes("carry") || low.includes("ball speed") || low.includes("total");
    return hasClub && hasMetric;
  });

  if (headerIndex < 0) {
    return { source: "Launch Monitor CSV", shots: [], detectedUnit: fallbackUnit };
  }

  const delimiter = detectDelimiter(lines[headerIndex]);
  const headers = parseDelimitedLine(lines[headerIndex], delimiter).map((h) =>
    h.toLowerCase().trim(),
  );
  const source = detectLaunchMonitorSource(headers);

  let dataStart = headerIndex + 1;
  let detectedUnit: "yd" | "m" = fallbackUnit;
  let speedUnit: "mps" | "mph" | "kmh" = fallbackUnit === "m" ? "kmh" : "mph";

  // Check for an explicit units row right beneath the header
  const maybeUnits = lines[dataStart]?.toLowerCase() ?? "";
  const isUnitsRow =
    maybeUnits.length > 0 &&
    (maybeUnits.includes("[yd") ||
      maybeUnits.includes("(yd") ||
      maybeUnits.includes("[m]") ||
      maybeUnits.includes("(m)") ||
      maybeUnits.includes("mph") ||
      maybeUnits.includes("m/s") ||
      maybeUnits.includes("km/h") ||
      maybeUnits.includes("rpm")) &&
    !/\d{3}/.test(maybeUnits);

  if (isUnitsRow) {
    const unitCells = parseDelimitedLine(lines[dataStart], delimiter).map((u) =>
      u.toLowerCase(),
    );
    const carryIdx = headers.findIndex((h) => h.includes("carry"));
    if (carryIdx >= 0) {
      if (unitCells[carryIdx]?.includes("yd")) detectedUnit = "yd";
      else if (unitCells[carryIdx]?.includes("m")) detectedUnit = "m";
    }
    const ballIdx = headers.findIndex((h) => h.includes("ball speed"));
    if (ballIdx >= 0) {
      const su = unitCells[ballIdx] ?? "";
      if (su.includes("mph")) speedUnit = "mph";
      else if (su.includes("km")) speedUnit = "kmh";
      else if (su.includes("m/s")) speedUnit = "mps";
    }
    dataStart += 1;
  } else {
    const carryHeader = headers.find((h) => h.includes("carry")) ?? "";
    if (carryHeader.includes("yd") || carryHeader.includes("yard")) detectedUnit = "yd";
    else if (/\(m\)|\[m\]|meter|metre/i.test(carryHeader)) detectedUnit = "m";

    const speedHeader = headers.find((h) => h.includes("ball speed")) ?? "";
    if (speedHeader.includes("mph")) speedUnit = "mph";
    else if (speedHeader.includes("km")) speedUnit = "kmh";
    else if (speedHeader.includes("m/s")) speedUnit = "mps";
  }

  if (unitOverride === "yd") {
    detectedUnit = "yd";
    speedUnit = "mph";
  } else if (unitOverride === "m") {
    detectedUnit = "m";
    speedUnit = "kmh";
  }

  const col = (...candidates: string[]): number =>
    headers.findIndex((h) => candidates.some((c) => h.includes(c)));

  const idxDate = col("date/time", "timestamp", "date", "time");
  const idxClub = (() => {
    const exact = headers.findIndex(
      (h) => h === "club" || h === "club type" || h === "club name",
    );
    if (exact >= 0) return exact;
    return headers.findIndex(
      (h) =>
        (h.includes("club") || h.includes("stick")) &&
        !h.includes("speed") &&
        !h.includes("path") &&
        !h.includes("face") &&
        !h.includes("brand") &&
        !h.includes("model"),
    );
  })();
  const idxCarry = col("carry distance", "carry");
  const idxTotal = col("total distance", "total");
  const idxSide = col(
    "carry deviation distance",
    "total deviation distance",
    "side carry",
    "side",
    "offline",
    "lateral",
  );
  const idxBallSpeed = col("ball speed");
  const idxClubSpeed = col("club speed", "clubhead speed", "head speed");
  const idxLaunch = col("launch angle", "launch v", "vla", "launch");
  const idxSpin = col("spin rate", "total spin", "back spin", "backspin", "spin");
  const idxPath = col("club path", "path");
  const idxFace = col("club face", "face angle", "face");
  const idxAttack = col("attack angle", "aoa", "attack");

  const toMetres = (v: number | undefined): number | undefined => {
    if (v === undefined) return undefined;
    const m = detectedUnit === "yd" ? v * YARDS_TO_METRES : v;
    return Number(m.toFixed(1));
  };

  const toMps = (v: number | undefined): number | undefined => {
    if (v === undefined) return undefined;
    if (speedUnit === "mph") return Number((v * MPH_TO_MPS).toFixed(2));
    if (speedUnit === "kmh") return Number((v * KMH_TO_MPS).toFixed(2));
    return Number(v.toFixed(2));
  };

  const baseTs = Date.now() - lines.length * 25_000;
  const shots: TrackManShot[] = [];
  const prefix = source.toLowerCase().replace(/[^a-z0-9]+/g, "_");

  for (let i = dataStart; i < lines.length; i++) {
    const cells = parseDelimitedLine(lines[i], delimiter);
    if (cells.length < 2) continue;

    const rawClub = idxClub >= 0 ? cells[idxClub] : "";
    const carryRaw = idxCarry >= 0 ? parseSignedNum(cells[idxCarry]) : undefined;
    const totalRaw = idxTotal >= 0 ? parseSignedNum(cells[idxTotal]) : undefined;
    const distBase = carryRaw !== undefined && carryRaw > 0 ? carryRaw : totalRaw;
    if (!rawClub || distBase === undefined || distBase <= 0) continue;

    const carryM = toMetres(carryRaw && carryRaw > 0 ? carryRaw : distBase * 0.94)!;
    const totalM = totalRaw && totalRaw > 0 ? toMetres(totalRaw) : undefined;
    const sideRaw = idxSide >= 0 ? parseSignedNum(cells[idxSide]) : undefined;

    shots.push({
      id: makeId(prefix, shots.length),
      timestamp:
        idxDate >= 0 ? parseTimestampMs(cells[idxDate], baseTs + i * 25_000) : baseTs + i * 25_000,
      club: normalizeClubName(rawClub),
      carryM,
      totalM,
      sideM: toMetres(sideRaw),
      ballSpeedMps: toMps(idxBallSpeed >= 0 ? parseSignedNum(cells[idxBallSpeed]) : undefined),
      clubSpeedMps: toMps(idxClubSpeed >= 0 ? parseSignedNum(cells[idxClubSpeed]) : undefined),
      launchAngleDeg: idxLaunch >= 0 ? parseSignedNum(cells[idxLaunch]) : undefined,
      spinRateRpm: idxSpin >= 0 ? parseSignedNum(cells[idxSpin]) : undefined,
      clubPathDeg: idxPath >= 0 ? parseSignedNum(cells[idxPath]) : undefined,
      faceAngleDeg: idxFace >= 0 ? parseSignedNum(cells[idxFace]) : undefined,
      attackAngleDeg: idxAttack >= 0 ? parseSignedNum(cells[idxAttack]) : undefined,
    });
  }

  return { source, shots, detectedUnit };
}
