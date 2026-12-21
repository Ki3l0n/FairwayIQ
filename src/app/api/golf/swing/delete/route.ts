import { NextResponse } from "next/server";
import {
  getGolfKitClient,
  golfKitErrorResponse,
} from "@/lib/golfkit-server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      jobId?: string;
    };

    const jobId = typeof body.jobId === "string" ? body.jobId.trim() : "";
    if (!jobId) {
      return NextResponse.json(
        { error: { code: "bad_request", message: "jobId is required." } },
        { status: 400 },
      );
    }

    const client = getGolfKitClient(request);
    const res = await client.callTool("delete_swing_analysis", { jobId });
    return NextResponse.json({
      result: res.data,
      usage: res.usage,
    });
  } catch (error) {
    return golfKitErrorResponse(error);
  }
}
