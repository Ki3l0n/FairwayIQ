import type {
  ImportedRound,
  ImportedRoundHole,
  OnCourseShot,
} from "../types.ts";

const YARDS_TO_METRES = 0.9144;
const SEMICIRCLE_TO_DEG = 180 / 2 ** 31;

const GARMIN_CLUB_TYPE_MAP: Record<number, string> = {
  1: "Driver",
  2: "3 Wood",
  3: "5 Wood",
  4: "7 Wood",
  5: "2 Hybrid",
  6: "3 Hybrid",
  7: "4 Hybrid",
  8: "5 Hybrid",
  9: "2 Iron",
  10: "3 Iron",
  11: "4 Iron",
  12: "5 Iron",
  13: "6 Iron",
  14: "7 Iron",
  15: "8 Iron",
  16: "9 Iron",
  17: "PW",
  18: "GW",
  19: "SW",
  20: "LW",
  21: "Putter",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toNum(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const cleaned = value.trim().replace(",", ".");
    const n = Number.parseFloat(cleaned);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function parseGarminCoord(raw: unknown): number | undefined {
  const n = toNum(raw);
  if (n === undefined) return undefined;
  // Garmin FIT/Connect exports occasionally encode coordinates in semicircles
  if (Math.abs(n) > 180) {
    return Number((n * SEMICIRCLE_TO_DEG).toFixed(6));
  }
  return n;
}

function parseGarminPar(courseObj: unknown, holeNumber: number): number {
  if (!isRecord(courseObj)) return 4;
  const rawPars = courseObj.holePars;
  if (typeof rawPars === "string" && rawPars.length >= holeNumber) {
    const ch = Number.parseInt(rawPars[holeNumber - 1], 10);
    if (ch >= 3 && ch <= 6) return ch;
  } else if (Array.isArray(rawPars) && rawPars.length >= holeNumber) {
    const p = toNum(rawPars[holeNumber - 1]);
    if (p && p >= 3 && p <= 6) return Math.round(p);
  }
  return 4;
}

function parseFir(val: unknown): ImportedRoundHole["fir"] {
  if (val === true || val === "HIT" || val === "hit" || val === "fairway" || val === "Y") {
    return "hit";
  }
  if (val === "LEFT" || val === "left" || val === "L") return "left";
  if (val === "RIGHT" || val === "right" || val === "R") return "right";
  if (val === false || val === "NA" || val === "na" || val === "N/A") return "na";
  return undefined;
}

function mapGarminClub(shot: Record<string, unknown>): string {
  if (typeof shot.clubName === "string" && shot.clubName.trim()) {
    return shot.clubName.trim();
  }
  if (typeof shot.clubType === "string" && shot.clubType.trim()) {
    return shot.clubType.trim();
  }
  const id = toNum(shot.clubTypeId ?? shot.clubId);
  if (id !== undefined && Math.round(id) in GARMIN_CLUB_TYPE_MAP) {
    return GARMIN_CLUB_TYPE_MAP[Math.round(id)];
  }
  return "Unknown Club";
}

function detectDelimiter(headerLine: string): "," | ";" | "\t" {
  const commas = (headerLine.match(/,/g) ?? []).length;
  const semis = (headerLine.match(/;/g) ?? []).length;
  const tabs = (headerLine.match(/\t/g) ?? []).length;
  if (semis > commas && semis >= tabs) return ";";
  if (tabs > commas && tabs > semis) return "\t";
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

export function detectGolfJsonPlatform(
  root: unknown,
): "garmin" | "18birdies" | "generic" {
  if (isRecord(root)) {
    if (isRecord(root.myData) && isRecord(root.myData.activityData)) {
      return "18birdies";
    }
    if (
      Array.isArray(root.scorecardDetails) ||
      Array.isArray(root.scorecardSummaries) ||
      Array.isArray(root.holeShots) ||
      isRecord(root.scorecard)
    ) {
      return "garmin";
    }
    if (Array.isArray(root.rounds)) {
      const sample = root.rounds[0];
      if (isRecord(sample) && ("holeStrokes" in sample || "roundHandicap" in sample || "shotEntries" in sample)) {
        return "18birdies";
      }
    }
  }

  if (Array.isArray(root) && root.length > 0 && isRecord(root[0])) {
    const sample = root[0];
    if (
      "scorecardId" in sample ||
      "formattedStartTime" in sample ||
      "fairwayShotOutcome" in sample ||
      "clubTypeId" in sample ||
      (isRecord(sample.course) && "holePars" in sample.course) ||
      (Array.isArray(sample.holes) &&
        sample.holes.some((h) => isRecord(h) && "strokes" in h && "number" in h))
    ) {
      return "garmin";
    }
    if ("holeStrokes" in sample || "roundHandicap" in sample) {
      return "18birdies";
    }
  }

  return "generic";
}

function parseGarminShotRecord(
  shot: Record<string, unknown>,
  idx: number,
  fallbackRoundId: string,
  fallbackCourseName: string,
  fallbackHole: number,
): OnCourseShot | null {
  const distM =
    toNum(shot.meters) ??
    toNum(shot.distanceMeters) ??
    (toNum(shot.yards) !== undefined ? toNum(shot.yards)! * YARDS_TO_METRES : undefined) ??
    (toNum(shot.distanceInYards) !== undefined
      ? toNum(shot.distanceInYards)! * YARDS_TO_METRES
      : undefined);

  if (distM === undefined || distM <= 5) return null;

  const club = mapGarminClub(shot);
  if (club === "Putter") return null;

  const startLoc = isRecord(shot.startLoc) ? shot.startLoc : shot;
  const endLoc = isRecord(shot.endLoc) ? shot.endLoc : shot;
  const startLat = parseGarminCoord(startLoc.lat ?? startLoc.latitude ?? shot.startLat ?? shot.startLatitude);
  const startLng = parseGarminCoord(startLoc.lon ?? startLoc.lng ?? startLoc.longitude ?? shot.startLon ?? shot.startLng);
  const endLat = parseGarminCoord(endLoc.lat ?? endLoc.latitude ?? shot.endLat ?? shot.endLatitude);
  const endLng = parseGarminCoord(endLoc.lon ?? endLoc.lng ?? endLoc.longitude ?? shot.endLon ?? shot.endLng);

  const hole = Math.max(1, Math.round(toNum(shot.holeNumber ?? shot.hole) ?? fallbackHole));
  const rawTs = shot.shotTimeMillis ?? shot.startTimeMillis ?? shot.timestamp;
  const timestamp =
    typeof rawTs === "number"
      ? rawTs
      : typeof rawTs === "string" && !Number.isNaN(Date.parse(rawTs))
        ? Date.parse(rawTs)
        : Date.now() - idx * 60_000;

  return {
    id: `garmin_shot_${fallbackRoundId}_${hole}_${idx}_${Math.round(distM)}`,
    roundId: fallbackRoundId,
    courseId: `garmin_${fallbackCourseName.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
    courseName: fallbackCourseName,
    hole,
    shotNumber: Math.round(toNum(shot.shotOrder ?? shot.shotNumber) ?? idx + 1),
    club,
    timestamp,
    start: { lat: startLat ?? 0, lng: startLng ?? 0 },
    ...(endLat !== undefined && endLng !== undefined
      ? { end: { lat: endLat, lng: endLng } }
      : {}),
    actualDistanceM: Number(distM.toFixed(1)),
  };
}

export function parseGarminGolfJson(raw: unknown): {
  rounds: ImportedRound[];
  shots: OnCourseShot[];
} {
  const root = typeof raw === "string" ? JSON.parse(raw) : raw;
  const rounds: ImportedRound[] = [];
  const shots: OnCourseShot[] = [];

  // Direct Golf-SHOT.json / holeShots wrapper
  const pushShotList = (list: unknown[], roundId: string, courseName: string, holeFallback = 1) => {
    list.forEach((item, idx) => {
      if (!isRecord(item)) return;
      if (Array.isArray(item.shots)) {
        const hNum = Math.round(toNum(item.holeNumber ?? item.hole) ?? holeFallback);
        pushShotList(item.shots, roundId, courseName, hNum);
        return;
      }
      const parsed = parseGarminShotRecord(item, idx, roundId, courseName, holeFallback);
      if (parsed) shots.push(parsed);
    });
  };

  if (isRecord(root) && Array.isArray(root.holeShots)) {
    const rid = String(root.scorecardId ?? `garmin_${Date.now()}`);
    pushShotList(root.holeShots, rid, String(root.courseName ?? "Garmin Golf Course"));
  }

  let scorecardItems: unknown[] = [];
  if (Array.isArray(root)) {
    // Distinguish shot array vs scorecard array
    const first = root[0];
    if (isRecord(first) && ("clubTypeId" in first || "meters" in first) && !("holes" in first)) {
      pushShotList(root, `garmin_shots_${Date.now()}`, "Garmin Golf Course");
      return { rounds, shots };
    }
    scorecardItems = root;
  } else if (isRecord(root)) {
    if (Array.isArray(root.scorecardDetails)) scorecardItems = root.scorecardDetails;
    else if (Array.isArray(root.scorecardSummaries)) scorecardItems = root.scorecardSummaries;
    else if (isRecord(root.scorecard)) scorecardItems = [root];
    else if (Array.isArray(root.scorecards)) scorecardItems = root.scorecards;
    else if (Array.isArray(root.holes) || "courseName" in root) scorecardItems = [root];
  }

  scorecardItems.forEach((entry, rIdx) => {
    if (!isRecord(entry)) return;
    const sc = isRecord(entry.scorecard) ? entry.scorecard : entry;
    const course = isRecord(entry.course) ? entry.course : isRecord(sc.course) ? sc.course : undefined;

    const id = String(sc.id ?? sc.scorecardId ?? entry.id ?? `garmin_${Date.now()}_${rIdx}`);
    const courseName = String(
      sc.courseName ?? course?.name ?? entry.courseName ?? "Garmin Golf Course",
    ).trim();

    const rawTime = sc.startTime ?? sc.formattedStartTime ?? sc.endTime ?? entry.startTime;
    const playedAt =
      typeof rawTime === "number"
        ? rawTime
        : typeof rawTime === "string" && !Number.isNaN(Date.parse(rawTime))
          ? Date.parse(rawTime)
          : Date.now();

    const rawHoles = Array.isArray(sc.holes)
      ? sc.holes
      : Array.isArray(entry.holes)
        ? entry.holes
        : [];

    const holes: ImportedRoundHole[] = [];
    let firHit = 0;
    let firTotal = 0;
    let girHit = 0;
    let girTotal = 0;

    rawHoles.forEach((h, hIdx) => {
      if (!isRecord(h)) return;
      const holeNum = Math.round(toNum(h.number ?? h.holeNumber ?? h.hole) ?? hIdx + 1);
      const score = toNum(h.strokes ?? h.score);
      if (!score || score <= 0) return;
      const par = toNum(h.par) ?? parseGarminPar(course, holeNum);
      const putts = toNum(h.putts);
      const fir = parseFir(h.fairwayShotOutcome ?? h.fir ?? h.fairwayHit);
      const gir =
        typeof h.gir === "boolean"
          ? h.gir
          : putts !== undefined
            ? score - putts <= par - 2
            : undefined;

      if (par > 3 && fir && fir !== "na") {
        firTotal += 1;
        if (fir === "hit") firHit += 1;
      }
      if (gir !== undefined) {
        girTotal += 1;
        if (gir) girHit += 1;
      }

      holes.push({
        hole: holeNum,
        par: Math.round(par),
        score: Math.round(score),
        putts: putts !== undefined ? Math.round(putts) : undefined,
        fir,
        gir,
      });

      if (Array.isArray(h.shots)) {
        pushShotList(h.shots, id, courseName, holeNum);
      }
    });

    const totalScore =
      toNum(sc.strokes ?? sc.totalStrokes ?? sc.score) ??
      holes.reduce((sum, h) => sum + h.score, 0);
    if (!totalScore || totalScore <= 0) return;

    const totalPar =
      toNum(sc.coursePar ?? course?.par) ??
      (holes.length > 0 ? holes.reduce((sum, h) => sum + h.par, 0) : 72);
    const totalPutts =
      toNum(sc.putts ?? sc.totalPutts) ??
      (holes.some((h) => h.putts !== undefined)
        ? holes.reduce((sum, h) => sum + (h.putts ?? 0), 0)
        : undefined);

    const roundHandicap = toNum(sc.playerHandicap ?? sc.roundHandicap);
    const statsFirHit = toNum(sc.fairwaysHit);
    const statsGirHit = toNum(sc.greensInRegulation);

    rounds.push({
      id: `garmin_${id}`,
      source: "garmin",
      courseName,
      playedAt,
      totalScore: Math.round(totalScore),
      totalPar: Math.round(totalPar),
      totalPutts: totalPutts !== undefined ? Math.round(totalPutts) : undefined,
      holesPlayed: holes.length || Math.round(toNum(sc.holesCompleted) ?? 18),
      roundHandicap: roundHandicap !== undefined ? Number(roundHandicap.toFixed(1)) : undefined,
      firHit: firTotal > 0 ? firHit : statsFirHit !== undefined ? Math.round(statsFirHit) : undefined,
      firTotal: firTotal > 0 ? firTotal : statsFirHit !== undefined ? 14 : undefined,
      girHit: girTotal > 0 ? girHit : statsGirHit !== undefined ? Math.round(statsGirHit) : undefined,
      girTotal: girTotal > 0 ? girTotal : statsGirHit !== undefined ? 18 : undefined,
      holes,
    });
  });

  return { rounds, shots };
}

export function parseGolfRoundsCsv(
  csvText: string,
  options?: { unitOverride?: "auto" | "yd" | "m"; fallbackUnit?: "yd" | "m" },
): {
  platform: "golfpad" | "csv";
  rounds: ImportedRound[];
  shots: OnCourseShot[];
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
    return { platform: "csv", rounds: [], shots: [] };
  }

  const delimiter = detectDelimiter(lines[0]);
  const headers = parseDelimitedLine(lines[0], delimiter).map((h) => h.toLowerCase());
  const joined = headers.join(" | ");
  const isGolfPad =
    joined.includes("golf pad") ||
    joined.includes("course name") && joined.includes("tee") && joined.includes("putts");
  const platform: "golfpad" | "csv" = isGolfPad ? "golfpad" : "csv";

  const col = (...candidates: string[]): number =>
    headers.findIndex((h) => candidates.some((c) => h.includes(c)));

  const hasClub = headers.some((h) => h === "club" || h === "club name" || h === "club used");
  const hasShotDist = headers.some(
    (h) => h.includes("distance") || h === "yards" || h === "meters" || h === "metres",
  );
  const hasRoundScore = headers.some(
    (h) => h === "score" || h === "total score" || h === "strokes" || h === "gross",
  );

  // Branch 1: Shot-by-shot CSV (Golf Pad Premium, Shot Scope, custom shot logs)
  if (hasClub && hasShotDist && !hasRoundScore) {
    const idxClub = col("club name", "club used", "club");
    const idxDist = col("distance", "yards", "meters", "metres");
    const idxCourse = col("course");
    const idxHole = col("hole");
    const idxDate = col("date", "time", "timestamp");
    const idxMiss = col("miss", "result", "accuracy", "direction");
    const idxLat = col("start lat", "lat");
    const idxLng = col("start lng", "start lon", "lng", "lon");

    let distUnit: "yd" | "m" = fallbackUnit;
    const distHeader = idxDist >= 0 ? headers[idxDist] : "";
    if (unitOverride === "yd" || unitOverride === "m") distUnit = unitOverride;
    else if (distHeader.includes("meter") || distHeader.includes("metre") || /\(m\)/.test(distHeader)) {
      distUnit = "m";
    } else if (distHeader.includes("yard") || /\(yd/.test(distHeader)) {
      distUnit = "yd";
    }

    const shots: OnCourseShot[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cells = parseDelimitedLine(lines[i], delimiter);
      const club = idxClub >= 0 ? cells[idxClub] : "";
      const distRaw = idxDist >= 0 ? toNum(cells[idxDist]) : undefined;
      if (!club || distRaw === undefined || distRaw <= 5) continue;
      if (club.toLowerCase() === "putter") continue;

      const distM = distUnit === "yd" ? distRaw * YARDS_TO_METRES : distRaw;
      const courseName = (idxCourse >= 0 && cells[idxCourse]) || "Imported Course";
      const hole = Math.max(1, Math.round(toNum(idxHole >= 0 ? cells[idxHole] : 1) ?? 1));
      const missRaw = idxMiss >= 0 ? cells[idxMiss].toLowerCase() : "";
      const missDirection: OnCourseShot["missDirection"] = missRaw.includes("left")
        ? "left"
        : missRaw.includes("right")
          ? "right"
          : missRaw.includes("center") || missRaw.includes("straight") || missRaw.includes("hit")
            ? "center"
            : undefined;
      const rawDate = idxDate >= 0 ? cells[idxDate] : "";
      const timestamp = rawDate && !Number.isNaN(Date.parse(rawDate)) ? Date.parse(rawDate) : Date.now() - i * 60_000;

      shots.push({
        id: `${platform}_shot_${timestamp}_${i}`,
        roundId: `${platform}_${courseName.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
        courseId: `${platform}_${courseName.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
        courseName,
        hole,
        shotNumber: i,
        club: club.trim(),
        timestamp,
        start: {
          lat: toNum(idxLat >= 0 ? cells[idxLat] : undefined) ?? 0,
          lng: toNum(idxLng >= 0 ? cells[idxLng] : undefined) ?? 0,
        },
        actualDistanceM: Number(distM.toFixed(1)),
        missDirection,
      });
    }

    return { platform, rounds: [], shots };
  }

  // Branch 2: Round summary CSV (Golf Pad, TheGrint, GHIN, spreadsheets)
  const idxDate = col("date", "played");
  const idxCourse = col("course name", "course");
  const idxScore = col("total score", "score", "strokes", "gross");
  const idxPar = col("course par", "total par", "par");
  const idxPutts = col("total putts", "putts");
  const idxFir = col("fairways hit", "fir", "fairways");
  const idxGir = col("greens in regulation", "gir", "greens");
  const idxHcp = col("handicap", "hcp", "differential");

  const holeCols: Array<{ hole: number; idx: number }> = [];
  for (let h = 1; h <= 18; h++) {
    const idx = headers.findIndex(
      (name) => name === `hole ${h}` || name === `h${h}` || name === `hole${h}`,
    );
    if (idx >= 0) holeCols.push({ hole: h, idx });
  }

  const rounds: ImportedRound[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = parseDelimitedLine(lines[i], delimiter);
    const courseName = (idxCourse >= 0 && cells[idxCourse]?.trim()) || "Imported Course";
    const holes: ImportedRoundHole[] = holeCols
      .map(({ hole, idx }) => {
        const s = toNum(cells[idx]);
        if (!s || s <= 0) return null;
        return { hole, par: 4, score: Math.round(s) };
      })
      .filter((x): x is ImportedRoundHole => x !== null);

    const scoreVal =
      (idxScore >= 0 ? toNum(cells[idxScore]) : undefined) ??
      (holes.length > 0 ? holes.reduce((s, h) => s + h.score, 0) : undefined);
    if (!scoreVal || scoreVal <= 0) continue;

    const parVal = (idxPar >= 0 ? toNum(cells[idxPar]) : undefined) ?? 72;
    const puttsVal = idxPutts >= 0 ? toNum(cells[idxPutts]) : undefined;
    const firVal = idxFir >= 0 ? toNum(cells[idxFir]) : undefined;
    const girVal = idxGir >= 0 ? toNum(cells[idxGir]) : undefined;
    const hcpVal = idxHcp >= 0 ? toNum(cells[idxHcp]) : undefined;
    const rawDate = idxDate >= 0 ? cells[idxDate] : "";
    const playedAt =
      rawDate && !Number.isNaN(Date.parse(rawDate))
        ? Date.parse(rawDate)
        : Date.now() - i * 86_400_000;

    rounds.push({
      id: `${platform}_round_${playedAt}_${i}`,
      source: platform,
      courseName,
      playedAt,
      totalScore: Math.round(scoreVal),
      totalPar: Math.round(parVal),
      totalPutts: puttsVal !== undefined ? Math.round(puttsVal) : undefined,
      holesPlayed: holes.length || 18,
      roundHandicap: hcpVal !== undefined ? Number(hcpVal.toFixed(1)) : undefined,
      firHit: firVal !== undefined && firVal <= 14 ? Math.round(firVal) : undefined,
      firTotal: firVal !== undefined && firVal <= 14 ? 14 : undefined,
      girHit: girVal !== undefined && girVal <= 18 ? Math.round(girVal) : undefined,
      girTotal: girVal !== undefined && girVal <= 18 ? 18 : undefined,
      holes,
    });
  }

  return { platform, rounds, shots: [] };
}
