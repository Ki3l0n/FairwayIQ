import { NextResponse } from "next/server";
import { normalizeHoleList } from "@/lib/golfkit-normalizers";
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
      tee?: string;
      gender?: "M" | "F";
    };

    if (body.courseId === undefined || String(body.courseId).trim() === "") {
      return NextResponse.json(
        { error: { code: "bad_request", message: "courseId is required." } },
        { status: 400 },
      );
    }

    const client = getGolfKitClient(request);
    const res = await client.listHoles({
      courseId: String(body.courseId).trim(),
      ...(body.tee ? { tee: body.tee } : {}),
      ...(body.gender ? { gender: body.gender } : {}),
    });

    const holes = normalizeHoleList(res.data);
    const attributions = collectAttributions([res.data.terms]);

    return NextResponse.json({
      holes,
      usage: res.usage,
      attributions,
      termsVersion: res.data.terms?.version,
    });
  } catch (error) {
    return golfKitErrorResponse(error);
  }
}
