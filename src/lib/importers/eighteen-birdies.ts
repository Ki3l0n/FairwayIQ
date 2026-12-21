import type {
  ImportedRound,
  ImportedRoundHole,
  OnCourseShot,
} from "../types.ts";

const YARDS_TO_METRES = 0.9144;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toNum(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const n = Number.parseFloat(value);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function parseFir(val: unknown): ImportedRoundHole["fir"] {
  if (val === true || val === "hit" || val === "HIT" || val === "fairway") return "hit";
  if (val === "left" || val === "LEFT" || val === "L") return "left";
  if (val === "right" || val === "RIGHT" || val === "R") return "right";
  if (val === false || val === "na" || val === "N/A") return "na";
  return undefined;
}

function normalizeCourseName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function map18BirdiesClub(raw: unknown): string {
  if (!isRecord(raw)) return "Unknown Club";
  const type = typeof raw.type === "string" ? raw.type.trim().toUpperCase() : "";
  const num =
    typeof raw.number === "string" || typeof raw.number === "number"
      ? String(raw.number).trim()
      : "";
  const upperNum = num.toUpperCase();

  if (type === "WOOD") {
    if (upperNum === "1" || upperNum === "DR" || upperNum === "DRIVER") return "Driver";
    if (upperNum === "3") return "3 Wood";
    if (upperNum === "5") return "5 Wood";
    return num ? `${num} Wood` : "Wood";
  }
  if (type === "HYBRID") {
    return num ? `${num} Hybrid` : "Hybrid";
  }
  if (type === "IRON") {
    return num ? `${num} Iron` : "Iron";
  }
  if (type === "WEDGE") {
    if (upperNum === "P" || upperNum === "PW") return "PW";
    if (upperNum === "50" || upperNum === "52" || upperNum === "G" || upperNum === "A" || upperNum === "GW") return "GW";
    if (upperNum === "54" || upperNum === "56" || upperNum === "S" || upperNum === "SW") return "SW";
    if (upperNum === "58" || upperNum === "60" || upperNum === "L" || upperNum === "LW") return "LW";
    return num ? `${num}° Wedge` : "Wedge";
  }
  if (type === "PUTTER" || upperNum === "PUTTER") {
    return "Putter";
  }
  return num || type || "Unknown Club";
}

function extractClubNameMap(root: unknown): Map<string, string> {
  const map = new Map<string, string>();
  if (!isRecord(root)) return map;
  const myData = isRecord(root.myData) ? root.myData : root;
  const clubData = isRecord(myData.clubData) ? myData.clubData : undefined;
  if (!clubData) return map;

  for (const key of ["playedClubs", "followedClubs", "postedInClubs"]) {
    const arr = clubData[key];
    if (!Array.isArray(arr)) continue;
    for (const item of arr) {
      if (!isRecord(item)) continue;
      const id =
        typeof item.clubId === "string"
          ? item.clubId
          : typeof item.id === "string"
            ? item.id
            : "";
      const name = typeof item.name === "string" ? item.name.trim() : "";
      if (id && name) {
        map.set(id, name);
      }
    }
  }
  return map;
}

function extractPoint(raw: unknown): { lat: number; lng: number } | null {
  if (!isRecord(raw)) return null;
  const lat = toNum(raw.latitude ?? raw.lat);
  const lng = toNum(raw.longitude ?? raw.lng ?? raw.lon);
  if (lat === undefined || lng === undefined) return null;
  return { lat, lng };
}

export function parse18BirdiesJson(raw: unknown): {
  rounds: ImportedRound[];
  clubAverages: Record<string, number>;
  shots: OnCourseShot[];
} {
  const clubAverages: Record<string, number> = {};
  const rounds: ImportedRound[] = [];
  const shots: OnCourseShot[] = [];
  const clubDistAcc = new Map<string, number[]>();

  const root = typeof raw === "string" ? JSON.parse(raw) : raw;
  const clubNameById = extractClubNameMap(root);
  let roundList: unknown[] = [];

  if (Array.isArray(root)) {
    roundList = root;
  } else if (isRecord(root)) {
    if (isRecord(root.clubAverages)) {
      for (const [k, v] of Object.entries(root.clubAverages)) {
        const n = toNum(v);
        if (n !== undefined) clubAverages[k] = n;
      }
    } else if (isRecord(root.club_averages)) {
      for (const [k, v] of Object.entries(root.club_averages)) {
        const n = toNum(v);
        if (n !== undefined) clubAverages[k] = n;
      }
    }

    if (
      isRecord(root.myData) &&
      isRecord(root.myData.activityData) &&
      Array.isArray(root.myData.activityData.rounds)
    ) {
      roundList = root.myData.activityData.rounds;
    } else if (
      isRecord(root.activityData) &&
      Array.isArray(root.activityData.rounds)
    ) {
      roundList = root.activityData.rounds;
    } else if (Array.isArray(root.rounds)) roundList = root.rounds;
    else if (Array.isArray(root.scorecards)) roundList = root.scorecards;
    else if (isRecord(root.data) && Array.isArray(root.data.rounds)) {
      roundList = root.data.rounds;
    } else if (Array.isArray(root.history)) roundList = root.history;
  }

  roundList.forEach((item, rIdx) => {
    if (!isRecord(item)) return;

    const clubIdStr =
      typeof item.clubId === "string"
        ? item.clubId
        : isRecord(item.clubId) && typeof item.clubId.id === "string"
          ? item.clubId.id
          : undefined;

    const courseName =
      (typeof item.courseName === "string" && item.courseName.trim()) ||
      (typeof item.course_name === "string" && item.course_name.trim()) ||
      (isRecord(item.course) &&
        typeof item.course.name === "string" &&
        item.course.name.trim()) ||
      (clubIdStr && clubNameById.get(clubIdStr)) ||
      "Unknown Course";

    const playedRaw =
      item.timestamp ??
      item.playedAt ??
      item.played_at ??
      item.date ??
      item.startTime ??
      item.createdAt;
    let playedAt = Date.now() - rIdx * 7 * 86_400_000;
    if (typeof playedRaw === "number" && Number.isFinite(playedRaw)) {
      playedAt = playedRaw < 10_000_000_000 ? playedRaw * 1000 : playedRaw;
    } else if (typeof playedRaw === "string") {
      const parsed = Date.parse(playedRaw);
      if (!Number.isNaN(parsed)) playedAt = parsed;
    }

    const id =
      typeof item.id === "string" || typeof item.id === "number"
        ? `18b_${item.id}`
        : `18b_${playedAt}_${rIdx}`;

    const isArchiveFormat =
      typeof item.strokes === "number" || Array.isArray(item.holeStrokes);

    const holes: ImportedRoundHole[] = [];
    let totalScore = 0;
    let totalPar = 72;
    let totalPutts: number | undefined;
    let holesPlayed: number | undefined;
    let firHit: number | undefined;
    let firTotal: number | undefined;
    let girHit: number | undefined;
    let girTotal: number | undefined;
    const roundHandicap = toNum(item.roundHandicap);

    if (isArchiveFormat) {
      const rawStrokesArr = Array.isArray(item.holeStrokes)
        ? item.holeStrokes.map((v) => toNum(v) ?? 0)
        : [];
      const playedEntries = rawStrokesArr
        .map((strokes, idx) => ({ hole: idx + 1, strokes }))
        .filter((e) => e.strokes > 0);

      const grossStrokes = toNum(item.strokes) ?? 0;
      const sumPlayed = playedEntries.reduce((sum, e) => sum + e.strokes, 0);
      totalScore = grossStrokes > 0 ? grossStrokes : sumPlayed;

      // Skip empty/aborted rounds with zero recorded strokes
      if (totalScore <= 0 && playedEntries.length === 0) {
        return;
      }

      holesPlayed = playedEntries.length || undefined;
      const scoreVsPar = toNum(item.score);
      if (scoreVsPar !== undefined && grossStrokes > 0) {
        totalPar = grossStrokes - scoreVsPar;
      } else if (holesPlayed) {
        totalPar = holesPlayed * 4;
      }

      const avgPar = holesPlayed
        ? Math.max(3, Math.min(5, Math.round(totalPar / holesPlayed)))
        : 4;
      for (const e of playedEntries) {
        holes.push({
          hole: e.hole,
          par: avgPar,
          score: e.strokes,
        });
      }

      if (isRecord(item.stats)) {
        const stats = item.stats;
        const p = toNum(stats.putts);
        if (p !== undefined && p > 0) totalPutts = p;

        const fhCount = toNum(stats.fairwayHoleCount);
        const fmCount = toNum(stats.fairwayMiddles);
        if (fhCount !== undefined && fhCount > 0) {
          firTotal = fhCount;
          firHit = fmCount ?? 0;
        }

        const ghCount = toNum(stats.girHoleCount);
        const gCount = toNum(stats.gir);
        if (ghCount !== undefined && ghCount > 0) {
          girTotal = ghCount;
          girHit = gCount ?? 0;
        }
      }

      // Extract real GPS on-course shots from shotEntries
      if (Array.isArray(item.shotEntries)) {
        item.shotEntries.forEach((rawShot, sIdx) => {
          if (!isRecord(rawShot)) return;
          const distYds = toNum(rawShot.distanceInYards);
          const start = extractPoint(rawShot.startPoint);
          if (!start || distYds === undefined || distYds <= 0) return;

          const end = extractPoint(rawShot.endPoint) ?? undefined;
          const club = map18BirdiesClub(rawShot.stickTypeAndNumber);
          const ts = toNum(rawShot.timestamp) ?? playedAt;
          const hole = toNum(rawShot.holeNumber) ?? 1;
          const distM = Number((distYds * YARDS_TO_METRES).toFixed(1));

          shots.push({
            id: `18b_shot_${id}_${ts}_${sIdx}`,
            roundId: id,
            courseId: clubIdStr ?? id,
            courseName,
            hole,
            shotNumber: sIdx + 1,
            club,
            timestamp: ts,
            start,
            end,
            actualDistanceM: distM,
          });

          if (club !== "Putter" && distM >= 15) {
            const list = clubDistAcc.get(club) ?? [];
            list.push(distM);
            clubDistAcc.set(club, list);
          }
        });
      }
    } else {
      const holesRaw =
        (Array.isArray(item.holes) && item.holes) ||
        (Array.isArray(item.holeScores) && item.holeScores) ||
        (Array.isArray(item.hole_scores) && item.hole_scores) ||
        [];

      holesRaw.forEach((hItem, hIdx) => {
        if (!isRecord(hItem)) return;
        const holeNum = toNum(hItem.hole ?? hItem.holeNumber ?? hItem.number) ?? hIdx + 1;
        const par = toNum(hItem.par) ?? 4;
        const score = toNum(hItem.score ?? hItem.gross ?? hItem.strokes) ?? par;
        const putts = toNum(hItem.putts ?? hItem.puttCount);
        const fir = parseFir(hItem.fir ?? hItem.fairway ?? hItem.fairwayHit);
        const girVal = hItem.gir ?? hItem.greenInRegulation;
        const gir = typeof girVal === "boolean" ? girVal : undefined;
        holes.push({ hole: holeNum, par, score, putts, fir, gir });
      });

      totalScore =
        toNum(item.totalScore ?? item.total_score ?? item.score ?? item.grossScore) ??
        holes.reduce((sum, h) => sum + h.score, 0);
      totalPar =
        toNum(item.totalPar ?? item.total_par ?? item.par) ??
        holes.reduce((sum, h) => sum + h.par, 0);
      totalPutts =
        toNum(item.totalPutts ?? item.total_putts ?? item.putts) ??
        (holes.some((h) => h.putts !== undefined)
          ? holes.reduce((sum, h) => sum + (h.putts ?? 0), 0)
          : undefined);
      holesPlayed = holes.length || undefined;
    }

    const roundClubAvgs: Record<string, number> = { ...clubAverages };
    if (isRecord(item.clubAverages)) {
      for (const [k, v] of Object.entries(item.clubAverages)) {
        const n = toNum(v);
        if (n !== undefined) roundClubAvgs[k] = n;
      }
    }

    rounds.push({
      id,
      source: "18birdies",
      courseName,
      courseId: clubIdStr,
      playedAt,
      totalScore,
      totalPar: totalPar || 72,
      totalPutts,
      holesPlayed,
      roundHandicap,
      firHit,
      firTotal,
      girHit,
      girTotal,
      holes: holes.sort((a, b) => a.hole - b.hole),
      clubAverages: Object.keys(roundClubAvgs).length > 0 ? roundClubAvgs : undefined,
    });
  });

  // Merge computed shot averages (in metres) into clubAverages when not explicitly provided
  for (const [club, dists] of clubDistAcc.entries()) {
    if (dists.length > 0 && !(club in clubAverages)) {
      const avg = dists.reduce((s, d) => s + d, 0) / dists.length;
      clubAverages[club] = Number(avg.toFixed(1));
    }
  }

  return { rounds, clubAverages, shots };
}

export function computeCourseHoleAverages(
  rounds: ImportedRound[],
  courseName: string,
): Record<number, { avgScore: number; avgPutts?: number; count: number }> {
  const target = normalizeCourseName(courseName);
  if (!target) return {};

  const matching = rounds.filter((round) => {
    const n = normalizeCourseName(round.courseName);
    return n === target || n.includes(target) || target.includes(n);
  });

  const acc: Record<number, { scoreSum: number; puttSum: number; puttCount: number; count: number }> = {};

  for (const round of matching) {
    for (const h of round.holes) {
      if (!acc[h.hole]) {
        acc[h.hole] = { scoreSum: 0, puttSum: 0, puttCount: 0, count: 0 };
      }
      acc[h.hole].scoreSum += h.score;
      acc[h.hole].count += 1;
      if (typeof h.putts === "number") {
        acc[h.hole].puttSum += h.putts;
        acc[h.hole].puttCount += 1;
      }
    }
  }

  const out: Record<number, { avgScore: number; avgPutts?: number; count: number }> = {};
  for (const [holeKey, stats] of Object.entries(acc)) {
    const hole = Number(holeKey);
    out[hole] = {
      avgScore: Number((stats.scoreSum / stats.count).toFixed(1)),
      avgPutts:
        stats.puttCount > 0
          ? Number((stats.puttSum / stats.puttCount).toFixed(1))
          : undefined,
      count: stats.count,
    };
  }
  return out;
}

export function createSample18BirdiesExport(): unknown {
  const pars = [4, 5, 4, 4, 3, 5, 3, 4, 4, 4, 4, 3, 4, 5, 4, 4, 3, 5];
  const makeRound = (
    id: string,
    courseName: string,
    daysAgo: number,
    deltas: number[],
  ) => ({
    id,
    courseName,
    playedAt: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
    holes: pars.map((par, i) => {
      const score = Math.max(2, par + (deltas[i] ?? 0));
      const fir = par === 3 ? "na" : i % 3 === 0 ? "left" : i % 4 === 0 ? "right" : "hit";
      const gir = score - par <= 0 && i % 2 === 0;
      const putts = gir ? 2 : score - par >= 2 ? 2 : 1;
      return { hole: i + 1, par, score, putts, fir, gir };
    }),
  });

  return {
    clubAverages: {
      Driver: 242,
      "3 Wood": 216,
      "7 Iron": 148,
      PW: 111,
      SW: 84,
    },
    rounds: [
      makeRound(
        "sample_1",
        "Pebble Beach Golf Links",
        12,
        [0, 1, 0, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0],
      ),
      makeRound(
        "sample_2",
        "Pebble Beach Golf Links",
        38,
        [1, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1],
      ),
    ],
  };
}
