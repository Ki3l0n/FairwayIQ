import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  classifyMissDirection,
  findNearbyNextTee,
  haversineMetres,
  nearestPolygonPoint,
} from "../src/lib/geo.ts";
import {
  applyCoursePackRetentionPolicy,
  getSwingPricingEstimate,
  REALTIME_OVERLAY_TTL_MS,
  RETAINED_COURSE_TTL_MS,
  SWING_PRICE_CHANGE_UTC_MS,
} from "../src/lib/course-cache.ts";
import {
  detectGolfJsonPlatform,
  parseGarminGolfJson,
  parseGolfRoundsCsv,
} from "../src/lib/importers/golf-platforms.ts";
import {
  mergeScorecardExtractions,
  parseScorecardVisionJson,
  scorecardExtractionToRound,
} from "../src/lib/importers/scorecard-ocr.ts";
import { parseLaunchMonitorCsv } from "../src/lib/importers/launch-monitors.ts";
import { computePuttRead } from "../src/lib/green-math.ts";
import {
  computeStaticLengthAndLie,
  recommendShaftFlex,
  runClubFittingAnalysis,
} from "../src/lib/fitting-engine.ts";
import {
  buildMarketplaceSearchLinks,
  buildTradeInLinks,
  formatTradeInClipboardText,
} from "../src/lib/marketplace.ts";
import {
  GOLFKIT_KEY_HEADER,
  isValidGolfKitKey,
  maskGolfKitKey,
  resolveGolfKitApiKey,
} from "../src/lib/golfkit-byok.ts";
import {
  computeCourseHoleAverages,
  createSample18BirdiesExport,
  parse18BirdiesJson,
} from "../src/lib/importers/eighteen-birdies.ts";
import {
  normalizeTrackManPayload,
  parseTrackManCsv,
} from "../src/lib/importers/trackman.ts";
import {
  getClubRowDisplayValues,
  mergeScreenshotExtractions,
  parseLocaleNumber,
  parseVisionJsonResponse,
  resolveTrackManClub,
  screenshotExtractionToSession,
  updateClubRowInUnit,
} from "../src/lib/importers/trackman-screenshot.ts";
import { matchVideoToTrackMan } from "../src/lib/timestamp-sync.ts";
import type { CachedHole, Green3DGrid, TrackManShot } from "../src/lib/types.ts";
import { formatCountdown, formatDistance } from "../src/lib/units.ts";

describe("geo math", () => {
  it("calculates Haversine distances accurately", () => {
    // Roughly 111.19m per 0.001 degree latitude
    const d = haversineMetres(
      { lat: 36.568, lng: -121.95 },
      { lat: 36.569, lng: -121.95 },
    );
    assert.ok(d > 109 && d < 113, `Expected ~111m, got ${d}`);
  });

  it("computes nearest reach and carry distance to hazard polygons", () => {
    const pos = { lat: 36.568, lng: -121.95 };
    const ring = [
      { lat: 36.569, lng: -121.9501 },
      { lat: 36.5692, lng: -121.9501 },
      { lat: 36.5692, lng: -121.9499 },
      { lat: 36.569, lng: -121.9499 },
    ];
    const target = { lat: 36.571, lng: -121.95 };
    const res = nearestPolygonPoint(pos, [ring], target);
    assert.ok(res.nearestM > 108 && res.nearestM < 115);
    assert.ok(res.carryM > res.nearestM);
  });

  it("classifies left, center, and right miss directions", () => {
    const start = { lat: 36.568, lng: -121.95 };
    const target = { lat: 36.57, lng: -121.95 };
    assert.equal(
      classifyMissDirection(start, { lat: 36.5698, lng: -121.95 }, target),
      "center",
    );
    assert.equal(
      classifyMissDirection(start, { lat: 36.5698, lng: -121.9497 }, target),
      "right",
    );
    assert.equal(
      classifyMissDirection(start, { lat: 36.5698, lng: -121.9503 }, target),
      "left",
    );
  });

  it("detects when golfer walks near the next tee box", () => {
    const holes: CachedHole[] = [
      {
        holeNumber: 1,
        par: 4,
        tee: { lat: 36.568, lng: -121.95 },
        green: null,
        centerline: [],
        coverage: { elevation: false, green: false, bunkers: 0, water: 0 },
        bunkers: [],
        water: [],
      },
      {
        holeNumber: 2,
        par: 5,
        tee: { lat: 36.571, lng: -121.95 },
        green: null,
        centerline: [],
        coverage: { elevation: false, green: false, bunkers: 0, water: 0 },
        bunkers: [],
        water: [],
      },
    ];
    assert.equal(
      findNearbyNextTee({ lat: 36.5711, lng: -121.95 }, holes, 1, 25),
      2,
    );
    assert.equal(
      findNearbyNextTee({ lat: 36.569, lng: -121.95 }, holes, 1, 25),
      null,
    );
  });
});

describe("green reading physics", () => {
  it("reads uphill left-to-right and right-to-left breaks from 3D height grid", () => {
    // 10x10 grid sloping upward toward back (-y) and higher on the right (+x)
    const rows = 10;
    const cols = 10;
    const heightsCm: number[][] = [];
    for (let r = 0; r < rows; r++) {
      const row: number[] = [];
      for (let c = 0; c < cols; c++) {
        // Back (r=0) is higher than front (r=9); Right (c=9) is higher than left (c=0)
        row.push((rows - r) * 5 + c * 4);
      }
      heightsCm.push(row);
    }

    const grid: Green3DGrid = {
      rows,
      cols,
      cellSizeM: 1,
      widthM: 10,
      depthM: 10,
      heightsCm,
    };

    const read = computePuttRead({
      grid,
      ball: { x: 0.5, y: 0.8 },
      pin: { x: 0.5, y: 0.2 },
      stimpFt: 10,
    });

    assert.equal(read.source, "lidar_3d");
    assert.ok(read.elevationDeltaCm > 0, "Expected uphill putt");
    assert.ok(read.playsLikeM > read.distanceM, "Uphill should play longer");
    assert.equal(read.breakDirection, "Right-to-Left");
    assert.equal(read.aimDirection, "Right");
    assert.ok(read.aimOffsetCups > 0.5);
  });

  it("falls back cleanly to slope summary when 3D grid is missing", () => {
    const read = computePuttRead({
      slope: { overallSlopePct: 3.0, fallLineDeg: 180 },
      ball: { x: 0.5, y: 0.8 },
      pin: { x: 0.5, y: 0.2 },
      stimpFt: 11,
    });
    assert.equal(read.source, "slope_summary");
    assert.ok(read.elevationDeltaCm > 0);
  });
});

describe("timestamp sync", () => {
  it("matches video timestamp to closest TrackMan shot with clock offset", () => {
    const base = Date.parse("2026-12-20T10:00:00Z");
    const shots: TrackManShot[] = [
      { id: "s1", timestamp: base, club: "7 Iron", carryM: 150 },
      { id: "s2", timestamp: base + 30_000, club: "7 Iron", carryM: 152 },
      { id: "s3", timestamp: base + 90_000, club: "Driver", carryM: 235 },
    ];

    // Video recorded 4 seconds ahead of TrackMan clock on shot s2
    const matches = matchVideoToTrackMan(base + 26_000, 4, shots, 15);
    assert.equal(matches.length, 1);
    assert.equal(matches[0].shot.id, "s2");
    assert.equal(matches[0].confidence, "exact");
  });
});

describe("importers and units", () => {
  it("parses TrackMan CSV with units row and converts yards/mph", () => {
    const csv = [
      "Date,Club,Carry,Total,Side,Ball Speed,Club Speed,Launch Angle,Spin Rate,Club Path,Face Angle",
      ",,(yds),(yds),(yds),(mph),(mph),(deg),(rpm),(deg),(deg)",
      "2026-12-20T10:00:00Z,7i,160,168,3.5L,115,82,17.2,6400,-1.2,0.4",
    ].join("\n");

    const shots = parseTrackManCsv(csv);
    assert.equal(shots.length, 1);
    assert.equal(shots[0].club, "7 Iron");
    assert.ok(shots[0].carryM > 145 && shots[0].carryM < 148);
    assert.ok((shots[0].sideM ?? 0) < 0, "Left side should be negative");
  });

  it("normalizes TrackMan StrokeGroups JSON payload", () => {
    const normalized = normalizeTrackManPayload({
      Title: "Range Day",
      StrokeGroups: [
        {
          Club: "Driver",
          Strokes: [
            { Time: "2026-12-20T10:05:00Z", Measurement: { Carry: 234.5, Total: 259.2, BallSpeed: 69.1 } },
          ],
        },
      ],
    });
    assert.equal(normalized.sessionName, "Range Day");
    assert.equal(normalized.shots.length, 1);
    assert.equal(normalized.shots[0].club, "Driver");
    assert.equal(normalized.shots[0].carryM, 234.5);
  });

  it("parses 18Birdies JSON and computes course hole averages", () => {
    const { rounds } = parse18BirdiesJson(createSample18BirdiesExport());
    assert.equal(rounds.length, 2);
    const avgs = computeCourseHoleAverages(rounds, "Pebble Beach Golf Links");
    assert.equal(avgs[1].count, 2);
    assert.ok(avgs[1].avgScore >= 4);
  });

  it("parses official 18Birdies myData archive JSON with stats and GPS shotEntries", () => {
    const archive = {
      myData: {
        clubData: {
          playedClubs: [
            { clubId: "club-1", name: "Emerald Links " },
            { clubId: "club-2", name: "Coastal Pines Golf" },
          ],
        },
        activityData: {
          rounds: [
            {
              id: "r-18",
              timestamp: 1737017977477,
              clubId: { id: "club-1" },
              score: 35,
              strokes: 107,
              holeStrokes: [5, 6, 7, 6, 3, 7, 4, 8, 9, 6, 5, 3, 9, 7, 4, 7, 4, 7],
              roundHandicap: "29.1",
              stats: {
                putts: 45,
                fairwayMiddles: 6,
                fairwayHoleCount: 14,
                gir: 5,
                girHoleCount: 18,
              },
              shotEntries: [
                {
                  timestamp: 1737017996477,
                  holeNumber: 1,
                  stickTypeAndNumber: { type: "WOOD", number: "1" },
                  startPoint: { latitude: 53.087, longitude: -6.072 },
                  endPoint: { latitude: 53.089, longitude: -6.071 },
                  distanceInYards: 220,
                },
                {
                  timestamp: 1737018100000,
                  holeNumber: 1,
                  stickTypeAndNumber: { type: "IRON", number: "8" },
                  startPoint: { latitude: 53.089, longitude: -6.071 },
                  endPoint: { latitude: 53.090, longitude: -6.070 },
                  distanceInYards: 120,
                },
                {
                  timestamp: 1737018200000,
                  holeNumber: 1,
                  stickTypeAndNumber: { type: "WEDGE", number: "P" },
                  startPoint: { latitude: 53.090, longitude: -6.070 },
                  distanceInYards: 50,
                },
                {
                  timestamp: 1737018250000,
                  holeNumber: 1,
                  stickTypeAndNumber: { type: "WEDGE", number: "56" },
                  startPoint: { latitude: 53.090, longitude: -6.070 },
                  distanceInYards: 30,
                },
                {
                  timestamp: 1737018300000,
                  holeNumber: 2,
                  stickTypeAndNumber: { type: "HYBRID", number: "3" },
                  startPoint: { latitude: 53.090, longitude: -6.070 },
                  distanceInYards: 190,
                },
                {
                  timestamp: 1737018400000,
                  holeNumber: 2,
                  stickTypeAndNumber: { type: "PUTTER", number: "Putter" },
                  startPoint: { latitude: 53.090, longitude: -6.070 },
                  distanceInYards: 0,
                },
              ],
            },
            {
              id: "r-blank",
              timestamp: 1779524642172,
              clubId: { id: "club-2" },
              score: 0,
              strokes: 0,
              holeStrokes: [0, 0, 0, 0, 0, 0, 0, 0, 0],
            },
          ],
        },
      },
    };

    const { rounds, shots, clubAverages } = parse18BirdiesJson(archive);
    assert.equal(rounds.length, 1, "Blank 0-stroke round should be skipped");
    assert.equal(rounds[0].courseName, "Emerald Links");
    assert.equal(rounds[0].totalScore, 107);
    assert.equal(rounds[0].totalPar, 72);
    assert.equal(rounds[0].totalPutts, 45);
    assert.equal(rounds[0].holesPlayed, 18);
    assert.equal(rounds[0].roundHandicap, 29.1);
    assert.equal(rounds[0].firHit, 6);
    assert.equal(rounds[0].firTotal, 14);
    assert.equal(rounds[0].girHit, 5);
    assert.equal(rounds[0].girTotal, 18);

    assert.equal(shots.length, 5, "0-yard putt should be skipped");
    assert.deepEqual(
      shots.map((s) => s.club),
      ["Driver", "8 Iron", "PW", "SW", "3 Hybrid"],
    );
    assert.ok((clubAverages.Driver ?? 0) > 200 && (clubAverages.Driver ?? 0) < 202);
  });

  it("formats distances and expiry countdowns", () => {
    assert.equal(formatDistance(100, "m"), "100m");
    assert.equal(formatDistance(100, "yd"), "109yd");
    assert.equal(formatCountdown(Date.now() + 90 * 60_000, Date.now()), "1h 30m");
    assert.equal(formatCountdown(Date.now() - 1000, Date.now()), "Expired");
  });

  it("parses European decimal commas and resolves TrackMan screenshot club badges", () => {
    assert.equal(parseLocaleNumber("223,9 yds"), 223.9);
    assert.equal(parseLocaleNumber("±49,3 yds"), 49.3);
    assert.equal(parseLocaleNumber("197.1"), 197.1);

    assert.equal(resolveTrackManClub("Dr", "Smoke AI maxD"), "Driver");
    assert.equal(resolveTrackManClub("3w", "Paradym"), "3 Wood");
    assert.equal(resolveTrackManClub("5i", "5 Iron"), "5 Iron");
    assert.equal(resolveTrackManClub("PW", "Pitching Wedge"), "PW");
  });

  it("merges overlapping TrackMan screenshots and emits weighted session shots", () => {
    const ext1 = parseVisionJsonResponse(
      JSON.stringify({
        facility: "Bayview Golf Academy",
        date: "Dec 4, 2026",
        metric: "total",
        normalized: true,
        unit: "yd",
        clubs: [
          { badge: "Dr", label: "Smoke AI maxD", brand: "Callaway", shots: 13, avgDistance: "223,9 yds", variation: "±49,3 yds" },
          { badge: "3w", label: "Paradym", brand: "Callaway", shots: 13, avgDistance: "226,1 yds", variation: "±13,5 yds" },
          { badge: "5i", label: "5 Iron", brand: "Callaway", shots: 4, avgDistance: "197,1 yds", variation: "±6,1 yds" },
          { badge: "6i", label: "6 Iron", brand: "Callaway", shots: 11, avgDistance: "194,6 yds", variation: "±11,8 yds" },
        ],
      }),
    );

    const ext2 = parseVisionJsonResponse(
      "```json\n" +
        JSON.stringify({
          facility: "Bayview Golf Academy",
          date: "Dec 4, 2026",
          metric: "total",
          unit: "yd",
          clubs: [
            { badge: "5i", label: "5 Iron", shots: 4, avgDistance: 197.1, variation: 6.1 },
            { badge: "6i", label: "6 Iron", shots: 11, avgDistance: 194.6, variation: 11.8 },
            { badge: "8i", label: "8 Iron", shots: 15, avgDistance: 148.5, variation: 24.5 },
            { badge: "PW", label: "Pitching Wedge", shots: 3, avgDistance: 111.8, variation: 6.7 },
          ],
        }) +
        "\n```",
    );

    const merged = mergeScreenshotExtractions([ext1, ext2]);
    assert.equal(merged.duplicatesRemoved, 2);
    assert.equal(merged.clubs.length, 6);
    assert.deepEqual(
      merged.clubs.map((c) => c.club),
      ["Driver", "3 Wood", "5 Iron", "6 Iron", "8 Iron", "PW"],
    );
    assert.ok((merged.clubs[0].avgTotalM ?? 0) > 204 && (merged.clubs[0].avgTotalM ?? 0) < 206);
    assert.ok(merged.clubs[0].avgCarryM < (merged.clubs[0].avgTotalM ?? 999));

    const session = screenshotExtractionToSession(merged);
    assert.equal(session.shots.length, 13 + 13 + 4 + 11 + 15 + 3);
    assert.match(session.name, /Bayview Golf Academy/);
  });

  it("displays and edits TrackMan screenshot rows consistently in the selected app unit", () => {
    const ext = parseVisionJsonResponse(
      JSON.stringify({
        facility: "Bayview Golf Academy",
        metric: "total",
        unit: "yd",
        clubs: [
          {
            badge: "Dr",
            label: "Smoke AI maxD",
            shots: 13,
            avgDistance: "223,9 yds",
            variation: "±49,3 yds",
          },
        ],
      }),
    );

    const row = ext.clubs[0];

    // Native unit returns exact values with zero drift
    assert.deepEqual(getClubRowDisplayValues(row, "yd"), {
      avgDistance: 223.9,
      variation: 49.3,
    });

    // Converted to metres
    assert.deepEqual(getClubRowDisplayValues(row, "m"), {
      avgDistance: 204.7,
      variation: 45.1,
    });

    // Editing distance in metres updates canonical metres & recalculates carry, preserving variationM
    const edited = updateClubRowInUnit(row, "total", "m", { avgDistance: 210 });
    assert.equal(edited.unit, "m");
    assert.equal(edited.avgTotalM, 210);
    assert.equal(edited.avgCarryM, 189);
    assert.equal(edited.variationM, 45.1);

    // Toggling display back to yards reflects the edited metres value
    assert.deepEqual(getClubRowDisplayValues(edited, "yd"), {
      avgDistance: 229.7,
      variation: 49.3,
    });
  });
});

describe("club fitting engine and trade-in marketplace links", () => {
  it("computes static length/lie and shaft flex from speed or carry proxy", () => {
    const std = computeStaticLengthAndLie(178, 86);
    assert.equal(std.lengthAdjustment, "Standard");
    assert.equal(std.lieAdjustment, "Standard (0°)");

    const tall = computeStaticLengthAndLie(194, 97);
    assert.equal(tall.lengthAdjustment, '+1.0"');
    assert.equal(tall.lieAdjustment, "1°–2° Upright");

    const fromSpeed = recommendShaftFlex({ driverClubSpeedMph: 98 });
    assert.equal(fromSpeed.flex, "S");
    assert.match(fromSpeed.rationale, /98\.0 mph/);

    const fromCarry = recommendShaftFlex({ driverCarryM: 195 });
    assert.equal(fromCarry.flex, "R");
    assert.match(fromCarry.rationale, /195m/);
  });

  it("detects outdriven driver, bunched irons, high putts, and swing path cues", () => {
    const now = Date.now();
    const res = runClubFittingAnalysis({
      profile: {
        handedness: "right",
        region: "eu",
        budgetTier: "value",
        primaryGoal: "consistency",
        heightCm: 178,
        wristToFloorCm: 86,
      },
      bagClubs: [
        { id: "c1", name: "Driver", shortName: "DR", order: 1, stockCarryM: 210, stockTotalM: 230 },
        { id: "c2", name: "3 Wood", shortName: "3W", order: 2, stockCarryM: 195, stockTotalM: 210 },
        { id: "c3", name: "5 Iron", shortName: "5i", order: 5, stockCarryM: 170, stockTotalM: 180 },
        { id: "c4", name: "6 Iron", shortName: "6i", order: 6, stockCarryM: 162, stockTotalM: 170 },
        { id: "c5", name: "PW", shortName: "PW", order: 10, stockCarryM: 105, stockTotalM: 110 },
        { id: "c6", name: "SW", shortName: "SW", order: 12, stockCarryM: 80, stockTotalM: 82 },
      ],
      trackmanSessions: [
        {
          id: "tm1",
          name: "Range Test",
          importedAt: now,
          shots: [
            { id: "s1", timestamp: now, club: "Driver", carryM: 180, totalM: 195, clubPathDeg: -4.2 },
            { id: "s2", timestamp: now + 1000, club: "Driver", carryM: 140, totalM: 155 },
            { id: "s3", timestamp: now + 2000, club: "Driver", carryM: 225, totalM: 245 },
            { id: "s4", timestamp: now + 3000, club: "3 Wood", carryM: 190, totalM: 206 },
            { id: "s5", timestamp: now + 4000, club: "3 Wood", carryM: 193, totalM: 209 },
            { id: "s6", timestamp: now + 5000, club: "3 Wood", carryM: 188, totalM: 204 },
            { id: "s7", timestamp: now + 6000, club: "5 Iron", carryM: 166, totalM: 178 },
            { id: "s8", timestamp: now + 7000, club: "6 Iron", carryM: 164, totalM: 175 },
          ],
        },
      ],
      onCourseShots: [],
      rounds: [
        {
          id: "r1",
          source: "18birdies",
          courseName: "Test Links",
          playedAt: now,
          totalScore: 102,
          totalPar: 72,
          totalPutts: 41,
          holesPlayed: 18,
          roundHandicap: 28,
          firHit: 5,
          firTotal: 14,
          girHit: 4,
          girTotal: 18,
          holes: [],
        },
      ],
      swingAnalyses: [
        {
          id: "sw1",
          jobId: "job1",
          createdAt: now,
          videoName: "driver.mp4",
          videoTimestamp: now,
          clockOffsetSec: 0,
          club: "Driver",
          handedness: "right",
          view: "down_the_line",
          findings: { summary: "Over the top out-to-in swing path causing slice miss" },
          status: "ready",
        },
      ],
      unit: "m",
    });

    assert.ok(res.gapAlerts.some((a) => a.kind === "outdriven"), "Expected outdriven driver alert");
    assert.ok(res.gapAlerts.some((a) => a.kind === "overlap"), "Expected 5i/6i overlap alert");
    assert.ok(res.recommendations.some((r) => r.category === "driver"));
    assert.ok(res.recommendations.some((r) => r.category === "hybrid"));
    assert.ok(res.recommendations.some((r) => r.category === "putter"));
    assert.ok(res.swingSignals.some((s) => s.toLowerCase().includes("slice")));
    assert.ok(res.confidencePct >= 40);
  });

  it("builds region- and handedness-aware marketplace and trade-in links", () => {
    const euLeft = buildMarketplaceSearchLinks({
      query: "Callaway Rogue ST MAX Driver",
      category: "driver",
      handedness: "left",
      region: "eu",
      brand: "Callaway",
    });
    const gbEu = euLeft.find((l) => l.id === "golfbidder");
    assert.ok(gbEu?.url.startsWith("https://www.golfbidder.com/catalogsearch/result/?q="));
    assert.ok(gbEu?.url.includes("left%20handed"));
    assert.ok(euLeft.some((l) => l.id === "callaway_preowned" && l.url.includes("eu.callawaygolfpreowned.com")));

    const ukTrade = buildTradeInLinks("uk");
    assert.ok(ukTrade[0].url.includes("golfbidder.co.uk/sell-or-part-exchange"));
    assert.ok(ukTrade.some((l) => l.url.includes("golfclubs4cash.co.uk/pages/trade-in-page")));

    const usTrade = buildTradeInLinks("us");
    assert.equal(usTrade[0].id, "2ndswing_trade");

    const clip = formatTradeInClipboardText(
      [
        {
          id: "c1",
          name: "Driver",
          shortName: "DR",
          order: 1,
          stockCarryM: 210,
          stockTotalM: 230,
          brand: "Callaway",
          model: "Paradym",
          loftDeg: 10.5,
          shaftFlex: "R",
          condition: "good",
          tradeInCandidate: true,
          estimatedTradeInValue: 185,
        },
      ],
      "left",
      "€",
    );
    assert.match(clip, /Left-Handed/);
    assert.match(clip, /Callaway Paradym/);
    assert.match(clip, /€185/);
  });
});

describe("BYOK GolfKit API key helpers", () => {
  it("validates, masks, and resolves BYOK header with env fallback", () => {
    assert.equal(isValidGolfKitKey(""), false);
    assert.equal(isValidGolfKitKey("gk_live_your_key_here"), false);
    assert.equal(isValidGolfKitKey("short"), false);
    assert.equal(isValidGolfKitKey("gk_live_bad key with spaces"), false);
    assert.equal(isValidGolfKitKey("gk_live_valid_key_12345"), true);

    assert.equal(maskGolfKitKey("gk_live_valid_key_12345"), "gk_live_••••2345");

    const reqWithKey = new Request("https://example.com/api/golf/search", {
      headers: { [GOLFKIT_KEY_HEADER]: "gk_live_user_header_9999" },
    });
    assert.deepEqual(
      resolveGolfKitApiKey(reqWithKey, "gk_live_server_env_1111"),
      { apiKey: "gk_live_user_header_9999", source: "header" },
    );

    const reqEmpty = new Request("https://example.com/api/golf/search");
    assert.deepEqual(
      resolveGolfKitApiKey(reqEmpty, "gk_live_server_env_1111"),
      { apiKey: "gk_live_server_env_1111", source: "env" },
    );

    assert.equal(resolveGolfKitApiKey(reqEmpty, undefined), null);
    assert.equal(resolveGolfKitApiKey(reqEmpty, "gk_live_your_key_here"), null);
  });
});

describe("two-tier course cache retention and swing pricing", () => {
  it("keeps full pack within 24h, strips only 3D/elevation after 24h, deletes after 12 months", () => {
    const t0 = Date.UTC(2026, 11, 20, 12, 0, 0);
    const pack = {
      courseId: "c-100",
      courseName: "Test Links",
      location: "Dublin, IE",
      teeName: "White",
      holesCount: 1,
      downloadedAt: t0,
      expiresAt: t0 + RETAINED_COURSE_TTL_MS,
      retainedExpiresAt: t0 + RETAINED_COURSE_TTL_MS,
      realtimeExpiresAt: t0 + REALTIME_OVERLAY_TTL_MS,
      hasRealtimeOverlays: true,
      holes: [
        {
          holeNumber: 1,
          par: 4,
          tee: { lat: 53.1, lng: -6.1 },
          green: { front: null, center: { lat: 53.103, lng: -6.1 }, back: null },
          centerline: [],
          coverage: { elevation: true, green: true, bunkers: 1, water: 0 },
          bunkers: [{ id: "b1", kind: "bunker" as const, penalty: null, coordinates: [] }],
          water: [],
          greenSlope: { overallSlopePct: 2.5 },
          elevation: { profile: [{ distanceM: 0, elevationM: 10 }] },
        },
      ],
      scorecard: [{ hole: 1, par: 4, metres: 360 }],
      attributions: ["© OpenStreetMap contributors"],
      elevationAttribution: "USGS",
    };

    const at12h = applyCoursePackRetentionPolicy(pack, t0 + 12 * 3600_000);
    assert.equal(at12h.action, "keep");

    const at36h = applyCoursePackRetentionPolicy(pack, t0 + 36 * 3600_000);
    assert.equal(at36h.action, "strip_realtime");
    if (at36h.action === "strip_realtime") {
      assert.equal(at36h.pack.hasRealtimeOverlays, false);
      assert.equal(at36h.pack.realtimeExpiresAt, undefined);
      assert.equal(at36h.pack.holes[0].greenSlope, undefined);
      assert.equal(at36h.pack.holes[0].elevation, undefined);
      assert.equal(at36h.pack.elevationAttribution, undefined);
      assert.equal(at36h.pack.holes[0].bunkers.length, 1);
      assert.equal(at36h.pack.scorecard[0].metres, 360);
    }

    const at13mo = applyCoursePackRetentionPolicy(
      pack,
      t0 + RETAINED_COURSE_TTL_MS + 10_000,
    );
    assert.equal(at13mo.action, "delete");
  });

  it("calculates pre- and post-Jan 11 2027 UTC swing analysis pricing", () => {
    const preNoTracer = getSwingPricingEstimate(false, SWING_PRICE_CHANGE_UTC_MS - 1000);
    assert.equal(preNoTracer.isPostJan2027, false);
    assert.equal(preNoTracer.totalUsd, 0.051);

    const preWithTracer = getSwingPricingEstimate(true, SWING_PRICE_CHANGE_UTC_MS - 1000);
    assert.equal(preWithTracer.totalUsd, 0.061);

    const postNoTracer = getSwingPricingEstimate(false, SWING_PRICE_CHANGE_UTC_MS);
    assert.equal(postNoTracer.isPostJan2027, true);
    assert.equal(postNoTracer.totalUsd, 0.501);

    const postWithTracer = getSwingPricingEstimate(true, SWING_PRICE_CHANGE_UTC_MS);
    assert.equal(postWithTracer.totalUsd, 0.601);
  });
});

describe("Garmin Golf, Golf Pad, and multi-launch-monitor importers", () => {
  it("parses Garmin Approach R10 semicolon CSV with European decimals and Rapsodo MLM2PRO CSV", () => {
    const r10Csv = [
      "Date/Time;Club Type;Club Speed;Attack Angle;Club Path;Club Face;Ball Speed;Launch Angle;Spin Rate;Carry Distance;Carry Deviation Distance;Total Distance;Spin Rate Type",
      "2026-12-26T10:00:00Z;7-Iron;82,5;-3,2;1,4;0,5;114,2;18,1;6250;155,4;-4,2;164,8;Measured",
    ].join("\n");

    const r10 = parseLaunchMonitorCsv(r10Csv, { unitOverride: "yd" });
    assert.equal(r10.source, "Garmin Approach R10");
    assert.equal(r10.shots.length, 1);
    assert.equal(r10.shots[0].club, "7 Iron");
    assert.ok(r10.shots[0].carryM > 141 && r10.shots[0].carryM < 143);
    assert.ok((r10.shots[0].sideM ?? 0) < 0);

    const mlmCsv = [
      "Club Type,Club Brand,Club Model,Carry Distance,Total Distance,Side Carry,Ball Speed,Club Speed,Launch Angle",
      "DR,Callaway,Paradym,230,252,8.5,148,101,12.4",
    ].join("\n");
    const mlm = parseLaunchMonitorCsv(mlmCsv, { unitOverride: "yd" });
    assert.equal(mlm.source, "Rapsodo MLM2PRO");
    assert.equal(mlm.shots.length, 1);
    assert.equal(mlm.shots[0].club, "Driver");
    assert.ok(mlm.shots[0].carryM > 209 && mlm.shots[0].carryM < 212);
  });

  it("detects and parses Garmin Golf scorecardDetails JSON with holeShots and semicircle coords", () => {
    const payload = {
      scorecardDetails: [
        {
          scorecard: {
            id: "g-123",
            courseName: "Sample Parkland",
            startTime: "2026-12-20T09:00:00Z",
            playerHandicap: 18.4,
            holes: [
              {
                number: 1,
                strokes: 5,
                putts: 2,
                fairwayShotOutcome: "HIT",
                shots: [
                  {
                    clubTypeId: 1,
                    meters: 215,
                    shotOrder: 1,
                    startLat: 634343000,
                    startLon: -74700000,
                  },
                ],
              },
              { number: 2, strokes: 3, putts: 2, fairwayShotOutcome: "NA" },
            ],
          },
          course: { holePars: "434544345434544345" },
        },
      ],
    };

    assert.equal(detectGolfJsonPlatform(payload), "garmin");
    const { rounds, shots } = parseGarminGolfJson(payload);
    assert.equal(rounds.length, 1);
    assert.equal(rounds[0].source, "garmin");
    assert.equal(rounds[0].totalScore, 8);
    assert.equal(rounds[0].totalPutts, 4);
    assert.equal(rounds[0].firHit, 1);
    assert.equal(rounds[0].girHit, 1);
    assert.equal(shots.length, 1);
    assert.equal(shots[0].club, "Driver");
    assert.ok(shots[0].start.lat > 52 && shots[0].start.lat < 54);
  });

  it("parses Golf Pad round summary CSV and shot-by-shot CSV", () => {
    const roundCsv = [
      "Date,Course Name,Tee,Par,Score,Putts,Fairways Hit,Greens in Regulation,Handicap",
      "2026-12-18,Coastal Links,White,72,91,34,7,6,19.2",
    ].join("\n");
    const roundRes = parseGolfRoundsCsv(roundCsv);
    assert.equal(roundRes.platform, "golfpad");
    assert.equal(roundRes.rounds.length, 1);
    assert.equal(roundRes.rounds[0].totalScore, 91);
    assert.equal(roundRes.rounds[0].totalPutts, 34);

    const shotCsv = [
      "Date,Course,Hole,Club,Distance (m),Miss",
      "2026-12-18,Coastal Links,1,7 Iron,142,Left",
      "2026-12-18,Coastal Links,1,Putter,8,Center",
    ].join("\n");
    const shotRes = parseGolfRoundsCsv(shotCsv);
    assert.equal(shotRes.shots.length, 1);
    assert.equal(shotRes.shots[0].club, "7 Iron");
    assert.equal(shotRes.shots[0].actualDistanceM, 142);
    assert.equal(shotRes.shots[0].missDirection, "left");
  });

  it("parses, merges, and converts scorecard OCR extractions into ImportedRound", () => {
    const front9 = parseScorecardVisionJson(
      "```json\n" +
        JSON.stringify({
          courseName: "Portmarnock Links",
          date: "2026-12-22",
          holes: [
            { hole: 1, par: 4, score: 5, putts: 2, fir: "✓" },
            { hole: 2, par: 3, score: 3, putts: 2, fir: "na" },
            { hole: 9, par: 4, score: 5 },
          ],
        }) +
        "\n```",
    );

    const back9 = parseScorecardVisionJson(
      JSON.stringify({
        holes: [
          { hole: 9, par: 4, score: 5, putts: 2, fir: "L" },
          { hole: 10, par: 5, score: 6, putts: 2, fir: "→" },
        ],
      }),
    );

    const merged = mergeScorecardExtractions([front9, back9]);
    assert.equal(merged.duplicatesMerged, 1);
    assert.equal(merged.holes.length, 4);
    const h9 = merged.holes.find((h) => h.hole === 9);
    assert.equal(h9?.putts, 2, "Richer duplicate hole record should win");
    assert.equal(h9?.fir, "left");
    assert.equal(merged.holes.find((h) => h.hole === 2)?.gir, true);

    const round = scorecardExtractionToRound(merged);
    assert.equal(round.source, "scorecard_ocr");
    assert.equal(round.courseName, "Portmarnock Links");
    assert.equal(round.totalScore, 19);
    assert.equal(round.totalPar, 16);
    assert.equal(round.totalPutts, 8);
    assert.equal(round.firHit, 1);
    assert.equal(round.firTotal, 3);
  });
});
