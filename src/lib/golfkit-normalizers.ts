import { yardsToMetres } from "./units";
import type {
  CourseSummary,
  Green3DGrid,
  GreenSlopeData,
  HazardPolygon,
  HoleElevationData,
  HoleElevationProfilePoint,
  HoleListEntry,
  LatLng,
  ScorecardHole,
  TeeSetSummary,
} from "./types";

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

export function parseLatLng(raw: unknown): LatLng | null {
  if (Array.isArray(raw) && raw.length >= 2) {
    const a = toNum(raw[0]);
    const b = toNum(raw[1]);
    if (a === undefined || b === undefined) return null;
    // GeoJSON order is [lng, lat]
    return { lat: b, lng: a };
  }
  if (isRecord(raw)) {
    const lat = toNum(raw.latitude ?? raw.lat);
    const lng = toNum(raw.longitude ?? raw.lng ?? raw.lon);
    if (lat !== undefined && lng !== undefined) {
      return { lat, lng };
    }
  }
  return null;
}

export function parseLatLngList(raw: unknown): LatLng[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map(parseLatLng).filter((pt): pt is LatLng => pt !== null);
  }
  if (isRecord(raw) && Array.isArray(raw.coordinates)) {
    return parseLatLngList(raw.coordinates);
  }
  return [];
}

export function normalizeCourseList(raw: unknown): CourseSummary[] {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw)
      ? (Array.isArray(raw.courses) && raw.courses) ||
        (Array.isArray(raw.results) && raw.results) ||
        []
      : [];

  return list
    .filter(isRecord)
    .map((item) => normalizeCourseSummary(item));
}

export function normalizeCourseSummary(raw: Record<string, unknown>): CourseSummary {
  const city = typeof raw.city === "string" ? raw.city : undefined;
  const state = typeof raw.state === "string" ? raw.state : undefined;
  const country = typeof raw.country === "string" ? raw.country : undefined;
  const location =
    (typeof raw.location === "string" && raw.location) ||
    [city, state, country].filter(Boolean).join(", ");

  const geom =
    raw.hasVerifiedGeometry ??
    raw.verifiedGeometry ??
    raw.geometryAvailable ??
    raw.hasHoleGeometry ??
    raw.hasGeometry;

  return {
    courseId: String(raw.courseId ?? raw.id ?? ""),
    name: String(raw.name ?? "Unknown Course"),
    city,
    state,
    country,
    location,
    access: typeof raw.access === "string" ? raw.access : null,
    holesPlayed: toNum(raw.holesPlayed ?? raw.holes),
    nineHoleCardRepeated: Boolean(raw.nineHoleCardRepeated),
    yearOpened: toNum(raw.yearOpened),
    hasVerifiedGeometry: Boolean(geom),
    distanceKm: toNum(raw.distanceKm),
    grassyUrl: typeof raw.url === "string" ? raw.url : undefined,
  };
}

export function normalizeTeeList(raw: unknown): TeeSetSummary[] {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw)
      ? (Array.isArray(raw.tees) && raw.tees) ||
        (Array.isArray(raw.teeSets) && raw.teeSets) ||
        (Array.isArray(raw.results) && raw.results) ||
        []
      : [];

  return list.filter(isRecord).map((t) => ({
    name: String(t.name ?? t.tee ?? t.teeName ?? "Default"),
    gender: t.gender === "M" || t.gender === "F" ? t.gender : null,
    par: toNum(t.par),
    totalYards: toNum(t.totalYards ?? t.yards ?? t.yardage),
    holesCount: toNum(t.holes ?? t.holesCount),
    courseRating: toNum(t.courseRating ?? t.rating),
    slopeRating: toNum(t.slopeRating ?? t.slope),
  }));
}

export function normalizeScorecard(raw: unknown): ScorecardHole[] {
  if (!isRecord(raw)) return [];
  const holesRaw =
    (Array.isArray(raw.holes) && raw.holes) ||
    (Array.isArray(raw.scorecard) && raw.scorecard) ||
    [];

  return holesRaw
    .filter(isRecord)
    .map((h, i) => {
      const yardage = toNum(h.yardage ?? h.yards ?? h.lengthYards);
      const metres =
        toNum(h.metres ?? h.meters) ??
        (yardage !== undefined ? Math.round(yardsToMetres(yardage)) : undefined);
      return {
        hole: toNum(h.hole ?? h.holeNumber ?? h.number) ?? i + 1,
        par: toNum(h.par) ?? 4,
        yardage,
        metres,
        strokeIndex: toNum(h.strokeIndex ?? h.handicap ?? h.si),
      };
    })
    .sort((a, b) => a.hole - b.hole);
}

export function normalizeHoleList(raw: unknown): HoleListEntry[] {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw.holes)
      ? raw.holes
      : [];

  return list
    .filter(isRecord)
    .map((h, i) => {
      const cov = isRecord(h.coverage) ? h.coverage : {};
      const yardage = toNum(h.yardage ?? h.yards ?? h.lengthYards ?? h.length);
      const metres =
        toNum(h.metres ?? h.meters) ??
        (yardage !== undefined ? Math.round(yardsToMetres(yardage)) : undefined);

      return {
        holeNumber: toNum(h.hole ?? h.holeNumber ?? h.number) ?? i + 1,
        par: toNum(h.par),
        yardage,
        metres,
        coverage: {
          elevation: Boolean(cov.elevation ?? cov.hasElevation ?? cov.elevationSurvey),
          green: Boolean(cov.green ?? cov.hasGreen ?? cov.greenSurvey),
          bunkers: toNum(cov.bunkers ?? cov.bunkerCount) ?? 0,
          water: toNum(cov.water ?? cov.waterCount) ?? 0,
        },
      };
    })
    .sort((a, b) => a.holeNumber - b.holeNumber);
}

function extractRings(geom: unknown): LatLng[][] {
  if (!isRecord(geom)) {
    if (Array.isArray(geom)) {
      const first = geom[0];
      if (Array.isArray(first) && Array.isArray(first[0])) {
        return geom.map(parseLatLngList).filter((r) => r.length > 0);
      }
      const single = parseLatLngList(geom);
      return single.length > 0 ? [single] : [];
    }
    return [];
  }

  if (geom.type === "Polygon" && Array.isArray(geom.coordinates)) {
    return geom.coordinates.map(parseLatLngList).filter((r) => r.length > 0);
  }
  if (geom.type === "MultiPolygon" && Array.isArray(geom.coordinates)) {
    const out: LatLng[][] = [];
    for (const poly of geom.coordinates) {
      if (Array.isArray(poly)) {
        for (const ring of poly) {
          const parsed = parseLatLngList(ring);
          if (parsed.length > 0) out.push(parsed);
        }
      }
    }
    return out;
  }
  if (geom.geometry) {
    return extractRings(geom.geometry);
  }
  if (geom.polygon) {
    return extractRings(geom.polygon);
  }
  return [];
}

export function normalizeHazards(
  raw: unknown,
  kind: "bunker" | "water",
): HazardPolygon[] {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw)
      ? (Array.isArray(raw.bunkers) && raw.bunkers) ||
        (Array.isArray(raw.water) && raw.water) ||
        (Array.isArray(raw.hazards) && raw.hazards) ||
        (Array.isArray(raw.features) && raw.features) ||
        (Array.isArray(raw.polygons) && raw.polygons) ||
        []
      : [];

  return list
    .filter(isRecord)
    .map((item, idx) => {
      const coords = extractRings(
        item.geometry ?? item.polygon ?? item.coordinates ?? item,
      );
      const props = isRecord(item.properties) ? item.properties : item;
      const pen: "yellow" | "red" | null =
        props.penalty === "yellow" || props.penalty === "red"
          ? props.penalty
          : null;
      const resolvedKind: "bunker" | "water" =
        props.kind === "water" || props.kind === "bunker"
          ? props.kind
          : kind;
      return {
        id: String(item.id ?? `${kind}_${idx + 1}`),
        kind: resolvedKind,
        penalty: pen,
        coordinates: coords,
      };
    })
    .filter((h) => h.coordinates.length > 0);
}

export function normalizeGreenSlope(raw: unknown): GreenSlopeData | undefined {
  if (!isRecord(raw)) return undefined;
  const fall = isRecord(raw.fallLine) ? raw.fallLine : undefined;
  const local = isRecord(raw.localSlope) ? raw.localSlope : undefined;
  const slopePct =
    toNum(raw.overallSlopePct ?? raw.slopePercent ?? raw.slopePct) ??
    toNum(isRecord(raw.overallSlope) ? raw.overallSlope.percent : undefined);

  return {
    overallSlopePct: slopePct,
    fallLineCompass:
      (typeof fall?.compass === "string" && fall.compass) ||
      (typeof raw.fallLineCompass === "string" && raw.fallLineCompass) ||
      undefined,
    fallLineDeg: toNum(fall?.bearingDeg ?? fall?.degrees ?? raw.fallLineDeg),
    fallLineDescription:
      (typeof fall?.description === "string" && fall.description) ||
      (typeof fall?.direction === "string" && fall.direction) ||
      undefined,
    highPoint: parseLatLng(raw.highPoint) ?? undefined,
    lowPoint: parseLatLng(raw.lowPoint) ?? undefined,
    flatPinPct: toNum(raw.flatPinSharePct ?? raw.flatForPinPct ?? raw.pinnablePct),
    tierHint: typeof raw.tierHint === "string" ? raw.tierHint : undefined,
    localSlopeAvgPct: toNum(local?.avgPct ?? local?.meanPct),
    localSlopeMaxPct: toNum(local?.maxPct),
    elevationAttribution:
      typeof raw.elevationAttribution === "string"
        ? raw.elevationAttribution
        : undefined,
    raw,
  };
}

export function normalizeGreen3D(raw: unknown): Green3DGrid | undefined {
  if (!isRecord(raw)) return undefined;
  const gridObj = isRecord(raw.grid) ? raw.grid : raw;
  const rawHeights =
    gridObj.heightsCm ?? gridObj.heights ?? gridObj.elevationCm ?? gridObj.values;

  if (!Array.isArray(rawHeights) || rawHeights.length === 0) {
    return undefined;
  }

  let rows = 0;
  let cols = 0;
  let heightsCm: (number | null)[][] = [];

  if (Array.isArray(rawHeights[0])) {
    heightsCm = rawHeights.map((row) =>
      Array.isArray(row)
        ? row.map((v) => (typeof v === "number" && Number.isFinite(v) ? v : null))
        : [],
    );
    rows = heightsCm.length;
    cols = heightsCm[0]?.length ?? 0;
  } else {
    rows = toNum(gridObj.rows ?? gridObj.height) ?? Math.round(Math.sqrt(rawHeights.length));
    cols = toNum(gridObj.cols ?? gridObj.width) ?? Math.ceil(rawHeights.length / Math.max(1, rows));
    for (let r = 0; r < rows; r++) {
      const slice = rawHeights
        .slice(r * cols, (r + 1) * cols)
        .map((v) => (typeof v === "number" && Number.isFinite(v) ? v : null));
      heightsCm.push(slice);
    }
  }

  const cellSizeM =
    toNum(gridObj.cellSizeM ?? gridObj.cellSizeMetres ?? raw.cellSizeM) ??
    (toNum(gridObj.cellSizeCm) !== undefined ? Number(gridObj.cellSizeCm) / 100 : 0.5);

  const widthM = Math.max(4, cols * cellSizeM);
  const depthM = Math.max(4, rows * cellSizeM);

  const rawMask = gridObj.puttingMask ?? gridObj.puttingSurfaceMask ?? raw.puttingMask;
  let puttingMask: boolean[][] | undefined;
  if (Array.isArray(rawMask) && rawMask.length > 0) {
    if (Array.isArray(rawMask[0])) {
      puttingMask = rawMask.map((row) =>
        Array.isArray(row) ? row.map((v) => Boolean(v)) : [],
      );
    } else if (rows > 0 && cols > 0) {
      puttingMask = [];
      for (let r = 0; r < rows; r++) {
        puttingMask.push(rawMask.slice(r * cols, (r + 1) * cols).map((v) => Boolean(v)));
      }
    }
  }

  const outline = parseLatLngList(raw.greenOutline ?? raw.outline);

  return {
    rows,
    cols,
    cellSizeM,
    widthM,
    depthM,
    heightsCm,
    puttingMask,
    greenOutline: outline.length > 0 ? outline : undefined,
    elevationAttribution:
      typeof raw.elevationAttribution === "string"
        ? raw.elevationAttribution
        : undefined,
    raw,
  };
}

export function normalizeHoleElevation(raw: unknown): HoleElevationData | undefined {
  if (!isRecord(raw)) return undefined;
  const FT_TO_M = 0.3048;

  const teeFt = toNum(raw.teeElevationFt ?? raw.teeFt);
  const greenFt = toNum(raw.greenElevationFt ?? raw.greenCenterElevationFt ?? raw.greenFt);
  const netFt = toNum(raw.netChangeFt ?? raw.elevationChangeFt);

  const profileRaw = Array.isArray(raw.profile) ? raw.profile : [];
  const profile: HoleElevationProfilePoint[] = profileRaw
    .filter(isRecord)
    .map((pt) => {
      const distYds = toNum(pt.yards ?? pt.distanceYards);
      const distM =
        toNum(pt.metres ?? pt.distanceM) ??
        (distYds !== undefined ? yardsToMetres(distYds) : 0);
      const elFt = toNum(pt.elevationFt ?? pt.feet);
      const elM =
        toNum(pt.elevationM ?? pt.metresElevation) ??
        (elFt !== undefined ? elFt * FT_TO_M : 0);
      return { distanceM: distM, elevationM: elM };
    });

  return {
    teeElevationM:
      toNum(raw.teeElevationM) ?? (teeFt !== undefined ? teeFt * FT_TO_M : undefined),
    greenElevationM:
      toNum(raw.greenElevationM) ?? (greenFt !== undefined ? greenFt * FT_TO_M : undefined),
    netChangeM:
      toNum(raw.netChangeM) ?? (netFt !== undefined ? netFt * FT_TO_M : undefined),
    surveySource: typeof raw.surveySource === "string" ? raw.surveySource : undefined,
    elevationGrid: typeof raw.elevationGrid === "string" ? raw.elevationGrid : undefined,
    elevationAttribution:
      typeof raw.elevationAttribution === "string"
        ? raw.elevationAttribution
        : undefined,
    profile,
    raw,
  };
}
