import { NextResponse } from "next/server";
import {
  normalizeCourseSummary,
  normalizeScorecard,
  normalizeTeeList,
} from "@/lib/golfkit-normalizers";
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
    const courseId = String(body.courseId).trim();

    const [courseRes, teesRes] = await Promise.all([
      client.getCourse({ courseId }),
      client.listTees({ courseId }).catch(() => null),
    ]);

    const course = normalizeCourseSummary(courseRes.data);
    const tees = teesRes ? normalizeTeeList(teesRes.data) : [];
    const termsList = [courseRes.data.terms, teesRes?.data.terms];

    let selectedTee = body.tee?.trim();
    let selectedGender = body.gender;
    if (!selectedTee && tees.length > 0) {
      const preferred =
        tees.find((t) => t.gender === "M") ?? tees[0];
      selectedTee = preferred.name;
      selectedGender = selectedGender ?? preferred.gender ?? undefined;
    }

    let scorecard = [] as ReturnType<typeof normalizeScorecard>;
    let costMicros =
      (courseRes.usage?.costMicros ?? 0) + (teesRes?.usage?.costMicros ?? 0);

    if (selectedTee) {
      const scRes = await client
        .getTeeScorecard({
          courseId,
          tee: selectedTee,
          ...(selectedGender ? { gender: selectedGender } : {}),
        })
        .catch(() => null);
      if (scRes) {
        scorecard = normalizeScorecard(scRes.data);
        termsList.push(scRes.data.terms);
        costMicros += scRes.usage?.costMicros ?? 0;
      }
    }

    const attributions = collectAttributions(termsList);

    return NextResponse.json({
      course,
      tees,
      selectedTee: selectedTee ?? null,
      selectedGender: selectedGender ?? null,
      scorecard,
      attributions,
      termsVersion: courseRes.data.terms?.version,
      costMicros,
    });
  } catch (error) {
    return golfKitErrorResponse(error);
  }
}
