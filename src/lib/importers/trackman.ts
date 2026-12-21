import type { TrackManSession, TrackManShot } from "../types.ts";

const YARDS_TO_METRES = 0.9144;
const MPH_TO_MPS = 0.44704;
const KMH_TO_MPS = 1 / 3.6;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toNum(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const cleaned = value.trim().replace(/[^0-9.+-]/g, "");
    if (!cleaned) return undefined;
    const n = Number.parseFloat(cleaned);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function parseTimestampMs(raw: unknown, fallbackMs: number): number {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw < 10_000_000_000 ? raw * 1000 : raw;
  }
  if (typeof raw === "string" && raw.trim().length > 0) {
    const parsed = Date.parse(raw.trim());
    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }
  return fallbackMs;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function parseCsvLine(line: string): string[] {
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
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function convertDistance(val: number | undefined, isYards: boolean): number | undefined {
  if (val === undefined) return undefined;
  return isYards ? val * YARDS_TO_METRES : val;
}

function convertSpeed(
  val: number | undefined,
  unit: "mps" | "mph" | "kmh",
): number | undefined {
  if (val === undefined) return undefined;
  if (unit === "mph") return val * MPH_TO_MPS;
  if (unit === "kmh") return val * KMH_TO_MPS;
  return val;
}

export function parseTrackManCsv(csvText: string): TrackManShot[] {
  const lines = csvText
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) return [];

  const headerIndex = lines.findIndex((line) => {
    const low = line.toLowerCase();
    return low.includes("club") && (low.includes("carry") || low.includes("ball speed"));
  });
  if (headerIndex < 0) return [];

  const headers = parseCsvLine(lines[headerIndex]).map((h) => h.toLowerCase());
  let dataStart = headerIndex + 1;

  // Detect optional units row right below headers (e.g. "[yds]", "mph", "m/s", "deg", "rpm")
  let distIsYards = false;
  let speedUnit: "mps" | "mph" | "kmh" = "mps";
  const maybeUnits = lines[dataStart]?.toLowerCase() ?? "";
  const hasUnitsRow =
    maybeUnits.includes("yd") ||
    maybeUnits.includes("mph") ||
    maybeUnits.includes("m/s") ||
    maybeUnits.includes("rpm") ||
    maybeUnits.includes("km/h");

  if (hasUnitsRow) {
    const unitCells = parseCsvLine(lines[dataStart]).map((u) => u.toLowerCase());
    const carryIdx = headers.findIndex((h) => h.includes("carry"));
    if (carryIdx >= 0 && unitCells[carryIdx]?.includes("yd")) {
      distIsYards = true;
    }
    const ballIdx = headers.findIndex((h) => h.includes("ball speed"));
    if (ballIdx >= 0) {
      const su = unitCells[ballIdx] ?? "";
      if (su.includes("mph")) speedUnit = "mph";
      else if (su.includes("km")) speedUnit = "kmh";
      else speedUnit = "mps";
    }
    dataStart += 1;
  } else {
    const carryHeader = headers.find((h) => h.includes("carry")) ?? "";
    if (carryHeader.includes("yd") || carryHeader.includes("yard")) {
      distIsYards = true;
    }
    const speedHeader = headers.find((h) => h.includes("ball speed")) ?? "";
    if (speedHeader.includes("mph")) speedUnit = "mph";
    else if (speedHeader.includes("km")) speedUnit = "kmh";
  }

  const col = (...candidates: string[]): number =>
    headers.findIndex((h) => candidates.some((c) => h.includes(c)));

  const idxDate = col("date", "time", "timestamp");
  const idxClub = col("club");
  const idxCarry = col("carry");
  const idxTotal = col("total");
  const idxSide = col("side");
  const idxBallSpeed = col("ball speed");
  const idxClubSpeed = col("club speed");
  const idxLaunch = col("launch angle", "launch");
  const idxSpin = col("spin rate", "spin");
  const idxPath = col("club path", "path");
  const idxFace = col("face angle", "face");
  const idxAttack = col("attack angle", "attack");

  const baseTs = Date.now() - lines.length * 25_000;
  const shots: TrackManShot[] = [];

  for (let i = dataStart; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i]);
    if (cells.length < 3) continue;
    const club = idxClub >= 0 ? cells[idxClub] : "";
    const carryRaw = idxCarry >= 0 ? toNum(cells[idxCarry]) : undefined;
    if (!club || carryRaw === undefined || carryRaw <= 0) continue;

    const sideCell = idxSide >= 0 ? cells[idxSide] : "";
    let sideVal = toNum(sideCell);
    if (sideVal !== undefined && /l/i.test(sideCell) && sideVal > 0) {
      sideVal = -sideVal;
    }

    const totalRaw = idxTotal >= 0 ? toNum(cells[idxTotal]) : undefined;
    const ballSpeedRaw = idxBallSpeed >= 0 ? toNum(cells[idxBallSpeed]) : undefined;
    const clubSpeedRaw = idxClubSpeed >= 0 ? toNum(cells[idxClubSpeed]) : undefined;

    shots.push({
      id: makeId("tm_shot"),
      timestamp: parseTimestampMs(
        idxDate >= 0 ? cells[idxDate] : undefined,
        baseTs + i * 25_000,
      ),
      club: normalizeClubName(club),
      carryM: Number((convertDistance(carryRaw, distIsYards) ?? carryRaw).toFixed(1)),
      totalM:
        totalRaw !== undefined
          ? Number((convertDistance(totalRaw, distIsYards) ?? totalRaw).toFixed(1))
          : undefined,
      sideM:
        sideVal !== undefined
          ? Number((convertDistance(sideVal, distIsYards) ?? sideVal).toFixed(1))
          : undefined,
      ballSpeedMps: convertSpeed(ballSpeedRaw, speedUnit),
      clubSpeedMps: convertSpeed(clubSpeedRaw, speedUnit),
      launchAngleDeg: idxLaunch >= 0 ? toNum(cells[idxLaunch]) : undefined,
      spinRateRpm: idxSpin >= 0 ? toNum(cells[idxSpin]) : undefined,
      clubPathDeg: idxPath >= 0 ? toNum(cells[idxPath]) : undefined,
      faceAngleDeg: idxFace >= 0 ? toNum(cells[idxFace]) : undefined,
      attackAngleDeg: idxAttack >= 0 ? toNum(cells[idxAttack]) : undefined,
    });
  }

  return shots;
}

export function normalizeClubName(raw: string): string {
  const s = raw.trim();
  const low = s.toLowerCase();
  if (low === "dr" || low.includes("driver")) return "Driver";
  if (low === "3w" || low.includes("3 wood")) return "3 Wood";
  if (low === "5w" || low.includes("5 wood")) return "5 Wood";
  if (low === "3h" || low === "4h" || low.includes("hybrid")) return s.toUpperCase();
  if (low === "pw" || low.includes("pitching")) return "PW";
  if (low === "gw" || low === "aw" || low.includes("gap")) return "GW";
  if (low === "sw" || low.includes("sand")) return "SW";
  if (low === "lw" || low.includes("lob")) return "LW";
  const ironMatch = low.match(/^([2-9])\s*(i|iron)$/);
  if (ironMatch) return `${ironMatch[1]} Iron`;
  return s;
}

function extractShotFromRecord(
  rec: Record<string, unknown>,
  fallbackTs: number,
): TrackManShot | null {
  const meas = isRecord(rec.Measurement)
    ? rec.Measurement
    : isRecord(rec.measurement)
      ? rec.measurement
      : rec;

  const carryRaw =
    toNum(meas.Carry) ??
    toNum(meas.carry) ??
    toNum(meas.carryM) ??
    toNum(meas.CarryFlat);
  if (carryRaw === undefined || carryRaw <= 0) return null;

  const clubRaw =
    (typeof rec.Club === "string" && rec.Club) ||
    (typeof rec.club === "string" && rec.club) ||
    (typeof meas.Club === "string" && meas.Club) ||
    (typeof meas.club === "string" && meas.club) ||
    "7 Iron";

  // TrackMan dynamic report API stores Carry in metres and BallSpeed/ClubSpeed in m/s
  const ts = parseTimestampMs(
    rec.Time ?? rec.Timestamp ?? rec.timestamp ?? meas.Time ?? rec.Date,
    fallbackTs,
  );

  return {
    id: makeId("tm_shot"),
    timestamp: ts,
    club: normalizeClubName(clubRaw),
    carryM: Number(carryRaw.toFixed(1)),
    totalM: toNum(meas.Total ?? meas.total ?? meas.totalM),
    sideM: toNum(
      meas.CarrySide ?? meas.TotalSide ?? meas.Side ?? meas.side ?? meas.sideM,
    ),
    ballSpeedMps: toNum(meas.BallSpeed ?? meas.ballSpeed ?? meas.ballSpeedMps),
    clubSpeedMps: toNum(meas.ClubSpeed ?? meas.clubSpeed ?? meas.clubSpeedMps),
    launchAngleDeg: toNum(
      meas.LaunchAngle ?? meas.launchAngle ?? meas.launchAngleDeg,
    ),
    spinRateRpm: toNum(meas.SpinRate ?? meas.spinRate ?? meas.spinRateRpm),
    clubPathDeg: toNum(meas.ClubPath ?? meas.clubPath ?? meas.clubPathDeg),
    faceAngleDeg: toNum(meas.FaceAngle ?? meas.faceAngle ?? meas.faceAngleDeg),
    attackAngleDeg: toNum(
      meas.AttackAngle ?? meas.attackAngle ?? meas.attackAngleDeg,
    ),
  };
}

export function normalizeTrackManPayload(raw: unknown): {
  sessionName: string;
  shots: TrackManShot[];
} {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      return normalizeTrackManPayload(JSON.parse(trimmed));
    }
    const csvShots = parseTrackManCsv(trimmed);
    return {
      sessionName: `TrackMan CSV (${new Date().toLocaleDateString()})`,
      shots: csvShots,
    };
  }

  let sessionName = `TrackMan Session (${new Date().toLocaleDateString()})`;
  const shots: TrackManShot[] = [];
  const baseTs = Date.now() - 10 * 60_000;

  if (Array.isArray(raw)) {
    raw.forEach((item, idx) => {
      if (isRecord(item)) {
        const s = extractShotFromRecord(item, baseTs + idx * 25_000);
        if (s) shots.push(s);
      }
    });
    return { sessionName, shots };
  }

  if (!isRecord(raw)) {
    return { sessionName, shots };
  }

  if (typeof raw.Title === "string" && raw.Title) sessionName = raw.Title;
  else if (typeof raw.name === "string" && raw.name) sessionName = raw.name;
  else if (typeof raw.sessionName === "string" && raw.sessionName) {
    sessionName = raw.sessionName;
  }

  // Case 1: TrackMan StrokeGroups -> Strokes
  if (Array.isArray(raw.StrokeGroups)) {
    let idx = 0;
    for (const group of raw.StrokeGroups) {
      if (!isRecord(group) || !Array.isArray(group.Strokes)) continue;
      const groupClub = typeof group.Club === "string" ? group.Club : undefined;
      for (const stroke of group.Strokes) {
        if (!isRecord(stroke)) continue;
        const merged = groupClub && !stroke.Club ? { ...stroke, Club: groupClub } : stroke;
        const s = extractShotFromRecord(merged, baseTs + idx * 25_000);
        if (s) shots.push(s);
        idx++;
      }
    }
    return { sessionName, shots };
  }

  // Case 2: Shots / shots / Strokes / data array
  const arr =
    (Array.isArray(raw.shots) && raw.shots) ||
    (Array.isArray(raw.Shots) && raw.Shots) ||
    (Array.isArray(raw.Strokes) && raw.Strokes) ||
    (Array.isArray(raw.data) && raw.data) ||
    [];

  arr.forEach((item, idx) => {
    if (isRecord(item)) {
      const s = extractShotFromRecord(item, baseTs + idx * 25_000);
      if (s) shots.push(s);
    }
  });

  return { sessionName, shots };
}

export function createSampleTrackManSession(): TrackManSession {
  const now = Date.now();
  const baseTs = now - 14 * 25_000;
  const template: Omit<TrackManShot, "id" | "timestamp">[] = [
    { club: "Driver", carryM: 234, totalM: 258, sideM: 6.4, ballSpeedMps: 69.2, clubSpeedMps: 47.4, launchAngleDeg: 11.8, spinRateRpm: 2420, clubPathDeg: -1.4, faceAngleDeg: 0.6, attackAngleDeg: 2.1 },
    { club: "Driver", carryM: 238, totalM: 263, sideM: -3.2, ballSpeedMps: 70.1, clubSpeedMps: 47.8, launchAngleDeg: 12.2, spinRateRpm: 2310, clubPathDeg: 0.8, faceAngleDeg: -0.2, attackAngleDeg: 2.4 },
    { club: "3 Wood", carryM: 212, totalM: 230, sideM: 4.1, ballSpeedMps: 64.5, clubSpeedMps: 44.3, launchAngleDeg: 10.6, spinRateRpm: 3420, clubPathDeg: -0.9, faceAngleDeg: 0.4, attackAngleDeg: -1.6 },
    { club: "4 Hybrid", carryM: 186, totalM: 199, sideM: -2.8, ballSpeedMps: 59.8, clubSpeedMps: 41.2, launchAngleDeg: 13.4, spinRateRpm: 4210, clubPathDeg: 0.5, faceAngleDeg: -0.5, attackAngleDeg: -2.3 },
    { club: "5 Iron", carryM: 173, totalM: 184, sideM: 3.0, ballSpeedMps: 56.9, clubSpeedMps: 40.0, launchAngleDeg: 14.2, spinRateRpm: 4950, clubPathDeg: -1.1, faceAngleDeg: 0.1, attackAngleDeg: -3.0 },
    { club: "6 Iron", carryM: 162, totalM: 171, sideM: -4.1, ballSpeedMps: 54.4, clubSpeedMps: 38.6, launchAngleDeg: 15.8, spinRateRpm: 5620, clubPathDeg: 0.4, faceAngleDeg: -0.9, attackAngleDeg: -3.4 },
    { club: "7 Iron", carryM: 152, totalM: 159, sideM: -1.8, ballSpeedMps: 52.3, clubSpeedMps: 37.8, launchAngleDeg: 16.9, spinRateRpm: 6380, clubPathDeg: -0.7, faceAngleDeg: -0.3, attackAngleDeg: -3.9 },
    { club: "7 Iron", carryM: 149, totalM: 156, sideM: 2.9, ballSpeedMps: 51.6, clubSpeedMps: 37.4, launchAngleDeg: 17.3, spinRateRpm: 6490, clubPathDeg: -1.2, faceAngleDeg: 0.4, attackAngleDeg: -4.1 },
    { club: "8 Iron", carryM: 139, totalM: 145, sideM: -2.2, ballSpeedMps: 49.4, clubSpeedMps: 36.4, launchAngleDeg: 18.8, spinRateRpm: 7210, clubPathDeg: -0.5, faceAngleDeg: -0.6, attackAngleDeg: -4.3 },
    { club: "9 Iron", carryM: 127, totalM: 132, sideM: 1.5, ballSpeedMps: 46.8, clubSpeedMps: 35.1, launchAngleDeg: 21.1, spinRateRpm: 8050, clubPathDeg: -0.4, faceAngleDeg: 0.2, attackAngleDeg: -4.7 },
    { club: "PW", carryM: 114, totalM: 118, sideM: -1.2, ballSpeedMps: 43.2, clubSpeedMps: 33.8, launchAngleDeg: 24.4, spinRateRpm: 8920, clubPathDeg: 0.1, faceAngleDeg: -0.3, attackAngleDeg: -5.2 },
    { club: "GW", carryM: 100, totalM: 103, sideM: 0.9, ballSpeedMps: 39.8, clubSpeedMps: 32.1, launchAngleDeg: 26.8, spinRateRpm: 9410, clubPathDeg: -0.2, faceAngleDeg: 0.1, attackAngleDeg: -5.5 },
    { club: "SW", carryM: 86, totalM: 88, sideM: -1.5, ballSpeedMps: 35.6, clubSpeedMps: 30.2, launchAngleDeg: 29.5, spinRateRpm: 9850, clubPathDeg: 0.3, faceAngleDeg: -0.4, attackAngleDeg: -5.8 },
    { club: "LW", carryM: 70, totalM: 72, sideM: 1.1, ballSpeedMps: 31.4, clubSpeedMps: 28.4, launchAngleDeg: 32.1, spinRateRpm: 10200, clubPathDeg: -0.1, faceAngleDeg: 0.2, attackAngleDeg: -6.1 },
  ];

  return {
    id: makeId("tm_sample"),
    name: "Sample Range Session (14 Shots)",
    importedAt: now,
    shots: template.map((shot, idx) => ({
      ...shot,
      id: `tm_sample_shot_${idx + 1}`,
      timestamp: baseTs + idx * 25_000,
    })),
  };
}
