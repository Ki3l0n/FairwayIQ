import { NextResponse } from "next/server";
import { normalizeCourseList } from "@/lib/golfkit-normalizers";
import {
  collectAttributions,
  getGolfKitClient,
  golfKitErrorResponse,
} from "@/lib/golfkit-server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      query?: string;
      latitude?: number;
      longitude?: number;
      radiusKm?: number;
      limit?: number;
    };

    const client = getGolfKitClient(request);
    const args: {
      query?: string;
      latitude?: number;
      longitude?: number;
      radiusKm?: number;
      limit?: number;
    } = {
      limit: Math.min(20, Math.max(1, body.limit ?? 12)),
    };

    if (typeof body.query === "string" && body.query.trim().length > 0) {
      args.query = body.query.trim().slice(0, 120);
    }
    if (
      typeof body.latitude === "number" &&
      typeof body.longitude === "number" &&
      Number.isFinite(body.latitude) &&
      Number.isFinite(body.longitude)
    ) {
      args.latitude = body.latitude;
      args.longitude = body.longitude;
      if (typeof body.radiusKm === "number" && body.radiusKm > 0) {
        args.radiusKm = Math.min(200, body.radiusKm);
      }
    }

    if (!args.query && (args.latitude === undefined || args.longitude === undefined)) {
      return NextResponse.json(
        { error: { code: "bad_request", message: "Provide a search query or latitude/longitude." } },
        { status: 400 },
      );
    }

    const res = await client.searchCourses(args);
    const courses = normalizeCourseList(res.data);
    const attributions = collectAttributions([res.data.terms]);

    return NextResponse.json({
      courses,
      usage: res.usage,
      attributions,
      termsVersion: res.data.terms?.version,
    });
  } catch (error) {
    return golfKitErrorResponse(error);
  }
}
