export type UnitSystem = "m" | "yd";
export type ThemeMode = "sunlight" | "dark";

export interface LatLng {
  lat: number;
  lng: number;
}

export interface CourseSummary {
  courseId: string;
  name: string;
  city?: string;
  state?: string;
  country?: string;
  location: string;
  access?: string | null;
  holesPlayed?: number;
  nineHoleCardRepeated?: boolean;
  yearOpened?: number;
  hasVerifiedGeometry: boolean;
  distanceKm?: number;
  grassyUrl?: string;
}

export interface TeeSetSummary {
  name: string;
  gender: "M" | "F" | null;
  par?: number;
  totalYards?: number;
  holesCount?: number;
  courseRating?: number;
  slopeRating?: number;
}

export interface ScorecardHole {
  hole: number;
  par: number;
  yardage?: number;
  metres?: number;
  strokeIndex?: number;
}

export interface HazardPolygon {
  id: string;
  kind: "bunker" | "water";
  penalty: "yellow" | "red" | null;
  coordinates: LatLng[][];
}

export interface GreenSlopeData {
  overallSlopePct?: number;
  fallLineCompass?: string;
  fallLineDeg?: number;
  fallLineDescription?: string;
  highPoint?: LatLng;
  lowPoint?: LatLng;
  flatPinPct?: number;
  tierHint?: string;
  localSlopeAvgPct?: number;
  localSlopeMaxPct?: number;
  elevationAttribution?: string;
  raw?: unknown;
}

export interface Green3DGrid {
  rows: number;
  cols: number;
  cellSizeM: number;
  widthM: number;
  depthM: number;
  heightsCm: (number | null)[][];
  puttingMask?: boolean[][];
  corners?: {
    nw?: LatLng;
    ne?: LatLng;
    sw?: LatLng;
    se?: LatLng;
  };
  greenOutline?: LatLng[];
  elevationAttribution?: string;
  raw?: unknown;
}

export interface HoleElevationProfilePoint {
  distanceM: number;
  elevationM: number;
}

export interface HoleElevationData {
  teeElevationM?: number;
  greenElevationM?: number;
  netChangeM?: number;
  surveySource?: string;
  elevationGrid?: string;
  elevationAttribution?: string;
  profile: HoleElevationProfilePoint[];
  raw?: unknown;
}

export interface HoleCoverage {
  elevation: boolean;
  green: boolean;
  bunkers: number;
  water: number;
}

export interface HoleListEntry {
  holeNumber: number;
  par?: number;
  yardage?: number;
  metres?: number;
  coverage: HoleCoverage;
}

export interface CachedHole {
  holeNumber: number;
  par: number;
  strokeIndex?: number;
  yardage?: number;
  metres?: number;
  measuredYards?: number;
  tee: LatLng | null;
  green: {
    front: LatLng | null;
    center: LatLng | null;
    back: LatLng | null;
  } | null;
  centerline: LatLng[];
  coverage: HoleCoverage;
  bunkers: HazardPolygon[];
  water: HazardPolygon[];
  greenSlope?: GreenSlopeData;
  green3d?: Green3DGrid;
  elevation?: HoleElevationData;
  mapImageUrl?: string;
  mapboxAttribution?: string;
}

export interface CoursePack {
  courseId: string;
  courseName: string;
  location: string;
  teeName: string;
  teeGender?: "M" | "F" | null;
  holesCount: number;
  downloadedAt: number;
  expiresAt: number;
  retainedExpiresAt?: number;
  realtimeExpiresAt?: number;
  hasRealtimeOverlays?: boolean;
  holes: CachedHole[];
  scorecard: ScorecardHole[];
  attributions: string[];
  mapboxAttribution?: string;
  elevationAttribution?: string;
  termsVersion?: string;
  totalCostMicros?: number;
}

export interface TrackManShot {
  id: string;
  timestamp: number;
  club: string;
  carryM: number;
  totalM?: number;
  sideM?: number;
  ballSpeedMps?: number;
  clubSpeedMps?: number;
  launchAngleDeg?: number;
  spinRateRpm?: number;
  clubPathDeg?: number;
  faceAngleDeg?: number;
  attackAngleDeg?: number;
}

export interface TrackManSession {
  id: string;
  name: string;
  sourceUrl?: string;
  importedAt: number;
  shots: TrackManShot[];
}

export interface SwingFrameImage {
  phase: string;
  timeSec?: number;
  imageDataUrl: string;
}

export interface SwingAnalysisRecord {
  id: string;
  jobId: string;
  createdAt: number;
  videoName: string;
  videoTimestamp: number;
  clockOffsetSec: number;
  club: string;
  handedness: "right" | "left";
  view: "face_on" | "down_the_line";
  pairedTrackManShot?: TrackManShot;
  score?: Record<string, unknown>;
  findings?: Record<string, unknown>;
  coaching?: Record<string, unknown>;
  frames?: SwingFrameImage[];
  metrics?: Record<string, unknown>;
  shotTracer?: Record<string, unknown>;
  status: "ready" | "processing" | "failed";
  deletedFromGolfKit?: boolean;
}

export interface OnCourseShot {
  id: string;
  roundId: string;
  courseId: string;
  courseName: string;
  hole: number;
  shotNumber: number;
  club: string;
  timestamp: number;
  start: LatLng;
  end?: LatLng;
  actualDistanceM?: number;
  targetDistanceM?: number;
  missDirection?: "left" | "center" | "right";
  lie?: string;
}

export interface ImportedRoundHole {
  hole: number;
  par: number;
  score: number;
  putts?: number;
  fir?: "hit" | "left" | "right" | "na";
  gir?: boolean;
}

export interface ImportedRound {
  id: string;
  source: "18birdies" | "garmin" | "golfpad" | "csv" | "scorecard_ocr" | "live";
  courseName: string;
  courseId?: string;
  playedAt: number;
  totalScore: number;
  totalPar: number;
  totalPutts?: number;
  holesPlayed?: number;
  roundHandicap?: number;
  firHit?: number;
  firTotal?: number;
  girHit?: number;
  girTotal?: number;
  holes: ImportedRoundHole[];
  clubAverages?: Record<string, number>;
}

export interface MyBagClub {
  id: string;
  name: string;
  shortName: string;
  order: number;
  stockCarryM: number;
  stockTotalM: number;
  loftDeg?: number;
  brand?: string;
  model?: string;
  shaftFlex?: "L" | "A" | "R" | "S" | "X";
  shaftWeightG?: number;
  condition?: "mint" | "good" | "average" | "well_used";
  tradeInCandidate?: boolean;
  estimatedTradeInValue?: number;
  targetReplacementPrice?: number;
}

export type FittingRegion = "eu" | "uk" | "us";
export type FittingBudgetTier = "value" | "mid" | "latest";
export type ShaftFlex = "L" | "A" | "R" | "S" | "X";

export interface FittingProfile {
  handedness: "right" | "left";
  handicap?: number;
  heightCm?: number;
  wristToFloorCm?: number;
  region: FittingRegion;
  budgetTier: FittingBudgetTier;
  primaryGoal: "consistency" | "distance" | "scoring";
}

export interface ClubPerformanceSummary {
  club: string;
  order: number;
  bagClub?: MyBagClub;
  rangeCarryM?: number;
  rangeTotalM?: number;
  rangeRollM?: number;
  rangeStdDevM?: number;
  rangeSideM?: number;
  clubSpeedMps?: number;
  ballSpeedMps?: number;
  smash?: number;
  launchDeg?: number;
  spinRpm?: number;
  clubPathDeg?: number;
  faceAngleDeg?: number;
  attackAngleDeg?: number;
  rangeShotCount: number;
  onCourseAvgM?: number;
  onCourseCount: number;
  missLeftPct?: number;
  missCenterPct?: number;
  missRightPct?: number;
  effectiveDistanceM: number;
  distanceSource: "on_course" | "trackman" | "bag_stock";
  gapToNextM?: number;
}

export interface FittingGapAlert {
  id: string;
  severity: "high" | "medium";
  kind: "overlap" | "outdriven" | "gap" | "dispersion" | "miss_bias";
  clubs: string[];
  title: string;
  detail: string;
  deltaM?: number;
}

export interface ClubModelSuggestion {
  name: string;
  brand: string;
  category: "driver" | "fairway" | "hybrid" | "irons" | "wedge" | "putter";
  searchQuery: string;
  why: string;
  approxTier: FittingBudgetTier;
}

export interface FittingRecommendation {
  id: string;
  priority: "high" | "medium" | "low";
  category:
    | "driver"
    | "fairway"
    | "hybrid"
    | "irons"
    | "wedge"
    | "putter"
    | "shaft_lie";
  title: string;
  summary: string;
  evidence: string[];
  targetSpecs: string[];
  replaceClubs?: string[];
  suggestions: ClubModelSuggestion[];
}

export interface FittingAnalysisResult {
  generatedAt: number;
  confidencePct: number;
  dataSources: {
    trackmanShots: number;
    onCourseShots: number;
    rounds: number;
    swingAnalyses: number;
    bagSpecsCount: number;
  };
  inferredHandicap?: number;
  inferredHandedness: "right" | "left";
  roundMetrics: {
    avgScore?: number;
    avgPutts?: number;
    firPct?: number;
    girPct?: number;
  };
  staticFit: {
    lengthAdjustment: string;
    lieAdjustment: string;
    recommendedFlex: ShaftFlex;
    flexRationale: string;
    ironShaftWeightRange: string;
    driverShaftWeightRange: string;
  };
  clubSummaries: ClubPerformanceSummary[];
  gapAlerts: FittingGapAlert[];
  swingSignals: string[];
  recommendations: FittingRecommendation[];
  missingDataTips: string[];
}

export interface AiFitterReport {
  generatedAt: number;
  headline: string;
  topPriorities: Array<{
    title: string;
    action: string;
    expectedImpact: string;
  }>;
  fittingBayChecklist: string[];
  swapStrategy: string;
  caveats: string;
}

export interface ManualGreenNote {
  id: string;
  courseId: string;
  hole: number;
  frontBackSlope: string;
  leftRightSlope: string;
  stimp: number;
  pinZone: string;
  notes: string;
  updatedAt: number;
}

export interface ActiveRoundHoleEntry {
  par: number;
  score?: number;
  putts?: number;
  fir?: "hit" | "left" | "right" | "na";
  gir?: boolean;
}

export interface ActiveRound {
  id: string;
  courseId: string;
  courseName: string;
  teeName: string;
  startedAt: number;
  holes: Record<number, ActiveRoundHoleEntry>;
}
