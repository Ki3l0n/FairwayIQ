import type { CachedHole, LatLng } from "./types.ts";

const EARTH_RADIUS_M = 6_371_000;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function haversineMetres(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  return EARTH_RADIUS_M * c;
}

export function bearingDeg(a: LatLng, b: LatLng): number {
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLng = toRad(b.lng - a.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function nearestPolygonPoint(
  pos: LatLng,
  rings: LatLng[][],
  target?: LatLng | null,
): { nearestM: number; carryM: number; centroid: LatLng } {
  const pts = rings.flat();
  if (pts.length === 0) {
    return { nearestM: Number.POSITIVE_INFINITY, carryM: 0, centroid: pos };
  }

  let latSum = 0;
  let lngSum = 0;
  let nearestM = Number.POSITIVE_INFINITY;
  let carryM = 0;

  const targetBearing = target ? bearingDeg(pos, target) : null;

  for (const pt of pts) {
    latSum += pt.lat;
    lngSum += pt.lng;
    const d = haversineMetres(pos, pt);
    if (d < nearestM) {
      nearestM = d;
    }

    if (targetBearing !== null) {
      const b = bearingDeg(pos, pt);
      const diff = Math.abs((((b - targetBearing) % 360) + 540) % 360 - 180);
      if (diff <= 65 && d > carryM) {
        carryM = d;
      }
    } else if (d > carryM) {
      carryM = d;
    }
  }

  if (carryM === 0) {
    for (const pt of pts) {
      const d = haversineMetres(pos, pt);
      if (d > carryM) {
        carryM = d;
      }
    }
  }

  return {
    nearestM,
    carryM,
    centroid: {
      lat: latSum / pts.length,
      lng: lngSum / pts.length,
    },
  };
}

export function classifyMissDirection(
  start: LatLng,
  end: LatLng,
  target: LatLng,
  centerToleranceM = 8,
): "left" | "center" | "right" {
  const dStartToEnd = haversineMetres(start, end);
  if (dStartToEnd < 1) {
    return "center";
  }
  const targetBearing = bearingDeg(start, target);
  const actualBearing = bearingDeg(start, end);
  const deltaRad = toRad(
    ((((actualBearing - targetBearing) % 360) + 540) % 360) - 180,
  );
  // Positive cross-track = right of target line, negative = left
  const crossTrackM = Math.sin(deltaRad) * dStartToEnd;
  if (Math.abs(crossTrackM) <= centerToleranceM) {
    return "center";
  }
  return crossTrackM > 0 ? "right" : "left";
}

export function findNearbyNextTee(
  pos: LatLng,
  holes: CachedHole[],
  currentHole: number,
  thresholdM = 25,
): number | null {
  const nextHole = holes.find((h) => h.holeNumber === currentHole + 1);
  if (!nextHole?.tee) {
    return null;
  }
  const dist = haversineMetres(pos, nextHole.tee);
  return dist <= thresholdM ? nextHole.holeNumber : null;
}

export function interpolateLatLng(a: LatLng, b: LatLng, t: number): LatLng {
  return {
    lat: a.lat + (b.lat - a.lat) * t,
    lng: a.lng + (b.lng - a.lng) * t,
  };
}

export function pointAlongCenterline(hole: CachedHole, fraction: number): LatLng | null {
  const clamped = Math.max(0, Math.min(1, fraction));
  const line =
    hole.centerline.length >= 2
      ? hole.centerline
      : hole.tee && hole.green?.center
        ? [hole.tee, hole.green.center]
        : [];
  if (line.length < 2) {
    return hole.tee ?? hole.green?.center ?? null;
  }

  let total = 0;
  const segLengths: number[] = [];
  for (let i = 0; i < line.length - 1; i++) {
    const len = haversineMetres(line[i], line[i + 1]);
    segLengths.push(len);
    total += len;
  }
  if (total <= 0) {
    return line[0];
  }

  const targetDist = clamped * total;
  let accum = 0;
  for (let i = 0; i < segLengths.length; i++) {
    const segLen = segLengths[i];
    if (accum + segLen >= targetDist || i === segLengths.length - 1) {
      const localT = segLen > 0 ? (targetDist - accum) / segLen : 0;
      return interpolateLatLng(line[i], line[i + 1], localT);
    }
    accum += segLen;
  }
  return line[line.length - 1];
}
