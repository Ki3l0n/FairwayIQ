import { NextResponse } from "next/server";
import {
  getGolfKitClient,
  golfKitErrorResponse,
} from "@/lib/golfkit-server";

export const runtime = "nodejs";

const ALLOWED_TYPES = new Set([
  "video/mp4",
  "video/quicktime",
  "video/webm",
]);

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      consentConfirmed?: boolean;
      contentType?: string;
      sizeBytes?: number;
      club?: string;
      handedness?: "right" | "left";
      view?: "face_on" | "down_the_line";
      autoSubmit?: boolean;
      mode?: "swing" | "shot_tracer";
    };

    if (body.consentConfirmed !== true) {
      return NextResponse.json(
        {
          error: {
            code: "consent_required",
            message:
              "End-user consent is required before uploading swing video to GolfKit.",
          },
        },
        { status: 400 },
      );
    }

    const contentType = body.contentType ?? "video/mp4";
    if (!ALLOWED_TYPES.has(contentType)) {
      return NextResponse.json(
        {
          error: {
            code: "unsupported_media_type",
            message: "Supported formats: video/mp4, video/quicktime, video/webm.",
          },
        },
        { status: 400 },
      );
    }

    const sizeBytes = Number(body.sizeBytes);
    if (!Number.isInteger(sizeBytes) || sizeBytes <= 0) {
      return NextResponse.json(
        {
          error: {
            code: "bad_request",
            message: "Positive integer sizeBytes is required.",
          },
        },
        { status: 400 },
      );
    }

    const client = getGolfKitClient(request);

    if (body.mode === "shot_tracer") {
      const res = await client.callTool("start_shot_tracer", {
        contentType,
        sizeBytes,
      });
      return NextResponse.json({
        jobId: res.data.jobId,
        upload: res.data.upload,
        usage: res.usage,
        terms: res.data.terms,
      });
    }

    const args: Record<string, unknown> = {
      contentType,
      sizeBytes,
      autoSubmit: Boolean(body.autoSubmit),
    };
    if (body.club && body.club.trim()) {
      args.club = body.club.trim().slice(0, 40);
    }
    if (body.handedness === "right" || body.handedness === "left") {
      args.handedness = body.handedness;
    }
    if (body.view === "face_on" || body.view === "down_the_line") {
      args.view = body.view;
    }

    const res = await client.callTool("start_swing_analysis", args);

    return NextResponse.json({
      jobId: res.data.jobId,
      upload: res.data.upload,
      usage: res.usage,
      terms: res.data.terms,
    });
  } catch (error) {
    return golfKitErrorResponse(error);
  }
}
