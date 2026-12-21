import type { Green3DGrid, GreenSlopeData } from "./types.ts";

export interface NormPoint {
  x: number; // 0..1 across width
  y: number; // 0..1 down depth (0 = back/top, 1 = front/bottom)
}

export interface PuttReadResult {
  distanceM: number;
  distanceFt: number;
  playsLikeM: number;
  playsLikeFt: number;
  elevationDeltaCm: number;
  elevationDeltaIn: number;
  slopePct: number;
  sideSlopeAvgPct: number;
  sideSlopeNearHolePct: number;
  breakDirection: "Left-to-Right" | "Right-to-Left" | "Straight";
  aimOffsetCm: number;
  aimOffsetIn: number;
  aimOffsetCups: number;
  aimDirection: "Left" | "Right" | "Center";
  aimPoint: NormPoint;
  curveControlPoint: NormPoint;
  source: "lidar_3d" | "slope_summary" | "flat_fallback";
}

const CUP_DIAMETER_CM = 10.8;
const CM_PER_INCH = 2.54;
const FT_PER_METRE = 3.28084;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function sampleGreenHeightCm(
  grid: Green3DGrid,
  normX: number,
  normY: number,
): number | null {
  const { rows, cols, heightsCm, puttingMask } = grid;
  if (rows < 2 || cols < 2 || heightsCm.length === 0) {
    return null;
  }

  const fx = clamp01(normX) * (cols - 1);
  const fy = clamp01(normY) * (rows - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(cols - 1, x0 + 1);
  const y1 = Math.min(rows - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;

  const getCell = (r: number, c: number): number | null => {
    const val = heightsCm[r]?.[c];
    if (typeof val !== "number" || Number.isNaN(val)) {
      return null;
    }
    if (puttingMask && puttingMask[r]?.[c] === false) {
      return val;
    }
    return val;
  };

  const c00 = getCell(y0, x0);
  const c10 = getCell(y0, x1);
  const c01 = getCell(y1, x0);
  const c11 = getCell(y1, x1);

  const valid = [
    { v: c00, w: (1 - tx) * (1 - ty) },
    { v: c10, w: tx * (1 - ty) },
    { v: c01, w: (1 - tx) * ty },
    { v: c11, w: tx * ty },
  ].filter((item): item is { v: number; w: number } => item.v !== null);

  if (valid.length === 0) {
    return null;
  }

  const weightSum = valid.reduce((acc, item) => acc + item.w, 0);
  if (weightSum <= 0) {
    return valid[0].v;
  }
  return valid.reduce((acc, item) => acc + item.v * item.w, 0) / weightSum;
}

function compassToDeg(compass?: string): number | null {
  if (!compass) return null;
  const map: Record<string, number> = {
    N: 0,
    NNE: 22.5,
    NE: 45,
    ENE: 67.5,
    E: 90,
    ESE: 112.5,
    SE: 135,
    SSE: 157.5,
    S: 180,
    SSW: 202.5,
    SW: 225,
    WSW: 247.5,
    W: 270,
    WNW: 292.5,
    NW: 315,
    NNW: 337.5,
  };
  const key = compass.trim().toUpperCase();
  return key in map ? map[key] : null;
}

export function computePuttRead(params: {
  grid?: Green3DGrid;
  slope?: GreenSlopeData;
  ball: NormPoint;
  pin: NormPoint;
  stimpFt: number;
  greenWidthM?: number;
  greenDepthM?: number;
}): PuttReadResult {
  const { grid, slope, ball, pin, stimpFt } = params;
  const widthM = grid?.widthM ?? params.greenWidthM ?? 24;
  const depthM = grid?.depthM ?? params.greenDepthM ?? 28;

  const dxM = (pin.x - ball.x) * widthM;
  const dyM = (pin.y - ball.y) * depthM;
  const distanceM = Math.hypot(dxM, dyM);
  const distanceFt = distanceM * FT_PER_METRE;

  if (distanceM < 0.15) {
    return {
      distanceM,
      distanceFt,
      playsLikeM: distanceM,
      playsLikeFt: distanceFt,
      elevationDeltaCm: 0,
      elevationDeltaIn: 0,
      slopePct: 0,
      sideSlopeAvgPct: 0,
      sideSlopeNearHolePct: 0,
      breakDirection: "Straight",
      aimOffsetCm: 0,
      aimOffsetIn: 0,
      aimOffsetCups: 0,
      aimDirection: "Center",
      aimPoint: pin,
      curveControlPoint: { x: (ball.x + pin.x) / 2, y: (ball.y + pin.y) / 2 },
      source: grid ? "lidar_3d" : slope ? "slope_summary" : "flat_fallback",
    };
  }

  // Unit direction along putt and perpendicular right vector (in screen coords: +x right, +y down)
  const dirX = dxM / distanceM;
  const dirY = dyM / distanceM;
  // Right-hand side when facing from ball toward pin: (-dirY, dirX) in screen space
  const rightX = -dirY;
  const rightY = dirX;

  const probeM = 0.6;
  const sampleAt = (x: number, y: number): number | null => {
    if (grid) {
      return sampleGreenHeightCm(grid, x, y);
    }
    if (slope && typeof slope.overallSlopePct === "number") {
      const fallDeg =
        typeof slope.fallLineDeg === "number"
          ? slope.fallLineDeg
          : (compassToDeg(slope.fallLineCompass) ?? 180);
      // 0 deg = falls toward top (-y), 180 deg = falls toward bottom (+y), 90 deg = falls toward right (+x)
      const fallRad = (fallDeg * Math.PI) / 180;
      const fallVecX = Math.sin(fallRad);
      const fallVecY = -Math.cos(fallRad);
      // Height decreases in fall-line direction
      const xM = (x - 0.5) * widthM;
      const yM = (y - 0.5) * depthM;
      const downDistM = xM * fallVecX + yM * fallVecY;
      return -downDistM * slope.overallSlopePct; // 1% = 1 cm per metre
    }
    return null;
  };

  const hBall = sampleAt(ball.x, ball.y);
  const hPin = sampleAt(pin.x, pin.y);
  const source: PuttReadResult["source"] = grid
    ? "lidar_3d"
    : slope && typeof slope.overallSlopePct === "number"
      ? "slope_summary"
      : "flat_fallback";

  let elevationDeltaCm = 0;
  let slopePct = 0;
  let sideSlopeAvgPct = 0;
  let sideSlopeNearHolePct = 0;

  if (hBall !== null && hPin !== null) {
    elevationDeltaCm = hPin - hBall; // + uphill, - downhill
    slopePct = (elevationDeltaCm / (distanceM * 100)) * 100;

    const samples = 12;
    let sumSide = 0;
    let sumNear = 0;
    let countSide = 0;
    let countNear = 0;

    for (let i = 1; i <= samples; i++) {
      const t = i / (samples + 1);
      const sx = ball.x + (pin.x - ball.x) * t;
      const sy = ball.y + (pin.y - ball.y) * t;
      const hLeft = sampleAt(
        sx - (rightX * probeM) / widthM,
        sy - (rightY * probeM) / depthM,
      );
      const hRight = sampleAt(
        sx + (rightX * probeM) / widthM,
        sy + (rightY * probeM) / depthM,
      );
      if (hLeft !== null && hRight !== null) {
        // Positive sideSlopePct means RIGHT side is higher -> ball breaks RIGHT-TO-LEFT (toward left)
        const sidePct = ((hRight - hLeft) / (2 * probeM * 100)) * 100;
        sumSide += sidePct;
        countSide += 1;
        if (t >= 0.65) {
          sumNear += sidePct;
          countNear += 1;
        }
      }
    }

    if (countSide > 0) {
      sideSlopeAvgPct = sumSide / countSide;
    }
    if (countNear > 0) {
      sideSlopeNearHolePct = sumNear / countNear;
    } else {
      sideSlopeNearHolePct = sideSlopeAvgPct;
    }
  }

  // Stimpmeter-adjusted "plays like" distance:
  // Uphill adds roughly ~10-12% per 1% grade scaled by stimp; downhill plays faster.
  const stimpFactor = Math.max(0.7, Math.min(1.5, stimpFt / 10));
  const rawGradeEffect =
    slopePct >= 0
      ? (elevationDeltaCm / 100) * (10 + (stimpFt - 10) * 0.8) / Math.max(1, distanceM)
      : (elevationDeltaCm / 100) * (8 + (stimpFt - 10) * 1.1) / Math.max(1, distanceM);
  const clampedEffect = Math.max(-0.55, Math.min(0.85, rawGradeEffect));
  const playsLikeM = Math.max(0.2, distanceM * (1 + clampedEffect * stimpFactor * 0.9));
  const playsLikeFt = playsLikeM * FT_PER_METRE;

  // Break estimate: combine avg side slope (60%) + near-hole slope (40%)
  const effectiveSidePct = sideSlopeAvgPct * 0.6 + sideSlopeNearHolePct * 0.4;
  // Break magnitude scales with distance^1.35 * sideSlope * stimp^1.2
  const signedOffsetCm =
    Math.sign(effectiveSidePct) *
    Math.min(
      180,
      Math.abs(effectiveSidePct) *
        Math.pow(distanceM, 1.35) *
        1.15 *
        Math.pow(stimpFactor, 1.2),
    );

  // If RIGHT side is higher (effectiveSidePct > 0), ball breaks Right-to-Left, so aim RIGHT of pin!
  const aimOffsetCm = Math.abs(signedOffsetCm);
  const aimOffsetIn = aimOffsetCm / CM_PER_INCH;
  const aimOffsetCups = aimOffsetCm / CUP_DIAMETER_CM;

  let breakDirection: PuttReadResult["breakDirection"] = "Straight";
  let aimDirection: PuttReadResult["aimDirection"] = "Center";
  if (aimOffsetCups >= 0.25) {
    if (signedOffsetCm > 0) {
      breakDirection = "Right-to-Left";
      aimDirection = "Right";
    } else {
      breakDirection = "Left-to-Right";
      aimDirection = "Left";
    }
  }

  // Offset aim point perpendicular to putt line in normalized green coordinates
  const aimOffsetM = signedOffsetCm / 100;
  const aimPoint: NormPoint = {
    x: clamp01(pin.x + (rightX * aimOffsetM) / widthM),
    y: clamp01(pin.y + (rightY * aimOffsetM) / depthM),
  };

  // Apex of the break curve sits ~62% of the way to the pin, leaning toward aim side
  const midT = 0.62;
  const curveControlPoint: NormPoint = {
    x: clamp01(ball.x + (pin.x - ball.x) * midT + (rightX * aimOffsetM * 0.72) / widthM),
    y: clamp01(ball.y + (pin.y - ball.y) * midT + (rightY * aimOffsetM * 0.72) / depthM),
  };

  return {
    distanceM,
    distanceFt,
    playsLikeM,
    playsLikeFt,
    elevationDeltaCm,
    elevationDeltaIn: elevationDeltaCm / CM_PER_INCH,
    slopePct,
    sideSlopeAvgPct,
    sideSlopeNearHolePct,
    breakDirection,
    aimOffsetCm,
    aimOffsetIn,
    aimOffsetCups,
    aimDirection,
    aimPoint,
    curveControlPoint,
    source,
  };
}
