import { NextResponse } from "next/server";
import {
  normalizeGreen3D,
  normalizeGreenSlope,
  normalizeHazards,
  normalizeHoleElevation,
  parseLatLng,
  parseLatLngList,
} from "@/lib/golfkit-normalizers";
import {
  collectAttributions,
  getGolfKitClient,
  golfKitErrorResponse,
} from "@/lib/golfkit-server";
import { yardsToMetres } from "@/lib/units";
import type { CachedHole, HoleCoverage } from "@/lib/types";
import type { GolfKitTerms, GolfKitToolData } from "@/golfkit";

export const runtime = "nodejs";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      courseId?: string | number;
      hole?: number;
      tee?: string;
      gender?: "M" | "F";
      coverage?: Partial<HoleCoverage>;
      mode?: "full" | "realtime_only";
    };

    const courseId =
      body.courseId !== undefined ? String(body.courseId).trim() : "";
    const holeNumber = Number(body.hole);

    if (!courseId || !Number.isInteger(holeNumber) || holeNumber < 1 || holeNumber > 36) {
      return NextResponse.json(
        { error: { code: "bad_request", message: "Valid courseId and hole (1-36) are required." } },
        { status: 400 },
      );
    }

    const client = getGolfKitClient(request);
    const coverage = body.coverage;

    // Real-time-only refresh mode: skip Retained Data (get_hole, get_bunkers, get_water)
    if (body.mode === "realtime_only") {
      const shouldFetchGreen = coverage?.green === true;
      const shouldFetchElevation = coverage?.elevation === true;

      if (!shouldFetchGreen && !shouldFetchElevation) {
        return NextResponse.json({
          holeNumber,
          attributions: [],
          costMicros: 0,
        });
      }

      const [slopeRes, green3dRes, elevRes] = await Promise.allSettled([
        shouldFetchGreen
          ? client.callTool("get_green_slope", { courseId, hole: holeNumber })
          : Promise.resolve(null),
        shouldFetchGreen
          ? client.callTool("get_green_3d", { courseId, hole: holeNumber })
          : Promise.resolve(null),
        shouldFetchElevation
          ? client.callTool("get_hole_elevation", { courseId, hole: holeNumber })
          : Promise.resolve(null),
      ]);

      const termsList: (GolfKitTerms | undefined)[] = [];
      const elevAttributions: (string | undefined)[] = [];
      let costMicros = 0;

      const unwrapRealtime = (
        res: PromiseSettledResult<
          Awaited<ReturnType<typeof client.callTool<GolfKitToolData>>> | null
        >,
      ) => {
        if (res.status === "fulfilled" && res.value) {
          termsList.push(res.value.data.terms);
          if (typeof res.value.data.elevationAttribution === "string") {
            elevAttributions.push(res.value.data.elevationAttribution);
          }
          costMicros += res.value.usage?.costMicros ?? 0;
          return res.value.data;
        }
        return null;
      };

      const slopeData = unwrapRealtime(slopeRes);
      const green3dData = unwrapRealtime(green3dRes);
      const elevData = unwrapRealtime(elevRes);

      const greenSlope = slopeData ? normalizeGreenSlope(slopeData) : undefined;
      const green3d = green3dData ? normalizeGreen3D(green3dData) : undefined;
      const elevation = elevData ? normalizeHoleElevation(elevData) : undefined;

      if (greenSlope?.elevationAttribution) elevAttributions.push(greenSlope.elevationAttribution);
      if (green3d?.elevationAttribution) elevAttributions.push(green3d.elevationAttribution);
      if (elevation?.elevationAttribution) elevAttributions.push(elevation.elevationAttribution);

      return NextResponse.json({
        holeNumber,
        greenSlope,
        green3d,
        elevation,
        attributions: collectAttributions(termsList, elevAttributions),
        elevationAttribution: elevAttributions.find(Boolean) ?? undefined,
        costMicros,
      });
    }

    // 1. Always fetch hole base geometry (tee, green front/center/back, centerline)
    const holeRes = await client.getHole({
      courseId,
      hole: holeNumber,
      ...(body.tee ? { tee: body.tee } : {}),
      ...(body.gender ? { gender: body.gender } : {}),
    });

    const holeData = holeRes.data as GolfKitToolData;
    const rawGreen = isRecord(holeData.green) ? holeData.green : undefined;
    const greenFront = parseLatLng(rawGreen?.front ?? holeData.greenFront);
    const greenCenter = parseLatLng(rawGreen?.center ?? rawGreen?.middle ?? holeData.greenCenter);
    const greenBack = parseLatLng(rawGreen?.back ?? holeData.greenBack);
    const teeLoc = parseLatLng(holeData.tee ?? holeData.teeLocation ?? holeData.teePoint);
    const centerline = parseLatLngList(
      holeData.line ?? holeData.centerline ?? holeData.path ?? holeData.teeToGreenLine,
    );

    const yardage =
      typeof holeData.yardage === "number"
        ? holeData.yardage
        : typeof holeData.yards === "number"
          ? holeData.yards
          : typeof holeData.measuredYards === "number"
            ? holeData.measuredYards
            : undefined;

    // 2. Respect per_success billing: only call optional tools when coverage flags support them
    const shouldFetchBunkers =
      coverage?.bunkers === undefined || coverage.bunkers > 0;
    const shouldFetchWater =
      coverage?.water === undefined || coverage.water > 0;
    const shouldFetchGreen = coverage?.green === true;
    const shouldFetchElevation = coverage?.elevation === true;

    const [bunkersRes, waterRes, slopeRes, green3dRes, elevRes] =
      await Promise.allSettled([
        shouldFetchBunkers
          ? client.callTool("get_bunkers", { courseId, hole: holeNumber })
          : Promise.resolve(null),
        shouldFetchWater
          ? client.callTool("get_water", { courseId, hole: holeNumber })
          : Promise.resolve(null),
        shouldFetchGreen
          ? client.callTool("get_green_slope", { courseId, hole: holeNumber })
          : Promise.resolve(null),
        shouldFetchGreen
          ? client.callTool("get_green_3d", { courseId, hole: holeNumber })
          : Promise.resolve(null),
        shouldFetchElevation
          ? client.callTool("get_hole_elevation", { courseId, hole: holeNumber })
          : Promise.resolve(null),
      ]);

    const termsList: (GolfKitTerms | undefined)[] = [holeData.terms];
    const elevAttributions: (string | undefined)[] = [];
    let costMicros = holeRes.usage?.costMicros ?? 0;

    const unwrap = (
      res: PromiseSettledResult<
        Awaited<ReturnType<typeof client.callTool<GolfKitToolData>>> | null
      >,
    ) => {
      if (res.status === "fulfilled" && res.value) {
        termsList.push(res.value.data.terms);
        if (typeof res.value.data.elevationAttribution === "string") {
          elevAttributions.push(res.value.data.elevationAttribution);
        }
        costMicros += res.value.usage?.costMicros ?? 0;
        return res.value.data;
      }
      return null;
    };

    const bunkersData = unwrap(bunkersRes);
    const waterData = unwrap(waterRes);
    const slopeData = unwrap(slopeRes);
    const green3dData = unwrap(green3dRes);
    const elevData = unwrap(elevRes);

    const bunkers = bunkersData ? normalizeHazards(bunkersData, "bunker") : [];
    const water = waterData ? normalizeHazards(waterData, "water") : [];
    const greenSlope = slopeData ? normalizeGreenSlope(slopeData) : undefined;
    const green3d = green3dData ? normalizeGreen3D(green3dData) : undefined;
    const elevation = elevData ? normalizeHoleElevation(elevData) : undefined;

    if (greenSlope?.elevationAttribution) {
      elevAttributions.push(greenSlope.elevationAttribution);
    }
    if (green3d?.elevationAttribution) {
      elevAttributions.push(green3d.elevationAttribution);
    }
    if (elevation?.elevationAttribution) {
      elevAttributions.push(elevation.elevationAttribution);
    }

    const hole: CachedHole = {
      holeNumber,
      par: typeof holeData.par === "number" ? holeData.par : 4,
      strokeIndex:
        typeof holeData.strokeIndex === "number" ? holeData.strokeIndex : undefined,
      yardage,
      metres: yardage !== undefined ? Math.round(yardsToMetres(yardage)) : undefined,
      measuredYards:
        typeof holeData.measuredYards === "number"
          ? holeData.measuredYards
          : undefined,
      tee: teeLoc,
      green:
        greenFront || greenCenter || greenBack
          ? { front: greenFront, center: greenCenter, back: greenBack }
          : null,
      centerline,
      coverage: {
        elevation: Boolean(elevation || coverage?.elevation),
        green: Boolean(green3d || greenSlope || coverage?.green),
        bunkers: bunkers.length,
        water: water.length,
      },
      bunkers,
      water,
      greenSlope,
      green3d,
      elevation,
    };

    const attributions = collectAttributions(termsList, elevAttributions);

    return NextResponse.json({
      hole,
      attributions,
      elevationAttribution: elevAttributions.find(Boolean) ?? undefined,
      termsVersion: holeData.terms?.version,
      costMicros,
    });
  } catch (error) {
    return golfKitErrorResponse(error);
  }
}
