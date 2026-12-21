import type {
  ClubModelSuggestion,
  ClubPerformanceSummary,
  FittingAnalysisResult,
  FittingBudgetTier,
  FittingGapAlert,
  FittingProfile,
  FittingRecommendation,
  ImportedRound,
  MyBagClub,
  OnCourseShot,
  ShaftFlex,
  SwingAnalysisRecord,
  TrackManSession,
  UnitSystem,
} from "./types.ts";

const YARDS_PER_METRE = 1 / 0.9144;
const MPH_PER_MPS = 2.23694;

const CLUB_ORDER_MAP: Record<string, number> = {
  driver: 1,
  "2 wood": 2,
  "3 wood": 3,
  "4 wood": 4,
  "5 wood": 5,
  "7 wood": 6,
  "9 wood": 7,
  "2 hybrid": 8,
  "3 hybrid": 9,
  "4 hybrid": 10,
  "5 hybrid": 11,
  "6 hybrid": 12,
  "2 iron": 13,
  "3 iron": 14,
  "4 iron": 15,
  "5 iron": 16,
  "6 iron": 17,
  "7 iron": 18,
  "8 iron": 19,
  "9 iron": 20,
  pw: 21,
  gw: 22,
  sw: 23,
  lw: 24,
  putter: 99,
};

function getClubOrder(name: string, fallback = 50): number {
  const key = name.trim().toLowerCase();
  if (key in CLUB_ORDER_MAP) return CLUB_ORDER_MAP[key];
  const ironMatch = key.match(/^([1-9])\s*iron$/);
  if (ironMatch) return 11 + Number.parseInt(ironMatch[1], 10);
  const hybridMatch = key.match(/^([1-7])\s*hybrid$/);
  if (hybridMatch) return 6 + Number.parseInt(hybridMatch[1], 10);
  const woodMatch = key.match(/^([2-9]|11)\s*wood$/);
  if (woodMatch) return Number.parseInt(woodMatch[1], 10);
  if (key.includes("wedge")) return 23;
  return fallback;
}

function fmtDist(metres: number, unit: UnitSystem): string {
  const val = unit === "yd" ? metres * YARDS_PER_METRE : metres;
  return `${Math.round(val)}${unit}`;
}

function avg(nums: number[]): number | undefined {
  if (nums.length === 0) return undefined;
  return nums.reduce((sum, v) => sum + v, 0) / nums.length;
}

function stdDev(nums: number[]): number | undefined {
  if (nums.length < 3) return undefined;
  const mean = avg(nums);
  if (mean === undefined) return undefined;
  const variance =
    nums.reduce((sum, v) => sum + (v - mean) ** 2, 0) / nums.length;
  return Math.sqrt(variance);
}

/**
 * Standard Ping-style wrist-to-floor & height static baseline.
 */
export function computeStaticLengthAndLie(
  heightCm?: number,
  wristToFloorCm?: number,
): { lengthAdjustment: string; lieAdjustment: string } {
  if (
    wristToFloorCm === undefined ||
    !Number.isFinite(wristToFloorCm) ||
    wristToFloorCm <= 0
  ) {
    return {
      lengthAdjustment: "Standard (enter height & wrist-to-floor to refine)",
      lieAdjustment: "Standard (0°)",
    };
  }

  let lengthAdjustment = "Standard";
  if (wristToFloorCm < 74) lengthAdjustment = '-1.0"';
  else if (wristToFloorCm < 78) lengthAdjustment = '-0.5"';
  else if (wristToFloorCm <= 91) lengthAdjustment = "Standard";
  else if (wristToFloorCm <= 96) lengthAdjustment = '+0.5"';
  else lengthAdjustment = '+1.0"';

  let lieAdjustment = "Standard (0°)";
  if (heightCm !== undefined && Number.isFinite(heightCm) && heightCm > 0) {
    const ratio = wristToFloorCm / heightCm;
    if (ratio < 0.46) lieAdjustment = "1°–2° Flat";
    else if (ratio > 0.505) lieAdjustment = "1°–2° Upright";
    else if (heightCm >= 190 && wristToFloorCm >= 94) lieAdjustment = "1°–2° Upright";
    else if (heightCm <= 168 && wristToFloorCm <= 78) lieAdjustment = "1°–2° Flat";
  }

  return { lengthAdjustment, lieAdjustment };
}

/**
 * Recommends shaft flex and weight bands using measured driver clubhead speed
 * when present, falling back to driver carry or 7-iron carry distance.
 */
export function recommendShaftFlex(params: {
  driverClubSpeedMph?: number;
  driverCarryM?: number;
  sevenIronCarryM?: number;
}): {
  flex: ShaftFlex;
  rationale: string;
  ironShaftWeightRange: string;
  driverShaftWeightRange: string;
} {
  let flex: ShaftFlex = "R";
  let rationale =
    "Default Regular (R) baseline — import TrackMan club speed or driver/7-iron carry to refine.";

  if (
    params.driverClubSpeedMph !== undefined &&
    params.driverClubSpeedMph > 40
  ) {
    const mph = params.driverClubSpeedMph;
    if (mph < 75) flex = "L";
    else if (mph < 85) flex = "A";
    else if (mph < 95) flex = "R";
    else if (mph < 105) flex = "S";
    else flex = "X";
    rationale = `Based on measured Driver clubhead speed of ${mph.toFixed(1)} mph.`;
  } else if (params.driverCarryM !== undefined && params.driverCarryM > 80) {
    const c = params.driverCarryM;
    if (c < 160) flex = "L";
    else if (c < 182) flex = "A";
    else if (c < 208) flex = "R";
    else if (c < 235) flex = "S";
    else flex = "X";
    rationale = `Inferred from Driver carry of ${Math.round(c)}m (${Math.round(c * YARDS_PER_METRE)}yd).`;
  } else if (params.sevenIronCarryM !== undefined && params.sevenIronCarryM > 60) {
    const c = params.sevenIronCarryM;
    if (c < 110) flex = "L";
    else if (c < 125) flex = "A";
    else if (c < 142) flex = "R";
    else if (c < 160) flex = "S";
    else flex = "X";
    rationale = `Inferred from 7 Iron carry of ${Math.round(c)}m (${Math.round(c * YARDS_PER_METRE)}yd).`;
  }

  const weightByFlex: Record<
    ShaftFlex,
    { iron: string; driver: string }
  > = {
    L: { iron: "45–60g graphite", driver: "40–50g" },
    A: { iron: "55–75g graphite", driver: "45–55g" },
    R: { iron: "85–105g steel / 65–80g graphite", driver: "55–62g" },
    S: { iron: "105–120g steel", driver: "60–70g" },
    X: { iron: "120–130g steel", driver: "68–78g" },
  };

  return {
    flex,
    rationale,
    ironShaftWeightRange: weightByFlex[flex].iron,
    driverShaftWeightRange: weightByFlex[flex].driver,
  };
}

function collectText(value: unknown, out: string[], depth = 0): void {
  if (depth > 4 || value === null || value === undefined) return;
  if (typeof value === "string") {
    out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectText(item, out, depth + 1);
    return;
  }
  if (typeof value === "object") {
    for (const val of Object.values(value as Record<string, unknown>)) {
      collectText(val, out, depth + 1);
    }
  }
}

export function extractSwingFittingSignals(
  analyses: SwingAnalysisRecord[],
): {
  signals: string[];
  handedness?: "right" | "left";
  steepAttack: boolean;
  sliceTendency: boolean;
  hookTendency: boolean;
  lowStrikeConsistency: boolean;
} {
  const signals: string[] = [];
  let steepAttack = false;
  let sliceTendency = false;
  let hookTendency = false;
  let lowStrikeConsistency = false;
  let handedness: "right" | "left" | undefined;

  let pathOutToIn = 0;
  let pathInToOut = 0;
  let steepCount = 0;
  let lowSmashCount = 0;

  for (const a of analyses) {
    if (!handedness && (a.handedness === "right" || a.handedness === "left")) {
      handedness = a.handedness;
    }

    const textParts: string[] = [];
    collectText(a.findings, textParts);
    collectText(a.coaching, textParts);
    collectText(a.metrics, textParts);
    collectText(a.score, textParts);
    const blob = textParts.join(" ").toLowerCase();

    if (
      blob.includes("over the top") ||
      blob.includes("over-the-top") ||
      blob.includes("out-to-in") ||
      blob.includes("outside-in") ||
      blob.includes("slice")
    ) {
      sliceTendency = true;
    }
    if (
      blob.includes("hook") ||
      blob.includes("in-to-out") ||
      blob.includes("inside-out")
    ) {
      hookTendency = true;
    }
    if (blob.includes("steep") || blob.includes("fat") || blob.includes("chunk")) {
      steepAttack = true;
    }
    if (
      blob.includes("early extension") ||
      blob.includes("casting") ||
      blob.includes("heel") ||
      blob.includes("toe")
    ) {
      lowStrikeConsistency = true;
    }

    const shot = a.pairedTrackManShot;
    if (shot) {
      if (shot.clubPathDeg !== undefined && shot.clubPathDeg < -3) {
        pathOutToIn += 1;
        sliceTendency = true;
      }
      if (shot.clubPathDeg !== undefined && shot.clubPathDeg > 3) {
        pathInToOut += 1;
        hookTendency = true;
      }
      if (shot.attackAngleDeg !== undefined) {
        const isWood =
          shot.club.toLowerCase() === "driver" ||
          shot.club.toLowerCase().includes("wood");
        if ((isWood && shot.attackAngleDeg < -4) || (!isWood && shot.attackAngleDeg < -6)) {
          steepCount += 1;
          steepAttack = true;
        }
      }
      if (shot.ballSpeedMps && shot.clubSpeedMps && shot.clubSpeedMps > 0) {
        const smash = shot.ballSpeedMps / shot.clubSpeedMps;
        const isDriver = shot.club.toLowerCase() === "driver";
        if (isDriver && smash < 1.38) {
          lowSmashCount += 1;
          lowStrikeConsistency = true;
        }
      }
    }
  }

  if (sliceTendency) {
    signals.push(
      pathOutToIn > 0
        ? `Out-to-in path / slice tendency detected (${pathOutToIn} paired shot(s) < -3° path) — favor draw-biased/high-MOI heads and higher loft.`
        : "Swing notes indicate over-the-top / slice tendency — favor draw-biased or forgiving MAX/SFT driver heads.",
    );
  }
  if (hookTendency) {
    signals.push(
      pathInToOut > 0
        ? `Strong in-to-out path / hook tendency detected (${pathInToOut} paired shot(s) > +3° path) — avoid excessive draw bias.`
        : "Swing notes indicate hook / in-to-out tendency — consider neutral or fade-capable driver settings.",
    );
  }
  if (steepAttack) {
    signals.push(
      steepCount > 0
        ? `Steep attack angle measured on ${steepCount} shot(s) — prioritize mid/high-bounce wedges (10°–12°) and wider-sole irons.`
        : "Steep delivery signal — favor mid/high-bounce wedges and turf-friendly sole grinds.",
    );
  }
  if (lowStrikeConsistency) {
    signals.push(
      lowSmashCount > 0
        ? `Driver strike efficiency below optimal (${lowSmashCount} shot(s) < 1.38 smash) — shorter/stable shaft and high-MOI head can tighten dispersion.`
        : "Strike consistency cues detected — high-MOI forgiveness and slightly shorter driver length (44.5\"–45\") can help center contact.",
    );
  }

  return {
    signals,
    handedness,
    steepAttack,
    sliceTendency,
    hookTendency,
    lowStrikeConsistency,
  };
}

function pickByTier<T extends ClubModelSuggestion>(
  items: T[],
  tier: FittingBudgetTier,
): T[] {
  const rank = (item: T): number => {
    if (item.approxTier === tier) return 0;
    if (tier === "value" && item.approxTier === "mid") return 1;
    if (tier === "mid") return 1;
    if (tier === "latest" && item.approxTier === "mid") return 1;
    return 2;
  };
  return [...items].sort((a, b) => rank(a) - rank(b)).slice(0, 3);
}

const DRIVER_MODELS: ClubModelSuggestion[] = [
  {
    name: "PING G425 MAX / SFT",
    brand: "PING",
    category: "driver",
    searchQuery: "PING G425 MAX Driver",
    why: "Benchmark high-MOI forgiveness; SFT version helps fight a right miss.",
    approxTier: "value",
  },
  {
    name: "Callaway Rogue ST MAX / MAX D",
    brand: "Callaway",
    category: "driver",
    searchQuery: "Callaway Rogue ST MAX Driver",
    why: "High launch with strong ball-speed retention on heel/toe misses.",
    approxTier: "value",
  },
  {
    name: "PING G430 MAX 10K",
    brand: "PING",
    category: "driver",
    searchQuery: "PING G430 MAX Driver",
    why: "Exceptional stability and tight dispersion across the face.",
    approxTier: "mid",
  },
  {
    name: "TaylorMade Stealth 2 HD",
    brand: "TaylorMade",
    category: "driver",
    searchQuery: "TaylorMade Stealth 2 HD Driver",
    why: "Easy launch and draw-biased stability for erratic tee shots.",
    approxTier: "mid",
  },
  {
    name: "Callaway Paradym Ai Smoke MAX / MAX D",
    brand: "Callaway",
    category: "driver",
    searchQuery: "Callaway Paradym Ai Smoke MAX Driver",
    why: "Modern AI face dispersion tuning with balanced launch and spin.",
    approxTier: "latest",
  },
  {
    name: "TaylorMade Qi10 Max",
    brand: "TaylorMade",
    category: "driver",
    searchQuery: "TaylorMade Qi10 Max Driver",
    why: "Ultra-high 10K MOI profile built for straighter fairways.",
    approxTier: "latest",
  },
];

const HYBRID_7W_MODELS: ClubModelSuggestion[] = [
  {
    name: "PING G425 4H / 5H Hybrid",
    brand: "PING",
    category: "hybrid",
    searchQuery: "PING G425 Hybrid",
    why: "Easy to launch with reliable gapping over bunched 4i–6i irons.",
    approxTier: "value",
  },
  {
    name: "Callaway Mavrik / Rogue ST 7 Wood",
    brand: "Callaway",
    category: "fairway",
    searchQuery: "Callaway Rogue ST 7 Wood",
    why: "Soft landing steep descent angle replaces hard-to-hit 4/5 irons.",
    approxTier: "value",
  },
  {
    name: "PING G430 7 Wood",
    brand: "PING",
    category: "fairway",
    searchQuery: "PING G430 7 Wood",
    why: "Tour-favorite high-launch gap filler for 170–195m / 185–215yd shots.",
    approxTier: "mid",
  },
  {
    name: "TaylorMade Stealth 2 4/5 Rescue",
    brand: "TaylorMade",
    category: "hybrid",
    searchQuery: "TaylorMade Stealth 2 Rescue Hybrid",
    why: "High forgiveness off rough and tight fairway lies.",
    approxTier: "mid",
  },
  {
    name: "Callaway Paradym Ai Smoke HL Hybrid",
    brand: "Callaway",
    category: "hybrid",
    searchQuery: "Callaway Paradym Ai Smoke Hybrid",
    why: "High-launch profile that separates cleanly from mid-irons.",
    approxTier: "latest",
  },
];

const IRON_MODELS: ClubModelSuggestion[] = [
  {
    name: "Mizuno JPX 921 Hot Metal",
    brand: "Mizuno",
    category: "irons",
    searchQuery: "Mizuno JPX 921 Hot Metal Irons",
    why: "Strong ball speed and forgiving cavity feel at pre-owned value.",
    approxTier: "value",
  },
  {
    name: "PING G425 Irons",
    brand: "PING",
    category: "irons",
    searchQuery: "PING G425 Iron Set",
    why: "Consistent front-to-back distance control with generous sole forgiveness.",
    approxTier: "value",
  },
  {
    name: "Mizuno JPX 923 Hot Metal",
    brand: "Mizuno",
    category: "irons",
    searchQuery: "Mizuno JPX 923 Hot Metal Irons",
    why: "Top-tier consistency and tighter gapping for improving ball-strikers.",
    approxTier: "mid",
  },
  {
    name: "Callaway Paradym / Rogue ST MAX Irons",
    brand: "Callaway",
    category: "irons",
    searchQuery: "Callaway Rogue ST MAX Irons",
    why: "High-launch distance irons designed to stabilize strike height.",
    approxTier: "mid",
  },
  {
    name: "Titleist T350 Irons",
    brand: "Titleist",
    category: "irons",
    searchQuery: "Titleist T350 Iron Set",
    why: "Max-forgiveness modern hollow-body construction for higher GIR.",
    approxTier: "latest",
  },
];

const WEDGE_MODELS: ClubModelSuggestion[] = [
  {
    name: "Cleveland CBX ZipCore Wedge",
    brand: "Cleveland",
    category: "wedge",
    searchQuery: "Cleveland CBX ZipCore Wedge",
    why: "Cavity-back forgiveness matches game-improvement iron sets seamlessly.",
    approxTier: "value",
  },
  {
    name: "Titleist Vokey SM9 Wedge",
    brand: "Titleist",
    category: "wedge",
    searchQuery: "Titleist Vokey SM9 Wedge",
    why: "Industry-standard grind and bounce choices for precise gapping.",
    approxTier: "mid",
  },
  {
    name: "TaylorMade MG4 / Hi-Toe 3 Wedge",
    brand: "TaylorMade",
    category: "wedge",
    searchQuery: "TaylorMade MG4 Wedge",
    why: "Spin retention in wet conditions with versatile bounce options.",
    approxTier: "latest",
  },
];

const PUTTER_MODELS: ClubModelSuggestion[] = [
  {
    name: "Odyssey White Hot OG 2-Ball / #7",
    brand: "Odyssey",
    category: "putter",
    searchQuery: "Odyssey White Hot OG Mallet Putter",
    why: "High-MOI alignment help and soft insert speed control.",
    approxTier: "value",
  },
  {
    name: "TaylorMade Spider Tour / GT",
    brand: "TaylorMade",
    category: "putter",
    searchQuery: "TaylorMade Spider Tour Putter",
    why: "Face-balanced stability to cut 3-putts on mid-range lag putts.",
    approxTier: "mid",
  },
  {
    name: "Odyssey Ai-ONE Jailbird / #7",
    brand: "Odyssey",
    category: "putter",
    searchQuery: "Odyssey Ai-ONE Mallet Putter",
    why: "AI face insert preserves speed consistency on off-center strikes.",
    approxTier: "latest",
  },
];

export function runClubFittingAnalysis(input: {
  profile: FittingProfile;
  bagClubs: MyBagClub[];
  trackmanSessions: TrackManSession[];
  onCourseShots: OnCourseShot[];
  rounds: ImportedRound[];
  swingAnalyses: SwingAnalysisRecord[];
  unit?: UnitSystem;
}): FittingAnalysisResult {
  const unit: UnitSystem = input.unit ?? "m";
  const now = Date.now();

  const bagByName = new Map<string, MyBagClub>();
  for (const club of input.bagClubs) {
    bagByName.set(club.name.trim().toLowerCase(), club);
  }

  interface TmBucket {
    name: string;
    carry: number[];
    total: number[];
    side: number[];
    clubSpeed: number[];
    ballSpeed: number[];
    launch: number[];
    spin: number[];
    path: number[];
    face: number[];
    attack: number[];
  }
  const tmBuckets = new Map<string, TmBucket>();
  let totalTrackmanShots = 0;

  for (const session of input.trackmanSessions) {
    for (const shot of session.shots) {
      totalTrackmanShots += 1;
      const key = shot.club.trim().toLowerCase();
      if (key === "putter") continue;
      const b = tmBuckets.get(key) ?? {
        name: shot.club.trim(),
        carry: [],
        total: [],
        side: [],
        clubSpeed: [],
        ballSpeed: [],
        launch: [],
        spin: [],
        path: [],
        face: [],
        attack: [],
      };
      if (shot.carryM > 0) b.carry.push(shot.carryM);
      if (shot.totalM !== undefined && shot.totalM > 0) b.total.push(shot.totalM);
      if (shot.sideM !== undefined) b.side.push(shot.sideM);
      if (shot.clubSpeedMps !== undefined && shot.clubSpeedMps > 0) {
        b.clubSpeed.push(shot.clubSpeedMps);
      }
      if (shot.ballSpeedMps !== undefined && shot.ballSpeedMps > 0) {
        b.ballSpeed.push(shot.ballSpeedMps);
      }
      if (shot.launchAngleDeg !== undefined) b.launch.push(shot.launchAngleDeg);
      if (shot.spinRateRpm !== undefined) b.spin.push(shot.spinRateRpm);
      if (shot.clubPathDeg !== undefined) b.path.push(shot.clubPathDeg);
      if (shot.faceAngleDeg !== undefined) b.face.push(shot.faceAngleDeg);
      if (shot.attackAngleDeg !== undefined) b.attack.push(shot.attackAngleDeg);
      tmBuckets.set(key, b);
    }
  }

  interface OcBucket {
    name: string;
    dist: number[];
    left: number;
    center: number;
    right: number;
  }
  const ocBuckets = new Map<string, OcBucket>();
  let validOnCourseShots = 0;

  for (const shot of input.onCourseShots) {
    const key = shot.club.trim().toLowerCase();
    if (key === "putter") continue;
    if (shot.actualDistanceM === undefined || shot.actualDistanceM <= 5) continue;
    validOnCourseShots += 1;
    const b = ocBuckets.get(key) ?? {
      name: shot.club.trim(),
      dist: [],
      left: 0,
      center: 0,
      right: 0,
    };
    b.dist.push(shot.actualDistanceM);
    if (shot.missDirection === "left") b.left += 1;
    else if (shot.missDirection === "right") b.right += 1;
    else if (shot.missDirection === "center") b.center += 1;
    ocBuckets.set(key, b);
  }

  // Round metrics & inferred handicap
  let avgScore: number | undefined;
  let avgPutts: number | undefined;
  let firPct: number | undefined;
  let girPct: number | undefined;
  let inferredHandicap: number | undefined = input.profile.handicap;

  if (input.rounds.length > 0) {
    const fullRounds = input.rounds.filter(
      (r) => (r.holesPlayed ?? r.holes.length) >= 15,
    );
    const pool = fullRounds.length > 0 ? fullRounds : input.rounds;
    avgScore = avg(pool.map((r) => r.totalScore));
    const puttsVals = pool
      .map((r) => r.totalPutts)
      .filter((p): p is number => p !== undefined && p > 0);
    avgPutts = avg(puttsVals);

    let firHit = 0;
    let firTotal = 0;
    let girHit = 0;
    let girTotal = 0;
    for (const r of input.rounds) {
      const hasHoleFir = r.holes.some((h) => h.par > 3 && h.fir && h.fir !== "na");
      if (hasHoleFir) {
        for (const h of r.holes) {
          if (h.par > 3 && h.fir && h.fir !== "na") {
            firTotal += 1;
            if (h.fir === "hit") firHit += 1;
          }
        }
      } else if (r.firTotal !== undefined && r.firTotal > 0) {
        firTotal += r.firTotal;
        firHit += r.firHit ?? 0;
      }

      const hasHoleGir = r.holes.some((h) => h.gir !== undefined);
      if (hasHoleGir) {
        for (const h of r.holes) {
          if (h.gir !== undefined) {
            girTotal += 1;
            if (h.gir) girHit += 1;
          }
        }
      } else if (r.girTotal !== undefined && r.girTotal > 0) {
        girTotal += r.girTotal;
        girHit += r.girHit ?? 0;
      }
    }
    if (firTotal > 0) firPct = Math.round((firHit / firTotal) * 100);
    if (girTotal > 0) girPct = Math.round((girHit / girTotal) * 100);

    if (inferredHandicap === undefined) {
      const hdcs = input.rounds
        .map((r) => r.roundHandicap)
        .filter((h): h is number => h !== undefined && Number.isFinite(h));
      if (hdcs.length > 0) {
        inferredHandicap = Number((avg(hdcs) ?? 0).toFixed(1));
      } else if (fullRounds.length > 0 && avgScore !== undefined) {
        const avgPar = avg(fullRounds.map((r) => r.totalPar)) ?? 72;
        inferredHandicap = Number(Math.max(0, avgScore - avgPar).toFixed(1));
      }
    }
  }

  // Merge all known non-putter clubs
  const clubKeys = new Set<string>();
  for (const key of bagByName.keys()) {
    if (key !== "putter") clubKeys.add(key);
  }
  for (const key of tmBuckets.keys()) clubKeys.add(key);
  for (const key of ocBuckets.keys()) clubKeys.add(key);

  const clubSummaries: ClubPerformanceSummary[] = [];
  for (const key of clubKeys) {
    const bagClub = bagByName.get(key);
    const tm = tmBuckets.get(key);
    const oc = ocBuckets.get(key);
    const displayName = bagClub?.name ?? tm?.name ?? oc?.name ?? key;

    const rangeCarryM = tm ? avg(tm.carry) : undefined;
    const rangeTotalM = tm ? avg(tm.total) : undefined;
    const rangeStdDevM = tm ? stdDev(tm.total.length >= 3 ? tm.total : tm.carry) : undefined;
    const rangeSideM = tm ? avg(tm.side) : undefined;
    const clubSpeedMps = tm ? avg(tm.clubSpeed) : undefined;
    const ballSpeedMps = tm ? avg(tm.ballSpeed) : undefined;
    const smash =
      clubSpeedMps && ballSpeedMps && clubSpeedMps > 0
        ? Number((ballSpeedMps / clubSpeedMps).toFixed(2))
        : undefined;

    const onCourseAvgM = oc ? avg(oc.dist) : undefined;
    const onCourseCount = oc?.dist.length ?? 0;
    const missSamples = oc ? oc.left + oc.center + oc.right : 0;

    let effectiveDistanceM = bagClub?.stockCarryM ?? 0;
    let distanceSource: ClubPerformanceSummary["distanceSource"] = "bag_stock";
    if (onCourseAvgM !== undefined && onCourseCount >= 3) {
      effectiveDistanceM = onCourseAvgM;
      distanceSource = "on_course";
    } else if (rangeCarryM !== undefined) {
      effectiveDistanceM = rangeCarryM;
      distanceSource = "trackman";
    } else if (onCourseAvgM !== undefined) {
      effectiveDistanceM = onCourseAvgM;
      distanceSource = "on_course";
    }

    // Only keep clubs with either measured data or real stock bag distance
    if (!tm && !oc && (!bagClub || bagClub.stockCarryM <= 0)) continue;

    clubSummaries.push({
      club: displayName,
      order: getClubOrder(displayName, bagClub?.order ?? 50),
      bagClub,
      rangeCarryM: rangeCarryM !== undefined ? Number(rangeCarryM.toFixed(1)) : undefined,
      rangeTotalM: rangeTotalM !== undefined ? Number(rangeTotalM.toFixed(1)) : undefined,
      rangeRollM:
        rangeCarryM !== undefined && rangeTotalM !== undefined
          ? Number((rangeTotalM - rangeCarryM).toFixed(1))
          : undefined,
      rangeStdDevM: rangeStdDevM !== undefined ? Number(rangeStdDevM.toFixed(1)) : undefined,
      rangeSideM: rangeSideM !== undefined ? Number(rangeSideM.toFixed(1)) : undefined,
      clubSpeedMps: clubSpeedMps !== undefined ? Number(clubSpeedMps.toFixed(1)) : undefined,
      ballSpeedMps: ballSpeedMps !== undefined ? Number(ballSpeedMps.toFixed(1)) : undefined,
      smash,
      launchDeg: tm?.launch.length ? Number((avg(tm.launch) ?? 0).toFixed(1)) : undefined,
      spinRpm: tm?.spin.length ? Math.round(avg(tm.spin) ?? 0) : undefined,
      clubPathDeg: tm?.path.length ? Number((avg(tm.path) ?? 0).toFixed(1)) : undefined,
      faceAngleDeg: tm?.face.length ? Number((avg(tm.face) ?? 0).toFixed(1)) : undefined,
      attackAngleDeg: tm?.attack.length
        ? Number((avg(tm.attack) ?? 0).toFixed(1))
        : undefined,
      rangeShotCount: tm?.carry.length ?? 0,
      onCourseAvgM: onCourseAvgM !== undefined ? Number(onCourseAvgM.toFixed(1)) : undefined,
      onCourseCount,
      missLeftPct:
        missSamples > 0 && oc ? Math.round((oc.left / missSamples) * 100) : undefined,
      missCenterPct:
        missSamples > 0 && oc ? Math.round((oc.center / missSamples) * 100) : undefined,
      missRightPct:
        missSamples > 0 && oc ? Math.round((oc.right / missSamples) * 100) : undefined,
      effectiveDistanceM: Number(effectiveDistanceM.toFixed(1)),
      distanceSource,
    });
  }

  clubSummaries.sort((a, b) => a.order - b.order);

  // Compute gaps between adjacent clubs using measured clubs when comparing overlaps
  for (let i = 0; i < clubSummaries.length - 1; i++) {
    clubSummaries[i].gapToNextM = Number(
      (clubSummaries[i].effectiveDistanceM - clubSummaries[i + 1].effectiveDistanceM).toFixed(
        1,
      ),
    );
  }

  // Swing signals
  const swingExtracted = extractSwingFittingSignals(input.swingAnalyses);
  const inferredHandedness =
    input.profile.handedness ?? swingExtracted.handedness ?? "right";

  // Static fit & shaft baseline
  const driver = clubSummaries.find((c) => c.club.toLowerCase() === "driver");
  const threeWood = clubSummaries.find((c) => c.club.toLowerCase() === "3 wood");
  const sevenIron = clubSummaries.find((c) => c.club.toLowerCase() === "7 iron");
  const { lengthAdjustment, lieAdjustment } = computeStaticLengthAndLie(
    input.profile.heightCm,
    input.profile.wristToFloorCm,
  );
  const shaftRec = recommendShaftFlex({
    driverClubSpeedMph:
      driver?.clubSpeedMps !== undefined
        ? driver.clubSpeedMps * MPH_PER_MPS
        : undefined,
    driverCarryM: driver?.rangeCarryM ?? driver?.onCourseAvgM,
    sevenIronCarryM: sevenIron?.rangeCarryM ?? sevenIron?.onCourseAvgM,
  });

  // Gap & problem-club alerts
  const gapAlerts: FittingGapAlert[] = [];
  const measuredClubs = clubSummaries.filter(
    (c) => c.rangeShotCount > 0 || c.onCourseCount > 0,
  );

  // 1) Outdriven Driver check
  if (driver && threeWood) {
    const dDist = driver.effectiveDistanceM;
    const wDist = threeWood.effectiveDistanceM;
    const dSpread = driver.rangeStdDevM ?? 0;
    const wSpread = threeWood.rangeStdDevM ?? 0;
    if (wDist >= dDist - 3) {
      gapAlerts.push({
        id: "alert_outdriven_driver",
        severity: "high",
        kind: "outdriven",
        clubs: [driver.club, threeWood.club],
        title: `${threeWood.club} matches or outdrives ${driver.club}`,
        detail: `${threeWood.club} (${fmtDist(wDist, unit)}) is within ${fmtDist(Math.max(0, dDist - wDist), unit)} of or longer than ${driver.club} (${fmtDist(dDist, unit)})${dSpread > 0 ? `, while Driver spread is ±${fmtDist(dSpread, unit)}` : ""}.`,
        deltaM: Number((wDist - dDist).toFixed(1)),
      });
    } else if (dSpread > 25 && wSpread > 0 && dSpread > wSpread * 1.6) {
      gapAlerts.push({
        id: "alert_driver_spread",
        severity: "high",
        kind: "dispersion",
        clubs: [driver.club],
        title: `Wide ${driver.club} dispersion vs ${threeWood.club}`,
        detail: `${driver.club} varies ±${fmtDist(dSpread, unit)} vs ±${fmtDist(wSpread, unit)} with ${threeWood.club}. A higher-loft/high-MOI or shorter shaft can add fairways.`,
        deltaM: Number(dSpread.toFixed(1)),
      });
    }
  }

  // 2) Adjacent measured club overlap / dead zones
  for (let i = 0; i < measuredClubs.length - 1; i++) {
    const upper = measuredClubs[i];
    const lower = measuredClubs[i + 1];
    const delta = upper.effectiveDistanceM - lower.effectiveDistanceM;

    if (upper.club.toLowerCase() === "driver" && lower.club.toLowerCase() === "3 wood") {
      if (delta > 26) {
        gapAlerts.push({
          id: `alert_gap_${upper.club}_${lower.club}`,
          severity: "medium",
          kind: "gap",
          clubs: [upper.club, lower.club],
          title: `Large gap: ${upper.club} → ${lower.club}`,
          detail: `${fmtDist(delta, unit)} separates ${upper.club} (${fmtDist(upper.effectiveDistanceM, unit)}) and ${lower.club} (${fmtDist(lower.effectiveDistanceM, unit)}).`,
          deltaM: Number(delta.toFixed(1)),
        });
      }
      continue;
    }

    if (delta < 7 && delta > -15) {
      gapAlerts.push({
        id: `alert_overlap_${upper.club}_${lower.club}`,
        severity: "high",
        kind: "overlap",
        clubs: [upper.club, lower.club],
        title: `Bunched clubs: ${upper.club} & ${lower.club}`,
        detail: `Only ${fmtDist(Math.abs(delta), unit)} separates ${upper.club} (${fmtDist(upper.effectiveDistanceM, unit)}) and ${lower.club} (${fmtDist(lower.effectiveDistanceM, unit)}).`,
        deltaM: Number(delta.toFixed(1)),
      });
    } else if (delta > 20) {
      gapAlerts.push({
        id: `alert_gap_${upper.club}_${lower.club}`,
        severity: "medium",
        kind: "gap",
        clubs: [upper.club, lower.club],
        title: `Distance dead zone: ${upper.club} → ${lower.club}`,
        detail: `${fmtDist(delta, unit)} gap between ${upper.club} (${fmtDist(upper.effectiveDistanceM, unit)}) and ${lower.club} (${fmtDist(lower.effectiveDistanceM, unit)}). Consider a bridging hybrid, wood, or wedge.`,
        deltaM: Number(delta.toFixed(1)),
      });
    }
  }

  // 3) High dispersion or directional miss bias
  for (const club of measuredClubs) {
    if (
      club.rangeStdDevM !== undefined &&
      club.rangeStdDevM > 22 &&
      !gapAlerts.some(
        (a) => a.kind === "dispersion" && a.clubs.includes(club.club),
      )
    ) {
      gapAlerts.push({
        id: `alert_disp_${club.club}`,
        severity: club.rangeStdDevM > 32 ? "high" : "medium",
        kind: "dispersion",
        clubs: [club.club],
        title: `High distance spread on ${club.club}`,
        detail: `±${fmtDist(club.rangeStdDevM, unit)} spread across ${club.rangeShotCount} range shot(s) suggests strike inconsistency or a shaft/head mismatch.`,
        deltaM: club.rangeStdDevM,
      });
    }
    if (club.rangeSideM !== undefined && Math.abs(club.rangeSideM) > 12) {
      gapAlerts.push({
        id: `alert_side_${club.club}`,
        severity: "medium",
        kind: "miss_bias",
        clubs: [club.club],
        title: `${club.rangeSideM > 0 ? "Right" : "Left"} dispersion bias on ${club.club}`,
        detail: `Average lateral offline is ${fmtDist(Math.abs(club.rangeSideM), unit)} ${club.rangeSideM > 0 ? "right" : "left"}.`,
        deltaM: club.rangeSideM,
      });
    } else if (club.onCourseCount >= 4) {
      if ((club.missRightPct ?? 0) >= 48) {
        gapAlerts.push({
          id: `alert_miss_r_${club.club}`,
          severity: "medium",
          kind: "miss_bias",
          clubs: [club.club],
          title: `On-course right miss bias: ${club.club}`,
          detail: `${club.missRightPct}% of tracked ${club.club} shots miss right (${club.onCourseCount} shots).`,
        });
      } else if ((club.missLeftPct ?? 0) >= 48) {
        gapAlerts.push({
          id: `alert_miss_l_${club.club}`,
          severity: "medium",
          kind: "miss_bias",
          clubs: [club.club],
          title: `On-course left miss bias: ${club.club}`,
          detail: `${club.missLeftPct}% of tracked ${club.club} shots miss left (${club.onCourseCount} shots).`,
        });
      }
    }
  }

  // Build prioritized fitting recommendations
  const recommendations: FittingRecommendation[] = [];

  // Rec 1: Driver / Tee Club
  const driverAlert = gapAlerts.find(
    (a) =>
      a.clubs.includes("Driver") &&
      (a.kind === "outdriven" || a.kind === "dispersion" || a.kind === "miss_bias"),
  );
  if (driverAlert || swingExtracted.sliceTendency || (firPct !== undefined && firPct < 50)) {
    const evidence: string[] = [];
    if (driverAlert) evidence.push(driverAlert.detail);
    if (firPct !== undefined) evidence.push(`Fairways hit (FIR): ${firPct}%`);
    if (driver?.rangeStdDevM) {
      evidence.push(`Driver spread: ±${fmtDist(driver.rangeStdDevM, unit)}`);
    }
    if (swingExtracted.sliceTendency) {
      evidence.push("AI swing / TrackMan signal indicates out-to-in or slice tendency.");
    }

    recommendations.push({
      id: "rec_driver",
      priority: driverAlert?.severity === "high" ? "high" : "medium",
      category: "driver",
      title: "Driver Loft, Shaft Length & Forgiveness Fit",
      summary:
        driverAlert?.kind === "outdriven"
          ? "Your 3 Wood is giving nearly the same distance as Driver with better control — testing a higher-loft, high-MOI driver at 44.5\"–45\" could unlock 12–20m / 15–22yd and more fairways."
          : "Tighten tee-shot dispersion by testing a high-MOI head matched to your launch and miss bias.",
      evidence,
      targetSpecs: [
        `Loft: ${driverAlert?.kind === "outdriven" || (inferredHandicap ?? 15) >= 16 ? "10.5°–12°" : "9.5°–10.5°"}`,
        `Length: ${swingExtracted.lowStrikeConsistency || driverAlert ? '44.5"–45.0" (control-biased)' : '45.0"–45.5"'}`,
        `Shaft: ${shaftRec.flex}-flex (${shaftRec.driverShaftWeightRange})`,
        `Head bias: ${swingExtracted.hookTendency ? "Neutral / fade-capable" : swingExtracted.sliceTendency ? "Draw-biased (MAX D / SFT)" : "High-MOI MAX"}`,
      ],
      replaceClubs: ["Driver"],
      suggestions: pickByTier(DRIVER_MODELS, input.profile.budgetTier),
    });
  }

  // Rec 2: Long-iron → Hybrid / 7W transition
  const longOverlap = gapAlerts.find(
    (a) =>
      a.kind === "overlap" &&
      a.clubs.some((c) => /3 iron|4 iron|5 iron|6 iron/i.test(c)),
  );
  const topEndGap = gapAlerts.find(
    (a) =>
      a.kind === "gap" &&
      a.clubs.some((c) => /3 wood|5 wood|4 hybrid|4 iron|5 iron/i.test(c)),
  );
  if (longOverlap || topEndGap) {
    const evidence: string[] = [];
    if (longOverlap) evidence.push(longOverlap.detail);
    if (topEndGap) evidence.push(topEndGap.detail);
    recommendations.push({
      id: "rec_hybrid_7w",
      priority: longOverlap ? "high" : "medium",
      category: "hybrid",
      title: "Replace Bunched Long Irons with a 7-Wood or Hybrid",
      summary:
        "When 4i/5i/6i bunch together, golfers typically need more launch and ball speed — a 4H/5H hybrid or 7-wood creates cleaner 10–14m gaps and holds greens.",
      evidence,
      targetSpecs: [
        "Loft: 21°–24° (7W or 4H/5H)",
        `Shaft: ${shaftRec.flex}-flex graphite (65–80g)`,
        "Goal: steeper landing angle & clean 10–14m gapping",
      ],
      replaceClubs: longOverlap ? [longOverlap.clubs[0]] : undefined,
      suggestions: pickByTier(HYBRID_7W_MODELS, input.profile.budgetTier),
    });
  }

  // Rec 3: Iron set profile / GIR check
  if (
    (girPct !== undefined && girPct < 45) ||
    gapAlerts.some((a) => a.kind === "gap" && a.clubs.some((c) => /iron/i.test(c)))
  ) {
    const evidence: string[] = [];
    if (girPct !== undefined) evidence.push(`Greens in regulation (GIR): ${girPct}%`);
    const ironGap = gapAlerts.find((a) => a.kind === "gap" && a.clubs.some((c) => /iron/i.test(c)));
    if (ironGap) evidence.push(ironGap.detail);
    recommendations.push({
      id: "rec_irons",
      priority: (girPct ?? 50) < 35 ? "high" : "medium",
      category: "irons",
      title: "Iron Set Forgiveness & Loft/Lie Gapping Check",
      summary:
        "Optimizing iron length/lie and perimeter weighting keeps off-center approach strikes closer to pin high and improves green hit rate.",
      evidence,
      targetSpecs: [
        `Length: ${lengthAdjustment}`,
        `Lie angle: ${lieAdjustment}`,
        `Shaft: ${shaftRec.flex}-flex (${shaftRec.ironShaftWeightRange})`,
        `Profile: ${(inferredHandicap ?? 18) >= 14 ? "Game-Improvement cavity" : "Players-Distance"}`,
      ],
      suggestions: pickByTier(IRON_MODELS, input.profile.budgetTier),
    });
  }

  // Rec 4: Wedge gapping & bounce
  const wedgeGap = gapAlerts.find(
    (a) => a.kind === "gap" && a.clubs.some((c) => /^(pw|gw|sw|lw)$/i.test(c)),
  );
  const pw = clubSummaries.find((c) => c.club.toLowerCase() === "pw");
  const sw = clubSummaries.find((c) => c.club.toLowerCase() === "sw");
  const hasGw = clubSummaries.some((c) => c.club.toLowerCase() === "gw");
  if (wedgeGap || (pw && sw && !hasGw) || swingExtracted.steepAttack) {
    const evidence: string[] = [];
    if (wedgeGap) evidence.push(wedgeGap.detail);
    if (pw && sw && !hasGw) {
      evidence.push("No Gap Wedge (GW / 50°–52°) logged between PW and SW.");
    }
    if (swingExtracted.steepAttack) {
      evidence.push("Steep attack angle signal favors mid/high bounce soles.");
    }
    recommendations.push({
      id: "rec_wedges",
      priority: wedgeGap ? "medium" : "low",
      category: "wedge",
      title: "Wedge Loft Spacing & Bounce Check",
      summary:
        "Keep 4°–6° loft spacing between scoring wedges (e.g., PW 45° → GW 50° → SW 54°–56° → LW 58°–60°) so full/three-quarter shots cover every yardage cleanly.",
      evidence,
      targetSpecs: [
        "Loft gaps: 4°–6° consistent spacing",
        `Bounce: ${swingExtracted.steepAttack ? "10°–12° (Mid/High bounce)" : "8°–10° (Versatile all-around)"}`,
        "Head style: Cavity-back CBX for forgiveness or blade SM9/MG4",
      ],
      suggestions: pickByTier(WEDGE_MODELS, input.profile.budgetTier),
    });
  }

  // Rec 5: Putter profile
  if (avgPutts !== undefined && avgPutts >= 35) {
    recommendations.push({
      id: "rec_putter",
      priority: avgPutts >= 39 ? "high" : "medium",
      category: "putter",
      title: "High-MOI Mallet Putter & Length Fitting",
      summary:
        "Averaging 35+ putts per round is the fastest scoring lever — a high-MOI mallet fitted for proper length and eye-line alignment reduces 3-putts immediately.",
      evidence: [
        `Average putts per round: ${avgPutts.toFixed(1)}`,
        ...(avgScore !== undefined ? [`Average score: ${avgScore.toFixed(1)}`] : []),
      ],
      targetSpecs: [
        `Length: ${(input.profile.heightCm ?? 178) < 173 ? '33"' : (input.profile.heightCm ?? 178) > 186 ? '35"' : '34"'}`,
        "Head: High-MOI mallet (face-balanced or slight toe hang)",
        "Focus: Speed consistency & start-line alignment aid",
      ],
      replaceClubs: ["Putter"],
      suggestions: pickByTier(PUTTER_MODELS, input.profile.budgetTier),
    });
  }

  // Rec 6: Static length/lie/shaft summary card (always included)
  recommendations.push({
    id: "rec_shaft_lie",
    priority: "low",
    category: "shaft_lie",
    title: "Static Shaft Flex, Length & Lie Angle Baseline",
    summary:
      "Confirm dynamic lie angle on a strike board / TrackMan bay test before ordering bent irons, starting from these static baselines.",
    evidence: [
      shaftRec.rationale,
      input.profile.wristToFloorCm
        ? `Wrist-to-floor: ${input.profile.wristToFloorCm}cm${input.profile.heightCm ? `, Height: ${input.profile.heightCm}cm` : ""}`
        : "No height / wrist-to-floor entered yet.",
    ],
    targetSpecs: [
      `Recommended flex: ${shaftRec.flex}`,
      `Iron shaft weight: ${shaftRec.ironShaftWeightRange}`,
      `Driver shaft weight: ${shaftRec.driverShaftWeightRange}`,
      `Length: ${lengthAdjustment}`,
      `Lie: ${lieAdjustment}`,
    ],
    suggestions: [],
  });

  // Sort recommendations by priority
  const prioRank = { high: 0, medium: 1, low: 2 };
  recommendations.sort((a, b) => prioRank[a.priority] - prioRank[b.priority]);

  // Confidence score & missing data tips
  const bagSpecsCount = input.bagClubs.filter(
    (c) => c.brand || c.model || c.shaftFlex || c.loftDeg,
  ).length;

  let confidence = 10;
  if (totalTrackmanShots >= 40) confidence += 25;
  else if (totalTrackmanShots >= 15) confidence += 18;
  else if (totalTrackmanShots > 0) confidence += 10;

  if (validOnCourseShots >= 50) confidence += 20;
  else if (validOnCourseShots >= 15) confidence += 12;
  else if (validOnCourseShots > 0) confidence += 6;

  if (input.rounds.length >= 5) confidence += 15;
  else if (input.rounds.length >= 1) confidence += 10;

  if (input.swingAnalyses.length >= 2) confidence += 15;
  else if (input.swingAnalyses.length === 1) confidence += 10;

  if (input.profile.heightCm && input.profile.wristToFloorCm) confidence += 8;
  if (bagSpecsCount >= 4) confidence += 7;

  const missingDataTips: string[] = [];
  if (totalTrackmanShots < 20) {
    missingDataTips.push(
      "Import TrackMan range screenshots, CSV, or a shared session on /range for tighter club carry & spread fitting.",
    );
  }
  if (!driver?.clubSpeedMps) {
    missingDataTips.push(
      "Add a shot with clubhead speed / spin / path (TrackMan CSV or video pair) to sharpen shaft flex beyond carry estimates.",
    );
  }
  if (input.swingAnalyses.length === 0) {
    missingDataTips.push(
      "Run a GolfKit AI swing video analysis on /swing to detect path, steepness, and strike consistency cues.",
    );
  }
  if (!input.profile.heightCm || !input.profile.wristToFloorCm) {
    missingDataTips.push(
      "Enter your height and wrist-to-floor measurement below to compute static length and lie angle adjustments.",
    );
  }
  if (input.rounds.length === 0) {
    missingDataTips.push(
      "Import 18Birdies rounds on /rounds to include FIR%, GIR%, putting, and handicap context.",
    );
  }

  return {
    generatedAt: now,
    confidencePct: Math.min(100, confidence),
    dataSources: {
      trackmanShots: totalTrackmanShots,
      onCourseShots: validOnCourseShots,
      rounds: input.rounds.length,
      swingAnalyses: input.swingAnalyses.length,
      bagSpecsCount,
    },
    inferredHandicap,
    inferredHandedness,
    roundMetrics: {
      avgScore: avgScore !== undefined ? Number(avgScore.toFixed(1)) : undefined,
      avgPutts: avgPutts !== undefined ? Number(avgPutts.toFixed(1)) : undefined,
      firPct,
      girPct,
    },
    staticFit: {
      lengthAdjustment,
      lieAdjustment,
      recommendedFlex: shaftRec.flex,
      flexRationale: shaftRec.rationale,
      ironShaftWeightRange: shaftRec.ironShaftWeightRange,
      driverShaftWeightRange: shaftRec.driverShaftWeightRange,
    },
    clubSummaries,
    gapAlerts,
    swingSignals: swingExtracted.signals,
    recommendations,
    missingDataTips,
  };
}
