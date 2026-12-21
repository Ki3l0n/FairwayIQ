import { NextResponse } from "next/server";
import {
  collectAttributions,
  getGolfKitClient,
  golfKitErrorResponse,
} from "@/lib/golfkit-server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      courseId?: string | number;
      hole?: number;
      pinLatitude?: number;
      pinLongitude?: number;
    };

    const courseId =
      body.courseId !== undefined ? String(body.courseId).trim() : "";
    const hole = Number(body.hole);

    if (!courseId || !Number.isInteger(hole) || hole < 1 || hole > 36) {
      return NextResponse.json(
        { error: { code: "bad_request", message: "Valid courseId and hole are required." } },
        { status: 400 },
      );
    }

    const args: Record<string, unknown> = {
      courseId,
      hole,
      width: 640,
      height: 800,
      overlays: ["line", "tee", "green", "hazards", "arcs"],
    };
    if (
      typeof body.pinLatitude === "number" &&
      typeof body.pinLongitude === "number"
    ) {
      args.pinLatitude = body.pinLatitude;
      args.pinLongitude = body.pinLongitude;
      args.overlays = ["line", "tee", "green", "hazards", "arcs", "pin"];
    }

    const client = getGolfKitClient(request);
    const res = await client.callTool("get_hole_map", args);
    const attributions = collectAttributions([res.data.terms]);

    return NextResponse.json({
      map: res.data,
      attributions,
      mapbox: res.data.terms?.mapbox ?? true,
      usage: res.usage,
    });
  } catch (error) {
    return golfKitErrorResponse(error);
  }
}
