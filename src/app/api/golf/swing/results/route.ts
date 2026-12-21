import { NextResponse } from "next/server";
import type { GolfKitToolData } from "@/golfkit";
import {
  getGolfKitClient,
  golfKitErrorResponse,
} from "@/lib/golfkit-server";

export const runtime = "nodejs";

function stripAgentGuidance(
  coaching: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!coaching) return undefined;
  const copy = { ...coaching };
  delete copy.agentGuidance;
  return copy;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      jobId?: string;
      includeShotTracer?: boolean;
    };

    const jobId = typeof body.jobId === "string" ? body.jobId.trim() : "";
    if (!jobId) {
      return NextResponse.json(
        { error: { code: "bad_request", message: "jobId is required." } },
        { status: 400 },
      );
    }

    const client = getGolfKitClient(request);
    const [scoreRes, findingsRes, coachingRes, framesRes, metricsRes, tracerRes] =
      await Promise.allSettled([
        client.callTool<GolfKitToolData>("get_swing_score", { jobId }),
        client.callTool<GolfKitToolData>("get_swing_findings", { jobId }),
        client.callTool<GolfKitToolData>("get_swing_coaching", { jobId }),
        client.callTool<GolfKitToolData>("get_swing_frames", { jobId }),
        client.callTool<GolfKitToolData>("get_swing_metrics", { jobId }),
        body.includeShotTracer
          ? client.callTool<GolfKitToolData>("get_shot_tracer", { jobId })
          : Promise.resolve(null),
      ]);

    const unwrap = (
      res: PromiseSettledResult<
        Awaited<ReturnType<typeof client.callTool<GolfKitToolData>>> | null
      >,
    ) => (res.status === "fulfilled" && res.value ? res.value.data : undefined);

    const score = unwrap(scoreRes);
    const findings = unwrap(findingsRes);
    const coaching = stripAgentGuidance(unwrap(coachingRes));
    const frames = unwrap(framesRes);
    const metrics = unwrap(metricsRes);
    const shotTracer = unwrap(tracerRes);

    return NextResponse.json({
      score,
      findings,
      coaching,
      frames,
      metrics,
      shotTracer,
    });
  } catch (error) {
    return golfKitErrorResponse(error);
  }
}
