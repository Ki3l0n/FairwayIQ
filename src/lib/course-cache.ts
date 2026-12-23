import type { CoursePack } from "./types.ts";

/** GolfKit Terms §5.1(a): Real-time elevation & 3D green grids may be cached up to 24 hours. */
export const REALTIME_OVERLAY_TTL_MS = 24 * 60 * 60 * 1000;

/** GolfKit Terms §5.6(3): Retained Scorecard Data & OSM Course Shapes refresh after 12 months. */
export const RETAINED_COURSE_TTL_MS = 365 * 24 * 60 * 60 * 1000;

/** Scheduled GolfKit pricing update (January 11, 2027 00:00 UTC). */
export const SWING_PRICE_CHANGE_UTC_MS = Date.UTC(2027, 0, 11, 0, 0, 0);

export type CoursePackRetentionResult =
  | { action: "keep"; pack: CoursePack }
  | { action: "strip_realtime"; pack: CoursePack }
  | { action: "delete" };

export function packHasRealtimeData(pack: CoursePack): boolean {
  return (
    pack.hasRealtimeOverlays === true ||
    pack.holes.some(
      (h) =>
        h.elevation !== undefined ||
        h.greenSlope !== undefined ||
        h.green3d !== undefined,
    )
  );
}

/**
 * Enforces GolfKit's two-tier cache retention policy:
 * - Scorecards & OSM Course Shapes (tees, greens, centerlines, bunkers, water): retained up to 12 months (§5.6).
 * - Real-time Elevation & 3D Green Grids: stripped after 24 hours (§5.1a).
 */
export function applyCoursePackRetentionPolicy(
  pack: CoursePack,
  now: number = Date.now(),
): CoursePackRetentionResult {
  const retainedExpiry =
    pack.retainedExpiresAt ?? pack.downloadedAt + RETAINED_COURSE_TTL_MS;
  if (now >= retainedExpiry) {
    return { action: "delete" };
  }

  const realtimeExpiry =
    pack.realtimeExpiresAt ?? pack.downloadedAt + REALTIME_OVERLAY_TTL_MS;
  if (now >= realtimeExpiry && packHasRealtimeData(pack)) {
    const strippedHoles = pack.holes.map(
      ({ elevation: _e, greenSlope: _s, green3d: _g, ...rest }) => rest,
    );
    return {
      action: "strip_realtime",
      pack: {
        ...pack,
        holes: strippedHoles,
        elevationAttribution: undefined,
        realtimeExpiresAt: undefined,
        hasRealtimeOverlays: false,
      },
    };
  }

  return { action: "keep", pack };
}

export function getSwingPricingEstimate(
  includeShotTracer: boolean,
  now: number = Date.now(),
): {
  isPostJan2027: boolean;
  startFeeUsd: number;
  swingAnalysisUsd: number;
  shotTracerUsd: number;
  totalUsd: number;
} {
  const isPostJan2027 = now >= SWING_PRICE_CHANGE_UTC_MS;
  const startFeeUsd = 0.001;
  const swingAnalysisUsd = isPostJan2027 ? 0.5 : 0.05;
  const shotTracerUsd = isPostJan2027 ? 0.1 : 0.01;
  const totalUsd = Number(
    (startFeeUsd + swingAnalysisUsd + (includeShotTracer ? shotTracerUsd : 0)).toFixed(3),
  );
  return {
    isPostJan2027,
    startFeeUsd,
    swingAnalysisUsd,
    shotTracerUsd,
    totalUsd,
  };
}
